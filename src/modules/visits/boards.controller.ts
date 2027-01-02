import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Day, Ids } from 'src/common/dto/fields';
import { Transform } from 'class-transformer';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { BoardsService } from './boards.service';

class BoardQueryDto {
  @Day({ optional: true })
  date?: string;
}

class MedicinesQueryDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').filter(Boolean) : value,
  )
  @Ids()
  medicineIds: string[];
}

@ApiTags('Waiting lists')
@ApiBearerAuth('access-token')
@Controller('boards')
export class BoardsController {
  constructor(private readonly boards: BoardsService) {}

  @Get('day')
  @RequirePermission('visit.checkin', 'vitals.write', 'payment.collect')
  @ApiOperation({ summary: 'Everybody who came on a day' })
  day(@Query() { date }: BoardQueryDto, @CurrentUser() user: Express.User) {
    return this.boards.day(date, user);
  }

  @Get('doctor')
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'What waits for the doctor who asks' })
  doctor(@CurrentUser() user: Express.User) {
    return this.boards.doctor(user.id);
  }

  @Get('lab')
  @RequirePermission('result.write')
  @ApiOperation({ summary: 'Tests and pictures to do, approve or wait for' })
  lab(@CurrentUser() user: Express.User) {
    return this.boards.orders(user, false);
  }

  @Get('procedures')
  @RequirePermission('procedure.do')
  @ApiOperation({ summary: 'Injections, dressings and patients under watch' })
  procedures(@CurrentUser() user: Express.User) {
    return this.boards.orders(user, true);
  }

  @Get('cashier')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Who has to pay, and who gets money back' })
  cashier() {
    return this.boards.cashier();
  }

  @Get('pharmacy')
  @RequirePermission('prescription.dispense')
  @ApiOperation({ summary: 'Prescriptions to hand out' })
  pharmacy() {
    return this.boards.pharmacy();
  }

  @Get('batches')
  @RequirePermission('prescription.dispense', 'prescription.write')
  @ApiOperation({ summary: 'Batches that may be handed out' })
  batches(@Query() { medicineIds }: MedicinesQueryDto) {
    return this.boards.usable(medicineIds);
  }
}
