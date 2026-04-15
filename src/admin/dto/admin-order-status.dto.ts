import { ApiProperty } from '@nestjs/swagger';
import { OrderStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString } from 'class-validator';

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
}
