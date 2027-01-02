# Move the data from MySQL

Only needed to keep the data of the old MySQL version. For sample data,
`npx prisma db seed` is enough.

The tool reads MySQL without changing it and fills an **empty** PostgreSQL
database in one transaction. If anything goes wrong, PostgreSQL stays empty.

1. Back up MySQL with `mysqldump`, and stop the old backend so nothing new is written.
2. Start PostgreSQL and create the tables. Do not run the seed:

   ```bash
   docker compose up -d --wait postgres
   npx prisma migrate deploy
   ```

3. Point the tool at both databases, for example in `.env`:

   ```bash
   MYSQL_URL="mysql://user:password@localhost:3306/smartclinic"
   DATABASE_URL="postgresql://sclinic:password@localhost:5432/sclinic?schema=public"
   ```

   For databases on the server, open an SSH tunnel to them first.

4. Preview. It lists rows that PostgreSQL would refuse, such as two emails that
   differ only by a space, or two patients with the same queue number. Fix each
   one by hand in MySQL and run it again until it finds none.

   ```bash
   yarn db:move-from-mysql
   ```

5. Move, then compare. Compare checks the number of rows, the total of every
   money column, all foreign keys, and 50 random records of each table field by
   field.

   ```bash
   yarn db:move-from-mysql --move
   ```

   ```bash
   yarn db:move-from-mysql --compare
   ```

6. Start the backend. Keep the MySQL volume until you have used the new version
   for a while.

Two things change on purpose:

- Emails are saved in lower case without spaces around them.
- An account had one role; now staff can have several. An old admin becomes the
  owner, a receptionist also gets the cashier role, and the others keep theirs.
  Staff sign in at `/staff/login` with a username, which is the part of their email
  before the `@`, and their old password. The owner then enters the practising
  certificates and chooses the clinical lead on the staff page: nobody gets that
  role by itself.

## Old lab result files

They are in a Docker volume named after the old project folder. The deploy step
copies them once into `sclinic_lab_files` and checks them. By hand:

```bash
scripts/copy-lab-files.sh OLD_FOLDER_lab_files
```
