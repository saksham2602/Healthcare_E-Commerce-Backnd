import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderPaymentStatus, OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { CreatePaymentDto } from './dto/create-payment.dto';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async create(userId: string, dto: CreatePaymentDto) {
    const orderRef = dto.orderId.trim();
    const order = await this.prisma.order.findFirst({
      where: {
        userId,
        OR: [{ id: orderRef }, { orderNumber: orderRef }],
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.REFUNDED) {
      throw new BadRequestException('Payment cannot be initiated for this order state');
    }

    if (dto.simulate && this.isProduction()) {
      throw new BadRequestException('Payment simulation is disabled in production');
    }

    if (order.paymentStatus === OrderPaymentStatus.PAID && dto.simulate !== 'fail') {
      throw new BadRequestException('Order is already marked as paid');
    }

    const existingSuccessfulPayment = await this.prisma.payment.findFirst({
      where: {
        orderId: order.id,
        status: { in: [PaymentStatus.PAID, PaymentStatus.AUTHORIZED, PaymentStatus.REFUNDED] },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (existingSuccessfulPayment && dto.simulate !== 'fail') {
      throw new BadRequestException('Payment already exists for this order');
    }

    const status = dto.simulate === 'fail' ? PaymentStatus.FAILED : PaymentStatus.PAID;
    const amountToCharge =
      Number(order.finalAmount) > 0 ? order.finalAmount : order.total;

    const payment = await this.prisma.payment.create({
      data: {
        userId,
        orderId: order.id,
        provider: dto.provider ?? 'mock',
        providerRef: `pay_${Date.now()}`,
        amount: new Prisma.Decimal(amountToCharge),
        status,
        failureReason: status === PaymentStatus.FAILED ? 'Simulated payment failure' : null,
        metadata: {
          simulated: true,
          mode: dto.simulate ?? 'success',
        },
      },
    });

    const timeline = Array.isArray(order.timeline) ? (order.timeline as any[]) : [];
    timeline.push({
      status: order.status,
      at: new Date().toISOString(),
      note: status === PaymentStatus.PAID ? 'Payment successful' : 'Payment failed',
      actor: 'system',
    });

    await this.prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus:
          status === PaymentStatus.PAID
            ? OrderPaymentStatus.PAID
            : status === PaymentStatus.FAILED
              ? OrderPaymentStatus.FAILED
              : order.paymentStatus,
        timeline,
      },
    });

    return payment;
  }

  async findMyPayments(userId: string) {
    return this.prisma.payment.findMany({
      where: { userId },
      include: { order: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  private isProduction() {
    return this.config.get<string>('NODE_ENV') === 'production';
  }
}
