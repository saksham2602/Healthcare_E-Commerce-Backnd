import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class InitiateRefundDto {
  @ApiPropertyOptional({ description: 'Payment ID for targeted refund. If omitted in order refund, latest paid payment is used.' })
  @IsOptional()
  @IsString()
  paymentId?: string;

  @ApiProperty({ description: 'Refund amount' })
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}
