import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { CreateReviewDto } from './dto/create-review.dto';
import { UpdateReviewDto } from './dto/update-review.dto';

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateReviewDto) {
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product || !product.isPublished) {
      throw new NotFoundException('Product not found');
    }

    const review = await this.prisma.review.upsert({
      where: { userId_productId: { userId, productId: dto.productId } },
      update: {
        rating: dto.rating,
        title: dto.title,
        comment: dto.comment,
      },
      create: {
        userId,
        productId: dto.productId,
        rating: dto.rating,
        title: dto.title,
        comment: dto.comment,
      },
    });

    await this.recomputeProductRating(dto.productId);
    return review;
  }

  async findByProduct(productId: string) {
    return this.prisma.review.findMany({
      where: { productId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async update(userId: string, reviewId: string, dto: UpdateReviewDto) {
    const existing = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException('Review not found');
    }

    if (dto.productId && dto.productId !== existing.productId) {
      throw new BadRequestException('Cannot change review product');
    }

    const review = await this.prisma.review.update({
      where: { id: reviewId },
      data: {
        ...(dto.rating !== undefined ? { rating: dto.rating } : {}),
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.comment !== undefined ? { comment: dto.comment } : {}),
      },
    });

    await this.recomputeProductRating(existing.productId);
    return review;
  }

  async remove(userId: string, reviewId: string) {
    const existing = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException('Review not found');
    }

    await this.prisma.review.delete({ where: { id: reviewId } });
    await this.recomputeProductRating(existing.productId);
    return { message: 'Review deleted' };
  }

  private async recomputeProductRating(productId: string) {
    const aggregate = await this.prisma.review.aggregate({
      where: { productId },
      _avg: { rating: true },
      _count: { _all: true },
    });

    const avg = aggregate._avg.rating ?? 0;
    const count = aggregate._count._all;

    await this.prisma.product.update({
      where: { id: productId },
      data: {
        averageRating: new Prisma.Decimal(Number(avg).toFixed(2)),
        ratingsCount: count,
      },
    });
  }
}
