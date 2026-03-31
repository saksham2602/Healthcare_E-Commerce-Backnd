import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';

export class UpdateStockDto {
  @ApiPropertyOptional({ description: 'Variant ID for variant-level stock updates' })
  @IsOptional()
  @IsString()
  variantId?: string;

  @ApiProperty({ description: 'Final stock quantity to set' })
  @IsInt()
  @Min(0)
  stock!: number;
}
