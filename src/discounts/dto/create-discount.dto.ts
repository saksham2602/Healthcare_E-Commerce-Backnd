import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DiscountScope, DiscountType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateDiscountDto {
  @ApiProperty({ example: 'Diwali Mega Sale' })
  @IsString()
  @MaxLength(140)
  name!: string;

  @ApiPropertyOptional({ example: 'Festival campaign with stackable category offers' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ enum: DiscountType })
  @IsEnum(DiscountType)
  type!: DiscountType;

  @ApiProperty({ description: 'Percentage value or flat amount based on type' })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  value!: number;

  @ApiProperty({ example: '2026-10-25T00:00:00.000Z' })
  @Type(() => Date)
  @IsDate()
  startDate!: Date;

  @ApiProperty({ example: '2026-11-05T23:59:59.000Z' })
  @Type(() => Date)
  @IsDate()
  endDate!: Date;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({ enum: DiscountScope })
  @IsEnum(DiscountScope)
  scope!: DiscountScope;

  @ApiPropertyOptional({ description: 'Minimum order amount required for this discount' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minOrderValue?: number;

  @ApiPropertyOptional({ description: 'Maximum discount cap (recommended for percentage offers)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  maxDiscountAmount?: number;

  @ApiPropertyOptional({ description: 'Maximum times this discount can be used' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  usageLimit?: number;

  @ApiPropertyOptional({ default: 0, description: 'Higher priority wins during conflict resolution' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  priority?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  stackable?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'Required for PRODUCT scope' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  productIds?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Required for VARIANT scope' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  variantIds?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Required for CATEGORY scope' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categoryIds?: string[];
}
