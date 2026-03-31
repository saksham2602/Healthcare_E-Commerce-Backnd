import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { CreateProductVariantDto } from './create-product-variant.dto';

export class UpsertProductVariantDto extends CreateProductVariantDto {
  @ApiPropertyOptional({ description: 'Existing variant ID when updating in bulk' })
  @IsOptional()
  @IsString()
  id?: string;
}
