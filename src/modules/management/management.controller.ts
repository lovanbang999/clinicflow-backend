import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { currentLocale } from 'src/common/i18n/locale';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { PeriodDto } from './management.dto';
import { OverviewService } from './overview.service';
import { ReportsService } from './reports.service';

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Management')
@ApiBearerAuth('access-token')
@RequirePermission('report.revenue')
@Controller('management')
export class ManagementController {
  constructor(
    private readonly overview: OverviewService,
    private readonly reports: ReportsService,
  ) {}

  @Get('overview')
  @ApiOperation({ summary: 'Today in numbers, without a patient in sight' })
  today() {
    return this.overview.today();
  }

  @Get('reports')
  @ApiOperation({ summary: 'Receipts minus refunds, in every breakdown' })
  revenue(@Query() period: PeriodDto) {
    return this.reports.revenue(period);
  }

  @Get('reports/file')
  @ApiOperation({ summary: 'The same as an Excel file. The export is logged' })
  async file(
    @Query() period: PeriodDto,
    @CurrentUser() user: Express.User,
    @Res() res: Response,
  ) {
    const file = await this.reports.file(period, currentLocale(), user);
    res
      .set({
        'Content-Type': XLSX,
        'Content-Disposition': `attachment; filename="seedwell-${period.from}-${period.to}.xlsx"`,
      })
      .send(file);
  }
}
