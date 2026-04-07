import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { DiscountPricingService } from './discount-pricing.service';
import { CheckoutSummaryDto } from './dto/checkout-summary.dto';

@ApiTags('checkout')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'checkout', version: '1' })
export class CheckoutController {
  constructor(private readonly discountPricingService: DiscountPricingService) {}

  @Post('summary')
  @ApiOperation({
    summary:
      'Build checkout summary with discounts first, then coupon, and final payable amount',
  })
  summary(@CurrentUser('sub') userId: string, @Body() dto: CheckoutSummaryDto) {
    return this.discountPricingService.buildCheckoutSummary(userId, dto);
  }
}
