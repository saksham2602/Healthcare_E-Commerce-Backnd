import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class AdminReturnPickupDto {
  @ApiProperty({ description: 'Assigned pickup/shipment tracking ID.' })
  @IsString()
  @MaxLength(120)
  trackingId!: string;

  @ApiPropertyOptional({ description: 'Optional note for logistics team.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({
    description: 'If true, transition from PICKUP_SCHEDULED to IN_TRANSIT in same action.',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  markInTransit?: boolean;
}
