import { Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { DiscountPricingService } from './discount-pricing.service';

@ApiTags('cart')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'cart', version: '1' })
export class CartValidationController {
  constructor(private readonly discountPricingService: DiscountPricingService) {}

  @Post('validate')
  @ApiOperation({
    summary:
      'Validate cart stock, recompute active discounts, and return updated pricing',
  })
  validate(@CurrentUser('sub') userId: string) {
    return this.discountPricingService.validateCart(userId);
  }
}
