import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CheckoutSummaryItemDto {
  @ApiProperty()
  @IsString()
  variantId!: string;

  @ApiProperty({ minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity = 1;
}

export class CheckoutSummaryDto {
  @ApiPropertyOptional({
    type: [CheckoutSummaryItemDto],
    description:
      'Optional explicit line items; when omitted, server uses current user cart items',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CheckoutSummaryItemDto)
  @ArrayUnique((item: CheckoutSummaryItemDto) => item.variantId)
  items?: CheckoutSummaryItemDto[];

  @ApiPropertyOptional({ description: 'Coupon code to apply after discount engine' })
  @IsOptional()
  @IsString()
  couponCode?: string;

  @ApiPropertyOptional({ minimum: 0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  shippingFee?: number;
}
