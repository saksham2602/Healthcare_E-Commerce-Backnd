import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { DiscountScope, DiscountType, Prisma } from '@prisma/client';
import { Cache } from 'cache-manager';
import { PrismaService } from '../database/prisma.service';

const ACTIVE_DISCOUNTS_CACHE_KEY = 'discounts:active:v1';
const ACTIVE_DISCOUNTS_TTL_SECONDS = 30;
const LIMITED_TIME_WINDOW_MS = 48 * 60 * 60 * 1000;

const SCOPE_RANK: Record<DiscountScope, number> = {
  [DiscountScope.VARIANT]: 4,
  [DiscountScope.PRODUCT]: 3,
  [DiscountScope.CATEGORY]: 2,
  [DiscountScope.GLOBAL]: 1,
};

type ActiveDiscount = Prisma.DiscountGetPayload<{
  include: {
    products: { select: { productId: true } };
    variants: { select: { variantId: true } };
    categories: { select: { categoryId: true } };
  };
}>;

export type DiscountPricingInput = {
  variantId: string;
  productId: string;
  categoryId?: string | null;
  unitPrice: number;
  quantity?: number;
  orderAmountForEligibility?: number;
  now?: Date;
};

export type AppliedDiscountBreakdown = {
  id: string;
  name: string;
  scope: DiscountScope;
  type: DiscountType;
  value: number;
  amount: number;
  amountPerUnit: number;
  stackable: boolean;
  startsAt: string;
  endsAt: string;
  limitedTime: boolean;
};

export type DiscountPricingResult = {
  variantId: string;
  productId: string;
  quantity: number;
  originalUnitPrice: number;
  finalUnitPrice: number;
  originalLinePrice: number;
  finalLinePrice: number;
  savingsAmount: number;
  discountPercentage: number;
  isDiscounted: boolean;
  appliedDiscounts: AppliedDiscountBreakdown[];
  flags: {
    limitedTime: boolean;
    bestDeal: boolean;
  };
};

type PricingOutcome = {
  appliedDiscounts: AppliedDiscountBreakdown[];
  totalSavings: number;
  finalLinePrice: number;
};

