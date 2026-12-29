/**
 * Moves the data of the old MySQL database into an empty PostgreSQL one.
 * Steps and settings: docs/move-from-mysql.md.
 *
 *   yarn db:move-from-mysql             preview: checks only, writes nothing
 *   yarn db:move-from-mysql --move      copies everything in one transaction
 *   yarn db:move-from-mysql --compare   compares both databases
 *
 * Every value travels as text and PostgreSQL turns it into the column type.
 * The drivers never see a Date or a number, so no birth date moves by a day and
 * no price is rounded.
 */
import 'dotenv/config';
import * as mariadb from 'mariadb';
import { Client } from 'pg';

const BATCH_SIZE = 1000;
const SAMPLE_SIZE = 50;

/** Stored in lower case from now on, see normalize-email.decorator.ts. */
const EMAIL_COLUMNS = new Set(['users.email', 'patient_profiles.email']);
/** Added after the move to PostgreSQL. searchText is new too, filled in by triggers. */
const NEW_COLUMNS = new Set([
  'users.accountType',
  'users.username',
  'users.roles',
  'users.licenseNumber',
  'users.licenseIssuedAt',
  'users.failedLoginCount',
  'users.lockedUntil',
  'audit_logs.actorRoles',
  'audit_logs.patientProfileId',
  'users.locale',
  'patient_profiles.locale',
  'icd10_codes.nameEn',
  'notifications.code',
  'notifications.params',
  'prescription_items.routeCode',
  'prescription_items.frequencyCode',
  'prescription_items.timingCode',
  'visit_service_orders.serviceName',
]);
const NEW_TABLES = new Set([
  'staff_role_assignments',
  'emergency_accesses',
  'service_translations',
  'category_translations',
  'room_translations',
  'doctor_profile_translations',
  'medicine_translations',
]);
/** Only in MySQL: the one role of an account, see convert_old_role(). */
const OLD_ROLE = 'users.role';
const ROLES_FROM_OLD: Record<string, string[]> = {
  PATIENT: [],
  RECEPTIONIST: ['RECEPTIONIST', 'CASHIER'],
  DOCTOR: ['DOCTOR'],
  TECHNICIAN: ['TECHNICIAN'],
  ADMIN: ['OWNER'],
};
/** PostgreSQL has a unique index on these; MySQL may hold rows that break it. */
const UNIQUE_RULES: [table: string, expressions: string[]][] = [
  ['users', ['LOWER(TRIM(email))']],
  ['services', ['LOWER(name)']],
  ['services', ['LOWER(serviceCode)']],
  ['medicines', ['LOWER(code)']],
  ['categories', ['LOWER(code)']],
  ['rooms', ['LOWER(name)']],
  ['booking_queue', ['doctorId', 'queueDate', 'queuePosition']],
];

type Row = Record<string, string | null>;
interface Column {
  name: string;
  type: string;
}
interface Table {
  name: string;
  columns: Column[];
}
interface ForeignKey {
  child: string;
  childColumn: string;
  parent: string;
  parentColumn: string;
}

const my = (name: string) => `\`${name}\``;
const pg = (name: string) => `"${name}"`;

async function openMysql(url: string) {
  const { hostname, port, username, password, pathname } = new URL(url);
  const connection = await mariadb.createConnection({
    host: hostname,
    port: Number(port) || 3306,
    user: decodeURIComponent(username),
    password: decodeURIComponent(password),
    database: pathname.slice(1),
    allowPublicKeyRetrieval: true,
    typeCast: (column) => column.string(),
  });
  // One unchanging view of the data, even if someone still writes to it
  await connection.query(
    'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ',
  );
  await connection.query(
    'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY',
  );
  return connection;
}

