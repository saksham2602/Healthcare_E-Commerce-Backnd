import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUrl, MaxLength, Min } from 'class-validator';

export class CreateReturnEvidenceDto {
  @ApiProperty({ description: 'Secure uploaded file URL.' })
  @IsString()
  @IsUrl({ require_protocol: true })
  fileUrl!: string;

  @ApiProperty({ description: 'MIME type of uploaded evidence.' })
  @IsString()
  @MaxLength(120)
  fileType!: string;

  @ApiPropertyOptional({ description: 'File size in bytes.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  fileSize?: number;
}
