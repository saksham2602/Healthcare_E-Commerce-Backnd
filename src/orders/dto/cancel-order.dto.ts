import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelOrderDto {
  @ApiPropertyOptional({ description: 'Optional reason for customer cancellation.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
