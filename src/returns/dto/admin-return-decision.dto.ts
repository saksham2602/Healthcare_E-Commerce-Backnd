import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class AdminReturnDecisionDto {
  @ApiPropertyOptional({ description: 'Decision note for approval or rejection.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
