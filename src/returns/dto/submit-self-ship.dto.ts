import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

export class SubmitSelfShipDto {
  @ApiProperty({ description: 'Self-shipment tracking ID provided by customer.' })
  @IsString()
  @MaxLength(120)
  trackingId!: string;
}
