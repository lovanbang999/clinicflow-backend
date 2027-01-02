import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from 'src/common/decorators/public.decorator';
import { PublicSiteService } from './public-site.service';

@ApiTags('public site')
@Public()
@Controller('public')
export class PublicSiteController {
  constructor(private readonly site: PublicSiteService) {}

  @Get('clinic')
  @ApiOperation({ summary: 'Address, opening hours, licence, medical lead' })
  clinic() {
    return this.site.clinic();
  }

  @Get('practitioners')
  @ApiOperation({ summary: 'Who practises here, licence and working hours' })
  practitioners() {
    return this.site.practitioners();
  }

  @Get('booking-options')
  @ApiOperation({ summary: 'Doctors with their first free time, for visitors' })
  bookingOptions() {
    return this.site.bookingOptions();
  }
}
