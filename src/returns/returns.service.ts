import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RefundMethodType,
  RefundStatus,
  RefundTxStatus,
  ResolutionType,
  ReturnRiskBucket,
  ReturnStatus,
  SavedRefundMethodType,
} from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { canTransitionReturnStatus } from './return-fsm';
import { AdminInitiateReturnRefundDto } from './dto/admin-initiate-return-refund.dto';
import { AdminMarkReceivedDto } from './dto/admin-mark-received.dto';
import { AdminReturnDecisionDto } from './dto/admin-return-decision.dto';
import { AdminReturnPickupDto } from './dto/admin-return-pickup.dto';
import { AdminReturnQueryDto } from './dto/admin-return-query.dto';
import { CreateRefundMethodDto } from './dto/create-refund-method.dto';
import { CreateReturnEvidenceDto } from './dto/create-return-evidence.dto';
import { CreateReturnDto } from './dto/create-return.dto';
import { SubmitSelfShipDto } from './dto/submit-self-ship.dto';
import { UpdateRefundMethodDto } from './dto/update-refund-method.dto';
import { UpdateReturnPolicyDto } from './dto/update-return-policy.dto';

const ACTIVE_RETURN_STATUSES: ReturnStatus[] = [
  ReturnStatus.REQUESTED,
  ReturnStatus.UNDER_REVIEW,
  ReturnStatus.APPROVED,
  ReturnStatus.PICKUP_SCHEDULED,
  ReturnStatus.IN_TRANSIT,
  ReturnStatus.RECEIVED,
  ReturnStatus.REFUND_INITIATED,
];

const HIGH_RISK_CATEGORIES = new Set(['device', 'electronics', 'premium', 'high-value']);

type ResolvedRefundDestination = {
  source: 'REFUND_METHOD' | 'LEGACY_REFUND_METADATA';
  method: 'UPI' | 'BANK';
  accountHolderName?: string;
  upiId?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankName?: string;
};

