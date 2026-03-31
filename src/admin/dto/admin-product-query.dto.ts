import { ApiPropertyOptional } from '@nestjs/swagger';
import { ProductVariantForm } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class AdminProductQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit = 20;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  condition?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  symptom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  healthCategoryId?: string;

  @ApiPropertyOptional({ enum: ProductVariantForm })
  @IsOptional()
  @IsEnum(ProductVariantForm)
  form?: ProductVariantForm;

  @ApiPropertyOptional()
  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional()
  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional()
  @Transform(({ value }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : undefined))
  @IsOptional()
  @IsBoolean()
  doctorRecommended?: boolean;

  @ApiPropertyOptional()
  @Transform(({ value }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : undefined))
  @IsOptional()
  @IsBoolean()
  clinicallyTested?: boolean;

  @ApiPropertyOptional({ enum: ['createdAt', 'updatedAt', 'price', 'title', 'stock', 'priorityScore', 'popularityScore'], default: 'updatedAt' })
  @IsOptional()
  @IsIn(['createdAt', 'updatedAt', 'price', 'title', 'stock', 'priorityScore', 'popularityScore'])
  sortBy: 'createdAt' | 'updatedAt' | 'price' | 'title' | 'stock' | 'priorityScore' | 'popularityScore' = 'updatedAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder: 'asc' | 'desc' = 'desc';

  @ApiPropertyOptional({ description: 'Filter published products only when true/false is provided' })
  @IsOptional()
  @Transform(({ value }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : undefined))
  @IsBoolean()
  isPublished?: boolean;
}
