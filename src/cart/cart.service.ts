import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';

type VariantWithProduct = Prisma.ProductVariantGetPayload<{ include: { product: true } }>;

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  async getMyCart(userId: string) {
    const cart = await this.getOrCreateCart(userId);
    return this.prisma.cart.findUnique({
      where: { id: cart.id },
      include: {
        items: {
          include: {
            product: true,
            variant: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
  }

  async addItem(userId: string, dto: AddCartItemDto) {
    const variant = await this.resolveVariantForCart(dto);
    const cart = await this.getOrCreateCart(userId);

    await this.prisma.$transaction(async (tx) => {
      const currentVariant = await tx.productVariant.findUnique({
        where: { id: variant.id },
        include: { product: true },
      });

      if (!currentVariant) {
        throw new NotFoundException('Variant not found');
      }

      const existing = await tx.cartItem.findUnique({
        where: { cartId_variantId: { cartId: cart.id, variantId: variant.id } },
        select: { quantity: true },
      });

      const requestedQuantity = (existing?.quantity ?? 0) + dto.quantity;
      this.assertVariantPurchasable(currentVariant, requestedQuantity);

      await tx.cartItem.upsert({
        where: { cartId_variantId: { cartId: cart.id, variantId: variant.id } },
        update: { quantity: { increment: dto.quantity } },
        create: {
          cartId: cart.id,
          productId: currentVariant.productId,
          variantId: currentVariant.id,
          quantity: dto.quantity,
        },
      });
    });

    return this.getMyCart(userId);
  }

  async updateItem(userId: string, itemId: string, dto: UpdateCartItemDto) {
    const item = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: {
        cart: true,
        product: true,
        variant: { include: { product: true } },
      },
    });

    if (!item || item.cart.userId !== userId) {
      throw new NotFoundException('Cart item not found');
    }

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
      throw new BadRequestException('No valid variant is associated with this cart item');
    }

    this.assertVariantPurchasable(variant, dto.quantity);

    await this.prisma.cartItem.update({
      where: { id: itemId },
      data: {
        quantity: dto.quantity,
        productId: variant.productId,
        variantId: variant.id,
      },
    });
    return this.getMyCart(userId);
  }

  async removeItem(userId: string, itemId: string) {
    const item = await this.prisma.cartItem.findUnique({ where: { id: itemId }, include: { cart: true } });
    if (!item || item.cart.userId !== userId) {
      throw new NotFoundException('Cart item not found');
    }

    await this.prisma.cartItem.delete({ where: { id: itemId } });
    return this.getMyCart(userId);
  }

  async clearCart(userId: string) {
    const cart = await this.getOrCreateCart(userId);
    await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    return { message: 'Cart cleared' };
  }

  async getOrCreateCart(userId: string) {
    const existing = await this.prisma.cart.findUnique({ where: { userId } });
    if (existing) return existing;
    return this.prisma.cart.create({ data: { userId } });
  }

  private async resolveVariantForCart(dto: AddCartItemDto): Promise<VariantWithProduct> {
    if (dto.variantId) {
      const variant = await this.prisma.productVariant.findUnique({
        where: { id: dto.variantId },
        include: { product: true },
      });

      if (!variant) {
        throw new NotFoundException('Variant not found');
      }

      return variant;
    }

    if (dto.productId) {
      const variant = await this.prisma.productVariant.findFirst({
        where: {
          productId: dto.productId,
          isActive: true,
          stock: { gt: 0 },
          expiryDate: { gt: new Date() },
        },
        include: { product: true },
        orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
      });

      if (!variant) {
        throw new NotFoundException('No sellable variant found for this product');
      }

      return variant;
    }

    throw new BadRequestException('variantId is required');
  }

  private assertVariantPurchasable(variant: VariantWithProduct, quantity: number) {
    if (!variant.product.isPublished) {
      throw new NotFoundException('Product not found');
    }

    if (!variant.isActive) {
      throw new BadRequestException('Variant is inactive');
    }

    if (variant.expiryDate <= new Date()) {
      throw new BadRequestException('This variant has expired and cannot be sold');
    }

    if (variant.requiresPrescription) {
      throw new BadRequestException('This variant requires a prescription before purchase');
    }

    if (variant.stock < quantity) {
      throw new BadRequestException('Insufficient stock for selected variant');
    }
  }
}
