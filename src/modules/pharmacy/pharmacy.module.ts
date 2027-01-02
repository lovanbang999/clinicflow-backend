import { Module } from '@nestjs/common';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { StockController } from './stock.controller';
import { StockService } from './stock.service';

@Module({
  imports: [NotificationsModule],
  controllers: [StockController],
  providers: [StockService],
})
export class PharmacyModule {}
