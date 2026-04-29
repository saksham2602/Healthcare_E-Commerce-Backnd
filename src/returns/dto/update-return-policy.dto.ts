import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateReturnPolicyDto {
  @ApiPropertyOptional({ description: 'Enable or disable returns globally.' })
  @IsOptional()
  @IsBoolean()
  returnsEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Number of days after delivery within which returns can be requested.', minimum: 1, maximum: 365 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  returnWindowDays?: number;

  @ApiPropertyOptional({ description: 'Allow users to save payment details during return requests for future returns.' })
  @IsOptional()
  @IsBoolean()
  savePaymentDetails?: boolean;
}
