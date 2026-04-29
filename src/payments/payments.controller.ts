import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CreateRazorpayOrderDto } from './dto/create-razorpay-order.dto';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VerifyRazorpayPaymentDto } from './dto/verify-razorpay-payment.dto';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'payments', version: '1' })
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  create(@CurrentUser('sub') userId: string, @Body() dto: CreatePaymentDto) {
    return this.paymentsService.create(userId, dto);
  }

  @Post('razorpay/order')
  createRazorpayOrder(@CurrentUser('sub') userId: string, @Body() dto: CreateRazorpayOrderDto) {
    return this.paymentsService.createRazorpayOrder(userId, dto);
  }

  @Post('razorpay/verify')
  verifyRazorpayPayment(
    @CurrentUser('sub') userId: string,
    @Body() dto: VerifyRazorpayPaymentDto,
  ) {
    return this.paymentsService.verifyRazorpayPayment(userId, dto);
  }

  @Get('me')
  findMine(@CurrentUser('sub') userId: string) {
    return this.paymentsService.findMyPayments(userId);
  }
}
