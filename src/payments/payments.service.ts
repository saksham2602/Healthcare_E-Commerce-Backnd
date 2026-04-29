import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderPaymentStatus, OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { CreateRazorpayOrderDto } from './dto/create-razorpay-order.dto';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VerifyRazorpayPaymentDto } from './dto/verify-razorpay-payment.dto';

type RazorpayOrderResponse = {
  id: string;
  amount: number;
  currency: string;
  receipt?: string;
  status?: string;
  notes?: Record<string, unknown>;
};

type RazorpayPaymentResponse = {
  id: string;
  amount: number;
  currency: string;
  order_id?: string;
  status?: string;
  method?: string;
};

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async create(userId: string, dto: CreatePaymentDto) {
    const orderRef = dto.orderId.trim();
    const order = await this.findOrderForPayment(userId, orderRef);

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

  async createRazorpayOrder(userId: string, dto: CreateRazorpayOrderDto) {
    const orderRef = dto.orderId?.trim();
    if (!orderRef) {
      throw new BadRequestException('orderId is required');
    }

    const order = await this.findOrderForPayment(userId, orderRef);

    if (order.paymentStatus === OrderPaymentStatus.PAID) {
      throw new BadRequestException('Order is already paid');
    }

    const amount = Number(order.finalAmount) > 0 ? Number(order.finalAmount) : Number(order.total);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Invalid order amount for payment');
    }

    const amountInPaise = Math.max(1, Math.round(amount * 100));
    const { keyId, keySecret } = this.getRazorpayCredentials();

    const gatewayOrder = await this.requestRazorpayOrder(
      {
        amount: amountInPaise,
        currency: 'INR',
        receipt: `prk_${order.id.slice(-10)}_${Date.now().toString().slice(-6)}`,
        notes: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          userId,
        },
      },
      keyId,
      keySecret,
    );

    await this.prisma.payment.create({
      data: {
        userId,
        orderId: order.id,
        provider: 'razorpay',
        providerRef: gatewayOrder.id,
        amount: new Prisma.Decimal(amount),
        currency: gatewayOrder.currency || 'INR',
        status: PaymentStatus.PENDING,
        metadata: {
          source: 'payments.createRazorpayOrder',
          razorpayOrderId: gatewayOrder.id,
          amountInPaise,
          receipt: gatewayOrder.receipt,
          gatewayStatus: gatewayOrder.status,
        },
      },
    });

    return {
      keyId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      razorpayOrderId: gatewayOrder.id,
      amount: gatewayOrder.amount,
      currency: gatewayOrder.currency || 'INR',
    };
  }

  async verifyRazorpayPayment(userId: string, dto: VerifyRazorpayPaymentDto) {
    const orderRef = dto.orderId?.trim();
    if (!orderRef) {
      throw new BadRequestException('orderId is required');
    }

    const razorpayOrderId = dto.razorpayOrderId?.trim();
    const razorpayPaymentId = dto.razorpayPaymentId?.trim();
    const razorpaySignature = dto.razorpaySignature?.trim();

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      throw new BadRequestException('razorpayOrderId, razorpayPaymentId and razorpaySignature are required');
    }

    const order = await this.findOrderForPayment(userId, orderRef);
    const amount = Number(order.finalAmount) > 0 ? Number(order.finalAmount) : Number(order.total);
    const expectedAmountInPaise = Math.max(1, Math.round(amount * 100));

    const { keyId, keySecret } = this.getRazorpayCredentials();
    const signaturePayload = `${razorpayOrderId}|${razorpayPaymentId}`;
    const expectedSignature = createHmac('sha256', keySecret)
      .update(signaturePayload)
      .digest('hex');

    const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
    const receivedBuffer = Buffer.from(razorpaySignature, 'utf8');

    if (
      expectedBuffer.length !== receivedBuffer.length ||
      !timingSafeEqual(expectedBuffer, receivedBuffer)
    ) {
      throw new BadRequestException('Invalid Razorpay signature');
    }

    const gatewayPayment = await this.requestRazorpayPayment(razorpayPaymentId, keyId, keySecret);
    this.validateGatewayPayment(gatewayPayment, {
      razorpayOrderId,
      expectedAmountInPaise,
      expectedCurrency: 'INR',
    });

    return this.prisma.$transaction(
      async (tx) => {
        const existingVerifiedPayment = await tx.payment.findFirst({
          where: {
            orderId: order.id,
            provider: 'razorpay',
            providerRef: razorpayPaymentId,
            status: { in: [PaymentStatus.PAID, PaymentStatus.REFUNDED] },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (existingVerifiedPayment) {
          const updatedOrder =
            order.paymentStatus === OrderPaymentStatus.PAID
              ? order
              : await tx.order.update({
                  where: { id: order.id },
                  data: { paymentStatus: OrderPaymentStatus.PAID },
                });

          return {
            payment: existingVerifiedPayment,
            order: updatedOrder,
          };
        }

        const pendingPayment = await tx.payment.findFirst({
          where: {
            orderId: order.id,
            provider: 'razorpay',
            providerRef: razorpayOrderId,
            status: PaymentStatus.PENDING,
          },
          orderBy: { createdAt: 'desc' },
        });

        if (!pendingPayment) {
          throw new BadRequestException('Razorpay payment session not found or already processed');
        }

        const existingMetadata = this.toJsonObject(pendingPayment.metadata);
        const pendingAmountInPaise = Number(existingMetadata.amountInPaise);

        if (Number.isFinite(pendingAmountInPaise) && pendingAmountInPaise !== gatewayPayment.amount) {
          throw new BadRequestException('Payment amount mismatch for this Razorpay session');
        }

        const payment = await tx.payment.update({
          where: { id: pendingPayment.id },
          data: {
            providerRef: razorpayPaymentId,
            status: PaymentStatus.PAID,
            failureReason: null,
            metadata: {
              ...existingMetadata,
              razorpayOrderId,
              razorpayPaymentId,
              gatewayPaymentStatus: gatewayPayment.status,
              gatewayPaymentMethod: gatewayPayment.method,
              gatewayAmountInPaise: gatewayPayment.amount,
              verifiedAt: new Date().toISOString(),
            },
          },
        });

        const updatedOrder = await tx.order.update({
          where: { id: order.id },
          data: {
            paymentStatus: OrderPaymentStatus.PAID,
            timeline: this.appendTimeline(
              order.timeline,
              order.status,
              'Online payment verified via Razorpay',
            ),
          },
        });

        return {
          payment,
          order: updatedOrder,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }

  async findMyPayments(userId: string) {
    return this.prisma.payment.findMany({
      where: { userId },
      include: { order: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async findOrderForPayment(userId: string, orderRef: string) {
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

    return order;
  }

  private getRazorpayCredentials() {
    const keyId = this.config.get<string>('RAZORPAY_KEY_ID')?.trim();
    const keySecret = this.config.get<string>('RAZORPAY_KEY_SECRET')?.trim();

    if (!keyId || !keySecret) {
      throw new BadRequestException('Razorpay credentials are not configured');
    }

    return { keyId, keySecret };
  }

  private async requestRazorpayOrder(
    payload: {
      amount: number;
      currency: string;
      receipt: string;
      notes: Record<string, unknown>;
    },
    keyId: string,
    keySecret: string,
  ) {
    const authToken = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;

    if (!response.ok) {
      const message = this.resolveGatewayError(body, 'Unable to create Razorpay order');
      throw new BadRequestException(message);
    }

    const order = body as RazorpayOrderResponse;
    if (!order?.id || !Number.isFinite(Number(order?.amount))) {
      throw new BadRequestException('Malformed response from Razorpay order API');
    }

    return order;
  }

  private async requestRazorpayPayment(paymentId: string, keyId: string, keySecret: string) {
    const authToken = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

    const response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Basic ${authToken}`,
          'Content-Type': 'application/json',
        },
      },
    );

    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;

    if (!response.ok) {
      const message = this.resolveGatewayError(body, 'Unable to fetch Razorpay payment details');
      throw new BadRequestException(message);
    }

    const payment = body as RazorpayPaymentResponse;
    if (!payment?.id || !Number.isFinite(Number(payment?.amount))) {
      throw new BadRequestException('Malformed response from Razorpay payment API');
    }

    return payment;
  }

  private validateGatewayPayment(
    payment: RazorpayPaymentResponse,
    options: {
      razorpayOrderId: string;
      expectedAmountInPaise: number;
      expectedCurrency: string;
    },
  ) {
    if (payment.order_id !== options.razorpayOrderId) {
      throw new BadRequestException('Razorpay payment does not belong to this order session');
    }

    const status = String(payment.status || '').toLowerCase();
    if (status !== 'captured' && status !== 'authorized') {
      throw new BadRequestException('Razorpay payment is not authorized or captured');
    }

    if (Number(payment.amount) !== options.expectedAmountInPaise) {
      throw new BadRequestException('Razorpay payment amount mismatch');
    }

    const currency = String(payment.currency || '').toUpperCase();
    if (currency !== options.expectedCurrency.toUpperCase()) {
      throw new BadRequestException('Razorpay payment currency mismatch');
    }
  }

  private resolveGatewayError(payload: Record<string, unknown> | null, fallback: string) {
    const error = payload?.error;
    if (error && typeof error === 'object') {
      const description = (error as Record<string, unknown>).description;
      if (typeof description === 'string' && description.trim().length) {
        return description;
      }
    }

    const message = payload?.message;
    if (typeof message === 'string' && message.trim().length) {
      return message;
    }

    return fallback;
  }

  private toJsonObject(value: Prisma.JsonValue | null | undefined) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }

    return {};
  }

  private appendTimeline(
    existingTimeline: Prisma.JsonValue,
    currentStatus: OrderStatus,
    note: string,
  ): Prisma.InputJsonValue {
    const timeline = Array.isArray(existingTimeline)
      ? ([...existingTimeline] as Array<Record<string, unknown>>)
      : [];

    timeline.push({
      status: currentStatus,
      at: new Date().toISOString(),
      note,
      actor: 'system',
    });

    return timeline as Prisma.InputJsonValue;
  }

  private isProduction() {
    return this.config.get<string>('NODE_ENV') === 'production';
  }
}
