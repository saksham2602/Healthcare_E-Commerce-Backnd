import { Module } from '@nestjs/common';
import { CartModule } from '../cart/cart.module';
import { DiscountsModule } from '../discounts/discounts.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [CartModule, DiscountsModule],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
