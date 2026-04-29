import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class AdminMarkReceivedDto {
  @ApiPropertyOptional({ description: 'Warehouse note when return item is received.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
