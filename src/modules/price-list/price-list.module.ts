import { Module } from '@nestjs/common';
import { CatalogueCache } from './catalogue-cache';
import { PriceListController } from './price-list.controller';
import { PriceListService } from './price-list.service';
import { PricesService } from './prices.service';

@Module({
  controllers: [PriceListController],
  providers: [PriceListService, PricesService, CatalogueCache],
  exports: [CatalogueCache],
})
export class PriceListModule {}
