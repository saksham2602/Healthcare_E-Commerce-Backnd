import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class AdminInitiateReturnRefundDto {
  @ApiPropertyOptional({
    description: 'Optional override amount in minor units (paise). Must not exceed computed refundable amount.',
  })
  @IsOptional()
  @Type(() => Number)
  @Min(1)
  overrideAmountMinor?: number;

  @ApiPropertyOptional({ description: 'Optional operational reason for refund initiation.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