async function readForeignKeys(target: Client): Promise<ForeignKey[]> {
  const { rows } = await target.query<ForeignKey>(`
    SELECT child.relname AS child, ca.attname AS "childColumn",
           parent.relname AS parent, pa.attname AS "parentColumn"
    FROM pg_constraint c
    JOIN pg_class child ON child.oid = c.conrelid
    JOIN pg_class parent ON parent.oid = c.confrelid
    JOIN pg_attribute ca ON ca.attrelid = child.oid AND ca.attnum = c.conkey[1]
    JOIN pg_attribute pa ON pa.attrelid = parent.oid AND pa.attnum = c.confkey[1]
    WHERE c.contype = 'f' AND c.connamespace = current_schema()::regnamespace`);
  return rows;
}

/** Every table, parents before children. */
export function sortByForeignKeys(
  tables: string[],
  keys: Pick<ForeignKey, 'child' | 'parent'>[],
): string[] {
  const sorted: string[] = [];
  let left = [...tables].sort();
  while (left.length > 0) {
    const ready = left.filter((table) =>
      keys.every(
        ({ child, parent }) =>
          child !== table || parent === table || sorted.includes(parent),
      ),
    );
    if (ready.length === 0) {
      throw new Error(`Tables point at each other: ${left.join(', ')}`);
    }
    sorted.push(...ready);
    left = left.filter((table) => !ready.includes(table));
  }
  return sorted;
}

async function readTables(target: Client, keys: ForeignKey[]) {
  const { rows } = await target.query<{
    table: string;
    name: string;
    type: string;
  }>(`
    SELECT c.relname AS "table", a.attname AS name,
           format_type(a.atttypid, a.atttypmod) AS type
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace
      AND c.relname <> '_prisma_migrations'
      AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY c.relname, a.attnum`);
  const names = [...new Set(rows.map((row) => row.table))].filter(
    (table) => !NEW_TABLES.has(table),
  );
  keys = keys.filter(({ child }) => !NEW_TABLES.has(child));
  return sortByForeignKeys(names, keys).map(
    (name): Table => ({
      name,
      columns: rows.filter(
        (row) =>
          row.table === name &&
          row.name !== 'searchText' &&
          !NEW_COLUMNS.has(`${name}.${row.name}`),
      ),
    }),
  );
}

async function countMysql(source: mariadb.Connection, table: string) {
  const [row] = await source.query<Row[]>(
    `SELECT COUNT(*) AS n FROM ${my(table)}`,
  );
  return Number(row.n);
}

async function countPostgres(target: Client, table: string) {
  const { rows } = await target.query<{ n: string }>(
    `SELECT COUNT(*) AS n FROM ${pg(table)}`,
  );
  return Number(rows[0].n);
}

