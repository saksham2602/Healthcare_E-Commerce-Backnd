import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CouponType,
  OrderPaymentStatus,
  OrderStatus,
  OrderStatusUpdatedBy,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { DiscountEngineService } from '../discounts/discount-engine.service';
import { CreateOrderDto } from './dto/create-order.dto';
import {
  canCancelOrder,
  canRequestReturn,
  isForwardTransitionAllowed,
} from './order-lifecycle';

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
  productName: string;
  variantDetails: Prisma.JsonObject;
  unitPrice: number;
  unitDiscount: number;
  effectivePrice: number;
  lineTotal: number;
  appliedDiscountIds: string[];
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discountEngine: DiscountEngineService,
    private readonly config: ConfigService,
  ) {}

  async create(userId: string, dto: CreateOrderDto) {
    const requestId = dto.requestId?.trim();
    if (requestId) {
      const existing = await this.prisma.order.findFirst({
        where: { userId, clientRequestId: requestId },
      });

      if (existing) {
        return this.findById(userId, existing.id);
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, phone: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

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

    const discountAmount = coupon
      ? this.computeCouponDiscount(
          coupon.type,
          Number(coupon.value),
          subtotal,
          coupon.maxDiscount ? Number(coupon.maxDiscount) : undefined,
        )
      : 0;

    const finalAmount = this.roundMoney(Math.max(0, subtotal - discountAmount + shippingFee));

    let address = dto.addressId
      ? await this.prisma.address.findFirst({ where: { id: dto.addressId, userId } })
      : await this.prisma.address.findFirst({
          where: { userId, isDefault: true },
          orderBy: { updatedAt: 'desc' },
        });

    if (!dto.addressId && !address) {
      address = await this.prisma.address.findFirst({
        where: { userId },
        orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
      });
    }

    if (dto.addressId && !address) {
      throw new NotFoundException('Address not found');
    }

    const fullName = this.resolveFirstNonEmpty([dto.fullName, user.fullName]);
    const addressPhone =
      (address as (typeof address & { phone?: string | null }) | null)?.phone ?? null;
    const phone = this.resolveFirstNonEmpty([dto.phone, addressPhone, user.phone]);
    const addressLine1 = this.resolveFirstNonEmpty([
      dto.addressLine1,
      dto.shippingAddress,
      address?.line1,
    ]);
    const addressLine2 = this.resolveNullableValue(dto.addressLine2, address?.line2 ?? null);
    const city = this.resolveFirstNonEmpty([dto.city, address?.city]);
    const state = this.resolveFirstNonEmpty([dto.state, address?.state]);
    const postalCode = this.resolveFirstNonEmpty([dto.postalCode, address?.postalCode]);
    const country = this.resolveFirstNonEmpty([dto.country, address?.country]);

    const missingFields = [
      ['fullName', fullName],
      ['phone', phone],
      ['addressLine1', addressLine1],
      ['city', city],
      ['state', state],
      ['postalCode', postalCode],
      ['country', country],
    ]
      .filter(([, value]) => !value)
      .map(([field]) => field as string);

    if (missingFields.length) {
      throw new BadRequestException(
        `Missing required address snapshot fields: ${missingFields.join(', ')}`,
      );
    }

    const shippingAddress = [addressLine1, addressLine2, city, state, postalCode, country]
      .filter((part) => Boolean(part))
      .join(', ');

    const paymentMethod = dto.paymentMethod ?? PaymentMethod.COD;
    let createdOrderId = '';

    try {
      await this.prisma.$transaction(
        async (tx) => {
          const transactionNow = new Date();
          const discountIdsToReserve = Array.from(
            new Set(resolvedItems.flatMap((item) => item.appliedDiscountIds)),
          );

          if (discountIdsToReserve.length) {
            await this.discountEngine.reserveDiscountUsage(tx, discountIdsToReserve);
          }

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
              clientRequestId: requestId,
              addressId: address?.id,
              couponId: coupon?.id,
              couponCode: coupon?.code,
              status: OrderStatus.PENDING,
              paymentStatus: OrderPaymentStatus.PENDING,
              paymentMethod,
              fullName: fullName!,
              phone: phone!,
              addressLine1: addressLine1!,
              addressLine2,
              city: city!,
              state: state!,
              postalCode: postalCode!,
              country: country!,
              notes: null,
              shippingAddress,
              subtotal: new Prisma.Decimal(subtotal),
              discountAmount: new Prisma.Decimal(discountAmount),
              finalAmount: new Prisma.Decimal(finalAmount),
              discount: new Prisma.Decimal(discountAmount),
              shippingFee: new Prisma.Decimal(shippingFee),
              total: new Prisma.Decimal(finalAmount),
              timeline: [
                {
                  status: OrderStatus.PENDING,
                  at: transactionNow.toISOString(),
                  note: 'Order created',
                  actor: 'system',
                },
              ],
              statusHistory: {
                create: {
                  status: OrderStatus.PENDING,
                  updatedBy: OrderStatusUpdatedBy.SYSTEM,
                  note: 'Order created',
                  timestamp: transactionNow,
                },
              },
              items: {
                create: resolvedItems.map((item) => ({
                  productId: item.productId,
                  variantId: item.variantId,
                  quantity: item.quantity,
                  productName: item.productName,
                  variantDetails: item.variantDetails,
                  priceAtPurchase: new Prisma.Decimal(item.unitPrice),
                  discountAtPurchase: new Prisma.Decimal(item.unitDiscount),
                  unitPrice: new Prisma.Decimal(item.unitPrice),
                  unitDiscount: new Prisma.Decimal(item.unitDiscount),
                  effectivePrice: new Prisma.Decimal(item.effectivePrice),
                })),
              },
            },
            select: { id: true },
          });

          createdOrderId = created.id;

          if (coupon) {
            await tx.couponRedemption.create({
              data: {
                couponId: coupon.id,
                userId,
                orderId: created.id,
                amount: new Prisma.Decimal(discountAmount),
              },
            });
          }

          await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
        },
        {
          maxWait: 10_000,
          timeout: 30_000,
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2028'
      ) {
        throw new BadRequestException(
          'Checkout session timed out while placing your order. Please try again.',
        );
      }

      if (
        requestId &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.order.findFirst({
          where: { userId, clientRequestId: requestId },
        });
        if (existing) {
          return this.findById(userId, existing.id);
        }
      }

      throw error;
    }

    return this.findById(userId, createdOrderId);
  }

  async findMine(userId: string) {
    return this.prisma.order.findMany({
      where: { userId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        paymentStatus: true,
        paymentMethod: true,
        subtotal: true,
        discountAmount: true,
        finalAmount: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(userId: string, orderId: string, isAdmin = false) {
    const order = await this.prisma.order.findFirst({
      where: this.buildOrderReferenceWhere(orderId, isAdmin ? undefined : userId),
      include: {
        user: isAdmin
          ? {
              select: {
                id: true,
                email: true,
                fullName: true,
                phone: true,
              },
            }
          : false,
        items: {
          include: {
            product: {
              select: {
                id: true,
                title: true,
                images: true,
              },
            },
            variant: {
              select: {
                id: true,
                images: true,
              },
            },
          },
        },
        payments: true,
        refunds: true,
        statusHistory: {
          orderBy: { timestamp: 'asc' },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const normalizedItems = order.items.map((item) => ({
      ...item,
      product: item.product
        ? {
            ...item.product,
            images: this.resolveStoredImages(item.product.images),
          }
        : item.product,
      variant: item.variant
        ? {
            ...item.variant,
            images: this.resolveStoredImages(item.variant.images),
          }
        : item.variant,
    }));

    return {
      ...order,
      items: normalizedItems,
      timeline: order.statusHistory.map((entry) => ({
        status: entry.status,
        updatedBy: entry.updatedBy,
        updatedById: entry.updatedById,
        note: entry.note,
        timestamp: entry.timestamp,
      })),
    };
  }

  async updateStatus(orderId: string, status: OrderStatus) {
    return this.transitionStatus(orderId, status, {
      actor: OrderStatusUpdatedBy.SYSTEM,
      note: `Order moved to ${status}`,
    });
  }

  async transitionStatus(
    orderId: string,
    nextStatus: OrderStatus,
    options: { actor: OrderStatusUpdatedBy; actorId?: string; note?: string },
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.order.findFirst({
          where: this.buildOrderReferenceWhere(orderId),
          include: {
            items: true,
          },
        });

        if (!existing) {
          throw new NotFoundException('Order not found');
        }

        const resolvedOrderId = existing.id;

        this.assertStatusTransitionAllowed(existing.status, nextStatus);

        const updateData: Prisma.OrderUpdateInput = {
          status: nextStatus,
          timeline: this.pushTimeline(existing.timeline, {
            status: nextStatus,
            at: new Date().toISOString(),
            note: options.note || `Order moved to ${nextStatus}`,
            actor: String(options.actor).toLowerCase(),
            actorId: options.actorId,
          }),
        };

        if (nextStatus === OrderStatus.ACCEPTED && !existing.stockCommitted) {
          await this.commitOrderStock(tx, existing.items);
          updateData.stockCommitted = true;
        }

        if (nextStatus === OrderStatus.CANCELLED && existing.stockCommitted) {
          await this.releaseOrderStock(tx, existing.items);
          updateData.stockCommitted = false;
        }

        if (
          nextStatus === OrderStatus.DELIVERED &&
          existing.paymentMethod === PaymentMethod.COD &&
          existing.paymentStatus === OrderPaymentStatus.PENDING
        ) {
          const existingCodPayment = await tx.payment.findFirst({
            where: {
              orderId: resolvedOrderId,
              status: { in: [PaymentStatus.PAID, PaymentStatus.REFUNDED] },
            },
            select: { id: true },
          });

          if (!existingCodPayment) {
            await tx.payment.create({
              data: {
                userId: existing.userId,
                orderId: resolvedOrderId,
                provider: 'COD',
                providerRef: `cod_${resolvedOrderId}_${Date.now()}`,
                amount: new Prisma.Decimal(existing.finalAmount),
                status: PaymentStatus.PAID,
                metadata: {
                  source: 'orders.transitionStatus',
                  paymentMethod: 'COD',
                },
              },
            });
          }

          updateData.paymentStatus = OrderPaymentStatus.PAID;
        }

        const updated = await tx.order.update({
          where: { id: resolvedOrderId },
          data: updateData,
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: resolvedOrderId,
            status: nextStatus,
            updatedBy: options.actor,
            updatedById: options.actorId,
            note: options.note,
          },
        });

        return updated;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  private buildOrderReferenceWhere(orderRef: string, userId?: string): Prisma.OrderWhereInput {
    const normalized = orderRef.trim();
    if (!normalized) {
      throw new BadRequestException('orderId is required');
    }

    return {
      ...(userId ? { userId } : {}),
      OR: [{ id: normalized }, { orderNumber: normalized }],
    };
  }

  private assertStatusTransitionAllowed(current: OrderStatus, next: OrderStatus) {
    if (current === next) {
      throw new BadRequestException(`Order is already in status ${next}`);
    }

    if (next === OrderStatus.REFUNDED) {
      throw new BadRequestException('Use refund action to move an order to REFUNDED');
    }

    if (next === OrderStatus.CANCELLED) {
      if (!canCancelOrder(current)) {
        throw new BadRequestException('Order can only be cancelled before it is shipped');
      }
      return;
    }

    if (next === OrderStatus.RETURN_REQUESTED) {
      if (!canRequestReturn(current)) {
        throw new BadRequestException('Return can only be requested after order is delivered');
      }
      return;
    }

    if (!isForwardTransitionAllowed(current, next)) {
      throw new BadRequestException(`Invalid order status transition: ${current} -> ${next}`);
    }
  }

  private async commitOrderStock(
    tx: Prisma.TransactionClient,
    items: Array<{
      variantId: string | null;
      productId: string | null;
      quantity: number;
      productName: string;
    }>,
  ) {
    const now = new Date();

    for (const item of items) {
      if (!item.variantId) {
        throw new BadRequestException(`Missing variant on order item: ${item.productName}`);
      }

      const reserved = await tx.productVariant.updateMany({
        where: {
          id: item.variantId,
          isActive: true,
          expiryDate: { gt: now },
          stock: { gte: item.quantity },
        },
        data: {
          stock: { decrement: item.quantity },
        },
      });

      if (reserved.count === 0) {
        throw new BadRequestException(
          `Insufficient stock while accepting order for ${item.productName}`,
        );
      }

      if (item.productId) {
        await tx.product.updateMany({
          where: { id: item.productId },
          data: { stock: { decrement: item.quantity } },
        });
      }
    }
  }

  private async releaseOrderStock(
    tx: Prisma.TransactionClient,
    items: Array<{
      variantId: string | null;
      productId: string | null;
      quantity: number;
    }>,
  ) {
    for (const item of items) {
      if (item.variantId) {
        await tx.productVariant.updateMany({
          where: { id: item.variantId },
          data: { stock: { increment: item.quantity } },
        });
      }

      if (item.productId) {
        await tx.product.updateMany({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
      }
    }
  }

  private pushTimeline(
    existingTimeline: Prisma.JsonValue,
    entry: {
      status: OrderStatus;
      at: string;
      note: string;
      actor: string;
      actorId?: string;
    },
  ): Prisma.InputJsonValue {
    const timeline = Array.isArray(existingTimeline)
      ? ([...existingTimeline] as Array<Record<string, unknown>>)
      : [];

    timeline.push(entry);
    return timeline as Prisma.InputJsonValue;
  }

  private resolveFirstNonEmpty(values: Array<string | null | undefined>) {
    for (const value of values) {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed) {
          return trimmed;
        }
      }
    }
    return undefined;
  }

  private resolveNullableValue(primary?: string, fallback?: string | null) {
    const primaryValue = this.resolveFirstNonEmpty([primary]);
    if (primaryValue !== undefined) {
      return primaryValue;
    }

    const fallbackValue = this.resolveFirstNonEmpty([fallback ?? undefined]);
    return fallbackValue ?? null;
  }

  private roundMoney(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private async resolveCartItems(cart: CartWithItems): Promise<ResolvedCartItem[]> {
    const now = new Date();
    const resolvedContext: Array<{
      quantity: number;
      variant: NonNullable<CartWithItems['items'][number]['variant']>;
      product: NonNullable<CartWithItems['items'][number]['product']>;
    }> = [];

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

      resolvedContext.push({
        quantity: item.quantity,
        variant,
        product,
      });
    }

    const preDiscountSubtotal = this.roundMoney(
      resolvedContext.reduce((sum, item) => sum + Number(item.variant.price) * item.quantity, 0),
    );

    const pricing = await this.discountEngine.calculateVariantPricingBatch(
      resolvedContext.map((item) => ({
        variantId: item.variant.id,
        productId: item.variant.productId,
        categoryId: item.product.categoryId,
        unitPrice: Number(item.variant.price),
        quantity: item.quantity,
        orderAmountForEligibility: preDiscountSubtotal,
      })),
    );

    const pricingByVariantId = new Map(pricing.map((item) => [item.variantId, item]));

    return resolvedContext.map((item) => {
      const resolvedPricing = pricingByVariantId.get(item.variant.id);
      if (!resolvedPricing) {
        throw new BadRequestException(
          `Unable to compute discount pricing for ${item.product.title}`,
        );
      }

      return {
        productId: item.variant.productId,
        variantId: item.variant.id,
        quantity: item.quantity,
        productName: item.product.title,
        variantDetails: {
          form: item.variant.form,
          strength: item.variant.strength,
          packSize: item.variant.packSize,
          sku: item.variant.sku,
          mrp: Number(item.variant.mrp),
          images: this.resolveStoredImages(item.variant.images).length
            ? this.resolveStoredImages(item.variant.images)
            : this.resolveStoredImages(item.product.images),
        },
        unitPrice: resolvedPricing.originalUnitPrice,
        unitDiscount: this.roundMoney(resolvedPricing.savingsAmount / resolvedPricing.quantity),
        effectivePrice: resolvedPricing.finalUnitPrice,
        lineTotal: resolvedPricing.finalLinePrice,
        appliedDiscountIds: resolvedPricing.appliedDiscounts.map((discount) => discount.id),
      };
    });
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

  private resolveStoredImages(values: string[] | null | undefined) {
    return (values ?? [])
      .map((value) => this.resolveStoredImage(value))
      .filter((value): value is string => Boolean(value));
  }

  private resolveStoredImage(value: string | null | undefined) {
    const raw = String(value ?? '').trim();
    if (!raw) {
      return '';
    }

    if (
      raw.startsWith('http://') ||
      raw.startsWith('https://') ||
      raw.startsWith('data:') ||
      raw.startsWith('blob:') ||
      raw.startsWith('/')
    ) {
      return raw;
    }

    const key = raw.replace(/^\/+/, '');
    const explicitPublicBase = this.config.get<string>('S3_PUBLIC_BASE_URL');
    if (explicitPublicBase) {
      return `${explicitPublicBase.replace(/\/$/, '')}/${key}`;
    }

    const endpoint = this.config.get<string>('S3_ENDPOINT');
    const forcePathStyle = this.config.get<string>('S3_FORCE_PATH_STYLE', 'false') === 'true';
    const bucket = this.config.get<string>('S3_BUCKET_NAME');
    const region = this.config.get<string>('S3_REGION') ?? this.config.get<string>('AWS_REGION');

    if (endpoint) {
      const cleanEndpoint = endpoint.replace(/\/$/, '');
      if (bucket && forcePathStyle) {
        return `${cleanEndpoint}/${bucket}/${key}`;
      }

      return `${cleanEndpoint}/${key}`;
    }

    if (bucket && region) {
      return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
    }

    return raw;
  }
}
