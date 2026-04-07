import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DiscountScope, DiscountType, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { DiscountEngineService } from './discount-engine.service';
import { CreateDiscountDto } from './dto/create-discount.dto';
import { DiscountQueryDto } from './dto/discount-query.dto';
import { UpdateDiscountDto } from './dto/update-discount.dto';

type ScopeTargetIds = {
  productIds: string[];
  variantIds: string[];
  categoryIds: string[];
};

const discountRelationsInclude = {
  products: {
    select: {
      productId: true,
      product: {
        select: {
          id: true,
          title: true,
          slug: true,
        },
      },
    },
  },
  variants: {
    select: {
      variantId: true,
      variant: {
        select: {
          id: true,
          sku: true,
          productId: true,
          product: {
            select: {
              title: true,
            },
          },
        },
      },
    },
  },
  categories: {
    select: {
      categoryId: true,
      category: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  },
} satisfies Prisma.DiscountInclude;

type DiscountWithRelations = Prisma.DiscountGetPayload<{
  include: typeof discountRelationsInclude;
}>;

@Injectable()
export class DiscountsService {
  private readonly interactiveTxOptions = {
    maxWait: 10_000,
    timeout: 20_000,
  };

  private readonly discountTargetOptionsLimits = {
    products: 500,
    variants: 2_500,
    categories: 500,
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly discountEngine: DiscountEngineService,
  ) {}

  async createDiscount(adminId: string, dto: CreateDiscountDto) {
    const normalized = this.normalizeDiscountPayload(dto);
    await this.ensureScopeTargetsExist(normalized.scopeTargets);

    const created = await this.prisma.discount.create({
      data: {
        name: normalized.name,
        description: normalized.description,
        type: normalized.type,
        value: new Prisma.Decimal(normalized.value),
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        isActive: normalized.isActive,
        scope: normalized.scope,
        minOrderValue:
          normalized.minOrderValue !== undefined
            ? new Prisma.Decimal(normalized.minOrderValue)
            : undefined,
        maxDiscountAmount:
          normalized.maxDiscountAmount !== undefined
            ? new Prisma.Decimal(normalized.maxDiscountAmount)
            : undefined,
        usageLimit: normalized.usageLimit,
        priority: normalized.priority,
        stackable: normalized.stackable,
        createdBy: adminId,
        products: normalized.scopeTargets.productIds.length
          ? {
              createMany: {
                data: normalized.scopeTargets.productIds.map((productId) => ({
                  productId,
                })),
                skipDuplicates: true,
              },
            }
          : undefined,
        variants: normalized.scopeTargets.variantIds.length
          ? {
              createMany: {
                data: normalized.scopeTargets.variantIds.map((variantId) => ({
                  variantId,
                })),
                skipDuplicates: true,
              },
            }
          : undefined,
        categories: normalized.scopeTargets.categoryIds.length
          ? {
              createMany: {
                data: normalized.scopeTargets.categoryIds.map((categoryId) => ({
                  categoryId,
                })),
                skipDuplicates: true,
              },
            }
          : undefined,
      },
      include: discountRelationsInclude,
    });

    await this.discountEngine.invalidateActiveDiscountCache();
    return this.mapAdminDiscount(created);
  }

  async listDiscounts(query: DiscountQueryDto) {
    const where: Prisma.DiscountWhereInput = {
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.scope ? { scope: query.scope } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              {
                description: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.discount.findMany({
        where,
        include: discountRelationsInclude,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.discount.count({ where }),
    ]);

    return {
      items: items.map((item) => this.mapAdminDiscount(item)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        pages: Math.ceil(total / query.limit),
      },
    };
  }

  async getDiscountById(id: string, includeDeleted = true) {
    const discount = await this.prisma.discount.findFirst({
      where: {
        id,
        ...(includeDeleted ? {} : { deletedAt: null }),
      },
      include: discountRelationsInclude,
    });

    if (!discount) {
      throw new NotFoundException('Discount not found');
    }

    return this.mapAdminDiscount(discount);
  }

  async getDiscountTargetOptions() {
    const [products, variants, categories] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where: {
          isPublished: true,
        },
        select: {
          id: true,
          title: true,
          slug: true,
          category: true,
          categoryId: true,
        },
        orderBy: [{ updatedAt: 'desc' }],
        take: this.discountTargetOptionsLimits.products,
      }),
      this.prisma.productVariant.findMany({
        where: {
          isActive: true,
          product: {
            isPublished: true,
          },
        },
        select: {
          id: true,
          sku: true,
          form: true,
          packSize: true,
          productId: true,
          product: {
            select: {
              title: true,
              categoryId: true,
            },
          },
        },
        orderBy: [{ updatedAt: 'desc' }],
        take: this.discountTargetOptionsLimits.variants,
      }),
      this.prisma.category.findMany({
        where: {
          isActive: true,
        },
        select: {
          id: true,
          name: true,
          slug: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        take: this.discountTargetOptionsLimits.categories,
      }),
    ]);

    return {
      products: products.map((product) => ({
        id: product.id,
        label: product.title,
        subtitle: `${product.category} | ${product.slug}`,
        categoryId: product.categoryId,
      })),
      variants: variants.map((variant) => ({
        id: variant.id,
        label: `${variant.product.title} | ${variant.form} | ${variant.packSize}`,
        subtitle: variant.sku,
        productId: variant.productId,
        categoryId: variant.product.categoryId,
      })),
      categories: categories.map((category) => ({
        id: category.id,
        label: category.name,
        subtitle: category.slug,
      })),
    };
  }

  async updateDiscount(id: string, dto: UpdateDiscountDto) {
    const existing = await this.prisma.discount.findFirst({
      where: { id, deletedAt: null },
      include: {
        products: { select: { productId: true } },
        variants: { select: { variantId: true } },
        categories: { select: { categoryId: true } },
      },
    });

    if (!existing) {
      throw new NotFoundException('Discount not found');
    }

    const scope = dto.scope ?? existing.scope;
    const shouldSyncScopeTargets =
      dto.scope !== undefined ||
      dto.productIds !== undefined ||
      dto.variantIds !== undefined ||
      dto.categoryIds !== undefined;

    const scopeTargets: ScopeTargetIds = {
      productIds: this.uniqueIds(
        dto.productIds ??
          (scope === DiscountScope.PRODUCT
            ? existing.products.map((item) => item.productId)
            : shouldSyncScopeTargets
              ? []
              : existing.products.map((item) => item.productId)),
      ),
      variantIds: this.uniqueIds(
        dto.variantIds ??
          (scope === DiscountScope.VARIANT
            ? existing.variants.map((item) => item.variantId)
            : shouldSyncScopeTargets
              ? []
              : existing.variants.map((item) => item.variantId)),
      ),
      categoryIds: this.uniqueIds(
        dto.categoryIds ??
          (scope === DiscountScope.CATEGORY
            ? existing.categories.map((item) => item.categoryId)
            : shouldSyncScopeTargets
              ? []
              : existing.categories.map((item) => item.categoryId)),
      ),
    };

    if (shouldSyncScopeTargets) {
      this.validateScopeTargets(scope, scopeTargets);
    }

    const type = dto.type ?? existing.type;
    const value = dto.value ?? Number(existing.value);
    this.validateTypeAndValue(type, value);

    const startDate = dto.startDate ?? existing.startDate;
    const endDate = dto.endDate ?? existing.endDate;
    this.validateDateRange(startDate, endDate);

    const minOrderValue =
      dto.minOrderValue !== undefined
        ? dto.minOrderValue
        : existing.minOrderValue !== null
          ? Number(existing.minOrderValue)
          : undefined;

    const maxDiscountAmount =
      dto.maxDiscountAmount !== undefined
        ? dto.maxDiscountAmount
        : existing.maxDiscountAmount !== null
          ? Number(existing.maxDiscountAmount)
          : undefined;

    const usageLimit = dto.usageLimit ?? existing.usageLimit ?? undefined;

    this.validateNumericRules({
      minOrderValue,
      maxDiscountAmount,
      usageLimit,
      usageCount: existing.usageCount,
    });

    if (dto.isActive && endDate < new Date()) {
      throw new BadRequestException('Expired discounts cannot be activated');
    }

    if (shouldSyncScopeTargets) {
      await this.ensureScopeTargetsExist(scopeTargets);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.discount.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          type,
          value: new Prisma.Decimal(value),
          startDate,
          endDate,
          isActive: dto.isActive,
          scope,
          minOrderValue:
            minOrderValue !== undefined
              ? new Prisma.Decimal(minOrderValue)
              : dto.minOrderValue === null
                ? null
                : undefined,
          maxDiscountAmount:
            maxDiscountAmount !== undefined
              ? new Prisma.Decimal(maxDiscountAmount)
              : dto.maxDiscountAmount === null
                ? null
                : undefined,
          usageLimit:
            dto.usageLimit !== undefined ? dto.usageLimit : undefined,
          priority: dto.priority,
          stackable: dto.stackable,
        },
      });

      if (shouldSyncScopeTargets) {
        await tx.discountProduct.deleteMany({ where: { discountId: id } });
        await tx.discountVariant.deleteMany({ where: { discountId: id } });
        await tx.discountCategory.deleteMany({ where: { discountId: id } });

        if (scope === DiscountScope.PRODUCT && scopeTargets.productIds.length) {
          await tx.discountProduct.createMany({
            data: scopeTargets.productIds.map((productId) => ({
              discountId: id,
              productId,
            })),
            skipDuplicates: true,
          });
        }

        if (scope === DiscountScope.VARIANT && scopeTargets.variantIds.length) {
          await tx.discountVariant.createMany({
            data: scopeTargets.variantIds.map((variantId) => ({
              discountId: id,
              variantId,
            })),
            skipDuplicates: true,
          });
        }

        if (scope === DiscountScope.CATEGORY && scopeTargets.categoryIds.length) {
          await tx.discountCategory.createMany({
            data: scopeTargets.categoryIds.map((categoryId) => ({
              discountId: id,
              categoryId,
            })),
            skipDuplicates: true,
          });
        }
      }
    }, this.interactiveTxOptions);

    const updated = await this.prisma.discount.findUniqueOrThrow({
      where: { id },
      include: discountRelationsInclude,
    });

    await this.discountEngine.invalidateActiveDiscountCache();
    return this.mapAdminDiscount(updated);
  }

  async softDeleteDiscount(id: string) {
    const existing = await this.prisma.discount.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Discount not found');
    }

    const updated = await this.prisma.discount.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
      },
      include: discountRelationsInclude,
    });

    await this.discountEngine.invalidateActiveDiscountCache();
    return this.mapAdminDiscount(updated);
  }

  async activateDiscount(id: string) {
    const existing = await this.prisma.discount.findFirst({
      where: { id, deletedAt: null },
      include: discountRelationsInclude,
    });

    if (!existing) {
      throw new NotFoundException('Discount not found');
    }

    if (existing.endDate < new Date()) {
      throw new BadRequestException('Cannot activate an expired discount');
    }

    const updated = await this.prisma.discount.update({
      where: { id },
      data: {
        isActive: true,
      },
      include: discountRelationsInclude,
    });

    await this.discountEngine.invalidateActiveDiscountCache();
    return this.mapAdminDiscount(updated);
  }

  async deactivateDiscount(id: string) {
    const existing = await this.prisma.discount.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Discount not found');
    }

    const updated = await this.prisma.discount.update({
      where: { id },
      data: {
        isActive: false,
      },
      include: discountRelationsInclude,
    });

    await this.discountEngine.invalidateActiveDiscountCache();
    return this.mapAdminDiscount(updated);
  }

  async getActiveCampaigns() {
    const now = new Date();
    const discounts = await this.prisma.discount.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        startDate: { lte: now },
        endDate: { gte: now },
      },
      orderBy: [{ priority: 'desc' }, { endDate: 'asc' }],
      take: 50,
    });

    return discounts
      .filter(
        (discount) =>
          discount.usageLimit === null || discount.usageCount < discount.usageLimit,
      )
      .map((discount) => {
        return {
          id: discount.id,
          name: discount.name,
          description: discount.description,
          scope: discount.scope,
          type: discount.type,
          value: Number(discount.value),
          startsAt: discount.startDate,
          endsAt: discount.endDate,
          limitedTime:
            discount.endDate.getTime() - now.getTime() <= 48 * 60 * 60 * 1000,
        };
      });
  }

  private normalizeDiscountPayload(dto: CreateDiscountDto) {
    this.validateTypeAndValue(dto.type, dto.value);
    this.validateDateRange(dto.startDate, dto.endDate);

    this.validateNumericRules({
      minOrderValue: dto.minOrderValue,
      maxDiscountAmount: dto.maxDiscountAmount,
      usageLimit: dto.usageLimit,
      usageCount: 0,
    });

    const scopeTargets: ScopeTargetIds = {
      productIds: this.uniqueIds(dto.productIds),
      variantIds: this.uniqueIds(dto.variantIds),
      categoryIds: this.uniqueIds(dto.categoryIds),
    };

    this.validateScopeTargets(dto.scope, scopeTargets);

    return {
      name: dto.name.trim(),
      description: dto.description?.trim(),
      type: dto.type,
      value: dto.value,
      startDate: dto.startDate,
      endDate: dto.endDate,
      isActive: dto.isActive ?? false,
      scope: dto.scope,
      minOrderValue: dto.minOrderValue,
      maxDiscountAmount: dto.maxDiscountAmount,
      usageLimit: dto.usageLimit,
      priority: dto.priority ?? 0,
      stackable: dto.stackable ?? false,
      scopeTargets,
    };
  }

  private validateTypeAndValue(type: DiscountType, value: number) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new BadRequestException('Discount value must be greater than 0');
    }

    if (type === DiscountType.PERCENTAGE && value > 100) {
      throw new BadRequestException(
        'Percentage discount value cannot exceed 100',
      );
    }
  }

  private validateDateRange(startDate: Date, endDate: Date) {
    if (!(startDate instanceof Date) || Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('startDate must be a valid date');
    }

    if (!(endDate instanceof Date) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('endDate must be a valid date');
    }

    if (endDate <= startDate) {
      throw new BadRequestException('endDate must be greater than startDate');
    }
  }

  private validateNumericRules(input: {
    minOrderValue?: number;
    maxDiscountAmount?: number;
    usageLimit?: number;
    usageCount: number;
  }) {
    if (input.minOrderValue !== undefined && input.minOrderValue < 0) {
      throw new BadRequestException('minOrderValue cannot be negative');
    }

    if (
      input.maxDiscountAmount !== undefined &&
      input.maxDiscountAmount <= 0
    ) {
      throw new BadRequestException('maxDiscountAmount must be greater than 0');
    }

    if (input.usageLimit !== undefined && input.usageLimit < 1) {
      throw new BadRequestException('usageLimit must be at least 1');
    }

    if (
      input.usageLimit !== undefined &&
      input.usageCount > input.usageLimit
    ) {
      throw new BadRequestException('usageLimit cannot be lower than usageCount');
    }
  }

  private validateScopeTargets(scope: DiscountScope, scopeTargets: ScopeTargetIds) {
    const hasProducts = scopeTargets.productIds.length > 0;
    const hasVariants = scopeTargets.variantIds.length > 0;
    const hasCategories = scopeTargets.categoryIds.length > 0;

    if (scope === DiscountScope.PRODUCT) {
      if (!hasProducts || hasVariants || hasCategories) {
        throw new BadRequestException(
          'PRODUCT scope requires productIds and cannot include variantIds/categoryIds',
        );
      }
      return;
    }

    if (scope === DiscountScope.VARIANT) {
      if (!hasVariants || hasProducts || hasCategories) {
        throw new BadRequestException(
          'VARIANT scope requires variantIds and cannot include productIds/categoryIds',
        );
      }
      return;
    }

    if (scope === DiscountScope.CATEGORY) {
      if (!hasCategories || hasProducts || hasVariants) {
        throw new BadRequestException(
          'CATEGORY scope requires categoryIds and cannot include productIds/variantIds',
        );
      }
      return;
    }

    if (hasProducts || hasVariants || hasCategories) {
      throw new BadRequestException(
        'GLOBAL scope cannot include productIds, variantIds, or categoryIds',
      );
    }
  }

  private async ensureScopeTargetsExist(scopeTargets: ScopeTargetIds) {
    if (scopeTargets.productIds.length) {
      const count = await this.prisma.product.count({
        where: {
          id: { in: scopeTargets.productIds },
        },
      });

      if (count !== scopeTargets.productIds.length) {
        throw new BadRequestException('One or more productIds do not exist');
      }
    }

    if (scopeTargets.variantIds.length) {
      const count = await this.prisma.productVariant.count({
        where: {
          id: { in: scopeTargets.variantIds },
        },
      });

      if (count !== scopeTargets.variantIds.length) {
        throw new BadRequestException('One or more variantIds do not exist');
      }
    }

    if (scopeTargets.categoryIds.length) {
      const count = await this.prisma.category.count({
        where: {
          id: { in: scopeTargets.categoryIds },
        },
      });

      if (count !== scopeTargets.categoryIds.length) {
        throw new BadRequestException('One or more categoryIds do not exist');
      }
    }
  }

  private mapAdminDiscount(discount: DiscountWithRelations) {
    return {
      id: discount.id,
      name: discount.name,
      description: discount.description,
      type: discount.type,
      value: Number(discount.value),
      startDate: discount.startDate,
      endDate: discount.endDate,
      isActive: discount.isActive,
      scope: discount.scope,
      minOrderValue:
        discount.minOrderValue !== null ? Number(discount.minOrderValue) : null,
      maxDiscountAmount:
        discount.maxDiscountAmount !== null
          ? Number(discount.maxDiscountAmount)
          : null,
      usageLimit: discount.usageLimit,
      usageCount: discount.usageCount,
      priority: discount.priority,
      stackable: discount.stackable,
      createdBy: discount.createdBy,
      createdAt: discount.createdAt,
      updatedAt: discount.updatedAt,
      deletedAt: discount.deletedAt,
      productIds: discount.products.map((item) => item.productId),
      variantIds: discount.variants.map((item) => item.variantId),
      categoryIds: discount.categories.map((item) => item.categoryId),
      products: discount.products.map((item) => ({
        id: item.product.id,
        title: item.product.title,
        slug: item.product.slug,
      })),
      variants: discount.variants.map((item) => ({
        id: item.variant.id,
        sku: item.variant.sku,
        productId: item.variant.productId,
        productTitle: item.variant.product.title,
      })),
      categories: discount.categories.map((item) => ({
        id: item.category.id,
        name: item.category.name,
        slug: item.category.slug,
      })),
    };
  }

  private uniqueIds(values: string[] | undefined) {
    if (!Array.isArray(values)) {
      return [];
    }

    return Array.from(
      new Set(values.map((value) => value.trim()).filter(Boolean)),
    );
  }
}
