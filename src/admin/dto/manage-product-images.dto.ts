import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsIn, IsOptional, IsString } from 'class-validator';

export class ManageProductImagesDto {
  @ApiPropertyOptional({ description: 'Variant ID for variant-level image updates' })
  @IsOptional()
  @IsString()
  variantId?: string;

  @ApiProperty({ enum: ['add', 'remove', 'replace'] })
  @IsIn(['add', 'remove', 'replace'])
  mode!: 'add' | 'remove' | 'replace';

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  images!: string[];
}
