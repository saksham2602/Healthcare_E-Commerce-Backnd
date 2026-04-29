import { ApiProperty } from '@nestjs/swagger';
import { OrderStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class AdminOrderStatusDto {
  @ApiProperty({
    enum: OrderStatus,
    description: 'Target status to move the order to.',
  })
  @Transform(({ value, obj }) => value ?? obj?.status)
  @IsEnum(OrderStatus)
  newStatus!: OrderStatus;

  @ApiProperty({
    enum: OrderStatus,
    required: false,
    deprecated: true,
    description: 'Deprecated alias for newStatus.',
  })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({
    required: false,
    description: 'Delivery agent name for shipping and delivery updates.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(120)
  deliveryAgentName?: string;

  @ApiProperty({
    required: false,
    description: 'Tracking ID shared with customers for shipment tracking.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80)
  trackingId?: string;
}
