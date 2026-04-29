import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class RequestReturnDto {
  @ApiPropertyOptional({ description: 'Existing refund method ID to use for this return.' })
  @IsOptional()
  @IsString()
  refundMethodId?: string;

  @ApiPropertyOptional({ description: 'Optional reason for return/refund request.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({
    enum: ['UPI', 'BANK'],
    description: 'Preferred refund destination type when refund is required.',
  })
  @IsOptional()
  @IsIn(['UPI', 'BANK'])
  refundMethod?: 'UPI' | 'BANK';

  @ApiPropertyOptional({ description: 'Refund account holder name.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  refundAccountHolderName?: string;

  @ApiPropertyOptional({ description: 'Refund UPI ID when refundMethod is UPI.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  refundUpiId?: string;

  @ApiPropertyOptional({ description: 'Refund bank account number when refundMethod is BANK.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  refundBankAccountNumber?: string;

  @ApiPropertyOptional({ description: 'Refund bank IFSC when refundMethod is BANK.' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  refundBankIfsc?: string;

  @ApiPropertyOptional({ description: 'Refund bank name when refundMethod is BANK.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  refundBankName?: string;

  @ApiPropertyOptional({ description: 'Save the selected refund method for future return requests.' })
  @IsOptional()
  @IsBoolean()
  savePaymentDetails?: boolean;
}
