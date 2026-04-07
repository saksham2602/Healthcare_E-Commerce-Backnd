import { Module } from '@nestjs/common';
import { AdminDiscountsController } from './admin-discounts.controller';
import { CartValidationController } from './cart-validation.controller';
import { CheckoutController } from './checkout.controller';
import { DiscountEngineService } from './discount-engine.service';
import { DiscountPricingService } from './discount-pricing.service';
import { DiscountsController } from './discounts.controller';
import { DiscountsService } from './discounts.service';
import { PricingController } from './pricing.controller';
import { CouponsModule } from '../coupons/coupons.module';

@Module({
  imports: [CouponsModule],
  controllers: [
    AdminDiscountsController,
    DiscountsController,
    PricingController,
    CartValidationController,
    CheckoutController,
  ],
  providers: [DiscountsService, DiscountEngineService, DiscountPricingService],
  exports: [DiscountEngineService],
})
export class DiscountsModule {}
