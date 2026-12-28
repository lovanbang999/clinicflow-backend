import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';

import { AdminServicesService } from './admin-services.service';
import { AdminCreateServiceDto } from './dto/admin-create-service.dto';
import { AdminUpdateServiceDto } from './dto/admin-update-service.dto';
import { FilterServiceDto } from './dto/filter-service.dto';
import { ServiceStatsResponseDto } from './dto/service-stats.response.dto';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('admin - services')
@ApiBearerAuth('JWT-auth')
@RequirePermission('catalog.edit')
@Controller('admin')
export class AdminServicesController {
  constructor(private readonly servicesService: AdminServicesService) {}

  /**
   * GET /admin/services/statistics
   * Stat cards for the Service Management page.
   */
  @Get('services/statistics')
  @ResponseMessage(
    MessageCodes.SERVICE_STATISTICS_RETRIEVED,
    'Service statistics retrieved successfully',
  )
  @ApiOperation({
    summary: 'Service statistics',
    description:
      'Returns totalServices, activeServices, inactiveServices, newThisMonth ' +
      'and mostBooked service. Used to populate the stat cards on the Service Management page.',
  })
  @ApiResponse({
    status: 200,
    description: 'Statistics retrieved successfully',
    type: ServiceStatsResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getServiceStatistics() {
    return this.servicesService.getServiceStatistics();
  }

  /**
   * GET /admin/services
   * List all services with optional search / isActive filter.
   */
  @Get('services')
  @ResponseMessage(
    MessageCodes.SERVICE_LIST_RETRIEVED,
    'Services retrieved successfully',
  )
  @ApiOperation({
    summary: 'List all services',
    description:
      'Returns all services. Supports filtering by isActive and free-text search.',
  })
  @ApiQuery({
    name: 'isActive',
    required: false,
    type: Boolean,
    description: 'Filter by active status',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description: 'Search by name or description',
  })
  @ApiResponse({ status: 200, description: 'Services retrieved successfully' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getServices(@Query() filterDto: FilterServiceDto) {
    return this.servicesService.findAllServices(filterDto);
  }

  /**
   * GET /admin/services/:id
   * Detail of a single service including booking statistics.
   */
  @Get('services/:id')
  @ResponseMessage(
    MessageCodes.SERVICE_RETRIEVED,
    'Service retrieved successfully',
  )
  @ApiOperation({ summary: 'Get service by ID' })
  @ApiParam({ name: 'id', description: 'Service UUID' })
  @ApiResponse({ status: 200, description: 'Service retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Service not found' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getServiceById(@Param('id') id: string) {
    return this.servicesService.findOneService(id);
  }

  /**
   * POST /admin/services
   * Create a new service.
   */
  @Post('services')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage(MessageCodes.SERVICE_CREATED, 'Service created successfully')
  @ApiOperation({ summary: 'Create a new service' })
  @ApiResponse({ status: 201, description: 'Service created successfully' })
  @ApiResponse({ status: 409, description: 'Service name already exists' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  createService(@Body() dto: AdminCreateServiceDto) {
    return this.servicesService.createService(dto);
  }

  /**
   * PATCH /admin/services/:id
   * Update service fields.
   */
  @Patch('services/:id')
  @ResponseMessage(MessageCodes.SERVICE_UPDATED, 'Service updated successfully')
  @ApiOperation({ summary: 'Update service' })
  @ApiParam({ name: 'id', description: 'Service UUID' })
  @ApiResponse({ status: 200, description: 'Service updated successfully' })
  @ApiResponse({ status: 404, description: 'Service not found' })
  @ApiResponse({ status: 409, description: 'Service name already exists' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  updateService(@Param('id') id: string, @Body() dto: AdminUpdateServiceDto) {
    return this.servicesService.updateService(id, dto);
  }

  /**
   * DELETE /admin/services/:id
   * Soft-delete a service (sets isActive = false).
   */
  @Delete('services/:id')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.SERVICE_DELETED, 'Service deleted successfully')
  @ApiOperation({
    summary: 'Soft-delete a service',
    description: 'Sets isActive=false. Blocked if service has active bookings.',
  })
  @ApiParam({ name: 'id', description: 'Service UUID' })
  @ApiResponse({ status: 200, description: 'Service deleted successfully' })
  @ApiResponse({
    status: 400,
    description: 'Cannot delete — service has active bookings',
  })
  @ApiResponse({ status: 404, description: 'Service not found' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  deleteService(@Param('id') id: string) {
    return this.servicesService.removeService(id);
  }

  /**
   * PATCH /admin/services/:id/restore
   * Restore a soft-deleted service.
   */
  @Patch('services/:id/restore')
  @ResponseMessage(
    MessageCodes.SERVICE_RESTORED,
    'Service restored successfully',
  )
  @ApiOperation({ summary: 'Restore a deleted service' })
  @ApiParam({ name: 'id', description: 'Service UUID' })
  @ApiResponse({ status: 200, description: 'Service restored successfully' })
  @ApiResponse({ status: 400, description: 'Service is already active' })
  @ApiResponse({ status: 404, description: 'Service not found' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  restoreService(@Param('id') id: string) {
    return this.servicesService.restoreService(id);
  }
}
