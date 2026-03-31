import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class FlagReviewDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(240)
  reason!: string;
}
