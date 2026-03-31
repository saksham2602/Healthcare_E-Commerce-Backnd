import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsOptional, ValidateNested } from 'class-validator';
import { CreateProductDto } from './create-product.dto';
import { UpsertProductVariantDto } from './upsert-product-variant.dto';

export class UpdateProductDto extends PartialType(CreateProductDto) {
	@ApiPropertyOptional({ type: [UpsertProductVariantDto] })
	@IsOptional()
	@IsArray()
	@ValidateNested({ each: true })
	@Type(() => UpsertProductVariantDto)
	variants?: UpsertProductVariantDto[];

	@ApiPropertyOptional({
		default: false,
		description: 'When true, variants not present in payload are deleted',
	})
	@IsOptional()
	@IsBoolean()
	replaceAllVariants?: boolean;
}
