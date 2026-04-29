import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  OrderPaymentStatus,
  OrderStatus,
  OrderStatusUpdatedBy,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ProductVariant,
  ProductVariantForm,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { Role } from '../common/constants/roles.enum';
import { CreateProductVariantDto } from '../products/dto/create-product-variant.dto';
import { CreateProductDto } from '../products/dto/create-product.dto';
import { UpdateProductVariantDto } from '../products/dto/update-product-variant.dto';
import { UpdateProductDto } from '../products/dto/update-product.dto';
import { UpsertProductVariantDto } from '../products/dto/upsert-product-variant.dto';
import {
  sanitizeProductContentOutput,
  toCreateProductContentInput,
  toUpdateProductContentInput,
} from '../products/product-content';
import {
  DiscountEngineService,
  DiscountPricingResult,
} from '../discounts/discount-engine.service';
import { PrismaService } from '../database/prisma.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminOrderQueryDto } from './dto/admin-order-query.dto';
import { AdminOrderCancelDto } from './dto/admin-order-cancel.dto';
import { AdminOrderNotesDto } from './dto/admin-order-notes.dto';
import { AdminOrderStatusDto } from './dto/admin-order-status.dto';
import { AdminPaymentQueryDto } from './dto/admin-payment-query.dto';
import { AdminProductQueryDto } from './dto/admin-product-query.dto';
import { AdminReviewQueryDto } from './dto/admin-review-query.dto';
import { AdminUserQueryDto } from './dto/admin-user-query.dto';
import { ApplyCouponRulesDto } from './dto/apply-coupon-rules.dto';
import { BlockUserDto } from './dto/block-user.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { CreateCouponDto } from './dto/create-coupon.dto';
import { CreateHealthCategoryDto } from './dto/create-health-category.dto';
import { FlagReviewDto } from './dto/flag-review.dto';
import { InitiateRefundDto } from './dto/initiate-refund.dto';
import { ManageProductImagesDto } from './dto/manage-product-images.dto';
import { SalesAnalyticsQueryDto } from './dto/sales-analytics-query.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { UpdateHealthCategoryDto } from './dto/update-health-category.dto';
import { UpdateStockDto } from './dto/update-stock.dto';
import { ValidateCouponDto } from './dto/validate-coupon.dto';
import { canCancelOrder, isForwardTransitionAllowed } from '../orders/order-lifecycle';

type CouponTypeValue = 'PERCENTAGE' | 'FIXED';
const CouponType = {
  PERCENTAGE: 'PERCENTAGE' as CouponTypeValue,
  FIXED: 'FIXED' as CouponTypeValue,
};

type RefundStatusValue = 'REQUESTED' | 'PROCESSED' | 'REJECTED';
const RefundStatus = {
  REQUESTED: 'REQUESTED' as RefundStatusValue,
  PROCESSED: 'PROCESSED' as RefundStatusValue,
  REJECTED: 'REJECTED' as RefundStatusValue,
};

type ProductTx = Prisma.TransactionClient;
type ProductWithVariants = Prisma.ProductGetPayload<{
  include: { variants: true; healthCategory: true };
}>;

type NormalizedVariantInput = {
  form: ProductVariantForm;
  strength: string;
  packSize: string;
  price: Prisma.Decimal;
  mrp: Prisma.Decimal;
  stock: number;
  sku: string;
  expiryDate: Date;
  manufactureDate?: Date;
  images: string[];
  requiresPrescription: boolean;
  isActive: boolean;
};

@Injectable()
export class AdminService {
  private readonly db: any;
  private s3Client: S3Client | null = null;
  private readonly interactiveTxOptions = {
    maxWait: 10_000,
    timeout: 20_000,
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly config: ConfigService,
    private readonly discountEngine: DiscountEngineService,
  ) {
    this.db = this.prisma as any;
  }

  async getProducts(query: AdminProductQueryDto) {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new BadRequestException('minPrice cannot be greater than maxPrice');
    }

    const now = new Date();
    const normalizedCondition = this.normalizeHealthTag(query.condition);
    const normalizedSymptom = this.normalizeHealthTag(query.symptom);
    const variantFilters: Prisma.ProductVariantWhereInput = {
      ...(query.form ? { form: query.form } : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? {
            price: {
              ...(query.minPrice !== undefined ? { gte: new Prisma.Decimal(query.minPrice) } : {}),
              ...(query.maxPrice !== undefined ? { lte: new Prisma.Decimal(query.maxPrice) } : {}),
            },
          }
        : {}),
      isActive: true,
      stock: { gt: 0 },
      expiryDate: { gt: now },
    };

