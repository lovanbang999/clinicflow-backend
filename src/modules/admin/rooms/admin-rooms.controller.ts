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
  ApiResponse,
} from '@nestjs/swagger';
import { AdminRoomsService } from './admin-rooms.service';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { FilterRoomDto } from './dto/filter-room.dto';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('admin - rooms')
@ApiBearerAuth('JWT-auth')
@RequirePermission('catalog.edit')
@Controller('admin/rooms')
export class AdminRoomsController {
  constructor(private readonly roomsService: AdminRoomsService) {}

  @Get()
  @ResponseMessage(MessageCodes.ROOMS_RETRIEVED, 'Rooms retrieved successfully')
  @ApiOperation({ summary: 'List all rooms' })
  @ApiResponse({ status: 200, description: 'Rooms retrieved successfully' })
  findAll(@Query() filter: FilterRoomDto) {
    return this.roomsService.findAll(filter);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage(MessageCodes.ROOM_CREATED, 'Room created successfully')
  @ApiOperation({ summary: 'Create a new room' })
  @ApiResponse({ status: 201, description: 'Room created successfully' })
  @ApiResponse({ status: 409, description: 'Room name already exists' })
  create(@Body() dto: CreateRoomDto) {
    return this.roomsService.create(dto);
  }

  @Get(':id')
  @ResponseMessage(MessageCodes.ROOM_RETRIEVED, 'Room retrieved successfully')
  @ApiOperation({ summary: 'Get room by ID' })
  @ApiParam({ name: 'id', description: 'Room UUID' })
  @ApiResponse({ status: 200, description: 'Room retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Room not found' })
  findOne(@Param('id') id: string) {
    return this.roomsService.findOne(id);
  }

  @Patch(':id')
  @ResponseMessage(MessageCodes.ROOM_UPDATED, 'Room updated successfully')
  @ApiOperation({ summary: 'Update room' })
  @ApiParam({ name: 'id', description: 'Room UUID' })
  @ApiResponse({ status: 200, description: 'Room updated successfully' })
  @ApiResponse({ status: 404, description: 'Room not found' })
  update(@Param('id') id: string, @Body() dto: UpdateRoomDto) {
    return this.roomsService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.ROOM_DELETED, 'Room deactivated successfully')
  @ApiOperation({ summary: 'Deactivate a room' })
  @ApiParam({ name: 'id', description: 'Room UUID' })
  @ApiResponse({ status: 200, description: 'Room deactivated successfully' })
  @ApiResponse({ status: 400, description: 'Room has active schedule slots' })
  @ApiResponse({ status: 404, description: 'Room not found' })
  remove(@Param('id') id: string) {
    return this.roomsService.remove(id);
  }

  @Patch(':id/restore')
  @ResponseMessage(MessageCodes.ROOM_RESTORED, 'Room restored successfully')
  @ApiOperation({ summary: 'Restore a deactivated room' })
  @ApiParam({ name: 'id', description: 'Room UUID' })
  @ApiResponse({ status: 200, description: 'Room restored successfully' })
  restore(@Param('id') id: string) {
    return this.roomsService.restore(id);
  }
}
