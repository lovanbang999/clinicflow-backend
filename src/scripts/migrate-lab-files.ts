import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { PrismaModule } from 'src/core/database/prisma/prisma.module';
import { StorageModule } from 'src/core/storage/storage.module';
import { LabFileMigration } from './lab-file-migration';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    PrismaModule,
    StorageModule,
  ],
  providers: [LabFileMigration],
})
class MigrationModule {}

const USAGE = `Chuyển tệp kết quả cũ từ Cloudinary về máy chủ phòng khám.

  (không tham số)   Chỉ xem trước, không thay đổi gì
  --copy            Tải tệp về và đổi đường dẫn trong cơ sở dữ liệu
  --delete-remote   Xóa vĩnh viễn trên Cloudinary các tệp đã chép xong
`;

async function main(args: string[]): Promise<void> {
  const [command, ...extra] = args;
  if (
    extra.length > 0 ||
    (command && !['--copy', '--delete-remote'].includes(command))
  ) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }

  const app = await NestFactory.createApplicationContext(MigrationModule, {
    logger: ['error', 'warn'],
  });
  try {
    const migration = app.get(LabFileMigration);
    if (command === '--delete-remote') {
      const report = await migration.deleteRemote();
      console.log(`Đã xóa trên Cloudinary: ${report.done}/${report.files} tệp`);
      printFailures(report.failures);
    } else if (command === '--copy') {
      const report = await migration.copy();
      console.log(
        `Đã chép: ${report.done}/${report.files} tệp, của ${report.results} kết quả`,
      );
      printFailures(report.failures);
    } else {
      const report = await migration.preview();
      console.log(
        `Còn ${report.files} tệp trên Cloudinary, của ${report.results} kết quả. Chưa thay đổi gì.`,
      );
      printFailures(report.failures);
      console.log(`\n${USAGE}`);
    }
  } finally {
    await app.close();
  }
}

function printFailures(failures: { url: string; reason: string }[]): void {
  if (failures.length === 0) return;
  process.exitCode = 1;
  console.log(`Không xử lý được ${failures.length} mục:`);
  for (const { url, reason } of failures) console.log(`  ${url}: ${reason}`);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
