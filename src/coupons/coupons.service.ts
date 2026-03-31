import { Injectable } from '@nestjs/common';
import { CouponType } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { ValidateCouponDto } from './dto/validate-coupon.dto';

@Injectable()
export class CouponsService {
  constructor(private readonly prisma: PrismaService) {}

  async validateCoupon(dto: ValidateCouponDto) {
    const code = dto.code.trim().toUpperCase();
    const amount = Number(dto.amount || 0);

    if (!code) {
      return { valid: false, reason: 'Coupon code is required' };
    }

    const coupon = await this.prisma.coupon.findUnique({ where: { code } });

    if (!coupon || !coupon.isActive) {
      return { valid: false, reason: 'Invalid or inactive coupon' };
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

    const minOrderAmount = coupon.minOrderAmount ? Number(coupon.minOrderAmount) : 0;
    if (minOrderAmount > 0 && amount < minOrderAmount) {
      return {
        valid: false,
        reason: `Minimum order amount is ${minOrderAmount}`,
      };
    }

    const discount = this.computeDiscount(
      coupon.type,
      Number(coupon.value),
      amount,
      coupon.maxDiscount ? Number(coupon.maxDiscount) : undefined,
    );

    return {
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        type: coupon.type,
        value: Number(coupon.value),
        maxDiscount: coupon.maxDiscount ? Number(coupon.maxDiscount) : null,
        minOrderAmount: minOrderAmount || null,
      },
      discount,
      finalAmount: Math.max(0, amount - discount),
    };
  }

  private computeDiscount(type: CouponType, value: number, amount: number, maxDiscount?: number) {
    if (type === CouponType.FIXED) {
      return Math.min(amount, value);
    }

    const raw = (amount * value) / 100;
    if (maxDiscount !== undefined) {
      return Math.min(raw, maxDiscount);
    }

    return raw;
  }
}