/** Everything that would make the move fail. */
async function findProblems(
  source: mariadb.Connection,
  target: Client,
  tables: Table[],
): Promise<string[]> {
  const problems: string[] = [];
  const oldColumns = await source.query<Row[]>(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()`,
  );
  const old = new Set(oldColumns.map((row) => `${row.t}.${row.c}`));
  const expected = new Set([OLD_ROLE]);

  for (const { name, columns } of tables) {
    for (const column of columns) {
      expected.add(`${name}.${column.name}`);
      if (!old.has(`${name}.${column.name}`)) {
        problems.push(`MySQL has no column ${name}.${column.name}`);
      }
    }
    const existing = await countPostgres(target, name);
    if (existing > 0) {
      problems.push(`The target is not empty: ${name} has ${existing} rows`);
    }
  }
  for (const column of old) {
    if (!expected.has(column) && !column.startsWith('_prisma_migrations.')) {
      problems.push(`PostgreSQL has no column ${column}`);
    }
  }
  if (!old.has(OLD_ROLE)) problems.push(`MySQL has no column ${OLD_ROLE}`);
  if (problems.some((problem) => problem.includes('has no column'))) {
    return problems;
  }

  for (const [table, expressions] of UNIQUE_RULES) {
    const list = expressions.join(', ');
    const notNull = expressions.map((e) => `${e} IS NOT NULL`).join(' AND ');
    const duplicates = await source.query<Row[]>(
      `SELECT MIN(CONCAT_WS(', ', ${list})) AS value, GROUP_CONCAT(id) AS ids
       FROM ${my(table)} WHERE ${notNull}
       GROUP BY ${list} HAVING COUNT(*) > 1`,
    );
    for (const { value, ids } of duplicates) {
      problems.push(`Duplicate in ${table}: ${value} (ids ${ids})`);
    }
  }
  return problems;
}

/** How a value of a column is written in the INSERT and in the comparison. */
function valueSql(table: string, { name, type }: Column, value: string) {
  return EMAIL_COLUMNS.has(`${table}.${name}`)
    ? `lower(btrim(${value}))`
    : `${value}::${type}`;
}

async function* readBatches(source: mariadb.Connection, table: Table) {
  const list = table.columns.map(({ name }) => my(name)).join(', ');
  let last = '';
  for (;;) {
    const rows = await source.query<Row[]>(
      `SELECT ${list} FROM ${my(table.name)} WHERE id > ? ORDER BY id LIMIT ${BATCH_SIZE}`,
      [last],
    );
    if (rows.length > 0) yield rows;
    if (rows.length < BATCH_SIZE) return;
    last = rows[rows.length - 1].id!;
  }
}

function readOldRoles(source: mariadb.Connection) {
  return source.query<{ id: string; role: string }[]>(
    'SELECT id, role FROM users ORDER BY createdAt, id',
  );
}

async function move(
  source: mariadb.Connection,
  target: Client,
  tables: Table[],
) {
  // One transaction: after an error the target is empty again
  await target.query('BEGIN');
  for (const table of tables) {
    const { name, columns } = table;
    const names = columns.map((column) => pg(column.name)).join(', ');
    const arrays = columns.map((_, i) => `$${i + 1}::text[]`).join(', ');
    const values = columns.map((column) =>
      valueSql(name, column, `v.${pg(column.name)}`),
    );
    const insert = `INSERT INTO ${pg(name)} (${names})
      SELECT ${values.join(', ')} FROM unnest(${arrays}) AS v(${names})`;

    let copied = 0;
    for await (const rows of readBatches(source, table)) {
      await target.query(
        insert,
        columns.map((column) => rows.map((row) => row[column.name])),
      );
      copied += rows.length;
    }
    console.log(`  ${name}: ${copied}`);
  }
  // Oldest first, as in the migration: the same accounts get the same usernames
  const accounts = await readOldRoles(source);
  for (const { id, role } of accounts) {
    await target.query('SELECT convert_old_role($1, $2)', [id, role]);
  }
  console.log(`  roles of ${accounts.length} accounts converted`);
  await target.query('COMMIT');
  await target.query('ANALYZE');
}

async function compare(
  source: mariadb.Connection,
  target: Client,
  tables: Table[],
  keys: ForeignKey[],
): Promise<string[]> {
  const differences: string[] = [];
  let sampled = 0;

  for (const table of tables) {
    const { name, columns } = table;
    const [before, after] = [
      await countMysql(source, name),
      await countPostgres(target, name),
    ];
    console.log(`  ${name}: ${before} / ${after}`);
    if (before !== after) {
      differences.push(`${name}: ${before} rows in MySQL, ${after} here`);
    }

    for (const column of columns.filter((c) => c.type.startsWith('numeric'))) {
      const [{ total }] = await source.query<Row[]>(
        `SELECT COALESCE(SUM(${my(column.name)}), 0) AS total FROM ${my(name)}`,
      );
      const { rows } = await target.query<{ same: boolean; total: string }>(
        `SELECT COALESCE(SUM(${pg(column.name)}), 0) = $1::numeric AS same,
                COALESCE(SUM(${pg(column.name)}), 0) AS total FROM ${pg(name)}`,
        [total],
      );
      if (!rows[0].same) {
        differences.push(
          `${name}.${column.name}: total ${total} in MySQL, ${rows[0].total} here`,
        );
      }
    }

    const sample = await source.query<Row[]>(
      `SELECT ${columns.map((c) => my(c.name)).join(', ')} FROM ${my(name)}
       ORDER BY RAND() LIMIT ${SAMPLE_SIZE}`,
    );
    const checks = columns.map(
      (column, i) =>
        `${pg(column.name)} IS NOT DISTINCT FROM ${valueSql(name, column, `$${i + 1}::text`)} AS ${pg(column.name)}`,
    );
    const idIndex = columns.findIndex((column) => column.name === 'id') + 1;
    for (const row of sample) {
      const { rows } = await target.query<Record<string, boolean>>(
        `SELECT ${checks.join(', ')} FROM ${pg(name)} WHERE id = $${idIndex}::text`,
        columns.map((column) => row[column.name]),
      );
      const wrong = rows[0]
        ? columns.filter((column) => !rows[0][column.name]).map((c) => c.name)
        : ['missing'];
      if (wrong.length > 0) {
        differences.push(`${name} ${row.id}: ${wrong.join(', ')}`);
      }
      sampled++;
    }
  }

  for (const { id, role } of await readOldRoles(source)) {
    const { rows } = await target.query<{ roles: string }>(
      `SELECT array_to_string(roles, ',') AS roles FROM users WHERE id = $1`,
      [id],
    );
    const expected = ROLES_FROM_OLD[role].join(',');
    if (rows[0]?.roles !== expected) {
      differences.push(`users ${id}: ${role} became ${rows[0]?.roles}`);
    }
  }

  for (const { child, childColumn, parent, parentColumn } of keys) {
    const { rows } = await target.query<{ n: string }>(
      `SELECT COUNT(*) AS n FROM ${pg(child)} c
       WHERE c.${pg(childColumn)} IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM ${pg(parent)} p WHERE p.${pg(parentColumn)} = c.${pg(childColumn)})`,
    );
    if (rows[0].n !== '0') {
      differences.push(
        `${child}.${childColumn}: ${rows[0].n} without a parent`,
      );
    }
  }
  console.log(
    `  ${sampled} random records and ${keys.length} foreign keys checked`,
  );
  return differences;
}

async function main() {
  const mode = process.argv[2];
  const { MYSQL_URL, DATABASE_URL } = process.env;
  if (mode && !['--move', '--compare'].includes(mode)) {
    throw new Error(`Unknown option ${mode}: use --move or --compare`);
  }
  if (!MYSQL_URL?.startsWith('mysql://')) {
    throw new Error('Set MYSQL_URL to the old database, mysql://...');
  }
  if (!DATABASE_URL?.startsWith('postgres')) {
    throw new Error('Set DATABASE_URL to the new database, postgresql://...');
  }

  const source = await openMysql(MYSQL_URL);
  const target = new Client({ connectionString: DATABASE_URL });
  await target.connect();
  try {
    const keys = await readForeignKeys(target);
    const tables = await readTables(target, keys);
    if (tables.length === 0) {
      throw new Error('The target has no tables: run prisma migrate deploy');
    }

    if (mode === '--compare') {
      const differences = await compare(source, target, tables, keys);
      differences
        .slice(0, 50)
        .forEach((difference) => console.error(`✗ ${difference}`));
      console.log(`${differences.length} differences`);
      if (differences.length > 0) process.exitCode = 1;
      return;
    }

    const problems = await findProblems(source, target, tables);
    if (problems.length > 0) {
      problems.forEach((problem) => console.error(`✗ ${problem}`));
      throw new Error(`${problems.length} problems, nothing was written`);
    }
    if (mode === '--move') {
      await move(source, target, tables);
      console.log('Moved. Now run it again with --compare.');
      return;
    }
    for (const { name } of tables) {
      console.log(`  ${name}: ${await countMysql(source, name)}`);
    }
    console.log('No problems found. Add --move to copy the data.');
  } finally {
    await source.end();
    await target.end();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
