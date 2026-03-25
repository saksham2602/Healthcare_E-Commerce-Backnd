import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';

export class CreatePaymentDto {
  @ApiProperty()
  @IsString()
  orderId!: string;

  @ApiPropertyOptional({ default: 'mock' })
  @IsOptional()
  @IsString()
  provider?: string;

  @ApiPropertyOptional({ enum: ['success', 'fail'], default: 'success' })
  @IsOptional()
  @IsIn(['success', 'fail'])
  simulate?: 'success' | 'fail';
}
