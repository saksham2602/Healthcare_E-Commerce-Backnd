import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CouponsService } from '../coupons/coupons.service';
import { PrismaService } from '../database/prisma.service';
import {
  DiscountEngineService,
  DiscountPricingInput,
} from './discount-engine.service';
import { CalculatePricingDto } from './dto/calculate-pricing.dto';
import {
  CheckoutSummaryDto,
  CheckoutSummaryItemDto,
} from './dto/checkout-summary.dto';

type VariantWithProduct = Prisma.ProductVariantGetPayload<{
  include: {
    product: true;
  };
}>;

type CartWithItems = Prisma.CartGetPayload<{
  include: {
    items: {
      include: {
        product: true;
        variant: {
          include: {
            product: true;
          };
        };
      };
    };
  };
}>;

@Injectable()
export class DiscountPricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discountEngine: DiscountEngineService,
    private readonly couponsService: CouponsService,
  ) {}

  async calculateVariantPrice(dto: CalculatePricingDto) {
    const variant = await this.prisma.productVariant.findUnique({
      where: { id: dto.variantId },
      include: { product: true },
    });

    if (!variant || !variant.product.isPublished) {
      throw new NotFoundException('Variant not found');
    }

    this.assertVariantPurchasable(variant, dto.quantity);

    const pricing = await this.discountEngine.calculateVariantPricing({
      variantId: variant.id,
      productId: variant.productId,
      categoryId: variant.product.categoryId,
      unitPrice: Number(variant.price),
      quantity: dto.quantity,
      orderAmountForEligibility: Number(variant.price) * dto.quantity,
    });

    return {
      variantId: variant.id,
      productId: variant.productId,
      quantity: dto.quantity,
      originalPrice: pricing.originalUnitPrice,
      discountedPrice: pricing.finalUnitPrice,
      totalPrice: pricing.finalLinePrice,
      totalSavings: pricing.savingsAmount,
      appliedDiscounts: pricing.appliedDiscounts,
      isDiscounted: pricing.isDiscounted,
    };
  }

  async validateCart(userId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: true,
            variant: {
              include: { product: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!cart || !cart.items.length) {
      return {
        cartId: cart?.id ?? null,
        items: [],
        pricing: {
          originalSubtotal: 0,
          finalSubtotal: 0,
          totalSavings: 0,
        },
        warnings: ['Cart is empty'],
      };
    }

    const now = new Date();
    const warnings: string[] = [];

    const resolvedItems = await this.resolveCartItems(cart, warnings);
    const preDiscountSubtotal = this.roundMoney(
      resolvedItems.reduce(
        (sum, item) => sum + Number(item.variant.price) * item.quantity,
        0,
      ),
    );

    const pricingInputs: DiscountPricingInput[] = resolvedItems.map((item) => ({
      variantId: item.variant.id,
      productId: item.variant.productId,
      categoryId: item.variant.product.categoryId,
      unitPrice: Number(item.variant.price),
      quantity: item.quantity,
      orderAmountForEligibility: preDiscountSubtotal,
      now,
    }));

    const pricingResults = await this.discountEngine.calculateVariantPricingBatch(
      pricingInputs,
    );

    const pricingByVariant = new Map(
      pricingResults.map((result) => [result.variantId, result]),
    );

    const expiredDiscounts = await this.findExpiredApplicableDiscounts(
      resolvedItems.map((item) => item.variant.id),
      resolvedItems.map((item) => item.variant.productId),
      resolvedItems
        .map((item) => item.variant.product.categoryId)
        .filter((categoryId): categoryId is string => Boolean(categoryId)),
      now,
    );

    warnings.push(
      ...expiredDiscounts.map(
        (discount) =>
          `Discount ${discount.name} expired at ${discount.endDate.toISOString()}`,
      ),
    );

    const items = resolvedItems.map((item) => {
      const pricing = pricingByVariant.get(item.variant.id);
      if (!pricing) {
        throw new BadRequestException('Unable to compute cart pricing');
      }

      return {
        itemId: item.itemId,
        productId: item.variant.productId,
        variantId: item.variant.id,
        name: item.variant.product.title,
        sku: item.variant.sku,
        quantity: item.quantity,
        originalUnitPrice: pricing.originalUnitPrice,
        finalUnitPrice: pricing.finalUnitPrice,
        originalLinePrice: pricing.originalLinePrice,
        finalLinePrice: pricing.finalLinePrice,
        savingsAmount: pricing.savingsAmount,
        discountPercentage: pricing.discountPercentage,
        isDiscounted: pricing.isDiscounted,
        appliedDiscounts: pricing.appliedDiscounts,
      };
    });

    const originalSubtotal = this.roundMoney(
      items.reduce((sum, item) => sum + item.originalLinePrice, 0),
    );
    const finalSubtotal = this.roundMoney(
      items.reduce((sum, item) => sum + item.finalLinePrice, 0),
    );

    return {
      cartId: cart.id,
      items,
      pricing: {
        originalSubtotal,
        finalSubtotal,
        totalSavings: this.roundMoney(originalSubtotal - finalSubtotal),
      },
      warnings,
    };
  }

  async buildCheckoutSummary(userId: string, dto: CheckoutSummaryDto) {
    const checkoutItems = dto.items?.length
      ? dto.items
      : await this.resolveCheckoutItemsFromCart(userId);

    if (!checkoutItems.length) {
      throw new BadRequestException('No checkout items provided');
    }

    const uniqueVariantIds = Array.from(
      new Set(checkoutItems.map((item) => item.variantId)),
    );

    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: uniqueVariantIds } },
      include: { product: true },
    });

    if (variants.length !== uniqueVariantIds.length) {
      throw new NotFoundException('One or more variants were not found');
    }

    const variantMap = new Map(variants.map((variant) => [variant.id, variant]));

    const now = new Date();
    const resolvedLines = checkoutItems.map((item) => {
      const variant = variantMap.get(item.variantId);
      if (!variant) {
        throw new NotFoundException(`Variant ${item.variantId} not found`);
      }

      this.assertVariantPurchasable(variant, item.quantity);

      return {
        variant,
        quantity: item.quantity,
      };
    });

    const originalSubtotal = this.roundMoney(
      resolvedLines.reduce(
        (sum, line) => sum + Number(line.variant.price) * line.quantity,
        0,
      ),
    );

    const pricingResults = await this.discountEngine.calculateVariantPricingBatch(
      resolvedLines.map((line) => ({
        variantId: line.variant.id,
        productId: line.variant.productId,
        categoryId: line.variant.product.categoryId,
        unitPrice: Number(line.variant.price),
        quantity: line.quantity,
        orderAmountForEligibility: originalSubtotal,
        now,
      })),
    );

    const pricingByVariant = new Map(
      pricingResults.map((result) => [result.variantId, result]),
    );

    const items = resolvedLines.map((line) => {
      const pricing = pricingByVariant.get(line.variant.id);
      if (!pricing) {
        throw new BadRequestException('Unable to calculate checkout pricing');
      }

      return {
        productId: line.variant.productId,
        variantId: line.variant.id,
        name: line.variant.product.title,
        sku: line.variant.sku,
        quantity: line.quantity,
        originalUnitPrice: pricing.originalUnitPrice,
        finalUnitPrice: pricing.finalUnitPrice,
        originalLinePrice: pricing.originalLinePrice,
        finalLinePrice: pricing.finalLinePrice,
        savingsAmount: pricing.savingsAmount,
        discountPercentage: pricing.discountPercentage,
        appliedDiscounts: pricing.appliedDiscounts,
      };
    });

    const discountedSubtotal = this.roundMoney(
      items.reduce((sum, item) => sum + item.finalLinePrice, 0),
    );

    let couponDiscount = 0;
    let couponDetails: {
      valid: boolean;
      reason?: string;
      coupon?: {
        id: string;
        code: string;
        type: string;
        value: number;
        maxDiscount: number | null;
        minOrderAmount: number | null;
      };
    } | null = null;

    if (dto.couponCode) {
      const couponValidation = await this.couponsService.validateCoupon({
        code: dto.couponCode,
        amount: discountedSubtotal,
        userId,
      });

      if (couponValidation.valid) {
        couponDiscount = this.roundMoney(couponValidation.discount ?? 0);
      }

      couponDetails = {
        valid: couponValidation.valid,
        ...(couponValidation.valid
          ? {
              coupon: couponValidation.coupon,
            }
          : {
              reason: couponValidation.reason,
            }),
      };
    }

    const shippingFee = this.roundMoney(Math.max(0, dto.shippingFee ?? 0));
    const finalTotal = this.roundMoney(
      Math.max(0, discountedSubtotal - couponDiscount + shippingFee),
    );

    return {
      items,
      pricing: {
        originalSubtotal,
        discountedSubtotal,
        discountSavings: this.roundMoney(originalSubtotal - discountedSubtotal),
        couponDiscount,
        shippingFee,
        finalTotal,
      },
      coupon: couponDetails,
    };
  }

  private async resolveCheckoutItemsFromCart(userId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      include: {
        items: {
          select: {
            variantId: true,
            quantity: true,
          },
        },
      },
    });

    if (!cart || !cart.items.length) {
      return [];
    }

    return cart.items
      .filter((item) => Boolean(item.variantId))
      .map((item) => ({
        variantId: item.variantId as string,
        quantity: item.quantity,
      }));
  }

  private async resolveCartItems(cart: CartWithItems, warnings: string[]) {
    const resolved: Array<{
      itemId: string;
      quantity: number;
      variant: VariantWithProduct;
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
              include: { product: true },
              orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
            })
          : null);

      if (!variant) {
        warnings.push(`Cart item ${item.id} has no valid variant`);
        continue;
      }

      try {
        this.assertVariantPurchasable(variant, item.quantity);
        resolved.push({
          itemId: item.id,
          quantity: item.quantity,
          variant,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Variant is not purchasable';
        warnings.push(`Cart item ${item.id}: ${message}`);
      }
    }

    return resolved;
  }

  private async findExpiredApplicableDiscounts(
    variantIds: string[],
    productIds: string[],
    categoryIds: string[],
    now: Date,
  ) {
    return this.prisma.discount.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        endDate: { lt: now },
        OR: [
          { scope: 'GLOBAL' },
          {
            scope: 'VARIANT',
            variants: {
              some: {
                variantId: { in: variantIds },
              },
            },
          },
          {
            scope: 'PRODUCT',
            products: {
              some: {
                productId: { in: productIds },
              },
            },
          },
          {
            scope: 'CATEGORY',
            categories: {
              some: {
                categoryId: { in: categoryIds },
              },
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        endDate: true,
      },
      take: 10,
      orderBy: { endDate: 'desc' },
    });
  }

  private assertVariantPurchasable(
    variant: VariantWithProduct,
    quantity: number,
  ) {
    if (!variant.product.isPublished) {
      throw new BadRequestException('Product is unpublished');
    }

    if (!variant.isActive) {
      throw new BadRequestException('Variant is inactive');
    }

    if (variant.expiryDate <= new Date()) {
      throw new BadRequestException('Variant has expired');
    }

    if (variant.requiresPrescription) {
      throw new BadRequestException(
        'Variant requires prescription and cannot be auto-checked out',
      );
    }

    if (variant.stock < quantity) {
      throw new BadRequestException('Insufficient stock for selected variant');
    }
  }

  private roundMoney(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }
}
