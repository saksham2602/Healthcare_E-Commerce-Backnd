import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';

export class AddCartItemDto {
  @ApiPropertyOptional({ description: 'Preferred in variant architecture' })
  @IsOptional()
  @IsString()
  variantId?: string;

  @ApiPropertyOptional({ deprecated: true, description: 'Legacy fallback, auto-maps to first sellable variant' })
  @IsOptional()
  @IsString()
  productId?: string;

  @ApiProperty({ minimum: 1, default: 1 })
  @IsInt()
  @Min(1)
  quantity!: number;
}
