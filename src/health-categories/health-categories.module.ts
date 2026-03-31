import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { HealthCategoriesController } from './health-categories.controller';
import { HealthCategoriesService } from './health-categories.service';

@Module({
  imports: [ProductsModule],
  controllers: [HealthCategoriesController],
  providers: [HealthCategoriesService],
})
export class HealthCategoriesModule {}
