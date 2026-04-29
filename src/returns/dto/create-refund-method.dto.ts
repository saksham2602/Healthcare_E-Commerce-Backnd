import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SavedRefundMethodType } from '@prisma/client';
import { IsBoolean, IsEnum, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateRefundMethodDto {
  @ApiProperty({ enum: SavedRefundMethodType })
  @IsEnum(SavedRefundMethodType)
  type!: SavedRefundMethodType;

  @ApiPropertyOptional({ description: 'UPI ID for UPI refund method.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Matches(/^[\w.-]{2,}@[A-Za-z]{2,}$/)
  upiId?: string;

  @ApiPropertyOptional({ description: 'Bank account number for bank refund method.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[0-9]{8,30}$/)
  accountNumber?: string;

  @ApiPropertyOptional({ description: 'IFSC code for bank refund method.' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/)
  ifscCode?: string;

  @ApiPropertyOptional({ description: 'Set method as default.' })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
