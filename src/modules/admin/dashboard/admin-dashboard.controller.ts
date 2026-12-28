import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
} from '@nestjs/swagger';
import { AdminDashboardService } from './admin-dashboard.service';
import { DashboardOverviewResponseDto } from './dto/dashboard-overview.response.dto';
import { MonthlyStatsResponseDto } from './dto/monthly-stats.response.dto';
import { GetMonthlyStatsQueryDto } from './dto/get-monthly-stats.query.dto';
import { DateRangeQueryDto } from '../analytics/dto/date-range.query.dto';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('admin - dashboard')
@ApiBearerAuth('JWT-auth')
@RequirePermission('report.revenue')
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboardService: AdminDashboardService) {}

  /**
   * GET /admin/dashboard/overview
   * KPI overview.
   */
  @Get('overview')
  @ResponseMessage(
    MessageCodes.DASHBOARD_OVERVIEW_RETRIEVED,
    'Overview retrieved successfully',
  )
  @ApiOperation({
    summary: 'KPI overview',
    description:
      'Returns the 4 key metrics: totalUsers (patients), totalDoctors, ' +
      'totalBookings, totalRevenue. Also includes month-on-month trend values ' +
      'used by the KPI badges.',
  })
  @ApiResponse({
    status: 200,
    description: 'Overview retrieved successfully',
    type: DashboardOverviewResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getDashboardOverview(@Query() query: DateRangeQueryDto) {
    return this.dashboardService.getDashboardOverview(query);
  }

  /**
   * GET /admin/dashboard/monthly-stats
   * Monthly statistics.
   */
  @Get('monthly-stats')
  @ResponseMessage(
    MessageCodes.DASHBOARD_MONTHLY_STATS_RETRIEVED,
    'Monthly stats retrieved successfully',
  )
  @ApiOperation({
    summary: 'Monthly statistics',
    description:
      'Returns stats for a given month: bookingCount, newPatients, ' +
      'successRate, revenue. Defaults to current month if no query param provided.',
  })
  @ApiResponse({
    status: 200,
    description: 'Monthly stats retrieved successfully',
    type: MonthlyStatsResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid month format' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getMonthlyStats(@Query() query: GetMonthlyStatsQueryDto) {
    return this.dashboardService.getMonthlyStats(query.month);
  }
}
