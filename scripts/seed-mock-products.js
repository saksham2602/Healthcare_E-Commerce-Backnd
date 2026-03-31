const { PrismaClient, ProductVariantForm, Prisma } = require('@prisma/client');

const prisma = new PrismaClient();

const CATEGORIES = [
  {
    name: 'Supplements',
    slug: 'supplements',
    description: 'Daily wellness supplements and nutrition support',
    sortOrder: 1,
  },
  {
    name: 'Ayurveda',
    slug: 'ayurveda',
    description: 'Classical Ayurvedic formulations for holistic care',
    sortOrder: 2,
  },
  {
    name: 'Pain Relief',
    slug: 'pain-relief',
    description: 'Topical and oral pain management products',
    sortOrder: 3,
  },
  {
    name: 'Digestive Care',
    slug: 'digestive-care',
    description: 'Digestive comfort and gut health products',
    sortOrder: 4,
  },
  {
    name: 'Skin Care',
    slug: 'skin-care',
    description: 'Therapeutic skincare products',
    sortOrder: 5,
  },
  {
    name: 'Devices',
    slug: 'devices',
    description: 'Home healthcare and monitoring devices',
    sortOrder: 6,
  },
];

const PRODUCTS = [
  {
    slug: 'ashwagandha-gold',
    title: 'Ashwagandha Gold',
    description: 'Adaptogenic formula that supports stress response and daily vitality.',
    brand: 'Prakritify Herbals',
    composition: 'Withania somnifera extract',
    categorySlug: 'supplements',
    medicalInfo: {
      benefits: ['stress support', 'energy balance'],
      timing: 'after meals',
    },
    variants: [
      {
        form: ProductVariantForm.CAPSULE,
        strength: '500mg',
        packSize: '60 capsules',
        price: 499,
        mrp: 699,
        stock: 180,
        sku: 'PRK-ASHWA-CAP-500-60',
      },
      {
        form: ProductVariantForm.TABLET,
        strength: '250mg',
        packSize: '120 tablets',
        price: 449,
        mrp: 599,
        stock: 95,
        sku: 'PRK-ASHWA-TAB-250-120',
      },
      {
        form: ProductVariantForm.SYRUP,
        strength: '300mg/10ml',
        packSize: '450ml bottle',
        price: 379,
        mrp: 499,
        stock: 40,
        sku: 'PRK-ASHWA-SYP-300-450',
      },
    ],
  },
  {
    slug: 'turmeric-curcumin-plus',
    title: 'Turmeric Curcumin Plus',
    description: 'Curcumin-rich anti-inflammatory blend for joints and mobility.',
    brand: 'Prakritify Herbals',
    composition: 'Curcuma longa extract with piperine',
    categorySlug: 'supplements',
    medicalInfo: {
      benefits: ['joint comfort', 'inflammation support'],
      timing: 'with food',
    },
    variants: [
      {
        form: ProductVariantForm.CAPSULE,
        strength: '750mg',
        packSize: '60 capsules',
        price: 599,
        mrp: 799,
        stock: 120,
        sku: 'PRK-CURCU-CAP-750-60',
      },
      {
        form: ProductVariantForm.TABLET,
        strength: '500mg',
        packSize: '90 tablets',
        price: 549,
        mrp: 749,
        stock: 70,
        sku: 'PRK-CURCU-TAB-500-90',
      },
    ],
  },
  {
    slug: 'triphala-digestive-support',
    title: 'Triphala Digestive Support',
    description: 'Traditional triphala blend for digestion and gut regularity.',
    brand: 'Prakritify Ayurveda',
    composition: 'Amalaki, Bibhitaki, Haritaki',
    categorySlug: 'digestive-care',
    medicalInfo: {
      benefits: ['digestion', 'gut cleanse'],
      timing: 'night',
    },
    variants: [
      {
        form: ProductVariantForm.TABLET,
        strength: '500mg',
        packSize: '60 tablets',
        price: 299,
        mrp: 399,
        stock: 140,
        sku: 'PRK-TRIP-TAB-500-60',
      },
      {
        form: ProductVariantForm.CAPSULE,
        strength: '700mg',
        packSize: '45 capsules',
        price: 329,
        mrp: 449,
        stock: 65,
        sku: 'PRK-TRIP-CAP-700-45',
      },
    ],
  },
  {
    slug: 'gas-relief-syrup',
    title: 'Gas Relief Syrup',
    description: 'Fast-acting syrup for bloating and gas discomfort.',
    brand: 'Prakritify Care',
    composition: 'Ajwain, Jeera, Saunf extracts',
    categorySlug: 'digestive-care',
    medicalInfo: {
      benefits: ['bloating relief', 'comfort after meals'],
      timing: 'post meals',
    },
    variants: [
      {
        form: ProductVariantForm.SYRUP,
        strength: '150mg/5ml',
        packSize: '200ml bottle',
        price: 179,
        mrp: 249,
        stock: 160,
        sku: 'PRK-GAS-SYP-150-200',
      },
      {
        form: ProductVariantForm.SYRUP,
        strength: '150mg/5ml',
        packSize: '450ml bottle',
        price: 319,
        mrp: 429,
        stock: 85,
        sku: 'PRK-GAS-SYP-150-450',
      },
    ],
  },
  {
    slug: 'joint-pain-relief-gel',
    title: 'Joint Pain Relief Gel',
    description: 'Topical gel for sore muscles and joint stiffness.',
    brand: 'Prakritify Ortho',
    composition: 'Menthol, Camphor, Wintergreen oil',
    categorySlug: 'pain-relief',
    medicalInfo: {
      benefits: ['localized pain relief', 'muscle recovery'],
      application: '2-3 times daily',
    },
    variants: [
      {
        form: ProductVariantForm.CREAM,
        strength: '2%',
        packSize: '30g tube',
        price: 149,
        mrp: 219,
        stock: 110,
        sku: 'PRK-JOINT-CRM-2-30',
      },
      {
        form: ProductVariantForm.CREAM,
        strength: '2%',
        packSize: '75g tube',
        price: 299,
        mrp: 399,
        stock: 52,
        sku: 'PRK-JOINT-CRM-2-75',
      },
    ],
  },
  {
    slug: 'ortho-pain-tablets',
    title: 'Ortho Pain Tablets',
    description: 'Physician-guided oral support for inflammation and severe pain.',
    brand: 'Prakritify Ortho',
    composition: 'Boswellia + prescribed anti-inflammatory blend',
    categorySlug: 'pain-relief',
    medicalInfo: {
      benefits: ['joint pain', 'inflammation support'],
      warning: 'use under physician advice',
    },
    variants: [
      {
        form: ProductVariantForm.TABLET,
        strength: '650mg',
        packSize: '15 tablets',
        price: 239,
        mrp: 319,
        stock: 75,
        sku: 'PRK-ORTHO-TAB-650-15',
        requiresPrescription: true,
      },
      {
        form: ProductVariantForm.TABLET,
        strength: '650mg',
        packSize: '30 tablets',
        price: 429,
        mrp: 569,
        stock: 30,
        sku: 'PRK-ORTHO-TAB-650-30',
        requiresPrescription: true,
      },
    ],
  },
  {
    slug: 'neem-aloe-skin-cream',
    title: 'Neem Aloe Skin Cream',
    description: 'Soothing cream for irritation-prone and acne-prone skin.',
    brand: 'Prakritify Derma',
    composition: 'Neem extract, Aloe vera, Tea tree oil',
    categorySlug: 'skin-care',
    medicalInfo: {
      benefits: ['skin soothing', 'acne support'],
      application: 'morning and night',
    },
    variants: [
      {
        form: ProductVariantForm.CREAM,
        strength: '1%',
        packSize: '50g tube',
        price: 189,
        mrp: 269,
        stock: 90,
        sku: 'PRK-NEEM-CRM-1-50',
      },
      {
        form: ProductVariantForm.CREAM,
        strength: '1%',
        packSize: '100g tube',
        price: 339,
        mrp: 459,
        stock: 45,
        sku: 'PRK-NEEM-CRM-1-100',
      },
    ],
  },
  {
    slug: 'psoriasis-soothing-cream',
    title: 'Psoriasis Soothing Cream',
    description: 'Intensive dermatological cream for dry and scaling skin patches.',
    brand: 'Prakritify Derma',
    composition: 'Coal tar blend + moisturizer base',
    categorySlug: 'skin-care',
    medicalInfo: {
      benefits: ['scaling relief', 'itch reduction'],
      warning: 'dermatologist consultation recommended',
    },
    variants: [
      {
        form: ProductVariantForm.CREAM,
        strength: '3%',
        packSize: '30g tube',
        price: 299,
        mrp: 399,
        stock: 28,
        sku: 'PRK-PSOR-CRM-3-30',
        requiresPrescription: true,
      },
      {
        form: ProductVariantForm.CREAM,
        strength: '3%',
        packSize: '75g tube',
        price: 599,
        mrp: 799,
        stock: 12,
        sku: 'PRK-PSOR-CRM-3-75',
        requiresPrescription: true,
      },
    ],
  },
  {
    slug: 'digital-thermometer-pro',
    title: 'Digital Thermometer Pro',
    description: 'Fast and accurate body temperature monitoring device.',
    brand: 'Prakritify Devices',
    composition: 'Medical-grade sensor device',
    categorySlug: 'devices',
    medicalInfo: {
      benefits: ['home temperature monitoring'],
      warrantyMonths: 12,
    },
    variants: [
      {
        form: ProductVariantForm.DEVICE,
        strength: 'N/A',
        packSize: '1 unit',
        price: 349,
        mrp: 499,
        stock: 80,
        sku: 'PRK-THERMO-DEV-1U',
      },
      {
        form: ProductVariantForm.DEVICE,
        strength: 'N/A',
        packSize: '2 units pack',
        price: 649,
        mrp: 899,
        stock: 35,
        sku: 'PRK-THERMO-DEV-2U',
      },
    ],
  },
  {
    slug: 'bp-monitor-smart-cuff',
    title: 'BP Monitor Smart Cuff',
    description: 'Upper arm BP monitor for home blood pressure tracking.',
    brand: 'Prakritify Devices',
    composition: 'Automatic blood pressure device',
    categorySlug: 'devices',
    medicalInfo: {
      benefits: ['bp tracking', 'pulse monitoring'],
      warrantyMonths: 18,
    },
    variants: [
      {
        form: ProductVariantForm.DEVICE,
        strength: 'N/A',
        packSize: '1 unit',
        price: 1499,
        mrp: 1899,
        stock: 42,
        sku: 'PRK-BP-DEV-SMART-1U',
      },
      {
        form: ProductVariantForm.DEVICE,
        strength: 'N/A',
        packSize: '1 unit with adapter',
        price: 1699,
        mrp: 2199,
        stock: 22,
        sku: 'PRK-BP-DEV-SMART-ADP',
      },
    ],
  },
  {
    slug: 'giloy-immunity-syrup',
    title: 'Giloy Immunity Syrup',
    description: 'Ayurvedic syrup to support immunity and seasonal wellness.',
    brand: 'Prakritify Ayurveda',
    composition: 'Tinospora cordifolia extract',
    categorySlug: 'ayurveda',
    medicalInfo: {
      benefits: ['immunity support'],
      timing: 'twice daily',
    },
    variants: [
      {
        form: ProductVariantForm.SYRUP,
        strength: '250mg/10ml',
        packSize: '200ml bottle',
        price: 219,
        mrp: 299,
        stock: 130,
        sku: 'PRK-GILOY-SYP-250-200',
      },
      {
        form: ProductVariantForm.SYRUP,
        strength: '250mg/10ml',
        packSize: '450ml bottle',
        price: 399,
        mrp: 549,
        stock: 74,
        sku: 'PRK-GILOY-SYP-250-450',
      },
    ],
  },
  {
    slug: 'brahmi-memory-tabs',
    title: 'Brahmi Memory Tabs',
    description: 'Brahmi-based nootropic support for focus and memory.',
    brand: 'Prakritify Ayurveda',
    composition: 'Bacopa monnieri extract',
    categorySlug: 'ayurveda',
    medicalInfo: {
      benefits: ['focus support', 'memory support'],
      timing: 'morning',
    },
    variants: [
      {
        form: ProductVariantForm.TABLET,
        strength: '300mg',
        packSize: '60 tablets',
        price: 329,
        mrp: 449,
        stock: 105,
        sku: 'PRK-BRAHMI-TAB-300-60',
      },
      {
        form: ProductVariantForm.CAPSULE,
        strength: '500mg',
        packSize: '60 capsules',
        price: 399,
        mrp: 549,
        stock: 68,
        sku: 'PRK-BRAHMI-CAP-500-60',
      },
    ],
  },
];

