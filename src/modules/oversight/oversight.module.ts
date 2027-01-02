import { Module } from '@nestjs/common';
import { ComplianceService } from './compliance.service';
import { ComplianceController, ReviewController } from './oversight.controller';
import { ReviewService } from './review.service';

@Module({
  controllers: [ReviewController, ComplianceController],
  providers: [ReviewService, ComplianceService],
  exports: [ComplianceService],
})
export class OversightModule {}