    const where: Prisma.ProductWhereInput = {
      ...(query.category ? { category: query.category } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.healthCategoryId ? { healthCategoryId: query.healthCategoryId } : {}),
      ...(normalizedCondition ? { conditions: { has: normalizedCondition } } : {}),
      ...(normalizedSymptom ? { symptoms: { has: normalizedSymptom } } : {}),
      ...(query.doctorRecommended !== undefined
        ? { isDoctorRecommended: query.doctorRecommended }
        : {}),
      ...(query.clinicallyTested !== undefined
        ? { isClinicallyTested: query.clinicallyTested }
        : {}),
      ...(query.isPublished !== undefined ? { isPublished: query.isPublished } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
              { brand: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.form || query.minPrice !== undefined || query.maxPrice !== undefined
        ? { variants: { some: variantFilters } }
        : {}),
    };

    const [items, total] = await this.db.$transaction([
      this.db.product.findMany({
        where,
        include: {
          healthCategory: true,
          variants: {
            orderBy: [{ createdAt: 'asc' }],
          },
        },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { [query.sortBy]: query.sortOrder },
      }),
      this.db.product.count({ where }),
    ]);

    const pricingByVariantId = await this.buildVariantPricingMap(items);

    return {
      items: items.map((item: ProductWithVariants) =>
        this.formatProduct(item, {
          onlySellableVariants: false,
          pricingByVariantId,
        }),
      ),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        pages: Math.ceil(total / query.limit),
      },
    };
  }

  async getProductById(productId: string) {
    const product = await this.db.product.findUnique({
      where: { id: productId },
      include: {
        healthCategory: true,
        variants: {
          orderBy: [{ createdAt: 'asc' }],
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const pricingByVariantId = await this.buildVariantPricingMap([product]);

    return this.formatProduct(product, {
      onlySellableVariants: false,
      pricingByVariantId,
    });
  }

  async createProduct(adminId: string, dto: CreateProductDto) {
    await this.assertCategoryExists(dto.category);
    if (dto.healthCategoryId) {
      await this.assertHealthCategoryExists(dto.healthCategoryId);
    }
    const slug = await this.generateUniqueSlug(this.slugify(dto.title));

    const created = await this.db.$transaction(async (tx: ProductTx) => {
      const variantsInput = this.resolveCreateVariants(dto, slug);
      const variantsToCreate: NormalizedVariantInput[] = [];

      for (const variant of variantsInput) {
        const normalized = this.normalizeVariantInput(variant);
        await this.ensureVariantSkuAvailable(tx, normalized.sku);
        variantsToCreate.push(normalized);
      }

      const product = await tx.product.create({
        data: {
          title: dto.title,
          slug,
          description: dto.description,
          composition: dto.composition,
          brand: dto.brand,
          medicalInfo: dto.medicalInfo as Prisma.InputJsonValue | undefined,
          productContent: toCreateProductContentInput(dto.productContent),
          conditions: this.normalizeHealthTags(dto.conditions),
          symptoms: this.normalizeHealthTags(dto.symptoms),
          benefits: this.normalizeBenefits(dto.benefits),
          healthCategoryId: dto.healthCategoryId,
          isDoctorRecommended: dto.isDoctorRecommended ?? false,
          isClinicallyTested: dto.isClinicallyTested ?? false,
          priorityScore: this.toScore(dto.priorityScore ?? 0, 'priorityScore'),
          popularityScore: this.toScore(dto.popularityScore ?? 0, 'popularityScore'),
          category: dto.category,
          categoryId: dto.categoryId,
          isPublished: dto.isPublished ?? true,
          images: dto.images ?? [],
          variants: variantsToCreate.length
            ? {
                create: variantsToCreate,
              }
            : undefined,
        },
      });

      await this.syncLegacySnapshot(tx, product.id);
      return this.getProductWithVariants(tx, product.id);
    });

    await this.audit.log({
      adminId,
      action: 'CREATE',
      entity: 'PRODUCT',
      entityId: created.id,
      metadata: { title: created.title, variants: created.variants.length },
    });

    return this.formatProduct(created, { onlySellableVariants: false });
  }

  async updateProduct(adminId: string, id: string, dto: UpdateProductDto) {
    if (dto.category) {
      await this.assertCategoryExists(dto.category);
    }
    if (dto.healthCategoryId) {
      await this.assertHealthCategoryExists(dto.healthCategoryId);
    }

    const updated = await this.db.$transaction(async (tx: ProductTx) => {
      const existing = await tx.product.findUnique({
        where: { id },
        include: { healthCategory: true, variants: { orderBy: [{ createdAt: 'asc' }] } },
      });
      if (!existing) {
        throw new NotFoundException('Product not found');
      }

      await tx.product.update({
        where: { id },
        data: {
          title: dto.title,
          description: dto.description,
          composition: dto.composition,
          brand: dto.brand,
          medicalInfo: dto.medicalInfo as Prisma.InputJsonValue | undefined,
          ...(dto.productContent !== undefined
            ? { productContent: toUpdateProductContentInput(dto.productContent) }
            : {}),
          ...(dto.conditions !== undefined
            ? { conditions: this.normalizeHealthTags(dto.conditions) }
            : {}),
          ...(dto.symptoms !== undefined
            ? { symptoms: this.normalizeHealthTags(dto.symptoms) }
            : {}),
          ...(dto.benefits !== undefined
            ? { benefits: this.normalizeBenefits(dto.benefits) }
            : {}),
          healthCategoryId: dto.healthCategoryId,
          isDoctorRecommended: dto.isDoctorRecommended,
          isClinicallyTested: dto.isClinicallyTested,
          ...(dto.priorityScore !== undefined
            ? { priorityScore: this.toScore(dto.priorityScore, 'priorityScore') }
            : {}),
          ...(dto.popularityScore !== undefined
            ? { popularityScore: this.toScore(dto.popularityScore, 'popularityScore') }
            : {}),
          category: dto.category,
          categoryId: dto.categoryId,
          isPublished: dto.isPublished,
          images: dto.images,
        },
      });

      if (dto.variants) {
        await this.upsertProductVariants(
          tx,
          id,
          dto.variants,
          dto.replaceAllVariants ?? false,
        );
      } else if (this.hasLegacyVariantMutation(dto)) {
        await this.applyLegacyVariantPatch(tx, id, dto, existing.variants);
      }

      await this.syncLegacySnapshot(tx, id);
      return this.getProductWithVariants(tx, id);
    }, this.interactiveTxOptions);

    await this.audit.log({
      adminId,
      action: 'UPDATE',
      entity: 'PRODUCT',
      entityId: updated.id,
      metadata: { changed: Object.keys(dto) },
    });

    return this.formatProduct(updated, { onlySellableVariants: false });
  }

  async deleteProduct(adminId: string, id: string) {
    const existing = await this.db.product.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    await this.db.product.delete({ where: { id } });

    await this.audit.log({
      adminId,
      action: 'DELETE',
      entity: 'PRODUCT',
      entityId: id,
      metadata: { title: existing.title },
    });

    return { message: 'Product deleted' };
  }

  async addProductVariant(adminId: string, productId: string, dto: CreateProductVariantDto) {
    const updated = await this.db.$transaction(async (tx: ProductTx) => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) {
        throw new NotFoundException('Product not found');
      }

      const normalized = this.normalizeVariantInput(dto);
      await this.ensureVariantSkuAvailable(tx, normalized.sku);
      await tx.productVariant.create({ data: { productId, ...normalized } });

      await this.syncLegacySnapshot(tx, productId);
      return this.getProductWithVariants(tx, productId);
    });

    await this.audit.log({
      adminId,
      action: 'ADD_VARIANT',
      entity: 'PRODUCT',
      entityId: productId,
      metadata: { sku: dto.sku },
    });

    return this.formatProduct(updated, { onlySellableVariants: false });
  }

  async updateProductVariant(
    adminId: string,
    productId: string,
    variantId: string,
    dto: UpdateProductVariantDto,
  ) {
    const updated = await this.db.$transaction(async (tx: ProductTx) => {
      const existing = await tx.productVariant.findFirst({
        where: { id: variantId, productId },
      });
      if (!existing) {
        throw new NotFoundException('Variant not found');
      }

      const merged: CreateProductVariantDto = {
        form: dto.form ?? existing.form,
        strength: dto.strength ?? existing.strength,
        packSize: dto.packSize ?? existing.packSize,
        price: dto.price ?? Number(existing.price),
        mrp: dto.mrp ?? Number(existing.mrp),
        stock: dto.stock ?? existing.stock,
        sku: dto.sku ?? existing.sku,
        expiryDate: dto.expiryDate ?? existing.expiryDate,
        manufactureDate: dto.manufactureDate ?? existing.manufactureDate ?? undefined,
        images: dto.images ?? existing.images,
        requiresPrescription: dto.requiresPrescription ?? existing.requiresPrescription,
        isActive: dto.isActive ?? existing.isActive,
      };

      const normalized = this.normalizeVariantInput(merged);
      await this.ensureVariantSkuAvailable(tx, normalized.sku, variantId);

      await tx.productVariant.update({
        where: { id: variantId },
        data: normalized,
      });

      await this.syncLegacySnapshot(tx, productId);
      return this.getProductWithVariants(tx, productId);
    });

    await this.audit.log({
      adminId,
      action: 'UPDATE_VARIANT',
      entity: 'PRODUCT',
      entityId: productId,
      metadata: { variantId, changed: Object.keys(dto) },
    });

    return this.formatProduct(updated, { onlySellableVariants: false });
  }

  async deleteProductVariant(adminId: string, productId: string, variantId: string) {
    const updated = await this.db.$transaction(async (tx: ProductTx) => {
      const existing = await tx.productVariant.findFirst({
        where: { id: variantId, productId },
      });
      if (!existing) {
        throw new NotFoundException('Variant not found');
      }

      await tx.productVariant.delete({ where: { id: variantId } });
      await this.syncLegacySnapshot(tx, productId);
      return this.getProductWithVariants(tx, productId);
    });

    await this.audit.log({
      adminId,
      action: 'DELETE_VARIANT',
      entity: 'PRODUCT',
      entityId: productId,
      metadata: { variantId },
    });

    return this.formatProduct(updated, { onlySellableVariants: false });
  }

  async updateStock(adminId: string, productId: string, dto: UpdateStockDto) {
    const stock = this.toStock(dto.stock);

    const updated = await this.db.$transaction(async (tx: ProductTx) => {
      if (dto.variantId) {
        const variant = await tx.productVariant.findFirst({
          where: { id: dto.variantId, productId },
        });
        if (!variant) {
          throw new NotFoundException('Variant not found');
        }

        await tx.productVariant.update({
          where: { id: dto.variantId },
          data: { stock },
        });
      } else {
        const preferredVariant = await tx.productVariant.findFirst({
          where: { productId, isActive: true },
          orderBy: [{ createdAt: 'asc' }],
        });

        if (preferredVariant) {
          await tx.productVariant.update({
            where: { id: preferredVariant.id },
            data: { stock },
          });
        } else {
          await tx.product.update({
            where: { id: productId },
            data: { stock },
          });
        }
      }

      await this.syncLegacySnapshot(tx, productId);
      return this.getProductWithVariants(tx, productId);
    });

    await this.audit.log({
      adminId,
      action: 'UPDATE_STOCK',
      entity: 'PRODUCT',
      entityId: productId,
      metadata: { stock, variantId: dto.variantId ?? null },
    });

    return this.formatProduct(updated, { onlySellableVariants: false });
  }

  async manageImages(adminId: string, productId: string, dto: ManageProductImagesDto) {
    const updated = await this.db.$transaction(async (tx: ProductTx) => {
      if (dto.variantId) {
        const variant = await tx.productVariant.findFirst({
          where: { id: dto.variantId, productId },
        });
        if (!variant) {
          throw new NotFoundException('Variant not found');
        }

        const nextImages = this.resolveNextImages(variant.images ?? [], dto.mode, dto.images);
        await tx.productVariant.update({
          where: { id: dto.variantId },
          data: { images: nextImages },
        });
      } else {
        const product = await tx.product.findUnique({ where: { id: productId } });
        if (!product) {
          throw new NotFoundException('Product not found');
        }

        const nextImages = this.resolveNextImages(product.images ?? [], dto.mode, dto.images);
        await tx.product.update({
          where: { id: productId },
          data: { images: nextImages },
        });
      }

      await this.syncLegacySnapshot(tx, productId);
      return this.getProductWithVariants(tx, productId);
    });

    await this.audit.log({
      adminId,
      action: 'MANAGE_IMAGES',
      entity: 'PRODUCT',
      entityId: productId,
      metadata: {
        mode: dto.mode,
        variantId: dto.variantId ?? null,
        imageDelta: dto.images.length,
      },
    });

    return this.formatProduct(updated, { onlySellableVariants: false });
  }

  async uploadProductImage(
    adminId: string,
    productId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    variantId?: string,
  ) {
    const product = await this.db.product.findUnique({ where: { id: productId } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const { imageUrl, key } = await this.uploadImageToS3(productId, file, 'images');
    const updated = await this.db.$transaction(async (tx: ProductTx) => {
      if (variantId) {
        const variant = await tx.productVariant.findFirst({
          where: { id: variantId, productId },
        });
        if (!variant) {
          throw new NotFoundException('Variant not found');
        }

        const nextImages = [...new Set([...(variant.images ?? []), imageUrl])];
        await tx.productVariant.update({
          where: { id: variantId },
          data: { images: nextImages },
        });
      } else {
        const nextImages = [...new Set([...(product.images ?? []), imageUrl])];
        await tx.product.update({
          where: { id: productId },
          data: { images: nextImages },
        });
      }

      await this.syncLegacySnapshot(tx, productId);
      return this.getProductWithVariants(tx, productId);
    });

    await this.audit.log({
      adminId,
      action: 'UPLOAD_IMAGE',
      entity: 'PRODUCT',
      entityId: productId,
      metadata: { key, imageUrl, variantId: variantId ?? null },
    });

    return {
      imageUrl,
      product: this.formatProduct(updated, { onlySellableVariants: false }),
    };
  }

  async uploadProductContentAsset(
    adminId: string,
    productId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    const product = await this.db.product.findUnique({ where: { id: productId } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const { imageUrl, key } = await this.uploadImageToS3(productId, file, 'content');

    await this.audit.log({
      adminId,
      action: 'UPLOAD_CONTENT_IMAGE',
      entity: 'PRODUCT',
      entityId: productId,
      metadata: { key, imageUrl },
    });

    return {
      imageUrl,
      key,
    };
  }

  async getOrders(query: AdminOrderQueryDto) {
    const startDate = query.startDate ? new Date(query.startDate) : undefined;
    const endDate = query.endDate ? new Date(query.endDate) : undefined;

    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('startDate cannot be greater than endDate');
    }

    const where: Prisma.OrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
      ...(startDate || endDate
        ? {
            createdAt: {
              ...(startDate ? { gte: startDate } : {}),
              ...(endDate ? { lte: endDate } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { orderNumber: { contains: query.search, mode: 'insensitive' } },
              { user: { email: { contains: query.search, mode: 'insensitive' } } },
              { user: { fullName: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.db.$transaction([
      this.db.order.findMany({
        where,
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
          couponCode: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { id: true, email: true, fullName: true } },
        },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.order.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        pages: Math.ceil(total / query.limit),
      },
    };
  }

  async getOrderDetails(orderId: string) {
    const order = await this.db.order.findFirst({
      where: this.buildOrderReferenceWhere(orderId),
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                title: true,
                slug: true,
              },
            },
            variant: {
              select: {
                id: true,
                form: true,
                strength: true,
                packSize: true,
                sku: true,
              },
            },
          },
        },
        payments: {
          include: {
            refunds: true,
          },
        },
        refunds: true,
        statusHistory: {
          orderBy: { timestamp: 'asc' },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return {
      ...order,
      timeline: order.statusHistory.map((entry: any) => ({
        status: entry.status,
        updatedBy: entry.updatedBy,
        updatedById: entry.updatedById,
        note: entry.note,
        timestamp: entry.timestamp,
      })),
    };
  }

  async updateOrderStatus(adminId: string, orderId: string, dto: AdminOrderStatusDto) {
    const nextStatus = dto.newStatus ?? dto.status;
    const normalizedDeliveryAgentName = this.normalizeOptionalText(dto.deliveryAgentName);
    const normalizedTrackingId = this.normalizeOptionalText(dto.trackingId);

    if (!nextStatus) {
      throw new BadRequestException('newStatus is required');
    }

    if (nextStatus === OrderStatus.CANCELLED) {
      throw new BadRequestException('Use the cancel endpoint for cancellations');
    }

    if (nextStatus === OrderStatus.REFUNDED) {
      throw new BadRequestException('Use the refund endpoint for REFUNDED status');
    }

    const updated = await this.db.$transaction(
      async (tx: any) => {
        const existing = await tx.order.findFirst({
          where: this.buildOrderReferenceWhere(orderId),
          include: { items: true },
        });

        if (!existing) {
          throw new NotFoundException('Order not found');
        }

        const resolvedOrderId = existing.id;

        if (existing.status === nextStatus) {
          throw new BadRequestException(`Order is already in status ${nextStatus}`);
        }

        if (!isForwardTransitionAllowed(existing.status, nextStatus)) {
          throw new BadRequestException(
            `Invalid order status transition: ${existing.status} -> ${nextStatus}`,
          );
        }

        const timeline = this.pushOrderTimeline(existing.timeline, {
          status: nextStatus,
          at: new Date().toISOString(),
          note: dto.note || `Order moved to ${nextStatus}`,
          actor: 'admin',
          adminId,
        });

        const data: Prisma.OrderUpdateInput = {
          status: nextStatus,
          timeline,
        };

        if (normalizedDeliveryAgentName !== undefined) {
          data.deliveryAgentName = normalizedDeliveryAgentName;
        }

        if (normalizedTrackingId !== undefined) {
          data.trackingId = normalizedTrackingId;
        }

        if (
          nextStatus === OrderStatus.SHIPPED ||
          nextStatus === OrderStatus.OUT_FOR_DELIVERY ||
          nextStatus === OrderStatus.DELIVERED
        ) {
          const effectiveTrackingId =
            normalizedTrackingId !== undefined ? normalizedTrackingId : existing.trackingId;

          if (!effectiveTrackingId) {
            throw new BadRequestException(
              'Tracking ID is required when order moves to shipped/out-for-delivery/delivered',
            );
          }

          data.trackingId = effectiveTrackingId;
        }

        if (nextStatus === OrderStatus.ACCEPTED && !existing.stockCommitted) {
          await this.commitOrderStock(tx, existing.items);
          data.stockCommitted = true;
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
                  source: 'admin.orderStatusDelivery',
                  paymentMethod: 'COD',
                },
              },
            });
          }

          data.paymentStatus = OrderPaymentStatus.PAID;
        }

        const order = await tx.order.update({
          where: { id: resolvedOrderId },
          data,
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: resolvedOrderId,
            status: nextStatus,
            updatedBy: OrderStatusUpdatedBy.ADMIN,
            updatedById: adminId,
            note: dto.note,
          },
        });

        return order;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );

    await this.audit.log({
      adminId,
      action: 'UPDATE_STATUS',
      entity: 'ORDER',
      entityId: updated.id,
      metadata: {
        status: nextStatus,
        note: dto.note ?? null,
        orderRef: orderId,
        deliveryAgentName: normalizedDeliveryAgentName ?? null,
        trackingId: normalizedTrackingId ?? null,
      },
    });

    return updated;
  }

  async updateOrderNotes(adminId: string, orderId: string, dto: AdminOrderNotesDto) {
    const existing = await this.db.order.findFirst({
      where: this.buildOrderReferenceWhere(orderId),
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Order not found');
    }

    const notes = dto.notes?.trim() || null;
    const updated = await this.db.order.update({
      where: { id: existing.id },
      data: { notes },
    });

    await this.audit.log({
      adminId,
      action: 'UPDATE_ORDER_NOTES',
      entity: 'ORDER',
      entityId: updated.id,
      metadata: { hasNotes: Boolean(notes), orderRef: orderId },
    });

    return updated;
  }

  async cancelOrder(adminId: string, orderId: string, dto: AdminOrderCancelDto) {
    const note = dto.reason?.trim() || 'Order cancelled by admin';

    const cancelled = await this.db.$transaction(
      async (tx: any) => {
        const existing = await tx.order.findFirst({
          where: this.buildOrderReferenceWhere(orderId),
          include: { items: true },
        });

        if (!existing) {
          throw new NotFoundException('Order not found');
        }

        const resolvedOrderId = existing.id;

        if (!canCancelOrder(existing.status)) {
          throw new BadRequestException('Order can only be cancelled before it is shipped');
        }

        if (existing.stockCommitted) {
          await this.releaseOrderStock(tx, existing.items);
        }

        const timeline = this.pushOrderTimeline(existing.timeline, {
          status: OrderStatus.CANCELLED,
          at: new Date().toISOString(),
          note,
          actor: 'admin',
          adminId,
        });

        const updated = await tx.order.update({
          where: { id: resolvedOrderId },
          data: {
            status: OrderStatus.CANCELLED,
            stockCommitted: false,
            timeline,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: resolvedOrderId,
            status: OrderStatus.CANCELLED,
            updatedBy: OrderStatusUpdatedBy.ADMIN,
            updatedById: adminId,
            note,
          },
        });

        return updated;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );

    await this.audit.log({
      adminId,
      action: 'CANCEL_ORDER',
      entity: 'ORDER',
      entityId: cancelled.id,
      metadata: { reason: dto.reason ?? null, orderRef: orderId },
    });

    return cancelled;
  }

  async refundOrder(adminId: string, orderId: string, dto: InitiateRefundDto) {
    const order = await this.db.order.findFirst({
      where: this.buildOrderReferenceWhere(orderId),
      include: {
        payments: { orderBy: { createdAt: 'desc' } },
        refunds: {
          where: { status: RefundStatus.PROCESSED },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const isManualOverride = order.status !== OrderStatus.RETURNED;
    if (isManualOverride && !dto.reason?.trim()) {
      throw new BadRequestException(
        'Reason is required when refund is manually triggered before RETURNED status',
      );
    }

    const payment = dto.paymentId
      ? order.payments.find((item: any) => item.id === dto.paymentId)
      : order.payments.find(
          (item: any) => item.status === PaymentStatus.PAID || item.status === PaymentStatus.REFUNDED,
        );

    if (!payment) {
      throw new BadRequestException('No eligible payment found for refund');
    }

    return this.initiateRefund(adminId, payment.id, dto, { orderRef: orderId });
  }

  private buildOrderReferenceWhere(orderRef: string): Prisma.OrderWhereInput {
    const normalized = orderRef.trim();
    if (!normalized) {
      throw new BadRequestException('orderId is required');
    }

    return {
      OR: [{ id: normalized }, { orderNumber: normalized }],
    };
  }

  async getUsers(query: AdminUserQueryDto) {
    const where: Prisma.UserWhereInput = {
      role: { in: [Role.USER, Role.ADMIN, 'SUPER_ADMIN' as any] },
      ...(query.search
        ? {
            OR: [
              { email: { contains: query.search, mode: 'insensitive' } },
              { fullName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.isBlocked !== undefined
        ? query.isBlocked
          ? { blockedAt: { not: null } }
          : { blockedAt: null }
        : {}),
    };

    const [items, total] = await this.db.$transaction([
      this.db.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          role: true,
          isActive: true,
          blockedAt: true,
          blockedReason: true,
          createdAt: true,
          updatedAt: true,
        },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.user.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        pages: Math.ceil(total / query.limit),
      },
    };
  }

  async getUserDetails(userId: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      include: {
        addresses: true,
        orders: {
          take: 5,
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async blockUser(adminId: string, userId: string, dto: BlockUserDto) {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.role === Role.SUPER_ADMIN) {
      throw new ForbiddenException('Super admin account cannot be blocked');
    }

    const updated = await this.db.user.update({
      where: { id: userId },
      data: {
        isActive: false,
        blockedAt: new Date(),
        blockedReason: dto.reason ?? 'Blocked by admin',
      },
    });

    await this.audit.log({
      adminId,
      action: 'BLOCK',
      entity: 'USER',
      entityId: userId,
      metadata: { reason: dto.reason },
    });

    return updated;
  }

  async unblockUser(adminId: string, userId: string) {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const updated = await this.db.user.update({
      where: { id: userId },
      data: {
        isActive: true,
        blockedAt: null,
        blockedReason: null,
      },
    });

    await this.audit.log({
      adminId,
      action: 'UNBLOCK',
      entity: 'USER',
      entityId: userId,
    });

    return updated;
  }

  async deleteUser(adminId: string, userId: string) {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.role === Role.SUPER_ADMIN) {
      throw new ForbiddenException('Super admin account cannot be deleted');
    }

    const redactedEmail = `${user.email}#deleted#${Date.now()}`;
    const updated = await this.db.user.update({
      where: { id: userId },
      data: {
        email: redactedEmail,
        isActive: false,
        deletedAt: new Date(),
        blockedAt: new Date(),
        blockedReason: 'Deleted by admin',
      },
    });

    await this.audit.log({
      adminId,
      action: 'DELETE',
      entity: 'USER',
      entityId: userId,
    });

    return { id: updated.id, deletedAt: updated.deletedAt };
  }

  async getReviews(query: AdminReviewQueryDto) {
    const where: Prisma.ReviewWhereInput = {
      ...(query.productId ? { productId: query.productId } : {}),
      ...(query.isFlagged !== undefined ? { isFlagged: query.isFlagged } : {}),
    };

    const [items, total] = await this.db.$transaction([
      this.db.review.findMany({
        where,
        include: {
          user: { select: { id: true, fullName: true, email: true } },
          product: { select: { id: true, title: true, slug: true } },
        },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.review.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        pages: Math.ceil(total / query.limit),
      },
    };
  }

  async deleteReview(adminId: string, reviewId: string) {
    const review = await this.db.review.findUnique({ where: { id: reviewId } });
    if (!review) {
      throw new NotFoundException('Review not found');
    }

    await this.db.review.delete({ where: { id: reviewId } });

    const aggregate = await this.db.review.aggregate({
      where: { productId: review.productId },
      _avg: { rating: true },
      _count: { _all: true },
    });

    await this.db.product.update({
      where: { id: review.productId },
      data: {
        averageRating: new Prisma.Decimal(Number(aggregate._avg.rating ?? 0).toFixed(2)),
        ratingsCount: aggregate._count._all,
      },
    });

    await this.audit.log({
      adminId,
      action: 'DELETE',
      entity: 'REVIEW',
      entityId: reviewId,
    });

    return { message: 'Review deleted' };
  }

  async flagReview(adminId: string, reviewId: string, dto: FlagReviewDto) {
    const review = await this.db.review.findUnique({ where: { id: reviewId } });
    if (!review) {
      throw new NotFoundException('Review not found');
    }

    const updated = await this.db.review.update({
      where: { id: reviewId },
      data: {
        isFlagged: true,
        flagReason: dto.reason,
      },
    });

    await this.audit.log({
      adminId,
      action: 'FLAG',
      entity: 'REVIEW',
      entityId: reviewId,
      metadata: { reason: dto.reason },
    });

    return updated;
  }

  async getTransactions(query: AdminPaymentQueryDto) {
    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { providerRef: { contains: query.search, mode: 'insensitive' } },
              { order: { orderNumber: { contains: query.search, mode: 'insensitive' } } },
              { user: { email: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.db.$transaction([
      this.db.payment.findMany({
        where,
        select: {
          id: true,
          orderId: true,
          amount: true,
          provider: true,
          providerRef: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { id: true, email: true, fullName: true } },
          order: { select: { id: true, orderNumber: true } },
        },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.payment.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        pages: Math.ceil(total / query.limit),
      },
    };
  }

  async trackPayment(paymentId: string) {
    const payment = await this.db.payment.findUnique({
      where: { id: paymentId },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
        order: { include: { items: { include: { product: true } } } },
        refunds: true,
      },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    return payment;
  }

  async initiateRefund(
    adminId: string,
    paymentId: string,
    dto: InitiateRefundDto,
    context?: { orderRef?: string },
  ) {
    const payment = await this.db.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    if (payment.status !== PaymentStatus.PAID && payment.status !== PaymentStatus.REFUNDED) {
      throw new BadRequestException('Payment is not eligible for refund');
    }

    const aggregate = await this.db.refund.aggregate({
      where: {
        paymentId: payment.id,
        status: RefundStatus.PROCESSED,
      },
      _sum: { amount: true },
    });

    const alreadyRefundedAmount = Number(aggregate._sum.amount ?? 0);
    const paymentAmount = Number(payment.amount);
    if (dto.amount + alreadyRefundedAmount > paymentAmount) {
      throw new BadRequestException('Refund amount exceeds paid amount');
    }

    const refundTotalAfterThisRequest = alreadyRefundedAmount + dto.amount;
    const isFullyRefunded = refundTotalAfterThisRequest >= paymentAmount - 0.0001;

    const refund = await this.db.$transaction(async (tx: any) => {
      const createdRefund = await tx.refund.create({
        data: {
          paymentId: payment.id,
          orderId: payment.orderId,
          amount: new Prisma.Decimal(dto.amount),
          reason: dto.reason,
          status: RefundStatus.PROCESSED,
          initiatedBy: adminId,
          completedAt: new Date(),
          metadata: {
            provider: payment.provider,
            providerRef: payment.providerRef,
          },
        },
      });

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: isFullyRefunded ? PaymentStatus.REFUNDED : payment.status,
        },
      });

      const timeline = Array.isArray(payment.order.timeline)
        ? ([...payment.order.timeline] as Array<Record<string, unknown>>)
        : [];

      timeline.push({
        status: isFullyRefunded ? OrderStatus.REFUNDED : payment.order.status,
        at: new Date().toISOString(),
        note: isFullyRefunded
          ? `Refund processed in full: ${dto.amount}`
          : `Partial refund processed: ${dto.amount}`,
        actor: 'admin',
        adminId,
      });

      await tx.order.update({
        where: { id: payment.order.id },
        data: {
          ...(isFullyRefunded ? { status: OrderStatus.REFUNDED } : {}),
          timeline: timeline as Prisma.InputJsonValue,
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId: payment.order.id,
          status: isFullyRefunded ? OrderStatus.REFUNDED : payment.order.status,
          updatedBy: OrderStatusUpdatedBy.ADMIN,
          updatedById: adminId,
          note: isFullyRefunded
            ? `Refund processed in full: ${dto.amount}`
            : `Partial refund processed: ${dto.amount}`,
        },
      });

      return createdRefund;
    });

    await this.audit.log({
      adminId,
      action: 'REFUND',
      entity: 'PAYMENT',
      entityId: paymentId,
      metadata: {
        amount: dto.amount,
        reason: dto.reason,
        isFullyRefunded,
        orderRef: context?.orderRef,
      },
    });

    return refund;
  }

  async getDashboardOverview(query: SalesAnalyticsQueryDto) {
    const [totalOrders, totalUsers, paidPayments, processedRefunds, topSelling, recentOrders] =
      await this.db.$transaction([
        this.db.order.count(),
        this.db.user.count({ where: { deletedAt: null } }),
        this.db.payment.aggregate({
          where: { status: PaymentStatus.PAID },
          _sum: { amount: true },
        }),
        this.db.refund.aggregate({
          where: { status: RefundStatus.PROCESSED },
          _sum: { amount: true },
        }),
        this.db.orderItem.groupBy({
          by: ['productId'],
          _sum: { quantity: true },
          orderBy: { _sum: { quantity: 'desc' } },
          take: 5,
        }),
        this.db.order.findMany({
          select: {
            id: true,
            orderNumber: true,
            status: true,
            total: true,
            createdAt: true,
            user: { select: { id: true, fullName: true, email: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 10,
        }),
      ]);

    const topProductIds = topSelling.map((row: any) => row.productId);
    const topProducts = topProductIds.length
      ? await this.db.product.findMany({
          where: { id: { in: topProductIds } },
          select: { id: true, title: true, category: true, price: true },
        })
      : [];

    const salesAnalytics = await this.getSalesAnalytics(query);

    return {
      totalRevenue:
        Number(paidPayments._sum.amount ?? 0) - Number(processedRefunds._sum.amount ?? 0),
      totalOrders,
      totalUsers,
      topSellingProducts: topSelling.map((row: any) => {
        const product = topProducts.find((item: any) => item.id === row.productId);
        return {
          productId: row.productId,
          title: product?.title ?? 'Unknown product',
          category: product?.category ?? 'General',
          price: product?.price ?? new Prisma.Decimal(0),
          unitsSold: row._sum?.quantity ?? 0,
        };
      }),
      recentOrders,
      salesAnalytics,
    };
  }

  async getSalesAnalytics(query: SalesAnalyticsQueryDto) {
    const since = new Date(Date.now() - query.days * 24 * 60 * 60 * 1000);
    const bucketExpr =
      query.groupBy === 'monthly'
        ? Prisma.sql`to_char(date_trunc('month', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM')`
        : Prisma.sql`to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`;

    const rows = (await this.db.$queryRaw(Prisma.sql`
      SELECT
        ${bucketExpr} AS bucket,
        COALESCE(SUM("amount"), 0) AS revenue,
        COUNT(*)::int AS orders
      FROM "Payment"
      WHERE "status" = CAST(${PaymentStatus.PAID} AS "PaymentStatus")
        AND "createdAt" >= ${since}
      GROUP BY 1
      ORDER BY 1 ASC
    `)) as Array<{ bucket: string; revenue: number | string | Prisma.Decimal; orders: number }>;

    return rows.map((row: { bucket: string; revenue: number | string | Prisma.Decimal; orders: number }) => ({
      bucket: row.bucket,
      revenue: Number(row.revenue),
      orders: Number(row.orders),
    }));
  }

  async createCategory(adminId: string, dto: CreateCategoryDto) {
    const slug = await this.generateUniqueCategorySlug(this.slugify(dto.name));

    const category = await this.db.category.create({
      data: {
        name: dto.name,
        slug,
        description: dto.description,
        sortOrder: dto.sortOrder ?? 0,
      },
    });

    await this.audit.log({
      adminId,
      action: 'CREATE',
      entity: 'CATEGORY',
      entityId: category.id,
      metadata: { name: category.name },
    });

    return category;
  }

  async updateCategory(adminId: string, id: string, dto: UpdateCategoryDto) {
    const existing = await this.db.category.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Category not found');
    }

    const updated = await this.db.category.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.name
          ? { slug: await this.generateUniqueCategorySlug(this.slugify(dto.name), id) }
          : {}),
      },
    });

    await this.audit.log({
      adminId,
      action: 'UPDATE',
      entity: 'CATEGORY',
      entityId: updated.id,
      metadata: { changed: Object.keys(dto) },
    });

    return updated;
  }

  async deleteCategory(adminId: string, id: string) {
    const existing = await this.db.category.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Category not found');
    }

    await this.db.category.delete({ where: { id } });

    await this.audit.log({
      adminId,
      action: 'DELETE',
      entity: 'CATEGORY',
      entityId: id,
    });

    return { message: 'Category deleted' };
  }

  async getCategories() {
    return this.db.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async getHealthCategories() {
    return this.db.healthCategory.findMany({
      orderBy: [{ name: 'asc' }],
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });
  }

  async createHealthCategory(adminId: string, dto: CreateHealthCategoryDto) {
    const sourceSlug = this.slugify(dto.slug?.trim() || dto.name);
    if (!sourceSlug) {
      throw new BadRequestException('Health category slug cannot be empty');
    }

    const slug = await this.generateUniqueHealthCategorySlug(sourceSlug);
    const category = await this.db.healthCategory.create({
      data: {
        name: dto.name.trim(),
        slug,
        description: dto.description?.trim() || undefined,
        icon: dto.icon?.trim() || undefined,
        image: dto.image?.trim() || undefined,
      },
    });

    await this.audit.log({
      adminId,
      action: 'CREATE',
      entity: 'HEALTH_CATEGORY',
      entityId: category.id,
      metadata: { name: category.name, slug: category.slug },
    });

    return category;
  }

  async updateHealthCategory(adminId: string, id: string, dto: UpdateHealthCategoryDto) {
    const existing = await this.db.healthCategory.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Health category not found');
    }

    const slugSource = dto.slug?.trim() || dto.name;
    const updated = await this.db.healthCategory.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(slugSource
          ? {
              slug: await this.generateUniqueHealthCategorySlug(
                this.slugify(slugSource),
                id,
              ),
            }
          : {}),
        ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
        ...(dto.icon !== undefined ? { icon: dto.icon?.trim() || null } : {}),
        ...(dto.image !== undefined ? { image: dto.image?.trim() || null } : {}),
      },
    });

    await this.audit.log({
      adminId,
      action: 'UPDATE',
      entity: 'HEALTH_CATEGORY',
      entityId: updated.id,
      metadata: { changed: Object.keys(dto) },
    });

    return updated;
  }

  async deleteHealthCategory(adminId: string, id: string) {
    const existing = await this.db.healthCategory.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Health category not found');
    }

    await this.db.healthCategory.delete({ where: { id } });

    await this.audit.log({
      adminId,
      action: 'DELETE',
      entity: 'HEALTH_CATEGORY',
      entityId: id,
    });

    return { message: 'Health category deleted' };
  }

  async getHealthProductInsights() {
    const products = await this.db.product.findMany({
      where: { isPublished: true },
      select: {
        id: true,
        title: true,
        slug: true,
        conditions: true,
        symptoms: true,
        priorityScore: true,
        popularityScore: true,
        averageRating: true,
        ratingsCount: true,
        stock: true,
        isDoctorRecommended: true,
        isClinicallyTested: true,
      },
      orderBy: [{ priorityScore: 'desc' }, { popularityScore: 'desc' }, { averageRating: 'desc' }],
      take: 500,
    });

    const grouped = new Map<string, Array<Record<string, unknown>>>();
    const summaries = products.map((product: any) => {
      const score = this.computeSmartScore({
        averageRating: product.averageRating,
        priorityScore: product.priorityScore,
        popularityScore: product.popularityScore,
        isDoctorRecommended: product.isDoctorRecommended,
        isClinicallyTested: product.isClinicallyTested,
      });

      const summary = {
        id: product.id,
        title: product.title,
        slug: product.slug,
        stock: product.stock,
        ratingsCount: product.ratingsCount,
        priorityScore: product.priorityScore,
        popularityScore: product.popularityScore,
        averageRating: Number(product.averageRating || 0),
        rankingScore: score,
      };

      const conditions = (product.conditions || []).length
        ? product.conditions
        : ['unmapped'];

      conditions.forEach((condition: string) => {
        if (!grouped.has(condition)) {
          grouped.set(condition, []);
        }
        grouped.get(condition)?.push(summary);
      });

      return summary;
    });

    const productsByCondition = Array.from(grouped.entries()).map(([condition, items]) => ({
      condition,
      count: items.length,
      topProducts: items
        .slice()
        .sort((left: any, right: any) => right.rankingScore - left.rankingScore)
        .slice(0, 4),
    }));

    const lowPerformingProducts = summaries
      .filter(
        (item: any) =>
          item.rankingScore < 20 ||
          item.stock <= 0 ||
          (item.ratingsCount ?? 0) < 2,
      )
      .sort((left: any, right: any) => left.rankingScore - right.rankingScore)
      .slice(0, 12);

    return {
      generatedAt: new Date().toISOString(),
      productsByCondition: productsByCondition.sort((left, right) => right.count - left.count),
      topProductsPerCondition: productsByCondition.map((item) => ({
        condition: item.condition,
        products: item.topProducts.slice(0, 3),
      })),
      lowPerformingProducts,
    };
  }

  async getCoupons() {
    return this.db.coupon.findMany({
      orderBy: { updatedAt: 'desc' },
    });
  }

  async createCoupon(adminId: string, dto: CreateCouponDto) {
    const coupon = await this.db.coupon.create({
      data: {
        code: dto.code.toUpperCase(),
        description: dto.description,
        type: dto.type,
        value: new Prisma.Decimal(dto.value),
        minOrderAmount:
          dto.minOrderAmount !== undefined ? new Prisma.Decimal(dto.minOrderAmount) : undefined,
        maxDiscount: dto.maxDiscount !== undefined ? new Prisma.Decimal(dto.maxDiscount) : undefined,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : undefined,
        usageLimit: dto.usageLimit,
      },
    });

    await this.audit.log({
      adminId,
      action: 'CREATE',
      entity: 'COUPON',
      entityId: coupon.id,
      metadata: { code: coupon.code, type: coupon.type },
    });

    return coupon;
  }

  async applyCouponRules(adminId: string, couponId: string, dto: ApplyCouponRulesDto) {
    const existing = await this.db.coupon.findUnique({ where: { id: couponId } });
    if (!existing) {
      throw new NotFoundException('Coupon not found');
    }

    const updated = await this.db.coupon.update({
      where: { id: couponId },
      data: {
        ...(dto.code ? { code: dto.code.toUpperCase() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.type ? { type: dto.type } : {}),
        ...(dto.value !== undefined ? { value: new Prisma.Decimal(dto.value) } : {}),
        ...(dto.minOrderAmount !== undefined
          ? { minOrderAmount: new Prisma.Decimal(dto.minOrderAmount) }
          : {}),
        ...(dto.maxDiscount !== undefined ? { maxDiscount: new Prisma.Decimal(dto.maxDiscount) } : {}),
        ...(dto.startsAt !== undefined ? { startsAt: dto.startsAt ? new Date(dto.startsAt) : null } : {}),
        ...(dto.expiresAt !== undefined ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null } : {}),
        ...(dto.usageLimit !== undefined ? { usageLimit: dto.usageLimit } : {}),
      },
    });

    await this.audit.log({
      adminId,
      action: 'UPDATE_RULES',
      entity: 'COUPON',
      entityId: couponId,
      metadata: { changed: Object.keys(dto) },
    });

    return updated;
  }

  async validateCoupon(dto: ValidateCouponDto) {
    const coupon = await this.db.coupon.findUnique({ where: { code: dto.code.toUpperCase() } });

    if (!coupon || !coupon.isActive) {
      return { valid: false, reason: 'Coupon is not active' };
    }

    const now = new Date();
    if (coupon.startsAt && coupon.startsAt > now) {
      return { valid: false, reason: 'Coupon has not started yet' };
    }

    if (coupon.expiresAt && coupon.expiresAt < now) {
      return { valid: false, reason: 'Coupon has expired' };
    }

    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      return { valid: false, reason: 'Coupon usage limit reached' };
    }

    if (coupon.minOrderAmount && dto.amount < Number(coupon.minOrderAmount)) {
      return {
        valid: false,
        reason: `Minimum order amount is ${Number(coupon.minOrderAmount)}`,
      };
    }

    const discount = this.computeDiscount(coupon.type, Number(coupon.value), dto.amount, coupon.maxDiscount ? Number(coupon.maxDiscount) : undefined);

    return {
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        type: coupon.type,
      },
      discount,
      finalAmount: Math.max(0, dto.amount - discount),
    };
  }

  async deleteCoupon(adminId: string, couponId: string) {
    const existing = await this.db.coupon.findUnique({ where: { id: couponId } });
    if (!existing) {
      throw new NotFoundException('Coupon not found');
    }

    await this.db.coupon.delete({ where: { id: couponId } });

    await this.audit.log({
      adminId,
      action: 'DELETE',
      entity: 'COUPON',
      entityId: couponId,
      metadata: { code: existing.code },
    });

    return { message: 'Coupon deleted' };
  }

  private pushOrderTimeline(
    existingTimeline: Prisma.JsonValue,
    entry: Record<string, unknown>,
  ): Prisma.InputJsonValue {
    const timeline = Array.isArray(existingTimeline)
      ? ([...existingTimeline] as Array<Record<string, unknown>>)
      : [];

    timeline.push(entry);
    return timeline as Prisma.InputJsonValue;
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

  private resolveCreateVariants(dto: CreateProductDto, slug: string): CreateProductVariantDto[] {
    if (Array.isArray(dto.variants)) {
      return dto.variants;
    }

    if (
      dto.price === undefined &&
      dto.discount === undefined &&
      dto.stock === undefined &&
      dto.images === undefined
    ) {
      return [];
    }

    const price = this.toMoney(dto.price ?? 0, 'Price');
    const discount = this.toMoney(dto.discount ?? 0, 'Discount');
    if (discount > price) {
      throw new BadRequestException('Discount cannot exceed price');
    }

    const now = new Date();
    const expiry = new Date(now);
    expiry.setFullYear(expiry.getFullYear() + 1);

    return [
      {
        form: ProductVariantForm.TABLET,
        strength: 'N/A',
        packSize: '1 unit',
        price,
        mrp: price + discount,
        stock: this.toStock(dto.stock ?? 0),
        sku: this.buildLegacySku(slug),
        expiryDate: expiry,
        manufactureDate: now,
        images: dto.images ?? [],
        requiresPrescription: false,
        isActive: true,
      },
    ];
  }

  private hasLegacyVariantMutation(dto: UpdateProductDto) {
    return (
      dto.price !== undefined ||
      dto.discount !== undefined ||
      dto.stock !== undefined ||
      dto.images !== undefined
    );
  }

  private async upsertProductVariants(
    tx: ProductTx,
    productId: string,
    variants: UpsertProductVariantDto[],
    replaceAll: boolean,
  ) {
    const seenSkus = new Set<string>();
    const retainedIds: string[] = [];

    for (const variant of variants) {
      const normalized = this.normalizeVariantInput(variant);
      if (seenSkus.has(normalized.sku)) {
        throw new BadRequestException(`Duplicate SKU in payload: ${normalized.sku}`);
      }
      seenSkus.add(normalized.sku);

      if (variant.id) {
        const existing = await tx.productVariant.findFirst({
          where: { id: variant.id, productId },
        });
        if (!existing) {
          throw new NotFoundException(`Variant ${variant.id} not found for this product`);
        }

        await this.ensureVariantSkuAvailable(tx, normalized.sku, variant.id);
        await tx.productVariant.update({
          where: { id: variant.id },
          data: normalized,
        });
        retainedIds.push(variant.id);
        continue;
      }

      await this.ensureVariantSkuAvailable(tx, normalized.sku);
      const created = await tx.productVariant.create({
        data: {
          productId,
          ...normalized,
        },
        select: { id: true },
      });
      retainedIds.push(created.id);
    }

    if (replaceAll) {
      await tx.productVariant.deleteMany({
        where: {
          productId,
          ...(retainedIds.length ? { id: { notIn: retainedIds } } : {}),
        },
      });
    }
  }

  private async applyLegacyVariantPatch(
    tx: ProductTx,
    productId: string,
    dto: UpdateProductDto,
    existingVariants: ProductVariant[],
  ) {
    const target = existingVariants[0];
    const currentPrice = target ? Number(target.price) : 0;
    const currentDiscount = target ? Math.max(0, Number(target.mrp) - Number(target.price)) : 0;

    const price = this.toMoney(dto.price ?? currentPrice, 'Price');
    const discount = this.toMoney(dto.discount ?? currentDiscount, 'Discount');
    if (discount > price) {
      throw new BadRequestException('Discount cannot exceed price');
    }

    const stock = this.toStock(dto.stock ?? target?.stock ?? 0);
    const images = dto.images ?? target?.images ?? [];

    if (target) {
      await tx.productVariant.update({
        where: { id: target.id },
        data: {
          price: new Prisma.Decimal(price),
          mrp: new Prisma.Decimal(price + discount),
          stock,
          images,
        },
      });
      return;
    }

    const now = new Date();
    const expiry = new Date(now);
    expiry.setFullYear(expiry.getFullYear() + 1);

    const sku = this.buildLegacySku(`${productId}-${Date.now()}`);
    await this.ensureVariantSkuAvailable(tx, sku);

    await tx.productVariant.create({
      data: {
        productId,
        form: ProductVariantForm.TABLET,
        strength: 'N/A',
        packSize: '1 unit',
        price: new Prisma.Decimal(price),
        mrp: new Prisma.Decimal(price + discount),
        stock,
        sku,
        expiryDate: expiry,
        manufactureDate: now,
        images,
      },
    });
  }

  private normalizeVariantInput(
    input: CreateProductVariantDto | UpsertProductVariantDto,
  ): NormalizedVariantInput {
    const price = this.toMoney(input.price, 'Variant price');
    const mrp = this.toMoney(input.mrp, 'Variant MRP');
    if (mrp < price) {
      throw new BadRequestException(`Variant MRP cannot be lower than price for SKU ${input.sku}`);
    }

    const stock = this.toStock(input.stock);
    const sku = input.sku.trim().toUpperCase();
    if (!sku) {
      throw new BadRequestException('SKU is required');
    }

    const strength = input.strength.trim();
    if (!strength) {
      throw new BadRequestException(`Strength is required for SKU ${sku}`);
    }

    const packSize = input.packSize.trim();
    if (!packSize) {
      throw new BadRequestException(`Pack size is required for SKU ${sku}`);
    }

    const expiryDate = new Date(input.expiryDate);
    if (Number.isNaN(expiryDate.getTime()) || expiryDate.getTime() <= Date.now()) {
      throw new BadRequestException(`Expiry date must be in the future for SKU ${sku}`);
    }

    const manufactureDate = input.manufactureDate ? new Date(input.manufactureDate) : undefined;
    if (manufactureDate && Number.isNaN(manufactureDate.getTime())) {
      throw new BadRequestException(`Invalid manufacture date for SKU ${sku}`);
    }
    if (manufactureDate && manufactureDate > expiryDate) {
      throw new BadRequestException(`Manufacture date cannot be later than expiry date for SKU ${sku}`);
    }

    return {
      form: input.form,
      strength,
      packSize,
      price: new Prisma.Decimal(price),
      mrp: new Prisma.Decimal(mrp),
      stock,
      sku,
      expiryDate,
      manufactureDate,
      images: input.images ?? [],
      requiresPrescription: input.requiresPrescription ?? false,
      isActive: input.isActive ?? true,
    };
  }

  private async ensureVariantSkuAvailable(
    tx: ProductTx,
    sku: string,
    currentVariantId?: string,
  ) {
    const conflict = await tx.productVariant.findFirst({
      where: {
        sku,
        ...(currentVariantId ? { id: { not: currentVariantId } } : {}),
      },
      select: { id: true },
    });

    if (conflict) {
      throw new BadRequestException(`SKU ${sku} already exists`);
    }
  }

  private async syncLegacySnapshot(tx: ProductTx, productId: string) {
    const variants = await tx.productVariant.findMany({
      where: { productId, isActive: true },
      orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
    });

    if (!variants.length) {
      await tx.product.update({
        where: { id: productId },
        data: {
          price: new Prisma.Decimal(0),
          discount: new Prisma.Decimal(0),
          stock: 0,
        },
      });
      return;
    }

    const now = new Date();
    const sellable = variants.filter((variant) => variant.expiryDate > now);
    const source = sellable.length ? sellable : variants;
    const primary = source[0];
    const totalStock = source.reduce((sum, variant) => sum + variant.stock, 0);
    const discount = Math.max(0, Number(primary.mrp) - Number(primary.price));

    await tx.product.update({
      where: { id: productId },
      data: {
        price: new Prisma.Decimal(Number(primary.price)),
        discount: new Prisma.Decimal(discount),
        stock: totalStock,
        ...(primary.images.length ? { images: primary.images } : {}),
      },
    });
  }

  private async getProductWithVariants(tx: ProductTx, productId: string): Promise<ProductWithVariants> {
    const product = await tx.product.findUnique({
      where: { id: productId },
      include: {
        healthCategory: true,
        variants: {
          orderBy: [{ createdAt: 'asc' }],
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return product;
  }

  private formatProduct(
    product: ProductWithVariants,
    options: {
      onlySellableVariants: boolean;
      pricingByVariantId?: Map<string, DiscountPricingResult>;
    },
  ) {
    const now = new Date();
    const variants = options.onlySellableVariants
      ? product.variants.filter((variant) => this.isVariantSellable(variant, now))
      : product.variants;

    const priceSource = variants.length ? variants : product.variants;
    const primary = priceSource
      .slice()
      .sort((left, right) => Number(left.price) - Number(right.price))[0];

    const fallbackPrice = Number(product.price ?? 0);
    const fallbackDiscount = Number(product.discount ?? 0);
    const price = primary ? Number(primary.price) : fallbackPrice;
    const mrp = primary ? Number(primary.mrp) : fallbackPrice + fallbackDiscount;
    const stock = variants.length
      ? variants.reduce((sum, variant) => sum + variant.stock, 0)
      : Number(product.stock ?? 0);

    const imagesFromVariant =
      variants.find((variant) => variant.images.length > 0)?.images ??
      primary?.images ??
      [];
    const resolvedProductImages = this.resolveStoredImages(product.images);
    const resolvedPrimaryImages = this.resolveStoredImages(
      imagesFromVariant.length ? imagesFromVariant : product.images,
    );
    const productContent = sanitizeProductContentOutput(product.productContent);
    const mappedVariants = variants.map((variant) =>
      this.formatVariant(
        variant,
        now,
        options.pricingByVariantId?.get(variant.id),
      ),
    );

    const highestDiscountPercentage = mappedVariants.length
      ? Math.max(...mappedVariants.map((variant) => variant.discountPercentage))
      : 0;

    const enrichedVariants = mappedVariants.map((variant) => ({
      ...variant,
      bestDeal:
        highestDiscountPercentage > 0 &&
        variant.discountPercentage === highestDiscountPercentage,
    }));

    const discountedStartingPrice = enrichedVariants.length
      ? Math.min(
          ...enrichedVariants.map((variant) => Number(variant.finalPrice ?? variant.price)),
        )
      : price;

    const dynamicDiscount = Math.max(
      0,
      Number((price - discountedStartingPrice).toFixed(2)),
    );

    return {
      ...product,
      productContent,
      price,
      discount: Math.max(0, mrp - price),
      dynamicDiscount,
      stock,
      rankingScore: this.computeSmartScore(product),
      images: resolvedPrimaryImages.length
        ? resolvedPrimaryImages
        : resolvedProductImages,
      startingPrice: price,
      discountedStartingPrice,
      isDiscounted: dynamicDiscount > 0,
      hasAvailableVariants: variants.length > 0,
      variants: enrichedVariants,
    };
  }

  private formatVariant(
    variant: ProductVariant,
    now: Date,
    pricing?: DiscountPricingResult,
  ) {
    const originalPrice = pricing?.originalUnitPrice ?? Number(variant.price);
    const finalPrice = pricing?.finalUnitPrice ?? Number(variant.price);
    const savingsAmount = pricing?.savingsAmount ?? 0;
    const discountPercentage = pricing?.discountPercentage ?? 0;

    return {
      ...variant,
      price: Number(variant.price),
      mrp: Number(variant.mrp),
      originalPrice,
      finalPrice,
      savingsAmount,
      discountPercentage,
      isDiscounted: savingsAmount > 0,
      appliedDiscounts: pricing?.appliedDiscounts ?? [],
      limitedTime: pricing?.flags.limitedTime ?? false,
      bestDeal: false,
      images: this.resolveStoredImages(variant.images),
      isExpired: variant.expiryDate <= now,
      isOutOfStock: variant.stock <= 0,
    };
  }

  private async buildVariantPricingMap(products: ProductWithVariants[]) {
    const pricingInputs = products.flatMap((product) =>
      product.variants.map((variant) => ({
        variantId: variant.id,
        productId: product.id,
        categoryId: product.categoryId,
        unitPrice: Number(variant.price),
        quantity: 1,
      })),
    );

    if (!pricingInputs.length) {
      return new Map<string, DiscountPricingResult>();
    }

    const pricingResults = await this.discountEngine.calculateVariantPricingBatch(
      pricingInputs,
    );

    return new Map(pricingResults.map((result) => [result.variantId, result]));
  }

  private isVariantSellable(variant: ProductVariant, now: Date) {
    return variant.isActive && variant.stock > 0 && variant.expiryDate > now;
  }

  private resolveNextImages(
    currentImages: string[],
    mode: 'add' | 'remove' | 'replace',
    incomingImages: string[],
  ) {
    if (mode === 'replace') {
      return [...new Set(incomingImages)];
    }

    if (mode === 'add') {
      return [...new Set([...(currentImages ?? []), ...incomingImages])];
    }

    const removeSet = new Set(
      incomingImages
        .map((image) => this.toImageIdentity(image))
        .filter((image): image is string => Boolean(image)),
    );

    return (currentImages ?? []).filter((image) => {
      const raw = String(image ?? '');
      const identity = this.toImageIdentity(raw);
      return !removeSet.has(raw) && !removeSet.has(identity);
    });
  }

  private toImageIdentity(value: string | null | undefined) {
    const raw = String(value ?? '').trim();
    if (!raw) {
      return '';
    }

    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      try {
        const parsed = new URL(raw);
        let key = parsed.pathname.replace(/^\/+/, '');
        const bucket = this.config.get<string>('S3_BUCKET_NAME');
        if (bucket && key.startsWith(`${bucket}/`)) {
          key = key.slice(bucket.length + 1);
        }

        return key || raw;
      } catch {
        return raw;
      }
    }

    return raw.replace(/^\/+/, '');
  }

  private buildLegacySku(seed: string) {
    const normalized = seed
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 36);
    const suffix = Date.now().toString().slice(-6);
    return `${normalized || 'PRK'}-LEG-${suffix}`;
  }

  private toMoney(value: number, label: string) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      throw new BadRequestException(`${label} must be a valid non-negative number`);
    }

    return Math.round((numeric + Number.EPSILON) * 100) / 100;
  }

  private toStock(value: number) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      throw new BadRequestException('Stock must be a valid non-negative integer');
    }

    return Math.floor(numeric);
  }

  private toScore(value: number, field: string) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      throw new BadRequestException(`${field} must be a non-negative integer`);
    }

    return Math.floor(numeric);
  }

  private normalizeHealthTag(value: string | undefined) {
    if (!value) {
      return '';
    }

    return value.trim().toLowerCase();
  }

  private normalizeHealthTags(values: string[] | undefined) {
    if (!Array.isArray(values)) {
      return [];
    }

    return Array.from(
      new Set(
        values
          .map((value) => String(value ?? '').trim().toLowerCase())
          .filter(Boolean),
      ),
    );
  }

  private normalizeOptionalText(value?: string | null) {
    if (value === undefined) {
      return undefined;
    }

    const trimmed = String(value ?? '').trim();
    return trimmed.length ? trimmed : null;
  }

  private normalizeBenefits(values: string[] | undefined) {
    if (!Array.isArray(values)) {
      return [];
    }

    return Array.from(
      new Set(
        values
          .map((value) => String(value ?? '').trim())
          .filter(Boolean),
      ),
    );
  }

  private computeSmartScore(product: {
    averageRating: Prisma.Decimal | number | string;
    priorityScore: number;
    popularityScore: number;
    isDoctorRecommended: boolean;
    isClinicallyTested: boolean;
  }) {
    return (
      Number(product.averageRating || 0) * 35 +
      Number(product.priorityScore || 0) * 0.45 +
      Number(product.popularityScore || 0) * 0.2 +
      (product.isDoctorRecommended ? 5 : 0) +
      (product.isClinicallyTested ? 5 : 0)
    );
  }

  private async assertCategoryExists(categoryName: string) {
    const category = await this.db.category.findFirst({
      where: {
        isActive: true,
        name: { equals: categoryName, mode: 'insensitive' },
      },
    });

    if (!category) {
      throw new BadRequestException('Category is invalid or inactive');
    }
  }

  private async assertHealthCategoryExists(healthCategoryId: string) {
    const healthCategory = await this.db.healthCategory.findUnique({
      where: { id: healthCategoryId },
      select: { id: true },
    });

    if (!healthCategory) {
      throw new BadRequestException('Health category does not exist');
    }
  }

  private getS3Client(region: string) {
    if (this.s3Client) {
      return this.s3Client;
    }

    const endpoint = this.config.get<string>('S3_ENDPOINT');
    const accessKeyId =
      this.config.get<string>('S3_ACCESS_KEY_ID') ?? this.config.get<string>('AWS_ACCESS_KEY_ID');
    const secretAccessKey =
      this.config.get<string>('S3_SECRET_ACCESS_KEY') ??
      this.config.get<string>('AWS_SECRET_ACCESS_KEY');
    const forcePathStyle = this.config.get<string>('S3_FORCE_PATH_STYLE', 'false') === 'true';

    this.s3Client = new S3Client({
      region,
      ...(endpoint ? { endpoint } : {}),
      ...(accessKeyId && secretAccessKey
        ? {
            credentials: {
              accessKeyId,
              secretAccessKey,
            },
          }
        : {}),
      forcePathStyle,
    });

    return this.s3Client;
  }

  private buildImageUrl(bucket: string, region: string, key: string) {
    const explicitPublicBase = this.config.get<string>('S3_PUBLIC_BASE_URL');
    if (explicitPublicBase) {
      return `${explicitPublicBase.replace(/\/$/, '')}/${key}`;
    }

    const endpoint = this.config.get<string>('S3_ENDPOINT');
    const forcePathStyle = this.config.get<string>('S3_FORCE_PATH_STYLE', 'false') === 'true';
    if (endpoint) {
      const cleanEndpoint = endpoint.replace(/\/$/, '');
      return forcePathStyle
        ? `${cleanEndpoint}/${bucket}/${key}`
        : `${cleanEndpoint}/${key}`;
    }

    return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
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
    const bucket = this.config.get<string>('S3_BUCKET_NAME');
    const region = this.config.get<string>('S3_REGION') ?? this.config.get<string>('AWS_REGION');
    if (!bucket || !region) {
      return raw;
    }

    return this.buildImageUrl(bucket, region, key);
  }

  private async uploadImageToS3(
    productId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    folder?: string,
  ) {
    if (!file?.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Image file is required');
    }

    if (!file.mimetype?.startsWith('image/')) {
      throw new BadRequestException('Only image files are allowed');
    }

    const maxSizeMb = Number(this.config.get<string>('S3_IMAGE_MAX_SIZE_MB', '8'));
    const maxSizeBytes = Math.max(1, maxSizeMb) * 1024 * 1024;
    if (file.size > maxSizeBytes) {
      throw new BadRequestException(`Image exceeds ${maxSizeMb}MB limit`);
    }

    const bucket = this.config.get<string>('S3_BUCKET_NAME');
    const region = this.config.get<string>('S3_REGION') ?? this.config.get<string>('AWS_REGION');
    if (!bucket || !region) {
      throw new BadRequestException(
        'S3 is not configured. Set S3_BUCKET_NAME and S3_REGION (or AWS_REGION).',
      );
    }

    const extension = this.resolveImageExtension(file.originalname, file.mimetype);
    const baseName = this.slugify(file.originalname.replace(/\.[^/.]+$/, '')) || 'image';
    const normalizedFolder = folder?.trim().replace(/^\/+|\/+$/g, '') || '';
    const keyPrefix = normalizedFolder
      ? `products/${productId}/${normalizedFolder}`
      : `products/${productId}`;
    const key = `${keyPrefix}/${Date.now()}-${randomUUID()}-${baseName}.${extension}`;

    const client = this.getS3Client(region);
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );

    return {
      key,
      imageUrl: this.buildImageUrl(bucket, region, key),
    };
  }

  private resolveImageExtension(originalName: string, mimeType: string) {
    const extensionFromName = originalName.match(/\.([a-zA-Z0-9]+)$/)?.[1]?.toLowerCase();
    if (extensionFromName) {
      return extensionFromName;
    }

    switch (mimeType) {
      case 'image/jpeg':
        return 'jpg';
      case 'image/png':
        return 'png';
      case 'image/webp':
        return 'webp';
      case 'image/avif':
        return 'avif';
      case 'image/gif':
        return 'gif';
      default:
        return 'jpg';
    }
  }

  private computeDiscount(type: CouponTypeValue, value: number, amount: number, maxDiscount?: number) {
    if (type === CouponType.FIXED) {
      return Math.min(amount, value);
    }

    const raw = (amount * value) / 100;
    if (maxDiscount !== undefined) {
      return Math.min(raw, maxDiscount);
    }

    return raw;
  }

  private slugify(input: string) {
    return input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  }

  private async generateUniqueSlug(base: string) {
    let slug = base;
    let index = 1;

    while (await this.db.product.findUnique({ where: { slug } })) {
      slug = `${base}-${index}`;
      index += 1;
    }

    return slug;
  }

  private async generateUniqueCategorySlug(base: string, excludeId?: string) {
    let slug = base;
    let index = 1;

    // Avoid collisions while allowing same record updates.
    while (
      await this.db.category.findFirst({
        where: {
          slug,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      })
    ) {
      slug = `${base}-${index}`;
      index += 1;
    }

    return slug;
  }

  private async generateUniqueHealthCategorySlug(base: string, excludeId?: string) {
    let slug = base;
    let index = 1;

    while (
      await this.db.healthCategory.findFirst({
        where: {
          slug,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      })
    ) {
      slug = `${base}-${index}`;
      index += 1;
    }

    return slug;
  }
}

