import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class AdminOrderNotesDto {
  @ApiPropertyOptional({ description: 'Internal admin notes for the order.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
