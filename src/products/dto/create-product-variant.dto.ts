import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProductVariantForm } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { IsFutureDate } from '../../common/validators/is-future-date.validator';

const SKU_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,63}$/;

export class CreateProductVariantDto {
  @ApiProperty({ enum: ProductVariantForm })
  @IsEnum(ProductVariantForm)
  form!: ProductVariantForm;

  @ApiProperty({ example: 'N/A', description: 'Variant strength or specification label' })
  @IsString()
  @IsNotEmpty({ message: 'Strength is required' })
  @MaxLength(80, { message: 'Strength must be 80 characters or fewer' })
  strength!: string;

  @ApiProperty({ example: '1 device', description: 'Pack quantity/size label for this variant' })
  @IsString()
  @IsNotEmpty({ message: 'Pack size is required' })
  @MaxLength(80, { message: 'Pack size must be 80 characters or fewer' })
  packSize!: string;

  @ApiProperty({ minimum: 0, example: 199 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price!: number;

  @ApiProperty({ minimum: 0, example: 249 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  mrp!: number;

  @ApiProperty({ minimum: 0, example: 40 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  stock!: number;

  @ApiProperty({ example: 'PRK-ASHWA-TAB-500-10' })
  @IsString()
  @Matches(SKU_PATTERN, {
    message:
      'SKU must contain only uppercase letters, numbers, hyphen or underscore (3-64 chars)',
  })
  sku!: string;

  @ApiProperty({ example: '2027-12-31T00:00:00.000Z' })
  @Type(() => Date)
  @IsDate()
  @IsFutureDate({ message: 'Expiry date must be in the future' })
  expiryDate!: Date;

  @ApiPropertyOptional({ example: '2025-01-15T00:00:00.000Z' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  manufactureDate?: Date;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresPrescription?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
