import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { CreateOrderDto } from './dto/create-order.dto';

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateOrderDto) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      include: { items: { include: { product: true } } },
    });

    if (!cart || cart.items.length === 0) {
      throw new BadRequestException('Cart is empty');
    }

    for (const item of cart.items) {
      if (!item.product.isPublished) {
        throw new BadRequestException(`Product ${item.product.title} is not available`);
      }
      if (item.product.stock < item.quantity) {
        throw new BadRequestException(`Insufficient stock for ${item.product.title}`);
      }
    }

    const subtotal = cart.items.reduce((sum, item) => {
      const price = Number(item.product.price);
      return sum + price * item.quantity;
    }, 0);

    const discount = dto.discount ?? 0;
    const shippingFee = dto.shippingFee ?? 0;
    const total = Math.max(0, subtotal - discount + shippingFee);

    const address = dto.addressId
      ? await this.prisma.address.findFirst({ where: { id: dto.addressId, userId } })
      : null;

    if (dto.addressId && !address) {
      throw new NotFoundException('Address not found');
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          orderNumber: `PRK-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`,
          userId,
          addressId: address?.id,
          shippingAddress: dto.shippingAddress ?? this.serializeAddress(address),
          subtotal: new Prisma.Decimal(subtotal),
          discount: new Prisma.Decimal(discount),
          shippingFee: new Prisma.Decimal(shippingFee),
          total: new Prisma.Decimal(total),
          timeline: [
            {
              status: OrderStatus.PENDING,
              at: new Date().toISOString(),
              note: 'Order created',
            },
          ],
          items: {
            create: cart.items.map((item) => {
              const unitPrice = Number(item.product.price);
              const unitDiscount = Number(item.product.discount ?? 0);
              return {
                productId: item.productId,
                quantity: item.quantity,
                unitPrice: new Prisma.Decimal(unitPrice),
                unitDiscount: new Prisma.Decimal(unitDiscount),
                effectivePrice: new Prisma.Decimal(Math.max(0, unitPrice - unitDiscount)),
              };
            }),
          },
        },
        include: { items: true },
      });

      for (const item of cart.items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { decrement: item.quantity } },
        });
      }

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

      return created;
    });

    return order;
  }

  async findMine(userId: string) {
    return this.prisma.order.findMany({
      where: { userId },
      include: { items: { include: { product: true } }, payments: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(userId: string, orderId: string, isAdmin = false) {
    const order = await this.prisma.order.findFirst({
      where: isAdmin ? { id: orderId } : { id: orderId, userId },
      include: { items: { include: { product: true } }, payments: true },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }

  async updateStatus(orderId: string, status: OrderStatus) {
    const existing = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!existing) throw new NotFoundException('Order not found');

    const timeline = Array.isArray(existing.timeline) ? (existing.timeline as any[]) : [];
    timeline.push({
      status,
      at: new Date().toISOString(),
      note: `Order moved to ${status}`,
    });

    return this.prisma.order.update({
      where: { id: orderId },
      data: {
        status,
        timeline,
      },
    });
  }

  private serializeAddress(address: {
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  } | null) {
    if (!address) return undefined;
    return [address.line1, address.line2, address.city, address.state, address.postalCode, address.country]
      .filter(Boolean)
      .join(', ');
  }
}
