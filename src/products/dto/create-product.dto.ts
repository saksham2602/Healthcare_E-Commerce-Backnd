import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { CreateProductVariantDto } from './create-product-variant.dto';

export class CreateProductDto {
  @ApiProperty()
  @IsString()
  title!: string;

  @ApiProperty()
  @IsString()
  description!: string;

  @ApiPropertyOptional({ description: 'Shared composition details across variants' })
  @IsOptional()
  @IsString()
  composition?: string;

  @ApiPropertyOptional({ description: 'Brand name for the product family' })
  @IsOptional()
  @IsString()
  brand?: string;

  @ApiPropertyOptional({ description: 'Generic medical metadata common across variants' })
  @IsOptional()
  @IsObject()
  medicalInfo?: Record<string, unknown>;

  @ApiPropertyOptional({
    description:
      'Dynamic section-based content used by the storefront to render product details',
    type: 'object',
    additionalProperties: true,
    example: {
      version: 1,
      sections: [
        {
          type: 'ingredients',
          title: 'Ingredients',
          items: [
            {
              name: 'Ashwagandha Extract',
              description: 'Standardized herb extract for daily wellness support',
              image: 'https://cdn.example.com/ingredients/ashwagandha.jpg',
            },
          ],
        },
        {
          type: 'how_to_use',
          title: 'How To Use',
          media: {
            src: 'https://cdn.example.com/products/how-to-use.jpg',
            alt: 'Product usage visual',
          },
          steps: [
            {
              title: 'Step 1',
              description: 'Mix one serving with water.',
            },
          ],
        },
        {
          type: 'benefits',
          title: 'Benefits',
          items: [
            {
              title: 'Blood Sugar Management',
              description: 'Supports healthy blood sugar levels with regular usage.',
              image: 'https://cdn.example.com/products/benefit-1.jpg',
            },
          ],
        },
      ],
    },
  })
  @IsOptional()
  @IsObject()
  productContent?: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: [String], description: 'Health conditions supported by this product' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  conditions?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Symptoms addressed by this product' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  symptoms?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Consumer-facing health benefits' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  benefits?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  categoryId?: string;

  @ApiPropertyOptional({ description: 'Health category relation id' })
  @IsOptional()
  @IsString()
  healthCategoryId?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDoctorRecommended?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isClinicallyTested?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  priorityScore?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  popularityScore?: number;

  @ApiProperty()
  @IsString()
  category!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;

  @ApiPropertyOptional({ type: [CreateProductVariantDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateProductVariantDto)
  variants?: CreateProductVariantDto[];

  @ApiPropertyOptional({ deprecated: true, description: 'Legacy field kept for backward compatibility' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price?: number;

  @ApiPropertyOptional({ required: false, default: 0, deprecated: true, description: 'Legacy field kept for backward compatibility' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  discount?: number;

  @ApiPropertyOptional({ type: [String], deprecated: true, description: 'Legacy product-level images' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];

  @ApiPropertyOptional({ deprecated: true, description: 'Legacy field kept for backward compatibility' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  stock?: number;
}