@Injectable()
export class ReturnsService implements OnModuleInit, OnModuleDestroy {
  private refundRetryTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) { }

  onModuleInit() {
    const enabled = this.config.get<string>('ENABLE_REFUND_RETRY_WORKER', 'true') === 'true';
    if (!enabled) {
      return;
    }

    const intervalMs = Number(this.config.get('REFUND_RETRY_SCAN_INTERVAL_MS', 60_000));
    const safeInterval = Number.isFinite(intervalMs) && intervalMs >= 10_000 ? intervalMs : 60_000;

    this.refundRetryTimer = setInterval(() => {
      void this.retryPendingRefunds();
    }, safeInterval);

    this.refundRetryTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.refundRetryTimer) {
      clearInterval(this.refundRetryTimer);
      this.refundRetryTimer = null;
    }
  }

  async createReturn(userId: string, dto: CreateReturnDto, idempotencyKey?: string) {
    return this.withIdempotency({
      key: idempotencyKey,
      actor: `USER:${userId}`,
      route: 'POST:/returns',
      payload: dto,
      handler: async () => {
        const policy = await this.getReturnPolicyRecord();

        if (!policy.returnsEnabled) {
          throw new BadRequestException('Returns are currently disabled. Please contact support.');
        }

        const created = await this.prisma.$transaction(
          async (tx) => {
            const order = await tx.order.findFirst({
              where: this.buildOrderReferenceWhere(dto.orderId, userId),
              include: {
                items: {
                  include: {
                    product: {
                      select: {
                        id: true,
                        title: true,
                        category: true,
                      },
                    },
                  },
                },
                payments: {
                  orderBy: { createdAt: 'desc' },
                },
                statusHistory: {
                  where: { status: OrderStatus.DELIVERED },
                  orderBy: { timestamp: 'desc' },
                  take: 1,
                },
              },
            });

            if (!order) {
              throw new NotFoundException('Order not found');
            }

            if (order.status !== OrderStatus.DELIVERED) {
              throw new BadRequestException('Return can only be requested for delivered orders');
            }

            this.validateReturnWindow(order.statusHistory?.[0]?.timestamp ?? order.updatedAt, policy.returnWindowDays);
            this.validateDuplicateRequestedItems(dto.items);
            await this.enforceUserReturnVelocityLimitTx(tx, userId);

            const itemById = new Map(order.items.map((item) => [item.id, item]));
            const requestedItemIds = dto.items.map((item) => item.orderItemId);

            const overlapping = await tx.returnCase.findFirst({
              where: {
                userId,
                orderId: order.id,
                status: { in: ACTIVE_RETURN_STATUSES },
                items: { some: { orderItemId: { in: requestedItemIds } } },
              },
              select: { id: true },
            });

            if (overlapping) {
              throw new ConflictException(
                'A return request for one or more selected items is already in progress',
              );
            }

            let refundableAmountMinor = BigInt(0);

            for (const item of dto.items) {
              const orderItem = itemById.get(item.orderItemId);
              if (!orderItem) {
                throw new BadRequestException(`Order item ${item.orderItemId} does not belong to this order`);
              }

              if (item.quantity <= 0 || item.quantity > orderItem.quantity) {
                throw new BadRequestException(
                  `Invalid quantity for item ${item.orderItemId}. Requested ${item.quantity}, purchased ${orderItem.quantity}`,
                );
              }

              const previousQtyAggregate = await tx.returnItem.aggregate({
                where: {
                  orderItemId: orderItem.id,
                  returnCase: {
                    userId,
                    status: { not: ReturnStatus.REJECTED },
                  },
                },
                _sum: { quantity: true },
              });

              const previousRequestedQty = Number(previousQtyAggregate._sum.quantity ?? 0);
              if (previousRequestedQty + item.quantity > orderItem.quantity) {
                throw new BadRequestException(
                  `Return quantity exceeds purchased quantity for item ${item.orderItemId}`,
                );
              }

              const unitMinor = this.toMinorFromDecimal(
                Number(orderItem.priceAtPurchase) - Number(orderItem.discountAtPurchase),
              );
              refundableAmountMinor += unitMinor * BigInt(item.quantity);
            }

            const selectedRefundMethod = dto.refundMethodId
              ? await tx.refundMethod.findFirst({
                where: {
                  id: dto.refundMethodId,
                  userId,
                },
              })
              : null;

            if (dto.refundMethodId && !selectedRefundMethod) {
              throw new BadRequestException('Selected refund method was not found for this user');
            }

            const requiresRefundMethod =
              dto.resolutionType === ResolutionType.REFUND &&
              order.paymentMethod === PaymentMethod.COD &&
              refundableAmountMinor > BigInt(0);

            if (requiresRefundMethod) {
              if (!selectedRefundMethod) {
                throw new BadRequestException('COD refunds require a saved refund method');
              }

              if (!selectedRefundMethod.isVerified) {
                throw new BadRequestException('Selected refund method must be verified before refund');
              }
            }

            const risk = await this.calculateRiskScoreTx(tx, {
              userId,
              order,
              requestedItems: dto.items,
              selectedRefundMethod,
            });

            const returnReason = dto.reason?.trim() || 'Return requested by customer';
            const effectiveRefundMethodId =
              order.paymentMethod === PaymentMethod.COD ? selectedRefundMethod?.id : undefined;

            const created = await tx.returnCase.create({
              data: {
                orderId: order.id,
                userId,
                status: ReturnStatus.REQUESTED,
                reason: returnReason,
                resolutionType: dto.resolutionType,
                riskScore: new Prisma.Decimal(risk.score.toFixed(4)),
                riskBucket: risk.bucket,
                isFlagged: risk.isFlagged,
                refundableAmountMinor,
                refundMethodId: effectiveRefundMethodId,
              },
            });

            await tx.returnItem.createMany({
              data: dto.items.map((item) => ({
                returnId: created.id,
                orderItemId: item.orderItemId,
                quantity: item.quantity,
                condition: item.condition,
              })),
            });

            await tx.returnStatusHistory.create({
              data: {
                returnId: created.id,
                fromStatus: null,
                toStatus: ReturnStatus.REQUESTED,
                note: returnReason,
                actor: `USER:${userId}`,
              },
            });

            await this.transitionReturnStatusTx(
              tx,
              created.id,
              ReturnStatus.UNDER_REVIEW,
              'SYSTEM',
              'Automated risk triage started',
              ReturnStatus.REQUESTED,
            );

            if (risk.bucket === ReturnRiskBucket.LOW && !risk.isFlagged) {
              await this.transitionReturnStatusTx(
                tx,
                created.id,
                ReturnStatus.APPROVED,
                'SYSTEM',
                'Auto-approved by low-risk policy',
                ReturnStatus.UNDER_REVIEW,
              );
            }

            await this.updateUserRiskProfileTx(tx, userId, risk.isFlagged);

            // Auto-save refund method as default when user opts in and policy allows
            if (dto.savePaymentDetails && policy.savePaymentDetails && selectedRefundMethod) {
              if (!selectedRefundMethod.isDefault) {
                await tx.refundMethod.updateMany({
                  where: { userId, isDefault: true, id: { not: selectedRefundMethod.id } },
                  data: { isDefault: false },
                });
                await tx.refundMethod.update({
                  where: { id: selectedRefundMethod.id },
                  data: { isDefault: true },
                });
              }
            }

            await this.logAuditTx(tx, {
              entityType: 'RETURN',
              entityId: created.id,
              action: 'CREATE',
              performedBy: `USER:${userId}`,
              metadata: {
                orderId: order.id,
                requestedItems: dto.items,
                resolutionType: dto.resolutionType,
                riskScore: risk.score,
                riskBucket: risk.bucket,
                isFlagged: risk.isFlagged,
                refundableAmountMinor: refundableAmountMinor.toString(),
                savedPaymentDetails: Boolean(dto.savePaymentDetails && policy.savePaymentDetails && selectedRefundMethod),
              },
            });

            return created.id;
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          },
        );

        return this.getReturnById(userId, created);
      },
    });
  }

  async addEvidence(userId: string, returnId: string, dto: CreateReturnEvidenceDto) {
    const returnCase = await this.prisma.returnCase.findFirst({
      where: { id: returnId, userId },
      select: { id: true, status: true },
    });

    if (!returnCase) {
      throw new NotFoundException('Return not found');
    }

    if (
      returnCase.status === ReturnStatus.REJECTED ||
      returnCase.status === ReturnStatus.REFUND_COMPLETED
    ) {
      throw new BadRequestException('Evidence cannot be uploaded for finalized return state');
    }

    this.validateEvidencePayload(dto);

    const maxEvidenceFiles = Number(this.config.get('RETURN_MAX_EVIDENCE_FILES', 8));
    const existingCount = await this.prisma.returnEvidence.count({ where: { returnId } });
    if (existingCount >= maxEvidenceFiles) {
      throw new BadRequestException(`Maximum ${maxEvidenceFiles} evidence files are allowed per return`);
    }

    const created = await this.prisma.returnEvidence.create({
      data: {
        returnId,
        fileUrl: dto.fileUrl,
        fileType: dto.fileType,
        fileSize: dto.fileSize,
      },
    });

    await this.logAudit({
      entityType: 'RETURN',
      entityId: returnId,
      action: 'EVIDENCE_UPLOADED',
      performedBy: `USER:${userId}`,
      metadata: {
        evidenceId: created.id,
        fileType: dto.fileType,
        fileSize: dto.fileSize ?? null,
      },
    });

    return {
      id: created.id,
      fileUrl: created.fileUrl,
      fileType: created.fileType,
      fileSize: created.fileSize,
      uploadedAt: created.uploadedAt,
    };
  }

  async submitSelfShipTracking(userId: string, returnId: string, dto: SubmitSelfShipDto) {
    const updated = await this.prisma.$transaction(
      async (tx) => {
        const returnCase = await tx.returnCase.findFirst({
          where: { id: returnId, userId },
        });

        if (!returnCase) {
          throw new NotFoundException('Return not found');
        }

        if (returnCase.status !== ReturnStatus.APPROVED) {
          throw new BadRequestException('Self-ship tracking can be submitted only for approved returns');
        }

        await tx.returnCase.update({
          where: { id: returnId },
          data: { selfShipTrackingId: dto.trackingId.trim() },
        });

        const moved = await this.transitionReturnStatusTx(
          tx,
          returnId,
          ReturnStatus.IN_TRANSIT,
          `USER:${userId}`,
          'Self-shipment initiated by customer',
          ReturnStatus.APPROVED,
        );

        await this.logAuditTx(tx, {
          entityType: 'RETURN',
          entityId: returnId,
          action: 'SELF_SHIP_SUBMITTED',
          performedBy: `USER:${userId}`,
          metadata: { trackingId: dto.trackingId.trim() },
        });

        return moved.id;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );

    return this.getReturnById(userId, updated);
  }

  async listUserReturns(userId: string) {
    const returns = await this.prisma.returnCase.findMany({
      where: { userId },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            paymentMethod: true,
            finalAmount: true,
          },
        },
        items: {
          include: {
            orderItem: {
              select: {
                id: true,
                productName: true,
                quantity: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return returns.map((entry) => ({
      id: entry.id,
      orderId: entry.orderId,
      orderNumber: entry.order?.orderNumber ?? entry.orderId,
      status: entry.status,
      resolutionType: entry.resolutionType,
      riskBucket: entry.riskBucket,
      isFlagged: entry.isFlagged,
      refundableAmountMinor: entry.refundableAmountMinor.toString(),
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      items: entry.items.map((item) => ({
        orderItemId: item.orderItemId,
        productName: item.orderItem.productName,
        quantity: item.quantity,
        condition: item.condition,
      })),
    }));
  }

  async getReturnById(userId: string, returnId: string) {
    const payload = await this.fetchReturnDetails(returnId, userId);
    if (!payload) {
      throw new NotFoundException('Return not found');
    }

    return this.mapReturnDetails(payload, false);
  }

  async getReturnByIdForAdmin(returnId: string) {
    const payload = await this.fetchReturnDetails(returnId);
    if (!payload) {
      throw new NotFoundException('Return not found');
    }

    const auditLogs = await this.prisma.auditLog.findMany({
      where: {
        entityType: 'RETURN',
        entityId: returnId,
      },
      orderBy: { timestamp: 'asc' },
    });

    return {
      ...this.mapReturnDetails(payload, true),
      auditLogs,
    };
  }

  async createRefundMethod(userId: string, dto: CreateRefundMethodDto) {
    this.validateRefundMethodPayload(dto);

    const created = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.refundMethod.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const method = await tx.refundMethod.create({
        data: {
          userId,
          type: dto.type,
          accountHolderName: dto.accountHolderName?.trim(),
          upiId: dto.type === SavedRefundMethodType.UPI ? dto.upiId?.trim().toLowerCase() : null,
          accountNumber:
            dto.type === SavedRefundMethodType.BANK ? dto.accountNumber?.trim().replace(/\s+/g, '') : null,
          ifscCode: dto.type === SavedRefundMethodType.BANK ? dto.ifscCode?.trim().toUpperCase() : null,
          bankName: dto.type === SavedRefundMethodType.BANK ? dto.bankName?.trim() : null,
          isDefault: Boolean(dto.isDefault),
          isVerified: false,
        },
      });

      await this.logAuditTx(tx, {
        entityType: 'REFUND_METHOD',
        entityId: method.id,
        action: 'CREATE',
        performedBy: `USER:${userId}`,
        metadata: {
          type: method.type,
          isDefault: method.isDefault,
        },
      });

      return method;
    });

    return this.maskRefundMethod(created);
  }

  async listRefundMethods(userId: string) {
    const methods = await this.prisma.refundMethod.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });

    return methods.map((method) => this.maskRefundMethod(method));
  }

  async updateRefundMethod(userId: string, refundMethodId: string, dto: UpdateRefundMethodDto) {
    const existing = await this.prisma.refundMethod.findFirst({
      where: { id: refundMethodId, userId },
    });

    if (!existing) {
      throw new NotFoundException('Refund method not found');
    }

    const merged: CreateRefundMethodDto = {
      type: dto.type ?? existing.type,
      upiId: dto.upiId ?? existing.upiId ?? undefined,
      accountNumber: dto.accountNumber ?? existing.accountNumber ?? undefined,
      ifscCode: dto.ifscCode ?? existing.ifscCode ?? undefined,
      isDefault: dto.isDefault,
    };

    this.validateRefundMethodPayload(merged);

    const sensitiveChanged =
      (dto.upiId !== undefined && dto.upiId !== existing.upiId) ||
      (dto.accountNumber !== undefined && dto.accountNumber !== existing.accountNumber) ||
      (dto.ifscCode !== undefined && dto.ifscCode !== existing.ifscCode) ||
      (dto.type !== undefined && dto.type !== existing.type);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.refundMethod.updateMany({
          where: { userId, isDefault: true, id: { not: refundMethodId } },
          data: { isDefault: false },
        });
      }

      const method = await tx.refundMethod.update({
        where: { id: refundMethodId },
        data: {
          type: merged.type,
          upiId:
            merged.type === SavedRefundMethodType.UPI
              ? merged.upiId?.trim().toLowerCase() ?? null
              : null,
          accountNumber:
            merged.type === SavedRefundMethodType.BANK
              ? merged.accountNumber?.trim().replace(/\s+/g, '') ?? null
              : null,
          ifscCode:
            merged.type === SavedRefundMethodType.BANK
              ? merged.ifscCode?.trim().toUpperCase() ?? null
              : null,
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(sensitiveChanged ? { isVerified: false } : {}),
        },
      });

      await this.logAuditTx(tx, {
        entityType: 'REFUND_METHOD',
        entityId: refundMethodId,
        action: 'UPDATE',
        performedBy: `USER:${userId}`,
        metadata: {
          sensitiveChanged,
          isDefault: method.isDefault,
        },
      });

      return method;
    });

    return this.maskRefundMethod(updated);
  }

  async deleteRefundMethod(userId: string, refundMethodId: string) {
    const existing = await this.prisma.refundMethod.findFirst({
      where: { id: refundMethodId, userId },
    });

    if (!existing) {
      throw new NotFoundException('Refund method not found');
    }

    const activeUsage = await this.prisma.returnCase.count({
      where: {
        userId,
        refundMethodId,
        status: { in: ACTIVE_RETURN_STATUSES },
      },
    });

    if (activeUsage > 0) {
      throw new BadRequestException('Refund method is locked by active return requests');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.refundMethod.delete({ where: { id: refundMethodId } });
      await this.logAuditTx(tx, {
        entityType: 'REFUND_METHOD',
        entityId: refundMethodId,
        action: 'DELETE',
        performedBy: `USER:${userId}`,
        metadata: {
          type: existing.type,
        },
      });
    });

    return { id: refundMethodId, deleted: true };
  }

  async listAdminReturns(query: AdminReturnQueryDto) {
    const where: Prisma.ReturnCaseWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.riskBucket ? { riskBucket: query.riskBucket } : {}),
      ...(query.isFlagged !== undefined ? { isFlagged: query.isFlagged } : {}),
      ...(query.dateFrom || query.dateTo
        ? {
          createdAt: {
            ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
            ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
          },
        }
        : {}),
      ...(query.search?.trim()
        ? {
          OR: [
            { id: { contains: query.search.trim(), mode: 'insensitive' } },
            { orderId: { contains: query.search.trim(), mode: 'insensitive' } },
            { userId: { contains: query.search.trim(), mode: 'insensitive' } },
            { order: { orderNumber: { contains: query.search.trim(), mode: 'insensitive' } } },
          ],
        }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.returnCase.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
            },
          },
          order: {
            select: {
              id: true,
              orderNumber: true,
              paymentMethod: true,
              finalAmount: true,
              refunds: {
                select: {
                  amount: true,
                  status: true,
                },
              },
            },
          },
          items: {
            include: {
              orderItem: {
                select: {
                  id: true,
                  productName: true,
                },
              },
            },
          },
          refundTransaction: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.returnCase.count({ where }),
    ]);

    return {
      items: items.map((item) => ({
        id: item.id,
        orderId: item.orderId,
        orderNumber: item.order?.orderNumber ?? item.orderId,
        userId: item.userId,
        user: item.user,
        status: item.status,
        resolutionType: item.resolutionType,
        riskScore: Number(item.riskScore),
        riskBucket: item.riskBucket,
        isFlagged: item.isFlagged,
        refundableAmountMinor: this
          .resolveRefundableAmountMinor(item.refundableAmountMinor, item.order?.refunds ?? [])
          .toString(),
        refundTransactionStatus: item.refundTransaction?.status ?? null,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        items: item.items.map((line) => ({
          orderItemId: line.orderItemId,
          productName: line.orderItem.productName,
          quantity: line.quantity,
          condition: line.condition,
        })),
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        pages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async approveReturn(adminId: string, returnId: string, dto: AdminReturnDecisionDto) {
    return this.transitionWithAdminAction(
      adminId,
      returnId,
      ReturnStatus.APPROVED,
      ReturnStatus.UNDER_REVIEW,
      dto.note?.trim() || 'Approved by admin',
      'APPROVE',
    );
  }

  async rejectReturn(adminId: string, returnId: string, dto: AdminReturnDecisionDto) {
    return this.transitionWithAdminAction(
      adminId,
      returnId,
      ReturnStatus.REJECTED,
      ReturnStatus.UNDER_REVIEW,
      dto.note?.trim() || 'Rejected by admin',
      'REJECT',
    );
  }

  async schedulePickup(adminId: string, returnId: string, dto: AdminReturnPickupDto) {
    const resultId = await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.returnCase.findUnique({ where: { id: returnId } });
        if (!existing) {
          throw new NotFoundException('Return not found');
        }

        if (existing.status !== ReturnStatus.APPROVED) {
          throw new BadRequestException('Pickup can only be scheduled for approved returns');
        }

        await tx.returnCase.update({
          where: { id: returnId },
          data: {
            pickupTrackingId: dto.trackingId.trim(),
          },
        });

        await this.transitionReturnStatusTx(
          tx,
          returnId,
          ReturnStatus.PICKUP_SCHEDULED,
          `ADMIN:${adminId}`,
          dto.note?.trim() || 'Pickup scheduled',
          ReturnStatus.APPROVED,
        );

        if (dto.markInTransit !== false) {
          await this.transitionReturnStatusTx(
            tx,
            returnId,
            ReturnStatus.IN_TRANSIT,
            `ADMIN:${adminId}`,
            'Pickup confirmed and return moved in transit',
            ReturnStatus.PICKUP_SCHEDULED,
          );
        }

        await this.logAuditTx(tx, {
          entityType: 'RETURN',
          entityId: returnId,
          action: 'PICKUP',
          performedBy: `ADMIN:${adminId}`,
          metadata: {
            trackingId: dto.trackingId.trim(),
            markInTransit: dto.markInTransit !== false,
          },
        });

        return returnId;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );

    return this.getReturnByIdForAdmin(resultId);
  }

  async markReceived(adminId: string, returnId: string, dto: AdminMarkReceivedDto) {
    return this.transitionWithAdminAction(
      adminId,
      returnId,
      ReturnStatus.RECEIVED,
      ReturnStatus.IN_TRANSIT,
      dto.note?.trim() || 'Return received at warehouse',
      'MARK_RECEIVED',
    );
  }

  async initiateRefund(
    adminId: string,
    returnId: string,
    dto: AdminInitiateReturnRefundDto,
    idempotencyKey?: string,
  ) {
    return this.withIdempotency({
      key: idempotencyKey,
      actor: `ADMIN:${adminId}`,
      route: `POST:/admin/returns/${returnId}/initiate-refund`,
      payload: dto,
      handler: async () => {
        const txRecord = await this.prisma.$transaction(
          async (tx) => {
            const returnCase = await tx.returnCase.findUnique({
              where: { id: returnId },
              include: {
                order: {
                  include: {
                    payments: {
                      orderBy: { createdAt: 'desc' },
                    },
                    refunds: {
                      where: {
                        status: {
                          in: [RefundStatus.REQUESTED, RefundStatus.PROCESSED],
                        },
                      },
                      orderBy: { initiatedAt: 'desc' },
                      select: {
                        amount: true,
                        status: true,
                        metadata: true,
                        initiatedAt: true,
                      },
                    },
                  },
                },
                refundMethod: true,
                refundTransaction: true,
              },
            });

            if (!returnCase) {
              throw new NotFoundException('Return not found');
            }

            if (returnCase.resolutionType !== ResolutionType.REFUND) {
              throw new BadRequestException('Replacement returns are not eligible for refund initiation');
            }

            if (
              returnCase.status !== ReturnStatus.RECEIVED &&
              returnCase.status !== ReturnStatus.REFUND_INITIATED &&
              returnCase.status !== ReturnStatus.REFUND_COMPLETED
            ) {
              throw new BadRequestException('Return must be in RECEIVED state before initiating refund');
            }

            const paidPayment = returnCase.order.payments.find(
              (payment) =>
                payment.status === PaymentStatus.PAID || payment.status === PaymentStatus.REFUNDED,
            );

            if (!paidPayment) {
              throw new BadRequestException('No captured payment found for refund initiation');
            }

            const defaultAmountMinor = this.resolveRefundableAmountMinor(
              returnCase.refundableAmountMinor,
              returnCase.order.refunds,
            );
            const requestedAmountMinor = dto.overrideAmountMinor
              ? BigInt(dto.overrideAmountMinor)
              : defaultAmountMinor;

            if (requestedAmountMinor <= BigInt(0)) {
              throw new BadRequestException('Refund amount must be greater than zero');
            }

            if (requestedAmountMinor > defaultAmountMinor) {
              throw new BadRequestException('Refund amount override exceeds computed refundable amount');
            }

            let methodType: RefundMethodType = RefundMethodType.ORIGINAL;
            let methodId: string | null = null;
            let resolvedRefundMethod = returnCase.refundMethod;
            let resolvedRefundMethodId = returnCase.refundMethodId;

            if (returnCase.order.paymentMethod === PaymentMethod.COD) {
              if (!resolvedRefundMethodId || !resolvedRefundMethod) {
                const destinationFromRefunds = this.extractRefundDestinationFromRefunds(
                  returnCase.order.refunds,
                );

                if (destinationFromRefunds) {
                  const hydratedMethod = await this.upsertRefundMethodFromDestinationTx(
                    tx,
                    returnCase.userId,
                    destinationFromRefunds,
                  );

                  resolvedRefundMethod = hydratedMethod;
                  resolvedRefundMethodId = hydratedMethod.id;

                  if (returnCase.refundMethodId !== hydratedMethod.id) {
                    await tx.returnCase.update({
                      where: { id: returnCase.id },
                      data: { refundMethodId: hydratedMethod.id },
                    });
                  }
                }
              }

              if (!resolvedRefundMethodId || !resolvedRefundMethod) {
                throw new BadRequestException(
                  'COD refund requires payout details. Ask customer to submit UPI or bank details.',
                );
              }

              methodType =
                resolvedRefundMethod.type === SavedRefundMethodType.BANK
                  ? RefundMethodType.BANK
                  : RefundMethodType.UPI;
              methodId = resolvedRefundMethodId;

              const methodUpdatedRecently =
                Date.now() - resolvedRefundMethod.updatedAt.getTime() <= 24 * 60 * 60 * 1000;
              if (methodUpdatedRecently || !resolvedRefundMethod.isVerified) {
                await tx.returnCase.update({
                  where: { id: returnCase.id },
                  data: {
                    isFlagged: true,
                    riskBucket: ReturnRiskBucket.HIGH,
                  },
                });
              }
            }

            if (returnCase.refundTransaction?.status === RefundTxStatus.SUCCESS) {
              if (returnCase.status !== ReturnStatus.REFUND_COMPLETED) {
                await this.transitionReturnStatusTx(
                  tx,
                  returnCase.id,
                  ReturnStatus.REFUND_COMPLETED,
                  'SYSTEM',
                  'Refund transaction already marked success',
                  ReturnStatus.REFUND_INITIATED,
                );
              }

              return returnCase.refundTransaction;
            }

            if (returnCase.status === ReturnStatus.RECEIVED) {
              await this.transitionReturnStatusTx(
                tx,
                returnCase.id,
                ReturnStatus.REFUND_INITIATED,
                `ADMIN:${adminId}`,
                dto.reason?.trim() || 'Refund initiated by admin',
                ReturnStatus.RECEIVED,
              );
            }

            let refundTx = returnCase.refundTransaction;
            if (!refundTx) {
              refundTx = await tx.refundTransaction.create({
                data: {
                  returnId: returnCase.id,
                  paymentId: paidPayment.id,
                  amountMinor: requestedAmountMinor,
                  status: RefundTxStatus.INITIATED,
                  idempotencyKey:
                    idempotencyKey?.trim() || `ret_ref_${returnCase.id}_${randomUUID()}`,
                  refundMethodType: methodType,
                  refundMethodId: methodId,
                },
              });
            } else if (refundTx.status === RefundTxStatus.FAILED) {
              refundTx = await tx.refundTransaction.update({
                where: { id: refundTx.id },
                data: {
                  status: RefundTxStatus.INITIATED,
                  amountMinor: requestedAmountMinor,
                  refundMethodType: methodType,
                  refundMethodId: methodId,
                  errorCode: null,
                  errorMessage: null,
                },
              });
            }

            await tx.returnCase.update({
              where: { id: returnCase.id },
              data: { refundableAmountMinor: requestedAmountMinor },
            });

            await this.logAuditTx(tx, {
              entityType: 'RETURN',
              entityId: returnCase.id,
              action: 'REFUND_INITIATED',
              performedBy: `ADMIN:${adminId}`,
              metadata: {
                refundTransactionId: refundTx.id,
                paymentId: paidPayment.id,
                amountMinor: requestedAmountMinor.toString(),
                refundMethodType: methodType,
                refundMethodId: methodId,
                reason: dto.reason?.trim() ?? null,
              },
            });

            return refundTx;
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            maxWait: 10_000,
            timeout: 20_000,
          },
        );

        void this.processRefundTransaction(txRecord.id);
        return {
          refundTransactionId: txRecord.id,
          status: txRecord.status,
          amountMinor: txRecord.amountMinor.toString(),
          idempotencyKey: txRecord.idempotencyKey,
        };
      },
    });
  }

  async getReturnMetrics() {
    const [
      totalReturns,
      totalOrders,
      flaggedReturns,
      totalRefundAttempts,
      successfulRefunds,
      topReturned,
    ] = await Promise.all([
      this.prisma.returnCase.count(),
      this.prisma.order.count(),
      this.prisma.returnCase.count({ where: { isFlagged: true } }),
      this.prisma.refundTransaction.count(),
      this.prisma.refundTransaction.count({ where: { status: RefundTxStatus.SUCCESS } }),
      this.prisma.returnItem.groupBy({
        by: ['orderItemId'],
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 5,
      }),
    ]);

    const successfulTx = await this.prisma.refundTransaction.findMany({
      where: { status: RefundTxStatus.SUCCESS },
      select: { createdAt: true, updatedAt: true },
    });

    const avgRefundTimeMs =
      successfulTx.length === 0
        ? 0
        :
        successfulTx.reduce((sum, item) => sum + (item.updatedAt.getTime() - item.createdAt.getTime()), 0) /
        successfulTx.length;

    const topOrderItemIds = topReturned.map((item) => item.orderItemId);
    const topOrderItems = topOrderItemIds.length
      ? await this.prisma.orderItem.findMany({
        where: { id: { in: topOrderItemIds } },
        select: {
          id: true,
          productId: true,
          productName: true,
        },
      })
      : [];

    const topProductMap = new Map(topOrderItems.map((item) => [item.id, item]));

    return {
      returnRate: totalOrders > 0 ? Number((totalReturns / totalOrders).toFixed(4)) : 0,
      fraudRate: totalReturns > 0 ? Number((flaggedReturns / totalReturns).toFixed(4)) : 0,
      refundSuccessRate:
        totalRefundAttempts > 0 ? Number((successfulRefunds / totalRefundAttempts).toFixed(4)) : 0,
      avgRefundTimeMs: Math.round(avgRefundTimeMs),
      topReturnedProducts: topReturned.map((entry) => {
        const orderItem = topProductMap.get(entry.orderItemId);
        return {
          orderItemId: entry.orderItemId,
          productId: orderItem?.productId ?? null,
          productName: orderItem?.productName ?? 'Unknown Product',
          returnedQuantity: Number(entry._sum.quantity ?? 0),
        };
      }),
    };
  }

  async getReturnPolicy() {
    const record = await this.getReturnPolicyRecord();
    return {
      returnsEnabled: record.returnsEnabled,
      returnWindowDays: record.returnWindowDays,
      savePaymentDetails: record.savePaymentDetails,
      updatedAt: record.updatedAt,
    };
  }

  async updateReturnPolicy(dto: UpdateReturnPolicyDto) {
    const data: Record<string, unknown> = {};
    if (dto.returnsEnabled !== undefined) data.returnsEnabled = dto.returnsEnabled;
    if (dto.returnWindowDays !== undefined) data.returnWindowDays = dto.returnWindowDays;
    if (dto.savePaymentDetails !== undefined) data.savePaymentDetails = dto.savePaymentDetails;

    const updated = await this.prisma.returnPolicy.upsert({
      where: { id: 'default' },
      update: data,
      create: {
        id: 'default',
        returnsEnabled: dto.returnsEnabled ?? true,
        returnWindowDays: dto.returnWindowDays ?? 7,
        savePaymentDetails: dto.savePaymentDetails ?? true,
      },
    });

    return {
      returnsEnabled: updated.returnsEnabled,
      returnWindowDays: updated.returnWindowDays,
      savePaymentDetails: updated.savePaymentDetails,
      updatedAt: updated.updatedAt,
    };
  }

  private async getReturnPolicyRecord() {
    const record = await this.prisma.returnPolicy.findUnique({
      where: { id: 'default' },
    });

    if (record) {
      return record;
    }

    // Fallback: seed from env vars on first access
    const windowDays = Number(this.config.get('ORDER_RETURN_WINDOW_DAYS', 7));
    return this.prisma.returnPolicy.upsert({
      where: { id: 'default' },
      update: {},
      create: {
        id: 'default',
        returnsEnabled: true,
        returnWindowDays: Number.isFinite(windowDays) && windowDays > 0 ? windowDays : 7,
        savePaymentDetails: true,
      },
    });
  }

  private async transitionWithAdminAction(
    adminId: string,
    returnId: string,
    nextStatus: ReturnStatus,
    expectedCurrentStatus: ReturnStatus,
    note: string,
    action: string,
  ) {
    const updatedId = await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.returnCase.findUnique({ where: { id: returnId } });
        if (!existing) {
          throw new NotFoundException('Return not found');
        }

        await this.transitionReturnStatusTx(
          tx,
          returnId,
          nextStatus,
          `ADMIN:${adminId}`,
          note,
          expectedCurrentStatus,
        );

        await this.logAuditTx(tx, {
          entityType: 'RETURN',
          entityId: returnId,
          action,
          performedBy: `ADMIN:${adminId}`,
          metadata: { note },
        });

        return returnId;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );

    return this.getReturnByIdForAdmin(updatedId);
  }

  private async fetchReturnDetails(returnId: string, userId?: string) {
    return this.prisma.returnCase.findFirst({
      where: {
        id: returnId,
        ...(userId ? { userId } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
          },
        },
        order: {
          select: {
            id: true,
            orderNumber: true,
            paymentMethod: true,
            paymentStatus: true,
            status: true,
            finalAmount: true,
            refunds: {
              where: {
                status: {
                  in: [RefundStatus.REQUESTED, RefundStatus.PROCESSED],
                },
              },
              orderBy: { initiatedAt: 'desc' },
              select: {
                amount: true,
                status: true,
                metadata: true,
                initiatedAt: true,
              },
            },
          },
        },
        items: {
          include: {
            orderItem: {
              select: {
                id: true,
                productName: true,
                quantity: true,
                priceAtPurchase: true,
                discountAtPurchase: true,
              },
            },
          },
        },
        evidence: {
          orderBy: { uploadedAt: 'asc' },
        },
        refundMethod: true,
        refundTransaction: true,
        statusHistory: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  private async transitionReturnStatusTx(
    tx: Prisma.TransactionClient,
    returnId: string,
    nextStatus: ReturnStatus,
    actor: string,
    note?: string,
    expectedCurrentStatus?: ReturnStatus,
  ) {
    const existing = await tx.returnCase.findUnique({ where: { id: returnId } });
    if (!existing) {
      throw new NotFoundException('Return not found');
    }

    if (expectedCurrentStatus && existing.status !== expectedCurrentStatus) {
      throw new ConflictException(
        `Return is currently in ${existing.status}. Expected ${expectedCurrentStatus}.`,
      );
    }

    if (existing.status === nextStatus) {
      return existing;
    }

    if (!canTransitionReturnStatus(existing.status, nextStatus)) {
      throw new BadRequestException(`Invalid return status transition: ${existing.status} -> ${nextStatus}`);
    }

    const updated = await tx.returnCase.update({
      where: { id: returnId },
      data: {
        status: nextStatus,
        version: { increment: 1 },
      },
    });

    await tx.returnStatusHistory.create({
      data: {
        returnId,
        fromStatus: existing.status,
        toStatus: nextStatus,
        note,
        actor,
      },
    });

    return updated;
  }

  private mapReturnDetails(payload: Awaited<ReturnType<ReturnsService['fetchReturnDetails']>>, isAdmin: boolean) {
    if (!payload) {
      return null;
    }

    const refundableAmountMinor = this.resolveRefundableAmountMinor(
      payload.refundableAmountMinor,
      payload.order?.refunds ?? [],
    );
    const refundDestination = this.resolveRefundDestination(payload.refundMethod, payload.order?.refunds ?? []);

    return {
      id: payload.id,
      orderId: payload.orderId,
      orderNumber: payload.order?.orderNumber ?? payload.orderId,
      userId: payload.userId,
      ...(isAdmin ? { user: payload.user } : {}),
      status: payload.status,
      resolutionType: payload.resolutionType,
      reason: payload.reason,
      riskScore: Number(payload.riskScore),
      riskBucket: payload.riskBucket,
      isFlagged: payload.isFlagged,
      refundableAmountMinor: refundableAmountMinor.toString(),
      pickupTrackingId: payload.pickupTrackingId,
      selfShipTrackingId: payload.selfShipTrackingId,
      createdAt: payload.createdAt,
      updatedAt: payload.updatedAt,
      order: payload.order
        ? {
          id: payload.order.id,
          orderNumber: payload.order.orderNumber,
          paymentMethod: payload.order.paymentMethod,
          paymentStatus: payload.order.paymentStatus,
          status: payload.order.status,
          finalAmount: payload.order.finalAmount,
        }
        : undefined,
      items: payload.items.map((item) => ({
        id: item.id,
        orderItemId: item.orderItemId,
        productName: item.orderItem.productName,
        requestedQuantity: item.quantity,
        purchasedQuantity: item.orderItem.quantity,
        condition: item.condition,
      })),
      evidence: payload.evidence,
      refundMethod: payload.refundMethod ? this.maskRefundMethod(payload.refundMethod) : null,
      refundDestination,
      refundTransaction: payload.refundTransaction
        ? {
          id: payload.refundTransaction.id,
          status: payload.refundTransaction.status,
          amountMinor: payload.refundTransaction.amountMinor.toString(),
          gatewayReferenceId: payload.refundTransaction.gatewayReferenceId,
          refundMethodType: payload.refundTransaction.refundMethodType,
          attemptCount: payload.refundTransaction.attemptCount,
          errorCode: payload.refundTransaction.errorCode,
          errorMessage: payload.refundTransaction.errorMessage,
          createdAt: payload.refundTransaction.createdAt,
          updatedAt: payload.refundTransaction.updatedAt,
        }
        : null,
      timeline: payload.statusHistory.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        note: entry.note,
        actor: entry.actor,
        createdAt: entry.createdAt,
      })),
    };
  }

  private resolveRefundableAmountMinor(
    currentMinor: bigint,
    refunds: Array<{ amount: Prisma.Decimal; status?: RefundStatus }>,
  ) {
    if (currentMinor > BigInt(0)) {
      return currentMinor;
    }

    let fallbackMinor = BigInt(0);
    for (const refund of refunds) {
      if (
        refund.status &&
        refund.status !== RefundStatus.REQUESTED &&
        refund.status !== RefundStatus.PROCESSED
      ) {
        continue;
      }

      fallbackMinor += this.toMinorFromDecimal(Number(refund.amount));
    }

    return fallbackMinor > BigInt(0) ? fallbackMinor : currentMinor;
  }

  private resolveRefundDestination(
    refundMethod:
      | {
        id: string;
        type: SavedRefundMethodType;
        upiId: string | null;
        accountNumber: string | null;
        ifscCode: string | null;
        isDefault: boolean;
        isVerified: boolean;
        createdAt: Date;
        updatedAt: Date;
      }
      | null
      | undefined,
    refunds: Array<{ metadata: Prisma.JsonValue | null }>,
  ): ResolvedRefundDestination | null {
    if (refundMethod) {
      return {
        source: 'REFUND_METHOD',
        method: refundMethod.type === SavedRefundMethodType.BANK ? 'BANK' : 'UPI',
        upiId: refundMethod.upiId ? this.maskUpi(refundMethod.upiId) : undefined,
        bankAccountNumber: refundMethod.accountNumber
          ? this.maskAccountNumber(refundMethod.accountNumber)
          : undefined,
        bankIfsc: refundMethod.ifscCode || undefined,
      };
    }

    const destination = this.extractRefundDestinationFromRefunds(refunds);
    if (!destination) {
      return null;
    }

    return {
      source: 'LEGACY_REFUND_METADATA',
      method: destination.method,
      accountHolderName: destination.accountHolderName,
      upiId: destination.upiId ? this.maskUpi(destination.upiId) : undefined,
      bankAccountNumber: destination.bankAccountNumber
        ? this.maskAccountNumber(destination.bankAccountNumber)
        : undefined,
      bankIfsc: destination.bankIfsc,
      bankName: destination.bankName,
    };
  }

  private extractRefundDestinationFromRefunds(
    refunds: Array<{ metadata: Prisma.JsonValue | null }>,
  ): Omit<ResolvedRefundDestination, 'source'> | null {
    for (const refund of refunds) {
      const destination = this.extractRefundDestinationFromMetadata(refund.metadata);
      if (destination) {
        return destination;
      }
    }

    return null;
  }

  private extractRefundDestinationFromMetadata(
    metadata: Prisma.JsonValue | null | undefined,
  ): Omit<ResolvedRefundDestination, 'source'> | null {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
      return null;
    }

    const root = metadata as Record<string, unknown>;
    const rawDestination = root.refundDestination;
    if (!rawDestination || typeof rawDestination !== 'object' || Array.isArray(rawDestination)) {
      return null;
    }

    const destination = rawDestination as Record<string, unknown>;
    const method = String(destination.method ?? '')
      .trim()
      .toUpperCase();
    const accountHolderName = String(destination.accountHolderName ?? '').trim() || undefined;

    if (method === 'UPI') {
      const upiId = String(destination.upiId ?? '')
        .trim()
        .toLowerCase();

      if (!upiId) {
        return null;
      }

      return {
        method: 'UPI',
        accountHolderName,
        upiId,
      };
    }

    if (method === 'BANK') {
      const bankAccountNumber = String(
        destination.bankAccountNumber ?? destination.accountNumber ?? '',
      )
        .replace(/\s+/g, '')
        .trim();
      const bankIfsc = String(destination.bankIfsc ?? destination.ifscCode ?? destination.ifsc ?? '')
        .trim()
        .toUpperCase();
      const bankName = String(destination.bankName ?? '').trim() || undefined;

      if (!bankAccountNumber || !bankIfsc) {
        return null;
      }

      return {
        method: 'BANK',
        accountHolderName,
        bankAccountNumber,
        bankIfsc,
        bankName,
      };
    }

    return null;
  }

  private async upsertRefundMethodFromDestinationTx(
    tx: Prisma.TransactionClient,
    userId: string,
    destination: Omit<ResolvedRefundDestination, 'source'>,
  ) {
    const type =
      destination.method === 'BANK' ? SavedRefundMethodType.BANK : SavedRefundMethodType.UPI;
    const upiId =
      destination.method === 'UPI' ? destination.upiId?.trim().toLowerCase() ?? null : null;
    const accountNumber =
      destination.method === 'BANK'
        ? destination.bankAccountNumber?.trim().replace(/\s+/g, '') ?? null
        : null;
    const ifscCode =
      destination.method === 'BANK' ? destination.bankIfsc?.trim().toUpperCase() ?? null : null;

    if (type === SavedRefundMethodType.UPI && !upiId) {
      throw new BadRequestException('COD refund requires a valid UPI payout method');
    }

    if (type === SavedRefundMethodType.BANK && (!accountNumber || !ifscCode)) {
      throw new BadRequestException('COD refund requires valid bank payout details');
    }

    const existing = await tx.refundMethod.findFirst({
      where: {
        userId,
        type,
        upiId,
        accountNumber,
        ifscCode,
      },
    });

    if (existing) {
      return existing;
    }

    return tx.refundMethod.create({
      data: {
        userId,
        type,
        upiId,
        accountNumber,
        ifscCode,
        isDefault: false,
        isVerified: false,
      },
    });
  }

  private validateRefundMethodPayload(dto: CreateRefundMethodDto) {
    if (dto.type === SavedRefundMethodType.UPI) {
      if (!dto.upiId?.trim()) {
        throw new BadRequestException('upiId is required for UPI refund methods');
      }
      return;
    }

    if (!dto.accountNumber?.trim()) {
      throw new BadRequestException('accountNumber is required for bank refund methods');
    }

    if (!dto.ifscCode?.trim()) {
      throw new BadRequestException('ifscCode is required for bank refund methods');
    }
  }

  private maskRefundMethod(method: {
    id: string;
    type: SavedRefundMethodType;
    upiId: string | null;
    accountNumber: string | null;
    ifscCode: string | null;
    isDefault: boolean;
    isVerified: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: method.id,
      type: method.type,
      upiId: method.upiId ? this.maskUpi(method.upiId) : null,
      accountNumber: method.accountNumber ? this.maskAccountNumber(method.accountNumber) : null,
      ifscCode: method.ifscCode,
      isDefault: method.isDefault,
      isVerified: method.isVerified,
      createdAt: method.createdAt,
      updatedAt: method.updatedAt,
    };
  }

  private maskUpi(value: string) {
    const [handle, provider] = value.split('@');
    if (!handle || !provider) {
      return '***';
    }

    const head = handle.slice(0, Math.min(2, handle.length));
    return `${head}***@${provider}`;
  }

  private maskAccountNumber(value: string) {
    const compact = value.replace(/\s+/g, '');
    const last4 = compact.slice(-4);
    return `****${last4}`;
  }

  private validateEvidencePayload(dto: CreateReturnEvidenceDto) {
    let url: URL;
    try {
      url = new URL(dto.fileUrl);
    } catch {
      throw new BadRequestException('Evidence URL is invalid');
    }

    if (url.protocol !== 'https:') {
      throw new BadRequestException('Evidence URL must use HTTPS');
    }

    const allowedHostsRaw = this.config.get<string>('RETURN_EVIDENCE_ALLOWED_HOSTS', '');
    const allowedHosts = allowedHostsRaw
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);

    if (allowedHosts.length > 0 && !allowedHosts.includes(url.host.toLowerCase())) {
      throw new BadRequestException('Evidence URL host is not allow-listed');
    }

    const allowedTypesRaw = this.config.get<string>(
      'RETURN_EVIDENCE_ALLOWED_TYPES',
      'image/jpeg,image/png,image/webp,application/pdf',
    );
    const allowedTypes = allowedTypesRaw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean);

    if (!allowedTypes.includes(dto.fileType.toLowerCase())) {
      throw new BadRequestException('Unsupported evidence file type');
    }

    if (dto.fileSize) {
      const maxSizeMb = Number(this.config.get('RETURN_EVIDENCE_MAX_SIZE_MB', 10));
      const maxSizeBytes = maxSizeMb * 1024 * 1024;
      if (dto.fileSize > maxSizeBytes) {
        throw new BadRequestException(`Evidence file exceeds max size of ${maxSizeMb} MB`);
      }
    }
  }

  private validateReturnWindow(deliveredAt: Date, windowDays?: number) {
    const effectiveDays = windowDays ?? Number(this.config.get('ORDER_RETURN_WINDOW_DAYS', 7));
    const deadlineAt = new Date(deliveredAt.getTime() + effectiveDays * 24 * 60 * 60 * 1000);

    if (Date.now() > deadlineAt.getTime()) {
      throw new BadRequestException(
        `Return window is closed. Returns must be requested within ${effectiveDays} days of delivery`,
      );
    }
  }

  private validateDuplicateRequestedItems(items: CreateReturnDto['items']) {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.orderItemId)) {
        throw new BadRequestException(`Duplicate order item ${item.orderItemId} in return request`);
      }
      seen.add(item.orderItemId);
    }
  }

  private async enforceUserReturnVelocityLimitTx(tx: Prisma.TransactionClient, userId: string) {
    const maxReturnsInWindow = Number(this.config.get('MAX_RETURNS_PER_30D', 8));
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const recentCount = await tx.returnCase.count({
      where: {
        userId,
        createdAt: { gte: since },
      },
    });

    if (recentCount >= maxReturnsInWindow) {
      throw new BadRequestException('Return limit exceeded for current rolling window');
    }
  }

  private async calculateRiskScoreTx(
    tx: Prisma.TransactionClient,
    input: {
      userId: string;
      order: {
        finalAmount: Prisma.Decimal;
        items: Array<{ product: { category: string } | null }>;
      };
      requestedItems: Array<{ orderItemId: string; quantity: number }>;
      selectedRefundMethod: { updatedAt: Date } | null;
    },
  ) {
    const profile = await tx.userRiskProfile.findUnique({ where: { userId: input.userId } });
    const totalOrders = await tx.order.count({ where: { userId: input.userId } });
    const recentReturns = await tx.returnCase.count({
      where: {
        userId: input.userId,
        createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
      },
    });

    const userReturnRate = Number(profile?.returnRate ?? 0);
    const orderValueRisk = this.clamp(Number(input.order.finalAmount) / 20000, 0, 1);

    const categories = input.order.items
      .map((item) => String(item.product?.category || '').trim().toLowerCase())
      .filter(Boolean);

    const hasHighRiskCategory = categories.some((category) => HIGH_RISK_CATEGORIES.has(category));
    const categoryRisk = hasHighRiskCategory ? 0.9 : 0.2;

    const velocityRisk = this.clamp(recentReturns / 8, 0, 1);
    const pastFraudFlags = Number(profile?.fraudFlags ?? 0);
    const fraudFlagRisk = this.clamp(pastFraudFlags / 5, 0, 1);

    const refundMethodChangeRisk = input.selectedRefundMethod
      ? Date.now() - input.selectedRefundMethod.updatedAt.getTime() <= 24 * 60 * 60 * 1000
        ? 1
        : 0
      : 0;

    const score =
      0.25 * this.clamp(userReturnRate, 0, 1) +
      0.2 * orderValueRisk +
      0.2 * categoryRisk +
      0.2 * velocityRisk +
      0.1 * fraudFlagRisk +
      0.05 * refundMethodChangeRisk;

    const normalizedScore = this.clamp(score, 0, 1);

    const bucket =
      normalizedScore > 0.7
        ? ReturnRiskBucket.HIGH
        : normalizedScore > 0.35
          ? ReturnRiskBucket.MEDIUM
          : ReturnRiskBucket.LOW;

    return {
      score: normalizedScore,
      bucket,
      isFlagged: bucket === ReturnRiskBucket.HIGH,
      totalOrders,
    };
  }

  private async updateUserRiskProfileTx(
    tx: Prisma.TransactionClient,
    userId: string,
    incrementFraudFlags: boolean,
  ) {
    const totalOrders = await tx.order.count({ where: { userId } });

    const existing = await tx.userRiskProfile.findUnique({ where: { userId } });
    const nextTotalReturns = (existing?.totalReturns ?? 0) + 1;
    const nextReturnRate = totalOrders > 0 ? nextTotalReturns / totalOrders : 0;

    await tx.userRiskProfile.upsert({
      where: { userId },
      create: {
        userId,
        totalReturns: nextTotalReturns,
        returnRate: new Prisma.Decimal(nextReturnRate.toFixed(4)),
        fraudFlags: incrementFraudFlags ? 1 : 0,
        lastReturnDate: new Date(),
      },
      update: {
        totalReturns: nextTotalReturns,
        returnRate: new Prisma.Decimal(nextReturnRate.toFixed(4)),
        fraudFlags: incrementFraudFlags
          ? { increment: 1 }
          : existing?.fraudFlags ?? 0,
        lastReturnDate: new Date(),
      },
    });
  }

  private async processRefundTransaction(refundTransactionId: string) {
    const maxAttempts = Number(this.config.get('MAX_REFUND_RETRY_ATTEMPTS', 5));
    const safeMaxAttempts = Number.isFinite(maxAttempts) && maxAttempts >= 1 ? maxAttempts : 5;
    const now = new Date();
    const lockUntil = new Date(now.getTime() + 2 * 60 * 1000);

    const claim = await this.prisma.refundTransaction.updateMany({
      where: {
        id: refundTransactionId,
        status: { in: [RefundTxStatus.INITIATED, RefundTxStatus.FAILED] },
        attemptCount: { lt: safeMaxAttempts },
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
      },
      data: {
        nextRetryAt: lockUntil,
        attemptCount: { increment: 1 },
      },
    });

    if (claim.count === 0) {
      return;
    }

    const txRecord = await this.prisma.refundTransaction.findUnique({
      where: { id: refundTransactionId },
      include: {
        payment: true,
        returnCase: {
          include: {
            order: true,
            refundMethod: true,
          },
        },
      },
    });

    if (!txRecord) {
      return;
    }

    try {
      const gatewayResult = await this.executeGatewayRefund(txRecord);

      await this.prisma.$transaction(
        async (tx) => {
          await tx.refundTransaction.update({
            where: { id: txRecord.id },
            data: {
              status: RefundTxStatus.SUCCESS,
              gatewayReferenceId: gatewayResult.referenceId,
              errorCode: null,
              errorMessage: null,
              nextRetryAt: null,
            },
          });

          const latestReturn = await tx.returnCase.findUnique({ where: { id: txRecord.returnId } });
          if (!latestReturn) {
            return;
          }

          if (latestReturn.status === ReturnStatus.REFUND_INITIATED) {
            await this.transitionReturnStatusTx(
              tx,
              latestReturn.id,
              ReturnStatus.REFUND_COMPLETED,
              'SYSTEM',
              'Refund confirmed by payout processor',
              ReturnStatus.REFUND_INITIATED,
            );
          }

          const isOrderFullyRefunded =
            Number(txRecord.amountMinor) >= Math.round(Number(txRecord.returnCase.order.finalAmount) * 100);

          await tx.order.update({
            where: { id: txRecord.returnCase.orderId },
            data: {
              ...(isOrderFullyRefunded ? { status: OrderStatus.REFUNDED } : {}),
              ...(isOrderFullyRefunded ? { paymentStatus: OrderPaymentStatus.PAID } : {}),
            },
          });

          await this.logAuditTx(tx, {
            entityType: 'RETURN',
            entityId: txRecord.returnId,
            action: 'REFUND_SUCCESS',
            performedBy: 'SYSTEM',
            metadata: {
              refundTransactionId: txRecord.id,
              gatewayReferenceId: gatewayResult.referenceId,
              amountMinor: txRecord.amountMinor.toString(),
            },
          });
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        },
      );
    } catch (error) {
      const attemptCount = txRecord.attemptCount;
      const hasAttemptsRemaining = attemptCount < safeMaxAttempts;
      const delayMinutes = Math.min(60, Math.pow(2, Math.min(attemptCount, 6)));
      const nextRetryAt = new Date(Date.now() + delayMinutes * 60 * 1000);

      await this.prisma.$transaction(async (tx) => {
        await tx.refundTransaction.update({
          where: { id: txRecord.id },
          data: {
            status: RefundTxStatus.FAILED,
            errorCode: 'REFUND_EXECUTION_FAILED',
            errorMessage: error instanceof Error ? error.message : 'Unknown refund execution failure',
            nextRetryAt: hasAttemptsRemaining ? nextRetryAt : null,
          },
        });

        await this.logAuditTx(tx, {
          entityType: 'RETURN',
          entityId: txRecord.returnId,
          action: hasAttemptsRemaining ? 'REFUND_FAILED' : 'REFUND_FAILED_FINAL',
          performedBy: 'SYSTEM',
          metadata: {
            refundTransactionId: txRecord.id,
            attemptCount,
            nextRetryAt: hasAttemptsRemaining ? nextRetryAt : null,
            maxAttempts: safeMaxAttempts,
            error: error instanceof Error ? error.message : 'Unknown error',
          },
        });
      });
    }
  }

  private async retryPendingRefunds() {
    const batchSize = Number(this.config.get('REFUND_RETRY_BATCH_SIZE', 20));
    const safeBatchSize = Number.isFinite(batchSize) && batchSize > 0 ? batchSize : 20;
    const now = new Date();

    const pending = await this.prisma.refundTransaction.findMany({
      where: {
        status: RefundTxStatus.FAILED,
        nextRetryAt: { lte: now },
      },
      orderBy: { nextRetryAt: 'asc' },
      take: safeBatchSize,
      select: { id: true },
    });

    for (const item of pending) {
      await this.processRefundTransaction(item.id);
    }
  }

  private async executeGatewayRefund(txRecord: {
    id: string;
    amountMinor: bigint;
    idempotencyKey: string;
    refundMethodType: RefundMethodType;
    payment: { provider: string; providerRef: string | null };
  }) {
    const provider = txRecord.payment.provider.toLowerCase();

    if (txRecord.refundMethodType === RefundMethodType.ORIGINAL && provider === 'razorpay') {
      const paymentRef = txRecord.payment.providerRef?.trim();
      if (!paymentRef) {
        throw new BadRequestException('Razorpay payment reference missing for refund');
      }

      const { keyId, keySecret } = this.getRazorpayCredentials();
      const authToken = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

      const response = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentRef)}/refund`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: Number(txRecord.amountMinor),
            notes: {
              idempotencyKey: txRecord.idempotencyKey,
              refundTransactionId: txRecord.id,
            },
          }),
        },
      );

      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        throw new BadRequestException(this.resolveGatewayError(payload, 'Razorpay refund failed'));
      }

      const referenceId = String(payload?.id || '').trim();
      if (!referenceId) {
        throw new BadRequestException('Malformed Razorpay refund response');
      }

      return { referenceId };
    }

    return {
      referenceId: `manual_refund_${Date.now()}_${randomUUID().slice(0, 8)}`,
    };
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

  private getRazorpayCredentials() {
    const keyId = this.config.get<string>('RAZORPAY_KEY_ID')?.trim();
    const keySecret = this.config.get<string>('RAZORPAY_KEY_SECRET')?.trim();

    if (!keyId || !keySecret) {
      throw new BadRequestException('Razorpay credentials are not configured');
    }

    return { keyId, keySecret };
  }

  private toMinorFromDecimal(value: number) {
    const normalized = Number.isFinite(value) ? value : 0;
    return BigInt(Math.max(0, Math.round(normalized * 100)));
  }

  private buildOrderReferenceWhere(orderRef: string, userId: string): Prisma.OrderWhereInput {
    const normalized = orderRef.trim();
    if (!normalized) {
      throw new BadRequestException('orderId is required');
    }

    return {
      userId,
      OR: [{ id: normalized }, { orderNumber: normalized }],
    };
  }

  private clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
  }

  private async withIdempotency<T>(input: {
    key?: string;
    actor: string;
    route: string;
    payload: unknown;
    handler: () => Promise<T>;
  }): Promise<T> {
    const key = input.key?.trim();
    if (!key) {
      return input.handler();
    }

    const requestHash = createHash('sha256')
      .update(JSON.stringify(input.payload ?? {}))
      .digest('hex');

    const existing = await this.prisma.idempotencyRequest.findUnique({
      where: {
        key_actor_route: {
          key,
          actor: input.actor,
          route: input.route,
        },
      },
    });

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException('Idempotency key was reused with different payload');
      }

      return existing.response as unknown as T;
    }

    const result = await input.handler();
    const responsePayload = this.toSerializableJson(result);

    try {
      await this.prisma.idempotencyRequest.create({
        data: {
          key,
          actor: input.actor,
          route: input.route,
          requestHash,
          response: responsePayload,
          statusCode: 200,
          expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const afterConflict = await this.prisma.idempotencyRequest.findUnique({
          where: {
            key_actor_route: {
              key,
              actor: input.actor,
              route: input.route,
            },
          },
        });

        if (afterConflict?.requestHash === requestHash) {
          return afterConflict.response as unknown as T;
        }
      }

      throw error;
    }

    return result;
  }

  private toSerializableJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(
      JSON.stringify(value, (_key, currentValue) => {
        if (typeof currentValue === 'bigint') {
          return currentValue.toString();
        }

        if (currentValue instanceof Date) {
          return currentValue.toISOString();
        }

        return currentValue;
      }),
    ) as Prisma.InputJsonValue;
  }

  private async logAudit(input: {
    entityType: string;
    entityId: string;
    action: string;
    performedBy: string;
    metadata?: unknown;
  }) {
    await this.prisma.auditLog.create({
      data: {
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        performedBy: input.performedBy,
        metadata:
          input.metadata === undefined ? undefined : this.toSerializableJson(input.metadata),
      },
    });
  }

  private async logAuditTx(
    tx: Prisma.TransactionClient,
    input: {
      entityType: string;
      entityId: string;
      action: string;
      performedBy: string;
      metadata?: unknown;
    },
  ) {
    await tx.auditLog.create({
      data: {
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        performedBy: input.performedBy,
        metadata:
          input.metadata === undefined ? undefined : this.toSerializableJson(input.metadata),
      },
    });
  }
}
