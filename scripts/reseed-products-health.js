const { PrismaClient, ProductVariantForm, Prisma } = require('@prisma/client');

const prisma = new PrismaClient();

const CATEGORY_SEEDS = [
  {
    name: 'Supplements',
    slug: 'supplements',
    description: 'Daily wellness supplements and nutrition support',
    sortOrder: 1,
  },
  {
    name: 'Ayurveda',
    slug: 'ayurveda',
    description: 'Classical Ayurveda formulations for long-term care',
    sortOrder: 2,
  },
  {
    name: 'Pain Relief',
    slug: 'pain-relief',
    description: 'Topical and oral support for pain and inflammation',
    sortOrder: 3,
  },
  {
    name: 'Digestive Care',
    slug: 'digestive-care',
    description: 'Support for digestion and gut comfort',
    sortOrder: 4,
  },
  {
    name: 'Skin Care',
    slug: 'skin-care',
    description: 'Therapeutic skincare products and dermatology support',
    sortOrder: 5,
  },
  {
    name: 'Devices',
    slug: 'devices',
    description: 'Home healthcare monitoring devices',
    sortOrder: 6,
  },
];

const HEALTH_CATEGORY_SEEDS = [
  {
    name: 'Immunity and Recovery',
    slug: 'immunity-recovery',
    description: 'Daily protection, immune resilience, and faster recovery',
    icon: 'shield-check',
  },
  {
    name: 'Digestive Health',
    slug: 'digestive-health',
    description: 'Gut comfort, acidity relief, and bowel regularity',
    icon: 'stomach',
  },
  {
    name: 'Joint and Bone Care',
    slug: 'joint-bone-care',
    description: 'Mobility support, pain relief, and inflammation control',
    icon: 'bone',
  },
  {
    name: 'Stress and Sleep',
    slug: 'stress-sleep',
    description: 'Calm mind, stress balance, and sleep quality support',
    icon: 'moon-stars',
  },
  {
    name: 'Cardiac Wellness',
    slug: 'cardiac-wellness',
    description: 'Heart rhythm, circulation, and cholesterol support',
    icon: 'heart-pulse',
  },
  {
    name: 'Skin Health',
    slug: 'skin-health',
    description: 'Acne care, irritation control, and skin barrier repair',
    icon: 'sparkles',
  },
  {
    name: 'Respiratory Care',
    slug: 'respiratory-care',
    description: 'Breathing ease and airway comfort support',
    icon: 'wind',
  },
  {
    name: 'Liver Care',
    slug: 'liver-care',
    description: 'Liver detox and metabolic support',
    icon: 'leaf',
  },
  {
    name: 'Diabetes Care',
    slug: 'diabetes-care',
    description: 'Sugar balance and insulin sensitivity support',
    icon: 'activity',
  },
  {
    name: 'Women\'s Health',
    slug: 'womens-health',
    description: 'Iron, hormone, and cycle wellness support',
    icon: 'venus',
  },
];

