import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Cache } from 'cache-manager';
import { PrismaService } from '../database/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { ProductQueryDto } from './dto/product-query.dto';
import { UpdateProductDto } from './dto/update-product.dto';

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
  ) {}

  async create(dto: CreateProductDto) {
    const slug = dto.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const created = await this.prisma.product.create({
      data: {
        ...dto,
        slug,
        price: new Prisma.Decimal(dto.price),
        discount: new Prisma.Decimal(dto.discount ?? 0),
      },
    });

    await this.invalidateListCache();
    return created;
  }

  async findAll(query: ProductQueryDto) {
    const cacheKey = `products:list:${JSON.stringify(query)}`;
    const cached = await this.cacheManager.get(cacheKey);
    if (cached) return cached;

    const where: Prisma.ProductWhereInput = {
      isPublished: true,
      ...(query.category ? { category: query.category } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { [query.sortBy]: query.sortOrder },
      }),
      this.prisma.product.count({ where }),
    ]);

    const result = {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        pages: Math.ceil(total / query.limit),
      },
    };

    await this.cacheManager.set(cacheKey, result, 30);
    return result;
  }

  async findById(id: string) {
    const cacheKey = `products:item:${id}`;
    const cached = await this.cacheManager.get(cacheKey);
    if (cached) return cached;

    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product) throw new NotFoundException('Product not found');

    await this.cacheManager.set(cacheKey, product, 60);
    return product;
  }

  async update(id: string, dto: UpdateProductDto) {
    await this.findById(id);
    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.price !== undefined ? { price: new Prisma.Decimal(dto.price) } : {}),
        ...(dto.discount !== undefined ? { discount: new Prisma.Decimal(dto.discount) } : {}),
      },
    });

    await this.cacheManager.del(`products:item:${id}`);
    await this.invalidateListCache();
    return updated;
  }

  async remove(id: string) {
    await this.findById(id);
    await this.prisma.product.delete({ where: { id } });
    await this.cacheManager.del(`products:item:${id}`);
    await this.invalidateListCache();
    return { message: 'Product deleted' };
  }

  private async invalidateListCache() {
    // Simpler and reliable with query-keyed lists: clear cache so stale list entries are removed.
    await this.cacheManager.clear();
  }
}
