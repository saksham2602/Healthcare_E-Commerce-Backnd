import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { CreatePaymentDto } from './dto/create-payment.dto';

@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreatePaymentDto) {
    const order = await this.prisma.order.findFirst({
      where: { id: dto.orderId, userId },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Cannot pay for cancelled order');
    }

    const status = dto.simulate === 'fail' ? PaymentStatus.FAILED : PaymentStatus.PAID;

    const payment = await this.prisma.payment.create({
      data: {
        userId,
        orderId: order.id,
        provider: dto.provider ?? 'mock',
        providerRef: `pay_${Date.now()}`,
        amount: new Prisma.Decimal(order.total),
        status,
        failureReason: status === PaymentStatus.FAILED ? 'Simulated payment failure' : null,
        metadata: {
          simulated: true,
          mode: dto.simulate ?? 'success',
        },
      },
    });

    if (status === PaymentStatus.PAID) {
      const timeline = Array.isArray(order.timeline) ? (order.timeline as any[]) : [];
      timeline.push({
        status: order.status,
        at: new Date().toISOString(),
        note: 'Payment successful',
      });

      await this.prisma.order.update({
        where: { id: order.id },
        data: { timeline },
      });
    }

    return payment;
  }

  async findMyPayments(userId: string) {
    return this.prisma.payment.findMany({
      where: { userId },
      include: { order: true },
      orderBy: { createdAt: 'desc' },
    });
  }
}
