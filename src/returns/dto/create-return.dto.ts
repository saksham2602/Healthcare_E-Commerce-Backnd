import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ResolutionType, ReturnItemCondition } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

class CreateReturnItemDto {
  @ApiProperty({ description: 'Order item ID to be returned.' })
  @IsString()
  orderItemId!: string;

  @ApiProperty({ description: 'Quantity requested for return.', minimum: 1 })
  @Type(() => Number)
  @Min(1)
  quantity!: number;

  @ApiProperty({ enum: ReturnItemCondition })
  @IsEnum(ReturnItemCondition)
  condition!: ReturnItemCondition;
}

export class CreateReturnDto {
  @ApiProperty({ description: 'Order ID for return request.' })
  @IsString()
  orderId!: string;

  @ApiProperty({ enum: ResolutionType })
  @IsEnum(ResolutionType)
  resolutionType!: ResolutionType;

  @ApiPropertyOptional({ description: 'Customer reason for return.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiProperty({ type: [CreateReturnItemDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateReturnItemDto)
  items!: CreateReturnItemDto[];

  @ApiPropertyOptional({ description: 'Saved refund method ID, required for COD refunds.' })
  @IsOptional()
  @IsString()
  refundMethodId?: string;
}

export { CreateReturnItemDto };
