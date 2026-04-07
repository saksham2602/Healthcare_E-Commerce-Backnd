import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DiscountPricingService } from './discount-pricing.service';
import { CalculatePricingDto } from './dto/calculate-pricing.dto';

@ApiTags('pricing')
@Controller({ path: 'pricing', version: '1' })
export class PricingController {
  constructor(private readonly discountPricingService: DiscountPricingService) {}

  @Post('calculate')
  @ApiOperation({ summary: 'Calculate final variant price with discount breakdown' })
  calculate(@Body() dto: CalculatePricingDto) {
    return this.discountPricingService.calculateVariantPrice(dto);
  }
}
