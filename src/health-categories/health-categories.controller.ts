import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ProductQueryDto } from '../products/dto/product-query.dto';
import { HealthCategoriesService } from './health-categories.service';

@ApiTags('health-categories')
@Controller({ path: 'health-categories', version: '1' })
export class HealthCategoriesController {
  constructor(private readonly healthCategoriesService: HealthCategoriesService) {}

  @Get()
  findAll() {
    return this.healthCategoriesService.findAll();
  }

  @Get(':slug/products')
  findProductsBySlug(@Param('slug') slug: string, @Query() query: ProductQueryDto) {
    return this.healthCategoriesService.findProductsBySlug(slug, query);
  }
}
