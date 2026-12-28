import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { ServicesService } from './services.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { Public } from 'src/common/decorators/public.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('services')
@Controller('services')
@ApiBearerAuth('JWT-auth')
export class ServicesController {
  constructor(private readonly servicesService: ServicesService) {}

  @Post()
  @RequirePermission('catalog.edit')
  @ResponseMessage(MessageCodes.SERVICE_CREATED, 'Service created successfully')
  @ApiOperation({ summary: 'Create a new service' })
  @ApiResponse({
    status: 201,
    description: 'Service created successfully',
    schema: {
      example: {
        id: 'uuid',
        name: 'Khám tổng quát',
        description: 'Khám sức khỏe định kỳ',
        durationMinutes: 30,
        price: 200000,
        maxSlotsPerHour: 3,
        isActive: true,
        createdAt: '2024-12-26T10:00:00Z',
        updatedAt: '2024-12-26T10:00:00Z',
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input data',
  })
  @ApiResponse({
    status: 409,
    description: 'Service with this name already exists',
  })
  create(@Body() createServiceDto: CreateServiceDto) {
    return this.servicesService.create(createServiceDto);
  }

  @Get()
  @Public()
  @ResponseMessage(
    MessageCodes.SERVICE_LIST_RETRIEVED,
    'Services retrieved successfully',
  )
  @ApiOperation({ summary: 'Get all services (public)' })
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
  @ApiResponse({
    status: 200,
    description: 'List of services',
    schema: {
      example: [
        {
          id: 'uuid',
          name: 'Khám tổng quát',
          description: 'Khám sức khỏe định kỳ',
          durationMinutes: 30,
          price: 200000,
          maxSlotsPerHour: 3,
          isActive: true,
        },
      ],
    },
  })
  findAll(
    @Query('isActive') isActive?: string,
    @Query('search') search?: string,
    @Query('categoryType') categoryType?: string,
    @Query('performedBy') performedBy?: string,
  ) {
    const filters: {
      isActive?: boolean;
      search?: string;
      categoryType?: 'EXAMINATION' | 'LAB';
      performedBy?: 'TECHNICIAN' | 'DOCTOR';
    } = {};

    if (isActive !== undefined) {
      filters.isActive = isActive === 'true';
    }

    if (search) {
      filters.search = search;
    }

    if (categoryType) {
      filters.categoryType = categoryType as 'EXAMINATION' | 'LAB';
    }

    if (performedBy === 'TECHNICIAN' || performedBy === 'DOCTOR') {
      filters.performedBy = performedBy;
    }

    return this.servicesService.findAll(filters);
  }

  @Get(':id')
  @Public()
  @ResponseMessage(
    MessageCodes.SERVICE_RETRIEVED,
    'Service retrieved successfully',
  )
  @ApiOperation({ summary: 'Get service by ID (public)' })
  @ApiResponse({
    status: 200,
    description: 'Service details',
  })
  @ApiResponse({
    status: 404,
    description: 'Service not found',
  })
  findOne(@Param('id') id: string) {
    return this.servicesService.findOne(id);
  }

  @Get(':id/statistics')
  @RequirePermission('report.frontdesk', 'report.revenue')
  @ResponseMessage(
    MessageCodes.SERVICE_STATISTICS_RETRIEVED,
    'Service statistics retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get service statistics',
  })
  @ApiResponse({
    status: 200,
    description: 'Service statistics',
    schema: {
      example: {
        service: {
          id: 'uuid',
          name: 'Khám tổng quát',
        },
        statistics: {
          totalBookings: 150,
          completedBookings: 120,
          cancelledBookings: 20,
          completionRate: 80,
        },
      },
    },
  })
  getStatistics(@Param('id') id: string) {
    return this.servicesService.getStatistics(id);
  }

  @Patch(':id')
  @RequirePermission('catalog.edit')
  @ResponseMessage(MessageCodes.SERVICE_UPDATED, 'Service updated successfully')
  @ApiOperation({ summary: 'Update service' })
  @ApiResponse({
    status: 200,
    description: 'Service updated successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'Service not found',
  })
  @ApiResponse({
    status: 409,
    description: 'Service with this name already exists',
  })
  update(@Param('id') id: string, @Body() updateServiceDto: UpdateServiceDto) {
    return this.servicesService.update(id, updateServiceDto);
  }

  @Delete(':id')
  @RequirePermission('catalog.edit')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.SERVICE_DELETED, 'Service deleted successfully')
  @ApiOperation({ summary: 'Delete service (soft delete)' })
  @ApiResponse({
    status: 200,
    description: 'Service deleted successfully',
  })
  @ApiResponse({
    status: 400,
    description: 'Cannot delete service with active bookings',
  })
  @ApiResponse({
    status: 404,
    description: 'Service not found',
  })
  remove(@Param('id') id: string) {
    return this.servicesService.remove(id);
  }

  @Patch(':id/restore')
  @RequirePermission('catalog.edit')
  @ResponseMessage(
    MessageCodes.SERVICE_RESTORED,
    'Service restored successfully',
  )
  @ApiOperation({ summary: 'Restore deleted service' })
  @ApiResponse({
    status: 200,
    description: 'Service restored successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'Service not found',
  })
  restore(@Param('id') id: string) {
    return this.servicesService.restore(id);
  }
}
