import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DiscountsService } from './discounts.service';

@ApiTags('discounts')
@Controller({ path: 'discounts', version: '1' })
export class DiscountsController {
  constructor(private readonly discountsService: DiscountsService) {}

  @Get('active')
  @ApiOperation({
    summary: 'Get active campaigns for storefront banners and campaign sections',
  })
  getActiveCampaigns() {
    return this.discountsService.getActiveCampaigns();
  }
}
