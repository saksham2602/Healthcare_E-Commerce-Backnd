import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class VerifyRazorpayPaymentDto {
  @ApiProperty({ description: 'Order ID or order number' })
  @IsString()
  orderId!: string;

  @ApiProperty({ description: 'Razorpay order id returned from create order API' })
  @IsString()
  razorpayOrderId!: string;

  @ApiProperty({ description: 'Razorpay payment id returned by checkout' })
  @IsString()
  razorpayPaymentId!: string;

  @ApiProperty({ description: 'Razorpay signature returned by checkout' })
  @IsString()
  razorpaySignature!: string;
}
