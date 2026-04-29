import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ProductVariant, ProductVariantForm } from '@prisma/client';
import { Cache } from 'cache-manager';
import {
  DiscountEngineService,
  DiscountPricingResult,
} from '../discounts/discount-engine.service';
import { PrismaService } from '../database/prisma.service';
import { CreateProductVariantDto } from './dto/create-product-variant.dto';
import { CreateProductDto } from './dto/create-product.dto';
import { ProductQueryDto } from './dto/product-query.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpsertProductVariantDto } from './dto/upsert-product-variant.dto';
import {
  sanitizeProductContentOutput,
  toCreateProductContentInput,
  toUpdateProductContentInput,
} from './product-content';

type ProductWithVariants = Prisma.ProductGetPayload<{
  include: { variants: true; healthCategory: true };
}>;
type ProductTx = Prisma.TransactionClient;

type VariantInput = CreateProductVariantDto | UpsertProductVariantDto;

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
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly config: ConfigService,
    private readonly discountEngine: DiscountEngineService,
  ) {}

  async create(dto: CreateProductDto) {
    if (dto.healthCategoryId) {
      await this.assertHealthCategoryExists(dto.healthCategoryId);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const slug = await this.generateUniqueSlug(tx, this.slugify(dto.title));
      const variantsInput = this.resolveCreateVariants(dto, slug);

      const variantsToCreate: NormalizedVariantInput[] = [];
      for (const variant of variantsInput) {
        const normalized = this.normalizeVariantInput(variant);
        await this.ensureSkuAvailable(tx, normalized.sku);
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

    await this.invalidateListCache();
    return this.mapProduct(created, { onlySellableVariants: false });
  }

  async findAll(query: ProductQueryDto) {
    const cacheKey = `products:list:${JSON.stringify(query)}`;
    const cached = await this.cacheManager.get(cacheKey);
    if (cached) return cached;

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
    const normalizedSearchTag = this.normalizeHealthTag(query.search);
    const categoryFilter = (query.category ?? query.productType)?.trim();

    const variantWhere: Prisma.ProductVariantWhereInput = {
      isActive: true,
      stock: { gt: 0 },
      expiryDate: { gt: now },
      ...(query.form ? { form: query.form } : {}),
      ...this.buildVariantPriceFilter(query.minPrice, query.maxPrice),
    };

    const whereClauses: Prisma.ProductWhereInput[] = [{ isPublished: true }];

    if (categoryFilter) {
      const byName = categoryFilter;
      const bySlugAsName = categoryFilter.replace(/-/g, ' ');
      const categoryCandidates = Array.from(new Set([byName, bySlugAsName]));

      whereClauses.push({
        OR: [
          ...categoryCandidates.map((candidate) => ({
            category: {
              equals: candidate,
              mode: Prisma.QueryMode.insensitive,
            },
          })),
          {
            categoryRef: {
              slug: categoryFilter.toLowerCase(),
            },
          },
        ],
      });
    }
    if (normalizedCondition) {
      whereClauses.push({ conditions: { has: normalizedCondition } });
    }
    if (normalizedSymptom) {
      whereClauses.push({ symptoms: { has: normalizedSymptom } });
    }
    if (query.healthCategory) {
      whereClauses.push({ healthCategory: { slug: query.healthCategory } });
    }
    if (query.doctorRecommended !== undefined) {
      whereClauses.push({ isDoctorRecommended: query.doctorRecommended });
    }
    if (query.clinicallyTested !== undefined) {
      whereClauses.push({ isClinicallyTested: query.clinicallyTested });
    }
    if (query.minRating !== undefined) {
      whereClauses.push({ averageRating: { gte: new Prisma.Decimal(query.minRating) } });
    }
    if (query.search) {
      const searchFilters: Prisma.ProductWhereInput[] = [
        { title: { contains: query.search, mode: Prisma.QueryMode.insensitive } },
        { description: { contains: query.search, mode: Prisma.QueryMode.insensitive } },
        { brand: { contains: query.search, mode: Prisma.QueryMode.insensitive } },
      ];

      if (normalizedSearchTag) {
        searchFilters.push({ conditions: { has: normalizedSearchTag } });
        searchFilters.push({ symptoms: { has: normalizedSearchTag } });
        searchFilters.push({ benefits: { has: normalizedSearchTag } });
      }

      whereClauses.push({ OR: searchFilters });
    }

    whereClauses.push(...this.buildProductPriceWhere(query.minPrice, query.maxPrice, variantWhere));

    if (query.form) {
      whereClauses.push({ variants: { some: variantWhere } });
    }

    const where: Prisma.ProductWhereInput = {
      AND: whereClauses,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: this.getListOrderBy(query),
        include: {
          healthCategory: true,
          variants: {
            where: variantWhere,
            orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
          },
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    const pricingByVariantId = await this.buildVariantPricingMap(items);

    const mappedItems = this.sortBySmartScore(
      items.map((item) =>
        this.mapProduct(item, {
          onlySellableVariants: true,
          pricingByVariantId,
        }),
      ),
      query.sortOrder,
      query.sortBy === 'smart',
    );

    const result = {
      items: mappedItems,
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

    const now = new Date();
    const product = await this.prisma.product.findFirst({
      where: {
        isPublished: true,
        OR: [{ id }, { slug: id }],
      },
      include: {
        healthCategory: true,
        variants: {
          where: {
            isActive: true,
            stock: { gt: 0 },
            expiryDate: { gt: now },
          },
          orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });

    if (!product) throw new NotFoundException('Product not found');

    const pricingByVariantId = await this.buildVariantPricingMap([product]);

    const mapped = this.mapProduct(product, {
      onlySellableVariants: true,
      pricingByVariantId,
    });

    await this.cacheManager.set(cacheKey, mapped, 60);
    return mapped;
  }

  async findRecommendations(id: string, limit = 6) {
    const cacheKey = `products:recommendations:${id}:${limit}`;
    const cached = await this.cacheManager.get(cacheKey);
    if (cached) return cached;

    const now = new Date();
    const base = await this.prisma.product.findFirst({
      where: {
        isPublished: true,
        OR: [{ id }, { slug: id }],
      },
      include: {
        variants: {
          where: {
            isActive: true,
            stock: { gt: 0 },
            expiryDate: { gt: now },
          },
          orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
        },
        healthCategory: true,
      },
    });

    if (!base) {
      throw new NotFoundException('Product not found');
    }

    const candidates = await this.prisma.product.findMany({
      where: {
        isPublished: true,
        id: { not: base.id },
        OR: [
          ...(base.conditions.length ? [{ conditions: { hasSome: base.conditions } }] : []),
          ...(base.symptoms.length ? [{ symptoms: { hasSome: base.symptoms } }] : []),
          ...(base.healthCategoryId
            ? [{ healthCategoryId: base.healthCategoryId }]
            : []),
        ],
      },
      include: {
        healthCategory: true,
        variants: {
          where: {
            isActive: true,
            stock: { gt: 0 },
            expiryDate: { gt: now },
          },
          orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
        },
      },
      take: Math.max(12, limit * 3),
      orderBy: [
        { priorityScore: 'desc' },
        { popularityScore: 'desc' },
        { averageRating: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    const pricingByVariantId = await this.buildVariantPricingMap(candidates);

    const scored = candidates
      .map((item) => {
        const mapped = this.mapProduct(item, {
          onlySellableVariants: true,
          pricingByVariantId,
        });
        const sharedConditions = this.overlapCount(base.conditions, item.conditions);
        const sharedSymptoms = this.overlapCount(base.symptoms, item.symptoms);
        const recommendationScore =
          sharedConditions * 45 +
          sharedSymptoms * 20 +
          Number(item.priorityScore || 0) * 0.4 +
          Number(item.popularityScore || 0) * 0.2 +
          Number(item.averageRating || 0) * 8;

        return {
          ...mapped,
          recommendationScore,
          recommendationContext: {
            sharedConditions,
            sharedSymptoms,
          },
        };
      })
      .sort((left, right) => right.recommendationScore - left.recommendationScore)
      .slice(0, limit);

    await this.cacheManager.set(cacheKey, scored, 60);
    return scored;
  }

  async update(id: string, dto: UpdateProductDto) {
    if (dto.healthCategoryId) {
      await this.assertHealthCategoryExists(dto.healthCategoryId);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.product.findUnique({
        where: { id },
        include: { variants: { orderBy: { createdAt: 'asc' } } },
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
        await this.upsertVariants(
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
    });

    await this.cacheManager.del(`products:item:${id}`);
    await this.invalidateListCache();
    return this.mapProduct(updated, { onlySellableVariants: false });
  }

  async remove(id: string) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    await this.prisma.product.delete({ where: { id } });
    await this.cacheManager.del(`products:item:${id}`);
    await this.invalidateListCache();
    return { message: 'Product deleted' };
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

    const legacyPrice = this.toMoney(dto.price ?? 0, 'Price');
    const legacyDiscount = this.toMoney(dto.discount ?? 0, 'Discount');
    if (legacyDiscount > legacyPrice) {
      throw new BadRequestException('Discount cannot exceed price');
    }

    const stock = this.toStock(dto.stock ?? 0);
    const now = new Date();
    const expiry = new Date(now);
    expiry.setFullYear(expiry.getFullYear() + 1);

    return [
      {
        form: ProductVariantForm.TABLET,
        strength: 'N/A',
        packSize: '1 unit',
        price: legacyPrice,
        mrp: legacyPrice + legacyDiscount,
        stock,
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

    const skuSeed = this.buildLegacySku(`${productId}-${Date.now()}`);
    await this.ensureSkuAvailable(tx, skuSeed);

    await tx.productVariant.create({
      data: {
        productId,
        form: ProductVariantForm.TABLET,
        strength: 'N/A',
        packSize: '1 unit',
        price: new Prisma.Decimal(price),
        mrp: new Prisma.Decimal(price + discount),
        stock,
        sku: skuSeed,
        expiryDate: expiry,
        manufactureDate: now,
        images,
      },
    });
  }

  private async upsertVariants(
    tx: ProductTx,
    productId: string,
    variants: UpsertProductVariantDto[],
    replaceAll: boolean,
  ) {
    const seenSkus = new Set<string>();
    const retainedVariantIds: string[] = [];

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

        await this.ensureSkuAvailable(tx, normalized.sku, variant.id);
        await tx.productVariant.update({
          where: { id: variant.id },
          data: normalized,
        });
        retainedVariantIds.push(variant.id);
        continue;
      }

      await this.ensureSkuAvailable(tx, normalized.sku);
      const created = await tx.productVariant.create({
        data: {
          productId,
          ...normalized,
        },
        select: { id: true },
      });
      retainedVariantIds.push(created.id);
    }

    if (replaceAll) {
      await tx.productVariant.deleteMany({
        where: {
          productId,
          ...(retainedVariantIds.length
            ? { id: { notIn: retainedVariantIds } }
            : {}),
        },
      });
    }
  }

  private normalizeVariantInput(input: VariantInput): NormalizedVariantInput {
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

  private async ensureSkuAvailable(tx: ProductTx, sku: string, currentVariantId?: string) {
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

  private mapProduct(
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
    const lowestPriceVariant = priceSource
      .slice()
      .sort((left, right) => Number(left.price) - Number(right.price))[0];

    const fallbackPrice = Number(product.price ?? 0);
    const fallbackDiscount = Number(product.discount ?? 0);

    const price = lowestPriceVariant ? Number(lowestPriceVariant.price) : fallbackPrice;
    const mrp = lowestPriceVariant ? Number(lowestPriceVariant.mrp) : fallbackPrice + fallbackDiscount;
    const stock = variants.length
      ? variants.reduce((sum, variant) => sum + variant.stock, 0)
      : Number(product.stock ?? 0);

    const imagesFromVariant =
      variants.find((variant) => variant.images.length > 0)?.images ??
      lowestPriceVariant?.images ??
      [];
    const resolvedProductImages = this.resolveStoredImages(product.images);
    const resolvedPrimaryImages = this.resolveStoredImages(
      imagesFromVariant.length ? imagesFromVariant : product.images,
    );
    const productContent = sanitizeProductContentOutput(product.productContent);

    const mappedVariants = variants.map((variant) =>
      this.mapVariant(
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
      ? Math.min(...enrichedVariants.map((variant) => variant.finalPrice))
      : price;

    const dynamicDiscount = Math.max(0, this.roundMoney(price - discountedStartingPrice));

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

  private mapVariant(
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

    return new Map(
      pricingResults.map((result) => [result.variantId, result]),
    );
  }

  private isVariantSellable(variant: ProductVariant, now: Date) {
    return variant.isActive && variant.stock > 0 && variant.expiryDate > now;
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
    const summarySource = sellable.length ? sellable : variants;
    const primary = summarySource[0];

    const stock = summarySource.reduce((sum, variant) => sum + variant.stock, 0);
    const discount = Math.max(0, Number(primary.mrp) - Number(primary.price));

    await tx.product.update({
      where: { id: productId },
      data: {
        price: new Prisma.Decimal(Number(primary.price)),
        discount: new Prisma.Decimal(discount),
        stock,
        ...(primary.images.length ? { images: primary.images } : {}),
      },
    });
  }

  private async getProductWithVariants(tx: ProductTx, productId: string) {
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

  private async generateUniqueSlug(tx: ProductTx, base: string) {
    let slug = base;
    let suffix = 1;

    while (await tx.product.findUnique({ where: { slug }, select: { id: true } })) {
      slug = `${base}-${suffix}`;
      suffix += 1;
    }

    return slug;
  }

  private slugify(value: string) {
    return value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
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

  private roundMoney(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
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
    const explicitPublicBase = this.config.get<string>('S3_PUBLIC_BASE_URL');
    if (explicitPublicBase) {
      return `${explicitPublicBase.replace(/\/$/, '')}/${key}`;
    }

    const endpoint = this.config.get<string>('S3_ENDPOINT');
    const forcePathStyle = this.config.get<string>('S3_FORCE_PATH_STYLE', 'false') === 'true';
    const bucket = this.config.get<string>('S3_BUCKET_NAME');
    const region = this.config.get<string>('S3_REGION') ?? this.config.get<string>('AWS_REGION');

    if (endpoint) {
      const cleanEndpoint = endpoint.replace(/\/$/, '');
      if (bucket && forcePathStyle) {
        return `${cleanEndpoint}/${bucket}/${key}`;
      }

      return `${cleanEndpoint}/${key}`;
    }

    if (bucket && region) {
      return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
    }

    return raw;
  }

  private getListOrderBy(query: ProductQueryDto): Prisma.ProductOrderByWithRelationInput[] {
    if (query.sortBy === 'smart') {
      return [
        { priorityScore: query.sortOrder },
        { popularityScore: query.sortOrder },
        { averageRating: query.sortOrder },
        { createdAt: query.sortOrder },
      ];
    }

    if (query.sortBy === 'priorityScore' || query.sortBy === 'popularityScore') {
      return [{ [query.sortBy]: query.sortOrder }, { averageRating: 'desc' }];
    }

    return [{ [query.sortBy]: query.sortOrder as Prisma.SortOrder }];
  }

  private buildVariantPriceFilter(minPrice?: number, maxPrice?: number): Prisma.ProductVariantWhereInput {
    if (minPrice === undefined && maxPrice === undefined) {
      return {};
    }

    const priceFilter: Prisma.DecimalFilter = {};
    if (minPrice !== undefined) {
      priceFilter.gte = new Prisma.Decimal(minPrice);
    }
    if (maxPrice !== undefined) {
      priceFilter.lte = new Prisma.Decimal(maxPrice);
    }

    return { price: priceFilter };
  }

  private buildProductPriceWhere(
    minPrice: number | undefined,
    maxPrice: number | undefined,
    variantWhere: Prisma.ProductVariantWhereInput,
  ): Prisma.ProductWhereInput[] {
    if (minPrice === undefined && maxPrice === undefined) {
      return [];
    }

    const priceFilter: Prisma.DecimalFilter = {};
    if (minPrice !== undefined) {
      priceFilter.gte = new Prisma.Decimal(minPrice);
    }
    if (maxPrice !== undefined) {
      priceFilter.lte = new Prisma.Decimal(maxPrice);
    }

    return [
      {
        OR: [
          { price: priceFilter },
          { variants: { some: variantWhere } },
        ],
      },
    ];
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

  private sortBySmartScore<T extends { rankingScore?: number }>(
    items: T[],
    sortOrder: 'asc' | 'desc',
    shouldSort: boolean,
  ) {
    if (!shouldSort) {
      return items;
    }

    return items
      .slice()
      .sort((left, right) =>
        sortOrder === 'asc'
          ? Number(left.rankingScore || 0) - Number(right.rankingScore || 0)
          : Number(right.rankingScore || 0) - Number(left.rankingScore || 0),
      );
  }

  private overlapCount(base: string[], candidate: string[]) {
    const set = new Set(base.map((value) => value.toLowerCase()));
    return candidate.reduce(
      (count, value) => (set.has(String(value).toLowerCase()) ? count + 1 : count),
      0,
    );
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

  private toScore(value: number, field: string) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new BadRequestException(`${field} must be a non-negative integer`);
    }

    return Math.floor(parsed);
  }

  private async assertHealthCategoryExists(healthCategoryId: string) {
    const existing = await this.prisma.healthCategory.findUnique({
      where: { id: healthCategoryId },
      select: { id: true },
    });

    if (!existing) {
      throw new BadRequestException('Health category does not exist');
    }
  }

  private async invalidateListCache() {
    // Simpler and reliable with query-keyed lists: clear cache so stale list entries are removed.
    await this.cacheManager.clear();
  }
}
