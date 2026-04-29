import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CouponType,
  ResolutionType,
  OrderPaymentStatus,
  OrderStatus,
  OrderStatusUpdatedBy,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RefundStatus,
  ReturnItemCondition,
  ReturnRiskBucket,
  ReturnStatus,
  SavedRefundMethodType,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { DiscountEngineService } from '../discounts/discount-engine.service';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import { RequestReturnDto } from './dto/request-return.dto';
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

type RefundDestinationDetails =
  | {
      method: 'UPI';
      accountHolderName: string;
      upiId: string;
    }
  | {
      method: 'BANK';
      accountHolderName: string;
      bankAccountNumber: string;
      bankIfsc: string;
      bankName?: string;
    };

const ACTIVE_ADMIN_RETURN_STATUSES: ReturnStatus[] = [
  ReturnStatus.REQUESTED,
  ReturnStatus.UNDER_REVIEW,
  ReturnStatus.APPROVED,
  ReturnStatus.PICKUP_SCHEDULED,
  ReturnStatus.IN_TRANSIT,
  ReturnStatus.RECEIVED,
  ReturnStatus.REFUND_INITIATED,
];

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

    if (dto.discount && dto.discount > 0) {
      throw new BadRequestException('Manual discount is not allowed. Use couponCode.');
    }

    const paymentMethod = dto.paymentMethod ?? PaymentMethod.COD;
    let createdOrderId = '';

    try {
      await this.prisma.$transaction(
        async (tx) => {
          const cart = await tx.cart.findUnique({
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
          const transactionNow = new Date();

          const subtotal = this.roundMoney(
            resolvedItems.reduce((sum, item) => sum + item.lineTotal, 0),
          );
          const shippingFee = this.roundMoney(Math.max(0, dto.shippingFee ?? 0));

          const couponCode = dto.couponCode?.trim().toUpperCase();
          const coupon = couponCode
            ? await tx.coupon.findUnique({ where: { code: couponCode } })
            : null;

          if (couponCode && !coupon) {
            throw new BadRequestException('Invalid coupon code');
          }
          if (coupon && !coupon.isActive) {
            throw new BadRequestException('Coupon is not active');
          }

          if (coupon?.startsAt && coupon.startsAt > transactionNow) {
            throw new BadRequestException('Coupon has not started yet');
          }
          if (coupon?.expiresAt && coupon.expiresAt < transactionNow) {
            throw new BadRequestException('Coupon has expired');
          }
          if (coupon?.usageLimit && coupon.usedCount >= coupon.usageLimit) {
            throw new BadRequestException('Coupon usage limit reached');
          }
          if (coupon?.minOrderAmount && subtotal < Number(coupon.minOrderAmount)) {
            throw new BadRequestException(
              `Minimum order amount is ${Number(coupon.minOrderAmount)}`,
            );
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
            ? await tx.address.findFirst({ where: { id: dto.addressId, userId } })
            : await tx.address.findFirst({
                where: { userId, isDefault: true },
                orderBy: { updatedAt: 'desc' },
              });

          if (!dto.addressId && !address) {
            address = await tx.address.findFirst({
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
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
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
        deliveryAgentName: true,
        trackingId: true,
        subtotal: true,
        discountAmount: true,
        finalAmount: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  getRefundPolicy() {
    return {
      returnWindowDays: this.resolveReturnWindowDays(),
    };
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

  async cancelByUser(userId: string, orderId: string, dto: CancelOrderDto) {
    const reason = dto.reason?.trim() || 'Order cancelled by customer';

    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.order.findFirst({
          where: this.buildOrderReferenceWhere(orderId, userId),
          include: {
            items: true,
            payments: { orderBy: { createdAt: 'desc' } },
            refunds: {
              where: { status: RefundStatus.PROCESSED },
            },
          },
        });

        if (!existing) {
          throw new NotFoundException('Order not found');
        }

        if (!canCancelOrder(existing.status)) {
          throw new BadRequestException('Order can only be cancelled before it is shipped');
        }

        if (existing.stockCommitted) {
          await this.releaseOrderStock(tx, existing.items);
        }

        const refundedByPayment = new Map<string, number>();
        for (const refund of existing.refunds) {
          const current = refundedByPayment.get(refund.paymentId) ?? 0;
          refundedByPayment.set(refund.paymentId, this.roundMoney(current + Number(refund.amount)));
        }

        const paidPayments = existing.payments.filter(
          (payment) =>
            payment.status === PaymentStatus.PAID || payment.status === PaymentStatus.REFUNDED,
        );

        let refundRequestedAmount = 0;
        const refundRequestIds: string[] = [];

        for (const payment of paidPayments) {
          const paidAmount = Number(payment.amount);
          const alreadyRefundedForPayment = refundedByPayment.get(payment.id) ?? 0;
          const refundableForPayment = this.roundMoney(
            Math.max(0, paidAmount - alreadyRefundedForPayment),
          );

          if (refundableForPayment <= 0) {
            continue;
          }

          const createdRefund = await tx.refund.create({
            data: {
              paymentId: payment.id,
              orderId: existing.id,
              amount: new Prisma.Decimal(refundableForPayment),
              reason,
              status: RefundStatus.REQUESTED,
              initiatedBy: userId,
              metadata: {
                source: 'user-cancel',
                orderRef: orderId,
                paymentProvider: payment.provider,
                paymentRef: payment.providerRef,
                autoCreated: true,
              },
            },
            select: { id: true },
          });

          refundRequestIds.push(createdRefund.id);
          refundRequestedAmount = this.roundMoney(refundRequestedAmount + refundableForPayment);
        }

        const totalPaidAmount = this.roundMoney(
          paidPayments.reduce((sum, payment) => sum + Number(payment.amount), 0),
        );
        const alreadyRefundedAmount = this.roundMoney(
          existing.refunds.reduce((sum, refund) => sum + Number(refund.amount), 0),
        );

        const paymentNote =
          refundRequestedAmount > 0
            ? `Payment captured. Refund request initiated for ${refundRequestedAmount}.`
            : totalPaidAmount > 0
              ? 'Payment already refunded previously. No additional refund required.'
              : existing.paymentStatus === OrderPaymentStatus.PAID
                ? 'Order is marked as paid but no captured payment record was found. Manual review may be needed.'
                : 'No captured payment found. No refund required.';

        const timeline = this.pushTimeline(existing.timeline, {
          status: OrderStatus.CANCELLED,
          at: new Date().toISOString(),
          note: `${reason}. ${paymentNote}`,
          actor: 'user',
          actorId: userId,
        });

        const updated = await tx.order.update({
          where: { id: existing.id },
          data: {
            status: OrderStatus.CANCELLED,
            stockCommitted: false,
            timeline,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: existing.id,
            status: OrderStatus.CANCELLED,
            updatedBy: OrderStatusUpdatedBy.USER,
            updatedById: userId,
            note: reason,
          },
        });

        return {
          ...updated,
          paymentReview: {
            totalPaidAmount,
            alreadyRefundedAmount,
            refundRequestedAmount,
            refundRequestIds,
            refundRequired: refundRequestedAmount > 0,
            note: paymentNote,
          },
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }

  async requestReturnByUser(userId: string, orderId: string, dto: RequestReturnDto) {
    const policy = await this.prisma.returnPolicy.findUnique({ where: { id: 'default' } });
    const returnsEnabled = policy?.returnsEnabled ?? true;
    const returnWindowDays = policy?.returnWindowDays ?? this.resolveReturnWindowDays();

    if (!returnsEnabled) {
      throw new BadRequestException('Returns are currently disabled. Please contact support.');
    }

    const reason = dto.reason?.trim() || 'Return/refund requested by customer';
    const refundDestination = await this.resolveRefundDestination(userId, dto);

    const orderForItems = await this.prisma.order.findFirst({
      where: this.buildOrderReferenceWhere(orderId, userId),
      select: {
        id: true,
        userId: true,
        items: {
          select: {
            id: true,
            quantity: true,
          },
        },
      },
    });

    if (!orderForItems) {
      throw new NotFoundException('Order not found');
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.order.findFirst({
          where: this.buildOrderReferenceWhere(orderId, userId),
          include: {
            items: {
              select: {
                id: true,
                quantity: true,
              },
            },
            payments: { orderBy: { createdAt: 'desc' } },
            refunds: {
              where: {
                status: {
                  in: [RefundStatus.REQUESTED, RefundStatus.PROCESSED],
                },
              },
            },
            statusHistory: {
              where: { status: OrderStatus.DELIVERED },
              orderBy: { timestamp: 'desc' },
              take: 1,
            },
          },
        });

        if (!existing) {
          throw new NotFoundException('Order not found');
        }

        if (!canRequestReturn(existing.status)) {
          throw new BadRequestException('Return/refund can only be requested after order is delivered');
        }

        const deliveredAt = this.resolveDeliveredTimestamp(
          existing.statusHistory?.[0]?.timestamp,
          existing.timeline,
          existing.updatedAt,
        );
        const deadlineAt = new Date(
          deliveredAt.getTime() + returnWindowDays * 24 * 60 * 60 * 1000,
        );

        if (Date.now() > deadlineAt.getTime()) {
          throw new BadRequestException(
            `Return/refund window closed. Requests are allowed within ${returnWindowDays} days of delivery.`,
          );
        }

        const reservedByPayment = new Map<string, number>();
        for (const refund of existing.refunds) {
          const current = reservedByPayment.get(refund.paymentId) ?? 0;
          reservedByPayment.set(
            refund.paymentId,
            this.roundMoney(current + Number(refund.amount)),
          );
        }

        const paidPayments = existing.payments.filter(
          (payment) =>
            payment.status === PaymentStatus.PAID || payment.status === PaymentStatus.REFUNDED,
        );

        const refundableCandidateAmount = this.roundMoney(
          paidPayments.reduce((sum, payment) => {
            const paidAmount = Number(payment.amount);
            const alreadyReserved = reservedByPayment.get(payment.id) ?? 0;
            return sum + Math.max(0, paidAmount - alreadyReserved);
          }, 0),
        );

        if (refundableCandidateAmount > 0 && !refundDestination) {
          throw new BadRequestException(
            'Refund payment details are required for return/refund requests with refundable amount',
          );
        }

        let refundRequestedAmount = 0;
        const refundRequestIds: string[] = [];

        for (const payment of paidPayments) {
          const paidAmount = Number(payment.amount);
          const alreadyReserved = reservedByPayment.get(payment.id) ?? 0;
          const refundableAmount = this.roundMoney(Math.max(0, paidAmount - alreadyReserved));

          if (refundableAmount <= 0) {
            continue;
          }

          const createdRefund = await tx.refund.create({
            data: {
              paymentId: payment.id,
              orderId: existing.id,
              amount: new Prisma.Decimal(refundableAmount),
              reason,
              status: RefundStatus.REQUESTED,
              initiatedBy: userId,
              metadata: {
                source: 'user-return',
                orderRef: orderId,
                paymentProvider: payment.provider,
                paymentRef: payment.providerRef,
                autoCreated: true,
                refundDestination,
              },
            },
            select: { id: true },
          });

          refundRequestIds.push(createdRefund.id);
          refundRequestedAmount = this.roundMoney(refundRequestedAmount + refundableAmount);
        }

        const totalPaidAmount = this.roundMoney(
          paidPayments.reduce((sum, payment) => sum + Number(payment.amount), 0),
        );
        const alreadyRefundedOrRequestedAmount = this.roundMoney(
          existing.refunds.reduce((sum, refund) => sum + Number(refund.amount), 0),
        );

        const paymentNote =
          refundRequestedAmount > 0
            ? `Refund request initiated for ${refundRequestedAmount}.`
            : totalPaidAmount > 0
              ? 'Refund already requested or processed for captured payment. No additional refund request was created.'
              : 'No captured payment found. Return request created without refund amount.';

        const timeline = this.pushTimeline(existing.timeline, {
          status: OrderStatus.RETURN_REQUESTED,
          at: new Date().toISOString(),
          note: `${reason}. ${paymentNote}`,
          actor: 'user',
          actorId: userId,
        });

        const updated = await tx.order.update({
          where: { id: existing.id },
          data: {
            status: OrderStatus.RETURN_REQUESTED,
            timeline,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: existing.id,
            status: OrderStatus.RETURN_REQUESTED,
            updatedBy: OrderStatusUpdatedBy.USER,
            updatedById: userId,
            note: reason,
          },
        });

        return {
          ...updated,
          returnPolicy: {
            returnWindowDays,
            deliveredAt,
            deadlineAt,
          },
          paymentReview: {
            totalPaidAmount,
            alreadyRefundedOrRequestedAmount,
            refundRequestedAmount,
            refundRequestIds,
            refundRequired: refundRequestedAmount > 0,
            note: paymentNote,
            refundDestination: this.summarizeRefundDestination(refundDestination),
          },
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );

    await this.ensureAdminReturnCaseForLegacyUserReturn({
      orderId: result.id,
      userId: orderForItems.userId,
      reason,
      refundRequestedAmount: result.paymentReview.refundRequestedAmount,
      items: orderForItems.items,
      refundDestination,
    });

    // Save payment details if requested and policy allows
    if (dto.savePaymentDetails && (policy?.savePaymentDetails ?? true) && refundDestination) {
      try {
        const type = refundDestination.method === 'UPI' ? SavedRefundMethodType.UPI : SavedRefundMethodType.BANK;
        
        await this.prisma.$transaction(async (tx) => {
          // Reset existing default if we are making this one default
          await tx.refundMethod.updateMany({
            where: { userId, isDefault: true },
            data: { isDefault: false },
          });

          const isUpi = refundDestination.method === 'UPI';
          const where = isUpi
            ? {
                userId_type_upiId: {
                  userId,
                  type,
                  upiId: refundDestination.upiId,
                },
              }
            : {
                userId_type_accountNumber: {
                  userId,
                  type,
                  accountNumber: refundDestination.accountNumber,
                },
              };

          await tx.refundMethod.upsert({
            where,
            update: {
              isDefault: true,
              accountHolderName: refundDestination.accountHolderName,
              ifscCode: !isUpi ? refundDestination.ifsc : undefined,
              bankName: !isUpi ? refundDestination.bankName : undefined,
              isVerified: true, // Mark as verified for user-submitted details
            },
            create: {
              userId,
              type,
              isDefault: true,
              accountHolderName: refundDestination.accountHolderName,
              upiId: isUpi ? refundDestination.upiId : undefined,
              accountNumber: !isUpi ? refundDestination.accountNumber : undefined,
              ifscCode: !isUpi ? refundDestination.ifsc : undefined,
              bankName: !isUpi ? refundDestination.bankName : undefined,
              isVerified: true,
            },
          });
        });
      } catch (err) {
        // Log error but don't fail the return request
        console.error('Failed to auto-save refund method:', err);
      }
    }

    return result;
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
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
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

  private async resolveRefundDestination(
    userId: string,
    dto: RequestReturnDto,
  ): Promise<RefundDestinationDetails | null> {
    if (dto.refundMethodId) {
      const saved = await this.prisma.refundMethod.findFirst({
        where: { id: dto.refundMethodId, userId },
      });
      if (!saved) {
        throw new NotFoundException('Saved refund method not found');
      }
      return {
        method: saved.type === SavedRefundMethodType.UPI ? 'UPI' : 'BANK',
        accountHolderName: saved.accountHolderName || '',
        upiId: saved.upiId || undefined,
        accountNumber: saved.accountNumber || undefined,
        ifsc: saved.ifscCode || undefined,
        bankName: saved.bankName || undefined,
      };
    }

    const method = String(dto.refundMethod ?? '')
      .trim()
      .toUpperCase();
    const accountHolderName = this.resolveFirstNonEmpty([dto.refundAccountHolderName]);
    const refundUpiId = this.resolveFirstNonEmpty([dto.refundUpiId]);
    const refundBankAccountNumber = this.resolveFirstNonEmpty([dto.refundBankAccountNumber]);
    const refundBankIfsc = this.resolveFirstNonEmpty([dto.refundBankIfsc]);
    const refundBankName = this.resolveFirstNonEmpty([dto.refundBankName]);

    if (
      !method &&
      !accountHolderName &&
      !refundUpiId &&
      !refundBankAccountNumber &&
      !refundBankIfsc &&
      !refundBankName
    ) {
      return null;
    }

    if (method !== 'UPI' && method !== 'BANK') {
      throw new BadRequestException('refundMethod must be either UPI or BANK');
    }

    if (!accountHolderName) {
      throw new BadRequestException('refundAccountHolderName is required for refund details');
    }

    if (method === 'UPI') {
      if (!refundUpiId) {
        throw new BadRequestException('refundUpiId is required when refundMethod is UPI');
      }

      if (!/^[\w.-]{2,}@[A-Za-z]{2,}$/.test(refundUpiId)) {
        throw new BadRequestException('refundUpiId format is invalid');
      }

      return {
        method: 'UPI',
        accountHolderName,
        upiId: refundUpiId.toLowerCase(),
      };
    }

    if (!refundBankAccountNumber) {
      throw new BadRequestException(
        'refundBankAccountNumber is required when refundMethod is BANK',
      );
    }

    if (!refundBankIfsc) {
      throw new BadRequestException('refundBankIfsc is required when refundMethod is BANK');
    }

    const normalizedIfsc = refundBankIfsc.toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(normalizedIfsc)) {
      throw new BadRequestException('refundBankIfsc format is invalid');
    }

    return {
      method: 'BANK',
      accountHolderName,
      bankAccountNumber: refundBankAccountNumber.replace(/\s+/g, ''),
      bankIfsc: normalizedIfsc,
      ...(refundBankName ? { bankName: refundBankName } : {}),
    };
  }

  private summarizeRefundDestination(details: RefundDestinationDetails | null) {
    if (!details) {
      return undefined;
    }

    if (details.method === 'UPI') {
      const [username, domain = ''] = details.upiId.split('@');
      const maskedUsername =
        username.length <= 2
          ? `${username.slice(0, 1)}*`
          : `${username.slice(0, 2)}***`;

      return {
        method: details.method,
        accountHolderName: details.accountHolderName,
        upiId: `${maskedUsername}@${domain}`,
      };
    }

    const account = details.bankAccountNumber;
    const maskedAccount =
      account.length <= 4
        ? '*'.repeat(account.length)
        : `${'*'.repeat(account.length - 4)}${account.slice(-4)}`;

    return {
      method: details.method,
      accountHolderName: details.accountHolderName,
      bankAccountNumber: maskedAccount,
      bankIfsc: details.bankIfsc,
      bankName: details.bankName,
    };
  }

  private roundMoney(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private resolveReturnWindowDays() {
    const configured = Number(this.config.get<string>('ORDER_RETURN_WINDOW_DAYS', '7'));
    if (!Number.isFinite(configured)) {
      return 7;
    }

    return Math.min(30, Math.max(1, Math.floor(configured)));
  }

  private resolveDeliveredTimestamp(
    deliveredTimestamp: Date | null | undefined,
    timeline: Prisma.JsonValue,
    fallbackTimestamp: Date,
  ) {
    if (deliveredTimestamp instanceof Date && !Number.isNaN(deliveredTimestamp.getTime())) {
      return deliveredTimestamp;
    }

    if (Array.isArray(timeline)) {
      for (let index = timeline.length - 1; index >= 0; index -= 1) {
        const row = timeline[index];
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          continue;
        }

        const entry = row as Record<string, unknown>;
        const status = String(entry.status ?? '').trim().toUpperCase();
        if (status !== OrderStatus.DELIVERED) {
          continue;
        }

        const rawTimestamp = entry.timestamp ?? entry.at;
        if (typeof rawTimestamp !== 'string') {
          continue;
        }

        const parsed = new Date(rawTimestamp);
        if (!Number.isNaN(parsed.getTime())) {
          return parsed;
        }
      }
    }

    return fallbackTimestamp;
  }

  private async ensureAdminReturnCaseForLegacyUserReturn(
    input: {
      orderId: string;
      userId: string;
      reason: string;
      refundRequestedAmount: number;
      items: Array<{ id: string; quantity: number }>;
      refundDestination: RefundDestinationDetails | null;
    },
  ) {
    const activeReturnCase = await this.prisma.returnCase.findFirst({
      where: {
        orderId: input.orderId,
        userId: input.userId,
        status: {
          in: ACTIVE_ADMIN_RETURN_STATUSES,
        },
      },
      select: {
        id: true,
      },
    });

    if (activeReturnCase) {
      return;
    }

    const refundableAmountMinor = BigInt(
      Math.max(0, Math.round(this.roundMoney(input.refundRequestedAmount) * 100)),
    );

    // Create or find refund method
    let refundMethodId: string | null = null;
    if (input.refundDestination) {
      const refundMethodData = {
        userId: input.userId,
        type: input.refundDestination.method === 'UPI' ? SavedRefundMethodType.UPI : SavedRefundMethodType.BANK,
        upiId: input.refundDestination.method === 'UPI' ? input.refundDestination.upiId : null,
        accountNumber:
          input.refundDestination.method === 'BANK' ? input.refundDestination.bankAccountNumber : null,
        ifscCode: input.refundDestination.method === 'BANK' ? input.refundDestination.bankIfsc : null,
        isDefault: false,
        isVerified: false,
      };

      // Check if similar refund method exists
      const existingRefundMethod = await this.prisma.refundMethod.findFirst({
        where: {
          userId: input.userId,
          type: refundMethodData.type,
          upiId: refundMethodData.upiId,
          accountNumber: refundMethodData.accountNumber,
          ifscCode: refundMethodData.ifscCode,
        },
        select: { id: true },
      });

      if (existingRefundMethod) {
        refundMethodId = existingRefundMethod.id;
      } else {
        const createdRefundMethod = await this.prisma.refundMethod.create({
          data: refundMethodData,
          select: { id: true },
        });
        refundMethodId = createdRefundMethod.id;
      }
    }

    const createdReturnCase = await this.prisma.returnCase.create({
      data: {
        orderId: input.orderId,
        userId: input.userId,
        status: ReturnStatus.UNDER_REVIEW,
        reason: input.reason,
        resolutionType: ResolutionType.REFUND,
        riskScore: new Prisma.Decimal('0.2000'),
        riskBucket: ReturnRiskBucket.LOW,
        isFlagged: false,
        refundableAmountMinor,
        refundMethodId,
      },
      select: {
        id: true,
      },
    });

    if (input.items.length > 0) {
      await this.prisma.returnItem.createMany({
        data: input.items.map((item) => ({
          returnId: createdReturnCase.id,
          orderItemId: item.id,
          quantity: item.quantity,
          condition: ReturnItemCondition.UNUSED,
        })),
      });
    }

    await this.prisma.returnStatusHistory.create({
      data: {
        returnId: createdReturnCase.id,
        fromStatus: null,
        toStatus: ReturnStatus.UNDER_REVIEW,
        note: 'Created from legacy order return endpoint',
        actor: `USER:${input.userId}`,
      },
    });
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
