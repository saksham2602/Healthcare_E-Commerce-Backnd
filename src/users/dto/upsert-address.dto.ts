import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const normalizeText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpsertAddressDto {
  @ApiPropertyOptional({ default: 'Home' })
  @IsOptional()
  @Transform(normalizeText)
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  label?: string;

  @ApiProperty({ description: 'Contact phone number for this address' })
  @Transform(normalizeText)
  @IsString()
  @Matches(/^(?:\+?91[\s-]?)?[6-9]\d{9}$/, {
    message: 'phone must be a valid Indian mobile number',
  })
  phone!: string;

  @ApiProperty()
  @Transform(normalizeText)
  @IsString()
  @MinLength(3)
  @MaxLength(180)
  line1!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @Transform(normalizeText)
  @IsString()
  @MaxLength(180)
  line2?: string;

  @ApiProperty()
  @Transform(normalizeText)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  city!: string;

  @ApiProperty()
  @Transform(normalizeText)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  state!: string;

  @ApiProperty()
  @Transform(normalizeText)
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 -]{2,19}$/, {
    message:
      'postalCode must be 3-20 characters and contain only letters, numbers, spaces, or hyphens',
  })
  postalCode!: string;

  @ApiProperty()
  @Transform(normalizeText)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  country!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