function decimal(value) {
  return new Prisma.Decimal(value);
}

function getExpiryDate(monthsAhead = 18) {
  const date = new Date();
  date.setMonth(date.getMonth() + monthsAhead);
  return date;
}

function getManufactureDate(monthsBack = 2) {
  const date = new Date();
  date.setMonth(date.getMonth() - monthsBack);
  return date;
}

async function seedCategories() {
  const categoryBySlug = new Map();

  for (const category of CATEGORIES) {
    const record = await prisma.category.upsert({
      where: { slug: category.slug },
      update: {
        name: category.name,
        description: category.description,
        isActive: true,
        sortOrder: category.sortOrder,
      },
      create: {
        name: category.name,
        slug: category.slug,
        description: category.description,
        isActive: true,
        sortOrder: category.sortOrder,
      },
    });

    categoryBySlug.set(category.slug, record);
  }

  return categoryBySlug;
}

async function seedProducts(categoryBySlug) {
  const summary = {
    productsCreated: 0,
    productsUpdated: 0,
    variantsCreated: 0,
    variantsUpdated: 0,
    variantsDeactivated: 0,
  };

  for (const productSeed of PRODUCTS) {
    const category = categoryBySlug.get(productSeed.categorySlug);
    if (!category) {
      throw new Error(`Missing category for slug: ${productSeed.categorySlug}`);
    }

    const existingProduct = await prisma.product.findUnique({
      where: { slug: productSeed.slug },
      include: { variants: true },
    });

    const product = existingProduct
      ? await prisma.product.update({
          where: { id: existingProduct.id },
          data: {
            title: productSeed.title,
            description: productSeed.description,
            brand: productSeed.brand,
            composition: productSeed.composition,
            medicalInfo: productSeed.medicalInfo,
            category: category.name,
            categoryId: category.id,
            isPublished: true,
          },
        })
      : await prisma.product.create({
          data: {
            title: productSeed.title,
            slug: productSeed.slug,
            description: productSeed.description,
            brand: productSeed.brand,
            composition: productSeed.composition,
            medicalInfo: productSeed.medicalInfo,
            category: category.name,
            categoryId: category.id,
            isPublished: true,
            images: [],
          },
        });

    if (existingProduct) {
      summary.productsUpdated += 1;
    } else {
      summary.productsCreated += 1;
    }

    const existingVariants = await prisma.productVariant.findMany({
      where: { productId: product.id },
    });
    const existingBySku = new Map(existingVariants.map((item) => [item.sku, item]));
    const activeSkus = [];

    for (const variantSeed of productSeed.variants) {
      const sku = variantSeed.sku;
      activeSkus.push(sku);

      const payload = {
        form: variantSeed.form,
        strength: variantSeed.strength,
        packSize: variantSeed.packSize,
        price: decimal(variantSeed.price),
        mrp: decimal(variantSeed.mrp),
        stock: variantSeed.stock,
        sku,
        expiryDate: getExpiryDate(18),
        manufactureDate: getManufactureDate(2),
        images: [],
        requiresPrescription: Boolean(variantSeed.requiresPrescription),
        isActive:
          variantSeed.isActive === undefined ? true : Boolean(variantSeed.isActive),
      };

      const existingVariant = existingBySku.get(sku);
      if (existingVariant) {
        await prisma.productVariant.update({
          where: { id: existingVariant.id },
          data: payload,
        });
        summary.variantsUpdated += 1;
      } else {
        await prisma.productVariant.create({
          data: {
            productId: product.id,
            ...payload,
          },
        });
        summary.variantsCreated += 1;
      }
    }

    const deactivated = await prisma.productVariant.updateMany({
      where: {
        productId: product.id,
        sku: { notIn: activeSkus },
        isActive: true,
      },
      data: {
        isActive: false,
      },
    });
    summary.variantsDeactivated += deactivated.count;

    const activeVariants = await prisma.productVariant.findMany({
      where: {
        productId: product.id,
        isActive: true,
      },
      orderBy: [{ price: 'asc' }, { createdAt: 'asc' }],
    });

    if (!activeVariants.length) {
      await prisma.product.update({
        where: { id: product.id },
        data: {
          price: decimal(0),
          discount: decimal(0),
          stock: 0,
          images: [],
        },
      });
      continue;
    }

    const now = new Date();
    const sellable = activeVariants.filter((variant) => variant.expiryDate > now);
    const source = sellable.length ? sellable : activeVariants;
    const primary = source[0];
    const stock = source.reduce((sum, variant) => sum + variant.stock, 0);
    const discount = Math.max(0, Number(primary.mrp) - Number(primary.price));

    await prisma.product.update({
      where: { id: product.id },
      data: {
        price: primary.price,
        discount: decimal(discount),
        stock,
        images: [],
      },
    });
  }

  return summary;
}

async function main() {
  console.log('Seeding mock product catalog...');

  const categoryBySlug = await seedCategories();
  const productSummary = await seedProducts(categoryBySlug);

  const totalProducts = await prisma.product.count();
  const totalVariants = await prisma.productVariant.count();
  const totalCategories = await prisma.category.count({ where: { isActive: true } });

  console.log(
    JSON.stringify(
      {
        message: 'Mock products seeded successfully',
        summary: {
          ...productSummary,
          totalCategories,
          totalProducts,
          totalVariants,
        },
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
