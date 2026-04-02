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
    description: 'Traditional herbal formulations for holistic care',
    sortOrder: 2,
  },
  {
    name: 'Pain Relief',
    slug: 'pain-relief',
    description: 'Topical and oral support for pain and mobility',
    sortOrder: 3,
  },
  {
    name: 'Devices',
    slug: 'devices',
    description: 'Home healthcare monitoring devices',
    sortOrder: 4,
  },
];

const HEALTH_CATEGORIES = [
  {
    name: 'Immunity and Recovery',
    slug: 'immunity-recovery',
    description: 'Daily protection and recovery support',
    icon: 'shield-check',
  },
  {
    name: 'Joint and Bone Care',
    slug: 'joint-bone-care',
    description: 'Support for mobility and inflammation control',
    icon: 'bone',
  },
  {
    name: 'Stress and Sleep',
    slug: 'stress-sleep',
    description: 'Calmness and restful sleep support',
    icon: 'moon-stars',
  },
  {
    name: 'Cardiac Wellness',
    slug: 'cardiac-wellness',
    description: 'Heart rhythm and circulation support',
    icon: 'heart-pulse',
  },
];

const PRODUCT_SEEDS = [
  {
    slug: 'immune-shield-capsules-plus',
    title: 'Immune Shield Capsules Plus',
    description:
      'Daily immunity support with adaptogens, zinc, and vitamin C for better resilience.',
    brand: 'Prakritify Plus',
    composition: 'Amla extract, Zinc gluconate, Vitamin C',
    categorySlug: 'supplements',
    healthCategorySlug: 'immunity-recovery',
    conditions: ['low immunity', 'seasonal infections'],
    symptoms: ['frequent cold', 'fatigue'],
    benefits: ['immune resilience', 'faster recovery', 'daily energy support'],
    suitableFor: ['Adults 18+', 'Frequent travelers', 'Seasonal immunity support'],
    ingredients: [
      {
        name: 'Amla Extract',
        description: 'Natural vitamin C source for antioxidant and immune support.',
      },
      {
        name: 'Zinc Gluconate',
        description: 'Supports normal immune function and cellular recovery.',
      },
      {
        name: 'Guduchi',
        description: 'Adaptogenic herb used for resilience and wellness maintenance.',
      },
    ],
    howToUse: [
      {
        title: 'Take one capsule after breakfast',
        description: 'Swallow with water after food for better tolerance.',
      },
      {
        title: 'Maintain hydration',
        description: 'Drink enough water through the day while on supplementation.',
      },
      {
        title: 'Use consistently for 8-12 weeks',
        description: 'Consistency helps maintain long-term immune support.',
      },
    ],
    faqs: [
      {
        question: 'Can I take this during seasonal weather changes?',
        answer:
          'Yes, it is designed for regular use during seasonal transitions and immunity dips.',
      },
      {
        question: 'Should this be taken with food?',
        answer: 'Yes, post-meal intake is recommended for best comfort and compliance.',
      },
    ],
    reviewsSummary: {
      summary:
        'Customers report fewer seasonal sick days and improved day-to-day stamina with regular use.',
      averageRating: 4.6,
      totalReviews: 421,
      highlights: ['Gentle on stomach', 'Noticeable energy support', 'Good repeat purchase rate'],
    },
    precautions: {
      text: 'If pregnant, lactating, or on long-term medication, consult a clinician before use.',
      items: [
        'Do not exceed recommended dose.',
        'Keep out of reach of children.',
      ],
    },
    storage: {
      text: 'Store in a cool, dry place away from direct sunlight.',
      items: ['Keep bottle tightly closed', 'Use within 60 days after opening'],
    },
    additionalInfo: {
      text: 'Nutraceutical product, not intended to diagnose, treat, or cure disease.',
      items: [
        { label: 'Form', value: 'Capsule' },
        { label: 'Diet Type', value: 'Vegetarian' },
      ],
    },
    medicalInfo: {
      dose: '1 capsule once daily',
      ageGroup: '18+',
      timing: 'after meals',
    },
    isDoctorRecommended: true,
    isClinicallyTested: true,
    priorityScore: 92,
    popularityScore: 420,
    variants: [
      {
        form: ProductVariantForm.CAPSULE,
        strength: '500mg',
        packSize: '60 capsules',
        price: 549,
        mrp: 749,
        stock: 150,
        sku: 'PRK-IMMUNE-CAP-500-60-S',
      },
      {
        form: ProductVariantForm.TABLET,
        strength: '300mg',
        packSize: '90 tablets',
        price: 499,
        mrp: 699,
        stock: 110,
        sku: 'PRK-IMMUNE-TAB-300-90-S',
      },
    ],
  },
  {
    slug: 'joint-flex-pain-gel-max',
    title: 'Joint Flex Pain Gel Max',
    description:
      'Fast-absorption topical relief for stiffness, localized pain, and post-activity discomfort.',
    brand: 'Prakritify Ortho',
    composition: 'Diclofenac, Menthol, Camphor',
    categorySlug: 'pain-relief',
    healthCategorySlug: 'joint-bone-care',
    conditions: ['joint pain', 'muscle stiffness'],
    symptoms: ['mobility discomfort', 'localized inflammation'],
    benefits: ['quick local relief', 'supports mobility', 'cooling comfort'],
    suitableFor: ['Adults', 'Post-workout recovery', 'Office workers with stiffness'],
    ingredients: [
      {
        name: 'Diclofenac',
        description: 'Known anti-inflammatory ingredient for local pain support.',
      },
      {
        name: 'Menthol',
        description: 'Provides a cooling sensation for symptomatic comfort.',
      },
      {
        name: 'Camphor',
        description: 'Traditionally used for soothing minor muscle aches.',
      },
    ],
    howToUse: [
      {
        title: 'Clean and dry target area',
        description: 'Apply on intact skin only before use.',
      },
      {
        title: 'Apply thin layer 2-3 times daily',
        description: 'Massage gently until absorbed.',
      },
      {
        title: 'Wash hands after application',
        description: 'Avoid contact with eyes and mucosal surfaces.',
      },
    ],
    faqs: [
      {
        question: 'Can this be used after workouts?',
        answer: 'Yes, it is commonly used for post-activity muscle and joint discomfort.',
      },
      {
        question: 'Can I use heat pad immediately after application?',
        answer: 'Avoid immediate heat application unless advised by your clinician.',
      },
    ],
    reviewsSummary: {
      summary: 'Most users report relief within minutes and good spreadability.',
      averageRating: 4.4,
      totalReviews: 286,
      highlights: ['Fast absorption', 'Non-greasy', 'Useful for desk-job stiffness'],
    },
    precautions: {
      text: 'For external use only. Do not apply on cuts, wounds, or broken skin.',
      items: [
        'Discontinue if skin irritation occurs.',
        'Avoid use with occlusive dressing unless advised.',
      ],
    },
    storage: {
      text: 'Keep capped after use and store below 30C.',
      items: ['Protect from direct heat', 'Do not freeze'],
    },
    additionalInfo: {
      text: 'Topical symptomatic care product for temporary relief.',
      items: [
        { label: 'Application Area', value: 'Joints and muscles' },
        { label: 'Use Type', value: 'External' },
      ],
    },
    medicalInfo: {
      usage: 'Apply 2-3 times daily',
      warning: 'External use only',
    },
    isDoctorRecommended: false,
    isClinicallyTested: true,
    priorityScore: 85,
    popularityScore: 360,
    variants: [
      {
        form: ProductVariantForm.CREAM,
        strength: '1.16%',
        packSize: '30g tube',
        price: 179,
        mrp: 249,
        stock: 220,
        sku: 'PRK-JOINT-CRM-116-30-S',
      },
      {
        form: ProductVariantForm.CREAM,
        strength: '1.16%',
        packSize: '75g tube',
        price: 339,
        mrp: 449,
        stock: 130,
        sku: 'PRK-JOINT-CRM-116-75-S',
      },
    ],
  },
  {
    slug: 'deep-sleep-relax-capsules-pro',
    title: 'Deep Sleep Relax Capsules Pro',
    description:
      'Night-time support to reduce stress load and improve sleep quality with calming botanicals.',
    brand: 'Prakritify Calm',
    composition: 'Ashwagandha, Tagar, Jatamansi, Magnesium',
    categorySlug: 'supplements',
    healthCategorySlug: 'stress-sleep',
    conditions: ['stress', 'sleep disturbance'],
    symptoms: ['restlessness', 'difficulty sleeping'],
    benefits: ['calmness support', 'sleep quality support', 'better next-day freshness'],
    suitableFor: ['Adults with high stress', 'Shift workers', 'Frequent travelers'],
    ingredients: [
      {
        name: 'Ashwagandha',
        description: 'Adaptogen used to support stress resilience.',
      },
      {
        name: 'Tagar',
        description: 'Traditionally used to support restful sleep cycles.',
      },
      {
        name: 'Magnesium',
        description: 'Supports neuromuscular relaxation and recovery.',
      },
    ],
    howToUse: [
      {
        title: 'Take one capsule 30 minutes before bedtime',
        description: 'Use with lukewarm water for comfort.',
      },
      {
        title: 'Maintain a consistent sleep schedule',
        description: 'Best outcomes are seen with routine use.',
      },
      {
        title: 'Avoid caffeine in the late evening',
        description: 'Supports better sleep continuity.',
      },
    ],
    faqs: [
      {
        question: 'Will this make me drowsy during daytime?',
        answer: 'When taken at night as directed, daytime drowsiness is uncommon for most users.',
      },
      {
        question: 'How soon can I expect results?',
        answer: 'Some users notice improvement in a few days, with stronger benefits over 2-4 weeks.',
      },
    ],
    reviewsSummary: {
      summary:
        'Users report calmer evenings and improved sleep continuity with regular bedtime use.',
      averageRating: 4.5,
      totalReviews: 332,
      highlights: ['Helps wind down', 'No heavy morning grogginess', 'Good repeat usage'],
    },
    precautions: {
      text: 'If using sedatives or psychiatric medication, consult your clinician before use.',
      items: ['Do not combine with alcohol', 'Not recommended for children'],
    },
    storage: {
      text: 'Store below 25C in a dry place.',
      items: ['Keep away from moisture', 'Close cap immediately after use'],
    },
    additionalInfo: {
      text: 'Lifestyle support product intended for routine night-time use.',
      items: [
        { label: 'Best Time', value: 'Night' },
        { label: 'Course Duration', value: 'At least 30 days' },
      ],
    },
    medicalInfo: {
      dose: '1 capsule at bedtime',
      caution: 'Avoid operating heavy machinery after consumption',
    },
    isDoctorRecommended: false,
    isClinicallyTested: true,
    priorityScore: 88,
    popularityScore: 390,
    variants: [
      {
        form: ProductVariantForm.CAPSULE,
        strength: '550mg',
        packSize: '30 capsules',
        price: 399,
        mrp: 549,
        stock: 145,
        sku: 'PRK-SLEEP-CAP-550-30-S',
      },
      {
        form: ProductVariantForm.CAPSULE,
        strength: '550mg',
        packSize: '60 capsules',
        price: 699,
        mrp: 949,
        stock: 86,
        sku: 'PRK-SLEEP-CAP-550-60-S',
      },
    ],
  },
  {
    slug: 'smart-bp-monitor-device-pro',
    title: 'Smart BP Monitor Device Pro',
    description:
      'Upper-arm digital monitor for reliable at-home blood pressure and pulse tracking.',
    brand: 'Prakritify Devices',
    composition: 'Medical electronic monitor device',
    categorySlug: 'devices',
    healthCategorySlug: 'cardiac-wellness',
    conditions: ['hypertension', 'cardiac monitoring'],
    symptoms: ['blood pressure fluctuations'],
    benefits: ['home monitoring', 'trend tracking', 'easy operation'],
    suitableFor: ['Home users', 'Senior care', 'Family monitoring'],
    ingredients: [
      {
        name: 'Digital Pressure Sensor',
        description: 'Measures systolic and diastolic values with pulse rate capture.',
      },
      {
        name: 'Comfort Cuff',
        description: 'Designed for upper-arm fitting with simple wrap guidance.',
      },
    ],
    howToUse: [
      {
        title: 'Sit relaxed for 5 minutes',
        description: 'Rest before each reading for consistency.',
      },
      {
        title: 'Wrap cuff on upper arm and start',
        description: 'Keep arm at heart level while measuring.',
      },
      {
        title: 'Record readings at fixed times',
        description: 'Morning and evening tracking improves trend analysis.',
      },
    ],
    faqs: [
      {
        question: 'Can this store previous readings?',
        answer: 'Yes, the device stores historical entries for basic trend checks.',
      },
      {
        question: 'Is adapter included in all variants?',
        answer: 'Adapter is included only in adapter bundle variant.',
      },
    ],
    reviewsSummary: {
      summary: 'Users appreciate accuracy, easy setup, and clear display readability.',
      averageRating: 4.3,
      totalReviews: 174,
      highlights: ['Simple interface', 'Useful for elderly users', 'Good value'],
    },
    precautions: {
      text: 'Use as directed and verify unusual readings with a healthcare professional.',
      items: [
        'Do not measure over clothing',
        'Avoid readings immediately after exercise',
      ],
    },
    storage: {
      text: 'Keep in carrying pouch away from dust and moisture.',
      items: ['Remove batteries for long-term storage', 'Avoid drop impact'],
    },
    additionalInfo: {
      text: 'Home-use monitoring device. Not a replacement for emergency care.',
      items: [
        { label: 'Warranty', value: '18 months' },
        { label: 'In The Box', value: 'Monitor, cuff, batteries, manual' },
      ],
    },
    medicalInfo: {
      warrantyMonths: 18,
      inBox: ['monitor', 'cuff', 'battery', 'manual'],
    },
    isDoctorRecommended: true,
    isClinicallyTested: true,
    priorityScore: 82,
    popularityScore: 270,
    variants: [
      {
        form: ProductVariantForm.DEVICE,
        strength: 'N/A',
        packSize: '1 unit',
        price: 1499,
        mrp: 1899,
        stock: 60,
        sku: 'PRK-BP-DEV-STD-1U-S',
      },
      {
        form: ProductVariantForm.DEVICE,
        strength: 'N/A',
        packSize: '1 unit with adapter',
        price: 1699,
        mrp: 2199,
        stock: 38,
        sku: 'PRK-BP-DEV-ADP-1U-S',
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

function mapBySlug(items) {
  return new Map(items.map((item) => [item.slug, item]));
}

function buildProductContent(seed) {
  return {
    version: 1,
    sections: [
      {
        type: 'ingredients',
        title: 'Ingredients',
        subtitle: `Inside ${seed.title}`,
        items: seed.ingredients,
      },
      {
        type: 'suitable_for',
        title: 'Suitable For',
        items: seed.suitableFor,
      },
      {
        type: 'how_to_use',
        title: 'How To Use',
        steps: seed.howToUse,
      },
      {
        type: 'benefits',
        title: 'Benefits',
        items: seed.benefits,
      },
      {
        type: 'faqs',
        title: 'FAQs',
        items: seed.faqs,
      },
      {
        type: 'reviews_summary',
        title: 'Reviews Summary',
        summary: seed.reviewsSummary.summary,
        averageRating: seed.reviewsSummary.averageRating,
        totalReviews: seed.reviewsSummary.totalReviews,
        highlights: seed.reviewsSummary.highlights,
      },
      {
        type: 'precautions',
        title: 'Precautions',
        text: seed.precautions.text,
        items: seed.precautions.items,
      },
      {
        type: 'storage_instructions',
        title: 'Storage Instructions',
        text: seed.storage.text,
        items: seed.storage.items,
      },
      {
        type: 'additional_info',
        title: 'Additional Info',
        text: seed.additionalInfo.text,
        items: [
          ...seed.additionalInfo.items,
          { label: 'Brand', value: seed.brand },
          { label: 'Composition', value: seed.composition },
        ],
      },
    ],
  };
}

async function clearOldCatalog() {
  const [deletedOrderItems, deletedCartItems, deletedReviews, deletedVariants, deletedProducts] =
    await prisma.$transaction(
      [
        prisma.orderItem.deleteMany({}),
        prisma.cartItem.deleteMany({}),
        prisma.review.deleteMany({}),
        prisma.productVariant.deleteMany({}),
        prisma.product.deleteMany({}),
      ],
      {
        maxWait: 10000,
        timeout: 20000,
      },
    );

  const [deletedCategories, deletedHealthCategories] = await prisma.$transaction(
    [prisma.category.deleteMany({}), prisma.healthCategory.deleteMany({})],
    {
      maxWait: 10000,
      timeout: 20000,
    },
  );

  return {
    deletedOrderItems: deletedOrderItems.count,
    deletedCartItems: deletedCartItems.count,
    deletedReviews: deletedReviews.count,
    deletedVariants: deletedVariants.count,
    deletedProducts: deletedProducts.count,
    deletedCategories: deletedCategories.count,
    deletedHealthCategories: deletedHealthCategories.count,
  };
}

async function seedCategories() {
  await prisma.category.createMany({
    data: CATEGORIES,
  });

  const categories = await prisma.category.findMany({
    where: {
      slug: {
        in: CATEGORIES.map((item) => item.slug),
      },
    },
  });

  return mapBySlug(categories);
}

async function seedHealthCategories() {
  await prisma.healthCategory.createMany({
    data: HEALTH_CATEGORIES,
  });

  const categories = await prisma.healthCategory.findMany({
    where: {
      slug: {
        in: HEALTH_CATEGORIES.map((item) => item.slug),
      },
    },
  });

  return mapBySlug(categories);
}

async function seedProducts(categoryBySlug, healthCategoryBySlug) {
  for (const seed of PRODUCT_SEEDS) {
    const category = categoryBySlug.get(seed.categorySlug);
    const healthCategory = healthCategoryBySlug.get(seed.healthCategorySlug);

    if (!category) {
      throw new Error(`Missing category slug: ${seed.categorySlug}`);
    }

    if (!healthCategory) {
      throw new Error(`Missing health category slug: ${seed.healthCategorySlug}`);
    }

    const product = await prisma.product.create({
      data: {
        title: seed.title,
        slug: seed.slug,
        description: seed.description,
        brand: seed.brand,
        composition: seed.composition,
        medicalInfo: seed.medicalInfo,
        productContent: buildProductContent(seed),
        conditions: seed.conditions,
        symptoms: seed.symptoms,
        benefits: seed.benefits,
        healthCategoryId: healthCategory.id,
        isDoctorRecommended: Boolean(seed.isDoctorRecommended),
        isClinicallyTested: Boolean(seed.isClinicallyTested),
        priorityScore: seed.priorityScore,
        popularityScore: seed.popularityScore,
        category: category.name,
        categoryId: category.id,
        isPublished: true,
        images: [],
        price: decimal(0),
        discount: decimal(0),
        stock: 0,
      },
    });

    await prisma.productVariant.createMany({
      data: seed.variants.map((variant) => ({
        productId: product.id,
        form: variant.form,
        strength: variant.strength,
        packSize: variant.packSize,
        price: decimal(variant.price),
        mrp: decimal(variant.mrp),
        stock: variant.stock,
        sku: variant.sku,
        expiryDate: getExpiryDate(18),
        manufactureDate: getManufactureDate(2),
        images: [],
        requiresPrescription: Boolean(variant.requiresPrescription),
        isActive: variant.isActive === undefined ? true : Boolean(variant.isActive),
      })),
    });

    const activeVariants = seed.variants
      .filter((variant) => variant.isActive === undefined || variant.isActive)
      .sort((left, right) => left.price - right.price);

    if (!activeVariants.length) {
      continue;
    }

    const primary = activeVariants[0];
    const totalStock = activeVariants.reduce((sum, variant) => sum + variant.stock, 0);
    const discount = Math.max(0, primary.mrp - primary.price);

    await prisma.product.update({
      where: { id: product.id },
      data: {
        price: decimal(primary.price),
        discount: decimal(discount),
        stock: totalStock,
      },
    });
  }
}

async function main() {
  console.log('Clearing old products and seeding section-rich product content...');

  const cleared = await clearOldCatalog();
  const categoryBySlug = await seedCategories();
  const healthCategoryBySlug = await seedHealthCategories();
  await seedProducts(categoryBySlug, healthCategoryBySlug);

  const [totalCategories, totalHealthCategories, totalProducts, totalVariants] =
    await prisma.$transaction([
      prisma.category.count(),
      prisma.healthCategory.count(),
      prisma.product.count(),
      prisma.productVariant.count(),
    ]);

  console.log(
    JSON.stringify(
      {
        message: 'Section-rich product catalog reseeded successfully',
        cleared,
        summary: {
          totalCategories,
          totalHealthCategories,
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
