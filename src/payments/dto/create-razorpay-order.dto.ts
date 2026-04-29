import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class CreateRazorpayOrderDto {
  @ApiProperty({ description: 'Order ID or order number to initialize Razorpay checkout' })
  @IsString()
  orderId!: string;
}