@Injectable()
export class DiscountEngineService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
  ) {}

  async getActiveDiscounts(forceRefresh = false): Promise<ActiveDiscount[]> {
    if (!forceRefresh) {
      const cached = await this.cacheManager.get<ActiveDiscount[]>(
        ACTIVE_DISCOUNTS_CACHE_KEY,
      );
      if (cached) {
        return cached;
      }
    }

    const now = new Date();
    const discounts = await this.prisma.discount.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        startDate: { lte: now },
        endDate: { gte: now },
      },
      include: {
        products: { select: { productId: true } },
        variants: { select: { variantId: true } },
        categories: { select: { categoryId: true } },
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    });

    const usageEligible = discounts.filter(
      (discount) =>
        discount.usageLimit === null ||
        discount.usageCount < discount.usageLimit,
    );

    await this.cacheManager.set(
      ACTIVE_DISCOUNTS_CACHE_KEY,
      usageEligible,
      ACTIVE_DISCOUNTS_TTL_SECONDS,
    );

    return usageEligible;
  }

  async invalidateActiveDiscountCache() {
    await this.cacheManager.del(ACTIVE_DISCOUNTS_CACHE_KEY);
  }

  async calculateVariantPricing(
    input: DiscountPricingInput,
  ): Promise<DiscountPricingResult> {
    const [result] = await this.calculateVariantPricingBatch([input]);
    return result;
  }

  async calculateVariantPricingBatch(
    inputs: DiscountPricingInput[],
  ): Promise<DiscountPricingResult[]> {
    if (!inputs.length) {
      return [];
    }

    const activeDiscounts = await this.getActiveDiscounts();
    return inputs.map((input) =>
      this.calculateWithActiveDiscounts(input, activeDiscounts),
    );
  }

  async reserveDiscountUsage(
    tx: Prisma.TransactionClient,
    discountIds: string[],
  ) {
    const uniqueDiscountIds = Array.from(
      new Set(discountIds.map((id) => id.trim()).filter(Boolean)),
    );

    if (!uniqueDiscountIds.length) {
      return;
    }

    const now = new Date();

    for (const discountId of uniqueDiscountIds) {
      const discount = await tx.discount.findUnique({
        where: { id: discountId },
        select: {
          id: true,
          name: true,
          isActive: true,
          deletedAt: true,
          startDate: true,
          endDate: true,
          usageLimit: true,
        },
      });

      if (!discount || discount.deletedAt) {
        throw new BadRequestException('Discount no longer exists');
      }

      if (!discount.isActive || discount.startDate > now || discount.endDate < now) {
        throw new BadRequestException(
          `Discount ${discount.name} is no longer active`,
        );
      }

      const reservation = await tx.discount.updateMany({
        where: {
          id: discount.id,
          deletedAt: null,
          isActive: true,
          startDate: { lte: now },
          endDate: { gte: now },
          ...(discount.usageLimit !== null
            ? { usageCount: { lt: discount.usageLimit } }
            : {}),
        },
        data: {
          usageCount: { increment: 1 },
        },
      });

      if (reservation.count === 0) {
        throw new BadRequestException(
          `Discount ${discount.name} usage limit reached`,
        );
      }
    }
  }

  private calculateWithActiveDiscounts(
    input: DiscountPricingInput,
    activeDiscounts: ActiveDiscount[],
  ): DiscountPricingResult {
    const quantity = this.normalizeQuantity(input.quantity ?? 1);
    const originalUnitPrice = this.roundMoney(input.unitPrice);
    if (originalUnitPrice < 0) {
      throw new BadRequestException('Price cannot be negative');
    }

    const now = input.now ?? new Date();
    const originalLinePrice = this.roundMoney(originalUnitPrice * quantity);
    const eligibilityAmount = this.roundMoney(
      Math.max(0, input.orderAmountForEligibility ?? originalLinePrice),
    );

    const applicableDiscounts = activeDiscounts.filter((discount) =>
      this.isApplicableDiscount({
        discount,
        input,
        lineAmount: originalLinePrice,
        eligibilityAmount,
        now,
      }),
    );

    const outcome = this.resolveAndApplyDiscounts(
      applicableDiscounts,
      originalLinePrice,
      quantity,
      now,
    );

    const finalLinePrice = this.roundMoney(
      Math.max(0, outcome.finalLinePrice),
    );
    const finalUnitPrice = this.roundMoney(finalLinePrice / quantity);
    const savingsAmount = this.roundMoney(originalLinePrice - finalLinePrice);
    const discountPercentage =
      originalLinePrice > 0
        ? this.roundMoney((savingsAmount / originalLinePrice) * 100)
        : 0;

    return {
      variantId: input.variantId,
      productId: input.productId,
      quantity,
      originalUnitPrice,
      finalUnitPrice,
      originalLinePrice,
      finalLinePrice,
      savingsAmount,
      discountPercentage,
      isDiscounted: savingsAmount > 0,
      appliedDiscounts: outcome.appliedDiscounts,
      flags: {
        limitedTime: outcome.appliedDiscounts.some(
          (discount) => discount.limitedTime,
        ),
        bestDeal: false,
      },
    };
  }

  private isApplicableDiscount(params: {
    discount: ActiveDiscount;
    input: DiscountPricingInput;
    lineAmount: number;
    eligibilityAmount: number;
    now: Date;
  }) {
    const { discount, input, eligibilityAmount, now } = params;

    if (!discount.isActive || discount.deletedAt !== null) {
      return false;
    }

    if (discount.startDate > now || discount.endDate < now) {
      return false;
    }

    if (
      discount.usageLimit !== null &&
      discount.usageCount >= discount.usageLimit
    ) {
      return false;
    }

    if (
      discount.minOrderValue !== null &&
      eligibilityAmount < Number(discount.minOrderValue)
    ) {
      return false;
    }

    switch (discount.scope) {
      case DiscountScope.GLOBAL:
        return true;
      case DiscountScope.PRODUCT:
        return discount.products.some(
          (productLink) => productLink.productId === input.productId,
        );
      case DiscountScope.VARIANT:
        return discount.variants.some(
          (variantLink) => variantLink.variantId === input.variantId,
        );
      case DiscountScope.CATEGORY:
        if (!input.categoryId) {
          return false;
        }

        return discount.categories.some(
          (categoryLink) => categoryLink.categoryId === input.categoryId,
        );
      default:
        return false;
    }
  }

  private resolveAndApplyDiscounts(
    discounts: ActiveDiscount[],
    lineAmount: number,
    quantity: number,
    now: Date,
  ): PricingOutcome {
    if (!discounts.length) {
      return {
        appliedDiscounts: [],
        totalSavings: 0,
        finalLinePrice: lineAmount,
      };
    }

    const stackable = discounts.filter((discount) => discount.stackable);
    const nonStackable = discounts.filter((discount) => !discount.stackable);

    const bestNonStackable = this.pickBestNonStackable(
      nonStackable,
      lineAmount,
      quantity,
    );

    const nonStackableOutcome = bestNonStackable
      ? this.applySingleDiscount(bestNonStackable, lineAmount, quantity, now)
      : {
          appliedDiscounts: [] as AppliedDiscountBreakdown[],
          totalSavings: 0,
          finalLinePrice: lineAmount,
        };

    const stackableOutcome = stackable.length
      ? this.applyStackableDiscounts(stackable, lineAmount, quantity, now)
      : {
          appliedDiscounts: [] as AppliedDiscountBreakdown[],
          totalSavings: 0,
          finalLinePrice: lineAmount,
        };

    if (bestNonStackable && stackable.length) {
      if (nonStackableOutcome.totalSavings >= stackableOutcome.totalSavings) {
        return nonStackableOutcome;
      }

      return stackableOutcome;
    }

    if (bestNonStackable) {
      return nonStackableOutcome;
    }

    return stackableOutcome;
  }

  private pickBestNonStackable(
    discounts: ActiveDiscount[],
    lineAmount: number,
    quantity: number,
  ): ActiveDiscount | null {
    if (!discounts.length) {
      return null;
    }

    const sorted = discounts
      .slice()
      .sort((left, right) =>
        this.compareDiscountPriority(left, right, lineAmount, quantity),
      );

    return sorted[0] ?? null;
  }

  private compareDiscountPriority(
    left: ActiveDiscount,
    right: ActiveDiscount,
    lineAmount: number,
    quantity: number,
  ) {
    if (right.priority !== left.priority) {
      return right.priority - left.priority;
    }

    const scopeRankGap = SCOPE_RANK[right.scope] - SCOPE_RANK[left.scope];
    if (scopeRankGap !== 0) {
      return scopeRankGap;
    }

    const rightBenefit = this.computeDiscountAmount(
      right,
      lineAmount,
      quantity,
    );
    const leftBenefit = this.computeDiscountAmount(left, lineAmount, quantity);

    if (rightBenefit !== leftBenefit) {
      return rightBenefit - leftBenefit;
    }

    return left.createdAt.getTime() - right.createdAt.getTime();
  }

  private applySingleDiscount(
    discount: ActiveDiscount,
    lineAmount: number,
    quantity: number,
    now: Date,
  ): PricingOutcome {
    const amount = this.computeDiscountAmount(discount, lineAmount, quantity);
    if (amount <= 0) {
      return {
        appliedDiscounts: [],
        totalSavings: 0,
        finalLinePrice: lineAmount,
      };
    }

    const finalLinePrice = this.roundMoney(Math.max(0, lineAmount - amount));
    return {
      appliedDiscounts: [
        this.toDiscountBreakdown(discount, amount, quantity, now),
      ],
      totalSavings: amount,
      finalLinePrice,
    };
  }

  private applyStackableDiscounts(
    discounts: ActiveDiscount[],
    lineAmount: number,
    quantity: number,
    now: Date,
  ): PricingOutcome {
    let runningAmount = lineAmount;
    let totalSavings = 0;

    const appliedDiscounts: AppliedDiscountBreakdown[] = [];

    const ordered = discounts
      .slice()
      .sort((left, right) =>
        this.compareDiscountPriority(left, right, lineAmount, quantity),
      );

    for (const discount of ordered) {
      if (runningAmount <= 0) {
        break;
      }

      const amount = this.computeDiscountAmount(discount, runningAmount, quantity);
      if (amount <= 0) {
        continue;
      }

      runningAmount = this.roundMoney(Math.max(0, runningAmount - amount));
      totalSavings = this.roundMoney(totalSavings + amount);

      appliedDiscounts.push(
        this.toDiscountBreakdown(discount, amount, quantity, now),
      );
    }

    return {
      appliedDiscounts,
      totalSavings,
      finalLinePrice: runningAmount,
    };
  }

  private computeDiscountAmount(
    discount: ActiveDiscount,
    lineAmount: number,
    quantity: number,
  ) {
    const safeLineAmount = this.roundMoney(Math.max(0, lineAmount));
    const discountValue = Number(discount.value);

    let amount =
      discount.type === DiscountType.PERCENTAGE
        ? this.roundMoney((safeLineAmount * discountValue) / 100)
        : this.roundMoney(discountValue * quantity);

    if (discount.maxDiscountAmount !== null) {
      amount = Math.min(amount, Number(discount.maxDiscountAmount));
    }

    return this.roundMoney(Math.min(safeLineAmount, Math.max(0, amount)));
  }

  private toDiscountBreakdown(
    discount: ActiveDiscount,
    amount: number,
    quantity: number,
    now: Date,
  ): AppliedDiscountBreakdown {
    return {
      id: discount.id,
      name: discount.name,
      scope: discount.scope,
      type: discount.type,
      value: Number(discount.value),
      amount,
      amountPerUnit: this.roundMoney(amount / quantity),
      stackable: discount.stackable,
      startsAt: discount.startDate.toISOString(),
      endsAt: discount.endDate.toISOString(),
      limitedTime: this.isLimitedTime(discount, now),
    };
  }

  private isLimitedTime(discount: ActiveDiscount, now: Date) {
    const timeLeft = discount.endDate.getTime() - now.getTime();
    return timeLeft > 0 && timeLeft <= LIMITED_TIME_WINDOW_MS;
  }

  private normalizeQuantity(value: number) {
    const quantity = Math.floor(Number(value));
    if (!Number.isFinite(quantity) || quantity < 1) {
      throw new BadRequestException('Quantity must be at least 1');
    }

    return quantity;
  }

  private roundMoney(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }
}