const PRODUCT_SEEDS = [
  {
    slug: 'immune-shield-capsules',
    title: 'Immune Shield Capsules',
    description: 'Daily immune support with vitamin C, zinc, and adaptogens.',
    brand: 'Prakritify Plus',
    composition: 'Amla extract, Zinc gluconate, Vitamin C',
    categorySlug: 'supplements',
    healthCategorySlug: 'immunity-recovery',
    conditions: ['low immunity', 'seasonal infections'],
    symptoms: ['frequent cold', 'low energy'],
    benefits: ['immune resilience', 'faster recovery'],
    isDoctorRecommended: true,
    isClinicallyTested: true,
    priorityScore: 92,
    popularityScore: 410,
    medicalInfo: {
      dose: '1 capsule after breakfast',
      ageGroup: '18+',
    },
    variants: [
      {
        form: ProductVariantForm.CAPSULE,
        strength: '500mg',
        packSize: '60 capsules',
        price: 549,
        mrp: 749,
        stock: 160,
        sku: 'PRK-IMMUNE-CAP-500-60',
      },
      {
        form: ProductVariantForm.TABLET,
        strength: '300mg',
        packSize: '90 tablets',
        price: 499,
        mrp: 699,
        stock: 120,
        sku: 'PRK-IMMUNE-TAB-300-90',
      },
    ],
  },
  {
    slug: 'gut-balance-probiotic',
    title: 'Gut Balance Probiotic',
    description: 'Probiotic and prebiotic formula for gut flora restoration.',
    brand: 'Prakritify Bio',
    composition: 'Lactobacillus blend, Inulin, FOS',
    categorySlug: 'digestive-care',
    healthCategorySlug: 'digestive-health',
    conditions: ['acidity', 'bloating', 'indigestion'],
    symptoms: ['gas', 'abdominal discomfort'],
    benefits: ['gut comfort', 'better digestion'],
    isDoctorRecommended: false,
    isClinicallyTested: true,
    priorityScore: 86,
    popularityScore: 350,
    medicalInfo: {
      dose: '1 capsule after meals',
      notes: 'Can be used for 8-12 weeks',
    },
    variants: [
      {
        form: ProductVariantForm.CAPSULE,
        strength: '20 Billion CFU',
        packSize: '30 capsules',
        price: 649,
        mrp: 849,
        stock: 95,
        sku: 'PRK-GUT-CAP-20B-30',
      },
      {
        form: ProductVariantForm.TABLET,
        strength: '10 Billion CFU',
        packSize: '60 tablets',
        price: 579,
        mrp: 799,
        stock: 130,
        sku: 'PRK-GUT-TAB-10B-60',
      },
    ],
  },
  {
    slug: 'liver-detox-tonic',
    title: 'Liver Detox Tonic',
    description: 'Ayurvedic tonic for liver cleansing and digestive metabolism.',
    brand: 'Prakritify Ayurveda',
    composition: 'Bhumyamalaki, Kalmegh, Kutki',
    categorySlug: 'ayurveda',
    healthCategorySlug: 'liver-care',
    conditions: ['fatty liver', 'poor digestion'],
    symptoms: ['loss of appetite', 'heaviness after meals'],
    benefits: ['liver support', 'appetite regulation'],
    isDoctorRecommended: true,
    isClinicallyTested: false,
    priorityScore: 80,
    popularityScore: 280,
    medicalInfo: {
      dose: '10ml twice daily',
      timing: 'before meals',
    },
    variants: [
      {
        form: ProductVariantForm.SYRUP,
        strength: '250mg/10ml',
        packSize: '200ml bottle',
        price: 299,
        mrp: 399,
        stock: 140,
        sku: 'PRK-LIVER-SYP-250-200',
      },
      {
        form: ProductVariantForm.SYRUP,
        strength: '250mg/10ml',
        packSize: '450ml bottle',
        price: 519,
        mrp: 699,
        stock: 88,
        sku: 'PRK-LIVER-SYP-250-450',
      },
    ],
  },
  {
    slug: 'cardio-care-omega',
    title: 'Cardio Care Omega',
    description: 'Omega blend to support heart rhythm and healthy lipid profile.',
    brand: 'Prakritify Heart',
    composition: 'Omega 3, CoQ10, Garlic extract',
    categorySlug: 'supplements',
    healthCategorySlug: 'cardiac-wellness',
    conditions: ['high cholesterol', 'cardiac risk'],
    symptoms: ['fatigue on exertion'],
    benefits: ['heart support', 'circulation support'],
    isDoctorRecommended: true,
    isClinicallyTested: true,
    priorityScore: 90,
    popularityScore: 300,
    medicalInfo: {
      dose: '1 capsule with dinner',
      warning: 'Consult physician if on blood thinners',
    },
    variants: [
      {
        form: ProductVariantForm.CAPSULE,
        strength: '1000mg',
        packSize: '60 capsules',
        price: 899,
        mrp: 1199,
        stock: 84,
        sku: 'PRK-CARDIO-CAP-1000-60',
      },
      {
        form: ProductVariantForm.CAPSULE,
        strength: '1000mg',
        packSize: '30 capsules',
        price: 499,
        mrp: 699,
        stock: 150,
        sku: 'PRK-CARDIO-CAP-1000-30',
      },
    ],
  },
  {
    slug: 'sugar-balance-tablets',
    title: 'Sugar Balance Tablets',
    description: 'Herbo-mineral support for blood sugar management.',
    brand: 'Prakritify Diab',
    composition: 'Gudmar, Jamun seed, Karela extract',
    categorySlug: 'ayurveda',
    healthCategorySlug: 'diabetes-care',
    conditions: ['type-2 diabetes', 'prediabetes'],
    symptoms: ['high fasting sugar', 'post-meal sugar spikes'],
    benefits: ['sugar support', 'metabolic balance'],
    isDoctorRecommended: true,
    isClinicallyTested: true,
    priorityScore: 95,
    popularityScore: 430,
    medicalInfo: {
      dose: '1 tablet twice daily',
      warning: 'Monitor glucose while on anti-diabetic medicines',
    },
    variants: [
      {
        form: ProductVariantForm.TABLET,
        strength: '650mg',
        packSize: '60 tablets',
        price: 649,
        mrp: 899,
        stock: 180,
        sku: 'PRK-SUGAR-TAB-650-60',
        requiresPrescription: true,
      },
      {
        form: ProductVariantForm.CAPSULE,
        strength: '500mg',
        packSize: '60 capsules',
        price: 599,
        mrp: 849,
        stock: 120,
        sku: 'PRK-SUGAR-CAP-500-60',
        requiresPrescription: true,
      },
    ],
  },
  {
    slug: 'joint-flex-pain-gel',
    title: 'Joint Flex Pain Gel',
    description: 'Fast absorption gel for joint stiffness and back pain.',
    brand: 'Prakritify Ortho',
    composition: 'Diclofenac, Menthol, Camphor',
    categorySlug: 'pain-relief',
    healthCategorySlug: 'joint-bone-care',
    conditions: ['knee pain', 'spondylitis'],
    symptoms: ['joint stiffness', 'muscle pain'],
    benefits: ['pain relief', 'mobility support'],
    isDoctorRecommended: false,
    isClinicallyTested: true,
    priorityScore: 84,
    popularityScore: 370,
    medicalInfo: {
      usage: 'Apply 2-3 times daily',
      warning: 'For external use only',
    },
    variants: [
      {
        form: ProductVariantForm.CREAM,
        strength: '1.16%',
        packSize: '30g tube',
        price: 179,
        mrp: 249,
        stock: 220,
        sku: 'PRK-JOINT-CRM-116-30',
      },
      {
        form: ProductVariantForm.CREAM,
        strength: '1.16%',
        packSize: '75g tube',
        price: 339,
        mrp: 449,
        stock: 130,
        sku: 'PRK-JOINT-CRM-116-75',
      },
    ],
  },
  {
    slug: 'deep-sleep-relax-capsules',
    title: 'Deep Sleep Relax Capsules',
    description: 'Night formula to reduce stress and improve sleep quality.',
    brand: 'Prakritify Calm',
    composition: 'Ashwagandha, Tagar, Jatamansi, Magnesium',
    categorySlug: 'supplements',
    healthCategorySlug: 'stress-sleep',
    conditions: ['stress', 'insomnia'],
    symptoms: ['restlessness', 'difficulty sleeping'],
    benefits: ['calmness', 'sleep quality'],
    isDoctorRecommended: false,
    isClinicallyTested: true,
    priorityScore: 89,
    popularityScore: 390,
    medicalInfo: {
      dose: '1 capsule 30 minutes before bedtime',
      caution: 'Not advised with alcohol',
    },
    variants: [
      {
        form: ProductVariantForm.CAPSULE,
        strength: '550mg',
        packSize: '30 capsules',
        price: 399,
        mrp: 549,
        stock: 145,
        sku: 'PRK-SLEEP-CAP-550-30',
      },
      {
        form: ProductVariantForm.CAPSULE,
        strength: '550mg',
        packSize: '60 capsules',
        price: 699,
        mrp: 949,
        stock: 86,
        sku: 'PRK-SLEEP-CAP-550-60',
      },
    ],
  },
  {
    slug: 'clear-skin-defense-gel',
    title: 'Clear Skin Defense Gel',
    description: 'Daily anti-acne gel for oil and pimple control.',
    brand: 'Prakritify Derma',
    composition: 'Niacinamide, Salicylic acid, Aloe base',
    categorySlug: 'skin-care',
    healthCategorySlug: 'skin-health',
    conditions: ['acne', 'oily skin'],
    symptoms: ['pimples', 'inflammation'],
    benefits: ['acne control', 'spot reduction'],
    isDoctorRecommended: false,
    isClinicallyTested: true,
    priorityScore: 83,
    popularityScore: 360,
    medicalInfo: {
      usage: 'Apply thin layer after cleansing',
      skinType: 'oily and combination skin',
    },
    variants: [
      {
        form: ProductVariantForm.CREAM,
        strength: '2%',
        packSize: '30g tube',
        price: 249,
        mrp: 349,
        stock: 170,
        sku: 'PRK-SKIN-CRM-2-30',
      },
      {
        form: ProductVariantForm.CREAM,
        strength: '2%',
        packSize: '60g tube',
        price: 429,
        mrp: 599,
        stock: 95,
        sku: 'PRK-SKIN-CRM-2-60',
      },
    ],
  },
  {
    slug: 'breathe-easy-herbal-syrup',
    title: 'Breathe Easy Herbal Syrup',
    description: 'Herbal syrup for cough relief and airway comfort.',
    brand: 'Prakritify Respire',
    composition: 'Vasaka, Mulethi, Tulsi',
    categorySlug: 'ayurveda',
    healthCategorySlug: 'respiratory-care',
    conditions: ['seasonal cough', 'bronchial irritation'],
    symptoms: ['dry cough', 'throat irritation'],
    benefits: ['airway comfort', 'throat soothing'],
    isDoctorRecommended: false,
    isClinicallyTested: false,
    priorityScore: 78,
    popularityScore: 250,
    medicalInfo: {
      dose: '10ml three times a day',
      ageGroup: '12+',
    },
    variants: [
      {
        form: ProductVariantForm.SYRUP,
        strength: '200mg/10ml',
        packSize: '100ml bottle',
        price: 149,
        mrp: 199,
        stock: 240,
        sku: 'PRK-RESP-SYP-200-100',
      },
      {
        form: ProductVariantForm.SYRUP,
        strength: '200mg/10ml',
        packSize: '200ml bottle',
        price: 269,
        mrp: 359,
        stock: 180,
        sku: 'PRK-RESP-SYP-200-200',
      },
    ],
  },
  {
    slug: 'women-iron-plus-tablets',
    title: 'Women Iron Plus Tablets',
    description: 'Iron and folate support for women\'s daily wellness.',
    brand: 'Prakritify Women',
    composition: 'Iron bisglycinate, Folate, Vitamin B12',
    categorySlug: 'supplements',
    healthCategorySlug: 'womens-health',
    conditions: ['iron deficiency', 'cycle fatigue'],
    symptoms: ['tiredness', 'low hemoglobin'],
    benefits: ['energy support', 'hemoglobin support'],
    isDoctorRecommended: true,
    isClinicallyTested: true,
    priorityScore: 87,
    popularityScore: 310,
    medicalInfo: {
      dose: '1 tablet daily after food',
      note: 'Suitable for reproductive age women',
    },
    variants: [
      {
        form: ProductVariantForm.TABLET,
        strength: '100mg elemental iron',
        packSize: '30 tablets',
        price: 329,
        mrp: 449,
        stock: 165,
        sku: 'PRK-WOMEN-TAB-IRON-30',
      },
      {
        form: ProductVariantForm.TABLET,
        strength: '100mg elemental iron',
        packSize: '60 tablets',
        price: 579,
        mrp: 799,
        stock: 110,
        sku: 'PRK-WOMEN-TAB-IRON-60',
      },
    ],
  },
  {
    slug: 'smart-bp-monitor-device',
    title: 'Smart BP Monitor Device',
    description: 'Compact upper-arm monitor for blood pressure tracking at home.',
    brand: 'Prakritify Devices',
    composition: 'Medical electronic monitor',
    categorySlug: 'devices',
    healthCategorySlug: 'cardiac-wellness',
    conditions: ['hypertension'],
    symptoms: ['blood pressure fluctuations'],
    benefits: ['home monitoring', 'trend tracking'],
    isDoctorRecommended: true,
    isClinicallyTested: true,
    priorityScore: 82,
    popularityScore: 270,
    medicalInfo: {
      warrantyMonths: 18,
      inBox: ['monitor', 'cuff', 'battery', 'manual'],
    },
    variants: [
      {
        form: ProductVariantForm.DEVICE,
        strength: 'N/A',
        packSize: '1 unit',
        price: 1499,
        mrp: 1899,
        stock: 60,
        sku: 'PRK-BP-DEV-STD-1U',
      },
      {
        form: ProductVariantForm.DEVICE,
        strength: 'N/A',
        packSize: '1 unit with adapter',
        price: 1699,
        mrp: 2199,
        stock: 38,
        sku: 'PRK-BP-DEV-ADP-1U',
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
    data: CATEGORY_SEEDS,
  });

  const categories = await prisma.category.findMany({
    where: {
      slug: {
        in: CATEGORY_SEEDS.map((item) => item.slug),
      },
    },
  });

  return mapBySlug(categories);
}

async function seedHealthCategories() {
  await prisma.healthCategory.createMany({
    data: HEALTH_CATEGORY_SEEDS,
  });

  const healthCategories = await prisma.healthCategory.findMany({
    where: {
      slug: {
        in: HEALTH_CATEGORY_SEEDS.map((item) => item.slug),
      },
    },
  });

  return mapBySlug(healthCategories);
}

async function seedProducts(categoryBySlug, healthCategoryBySlug) {
  for (const productSeed of PRODUCT_SEEDS) {
    const category = categoryBySlug.get(productSeed.categorySlug);
    const healthCategory = healthCategoryBySlug.get(productSeed.healthCategorySlug);

    if (!category) {
      throw new Error(`Missing category slug: ${productSeed.categorySlug}`);
    }

    if (!healthCategory) {
      throw new Error(`Missing health category slug: ${productSeed.healthCategorySlug}`);
    }

    const product = await prisma.product.create({
      data: {
        title: productSeed.title,
        slug: productSeed.slug,
        description: productSeed.description,
        brand: productSeed.brand,
        composition: productSeed.composition,
        medicalInfo: productSeed.medicalInfo,
        conditions: productSeed.conditions,
        symptoms: productSeed.symptoms,
        benefits: productSeed.benefits,
        healthCategoryId: healthCategory.id,
        isDoctorRecommended: Boolean(productSeed.isDoctorRecommended),
        isClinicallyTested: Boolean(productSeed.isClinicallyTested),
        priorityScore: productSeed.priorityScore,
        popularityScore: productSeed.popularityScore,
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
      data: productSeed.variants.map((variantSeed) => ({
        productId: product.id,
        form: variantSeed.form,
        strength: variantSeed.strength,
        packSize: variantSeed.packSize,
        price: decimal(variantSeed.price),
        mrp: decimal(variantSeed.mrp),
        stock: variantSeed.stock,
        sku: variantSeed.sku,
        expiryDate: getExpiryDate(18),
        manufactureDate: getManufactureDate(2),
        images: [],
        requiresPrescription: Boolean(variantSeed.requiresPrescription),
        isActive: variantSeed.isActive === undefined ? true : Boolean(variantSeed.isActive),
      })),
    });

    const activeVariants = productSeed.variants
      .filter((variant) => variant.isActive === undefined || variant.isActive)
      .sort((left, right) => left.price - right.price);

    if (!activeVariants.length) {
      continue;
    }

    const primary = activeVariants[0];
    const totalStock = activeVariants.reduce((sum, variant) => sum + variant.stock, 0);
    const totalDiscount = Math.max(0, primary.mrp - primary.price);

    await prisma.product.update({
      where: { id: product.id },
      data: {
        price: decimal(primary.price),
        discount: decimal(totalDiscount),
        stock: totalStock,
      },
    });
  }
}

async function main() {
  console.log('Resetting existing catalog and seeding health-aware products...');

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
        message: 'Product catalog reseeded successfully',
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