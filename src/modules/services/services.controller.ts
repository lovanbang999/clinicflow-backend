import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { ServicesService } from './services.service';
import { Public } from 'src/common/decorators/public.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';

@ApiTags('services')
@Controller('services')
@ApiBearerAuth('JWT-auth')
export class ServicesController {
  constructor(private readonly servicesService: ServicesService) {}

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
}
