import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ProductQueryDto } from '../products/dto/product-query.dto';
import { ProductsService } from '../products/products.service';

@Injectable()
export class HealthCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly productsService: ProductsService,
  ) {}

  async findAll() {
    return this.prisma.healthCategory.findMany({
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

  async findProductsBySlug(slug: string, query: ProductQueryDto) {
    const category = await this.prisma.healthCategory.findUnique({
      where: { slug },
      select: { id: true, name: true, slug: true },
    });

    if (!category) {
      throw new NotFoundException('Health category not found');
    }

    const mergedQuery = Object.assign(new ProductQueryDto(), query, {
      healthCategory: slug,
    });

    const products = await this.productsService.findAll(mergedQuery);

    return {
      category,
      ...products,
    };
  }
}
