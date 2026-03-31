import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CouponType, OrderStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { CreateOrderDto } from './dto/create-order.dto';

type CartWithItems = Prisma.CartGetPayload<{
  include: {
    items: {
      include: {
        product: true;
        variant: true;
      };
    };
  };
}>;

type ResolvedCartItem = {
  productId: string;
  variantId: string;
  quantity: number;
  title: string;
  unitPrice: number;
  unitDiscount: number;
  effectivePrice: number;
  lineTotal: number;
};

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateOrderDto) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: true,
            variant: true,
          },
        },
      },
    });

    if (!cart || cart.items.length === 0) {
      throw new BadRequestException('Cart is empty');
    }

    const resolvedItems = await this.resolveCartItems(cart);

    if (dto.discount && dto.discount > 0) {
      throw new BadRequestException('Manual discount is not allowed. Use couponCode.');
    }

    const subtotal = this.roundMoney(resolvedItems.reduce((sum, item) => sum + item.lineTotal, 0));
    const shippingFee = this.roundMoney(Math.max(0, dto.shippingFee ?? 0));

    const couponCode = dto.couponCode?.trim().toUpperCase();
    const coupon = couponCode
      ? await this.prisma.coupon.findUnique({ where: { code: couponCode } })
      : null;

    if (couponCode && !coupon) {
      throw new BadRequestException('Invalid coupon code');
    }

    if (coupon && !coupon.isActive) {
      throw new BadRequestException('Coupon is not active');
    }

    const now = new Date();
    if (coupon?.startsAt && coupon.startsAt > now) {
      throw new BadRequestException('Coupon has not started yet');
    }
    if (coupon?.expiresAt && coupon.expiresAt < now) {
      throw new BadRequestException('Coupon has expired');
    }
    if (coupon?.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      throw new BadRequestException('Coupon usage limit reached');
    }
    if (coupon?.minOrderAmount && subtotal < Number(coupon.minOrderAmount)) {
      throw new BadRequestException(`Minimum order amount is ${Number(coupon.minOrderAmount)}`);
    }

    const discount = coupon
      ? this.computeCouponDiscount(
          coupon.type,
          Number(coupon.value),
          subtotal,
          coupon.maxDiscount ? Number(coupon.maxDiscount) : undefined,
        )
      : 0;
    const total = this.roundMoney(Math.max(0, subtotal - discount + shippingFee));

    const address = dto.addressId
      ? await this.prisma.address.findFirst({ where: { id: dto.addressId, userId } })
      : null;

    if (dto.addressId && !address) {
      throw new NotFoundException('Address not found');
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const now = new Date();

      if (coupon) {
        if (coupon.usageLimit) {
          const reservation = await tx.coupon.updateMany({
            where: {
              id: coupon.id,
              usedCount: { lt: coupon.usageLimit },
            },
            data: {
              usedCount: { increment: 1 },
            },
          });

          if (reservation.count === 0) {
            throw new BadRequestException('Coupon usage limit reached');
          }
        } else {
          await tx.coupon.update({
            where: { id: coupon.id },
            data: {
              usedCount: { increment: 1 },
            },
          });
        }
      }

      const created = await tx.order.create({
        data: {
          orderNumber: `PRK-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`,
          userId,
          addressId: address?.id,
          couponId: coupon?.id,
          couponCode: coupon?.code,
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
            create: resolvedItems.map((item) => {
              return {
                productId: item.productId,
                variantId: item.variantId,
                quantity: item.quantity,
                unitPrice: new Prisma.Decimal(item.unitPrice),
                unitDiscount: new Prisma.Decimal(item.unitDiscount),
                effectivePrice: new Prisma.Decimal(item.effectivePrice),
              };
            }),
          },
        },
        include: { items: true },
      });

      if (coupon) {
        await tx.couponRedemption.create({
          data: {
            couponId: coupon.id,
            userId,
            orderId: created.id,
            amount: new Prisma.Decimal(discount),
          },
        });
      }

      for (const item of resolvedItems) {
        const reserved = await tx.productVariant.updateMany({
          where: {
            id: item.variantId,
            isActive: true,
            requiresPrescription: false,
            expiryDate: { gt: now },
            stock: { gte: item.quantity },
          },
          data: { stock: { decrement: item.quantity } },
        });

        if (reserved.count === 0) {
          throw new BadRequestException(
            `Selected variant for ${item.title} is no longer purchasable`,
          );
        }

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
      include: { items: { include: { product: true, variant: true } }, payments: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(userId: string, orderId: string, isAdmin = false) {
    const order = await this.prisma.order.findFirst({
      where: isAdmin ? { id: orderId } : { id: orderId, userId },
      include: { items: { include: { product: true, variant: true } }, payments: true },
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

  private roundMoney(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private async resolveCartItems(cart: CartWithItems): Promise<ResolvedCartItem[]> {
    const now = new Date();
    const resolved: ResolvedCartItem[] = [];

    for (const item of cart.items) {
      const variant =
        item.variant ||
        (item.productId
          ? await this.prisma.productVariant.findFirst({
              where: {
                productId: item.productId,
                isActive: true,
              },
              orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
            })
          : null);

      if (!variant) {
        throw new BadRequestException('Invalid variant selection in cart');
      }

      const product =
        item.product || (await this.prisma.product.findUnique({ where: { id: variant.productId } }));
      if (!product || !product.isPublished) {
        throw new BadRequestException('Cart contains unavailable product');
      }

      if (!variant.isActive) {
        throw new BadRequestException(`Variant for ${product.title} is inactive`);
      }
      if (variant.expiryDate <= now) {
        throw new BadRequestException(`Variant for ${product.title} is expired`);
      }
      if (variant.requiresPrescription) {
        throw new BadRequestException(
          `Variant for ${product.title} requires a prescription before purchase`,
        );
      }
      if (variant.stock < item.quantity) {
        throw new BadRequestException(`Insufficient stock for ${product.title}`);
      }

      const unitPrice = this.roundMoney(Number(variant.mrp));
      const unitDiscount = this.roundMoney(
        Math.max(0, Number(variant.mrp) - Number(variant.price)),
      );
      const effectivePrice = this.roundMoney(Math.max(0, unitPrice - unitDiscount));
      const lineTotal = this.roundMoney(effectivePrice * item.quantity);

      resolved.push({
        productId: variant.productId,
        variantId: variant.id,
        quantity: item.quantity,
        title: product.title,
        unitPrice,
        unitDiscount,
        effectivePrice,
        lineTotal,
      });
    }

    return resolved;
  }

  private computeCouponDiscount(
    type: CouponType,
    value: number,
    amount: number,
    maxDiscount?: number,
  ) {
    if (type === CouponType.FIXED) {
      return this.roundMoney(Math.min(amount, value));
    }

    const raw = this.roundMoney((amount * value) / 100);
    if (maxDiscount !== undefined) {
      return this.roundMoney(Math.min(raw, maxDiscount));
    }

    return raw;
  }
}
