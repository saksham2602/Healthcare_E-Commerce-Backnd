const bcrypt = require('bcrypt');
const {
  PrismaClient,
  Prisma,
  Role,
  OrderStatus,
  OrderPaymentStatus,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  OrderStatusUpdatedBy,
} = require('@prisma/client');

const prisma = new PrismaClient();

const SEED_USER_EMAIL = 'seed-orders-user@prakritify.com';
const SEED_USER_PASSWORD = 'User@123456';

const ORDER_SCENARIOS = [
  {
    key: '001',
    id: 'seed-oms-order-001',
    orderNumber: 'SEED-OMS-001',
    status: OrderStatus.PENDING,
    paymentStatus: OrderPaymentStatus.PENDING,
    paymentMethod: PaymentMethod.COD,
    statusPath: [OrderStatus.PENDING],
    stockCommitted: false,
    notes: 'Fresh order waiting for manual acceptance',
    shippingFee: 40,
  },
  {
    key: '002',
    id: 'seed-oms-order-002',
    orderNumber: 'SEED-OMS-002',
    status: OrderStatus.ACCEPTED,
    paymentStatus: OrderPaymentStatus.PENDING,
    paymentMethod: PaymentMethod.COD,
    statusPath: [OrderStatus.PENDING, OrderStatus.ACCEPTED],
    stockCommitted: true,
    notes: 'Order accepted by operations desk',
    shippingFee: 40,
  },
  {
    key: '003',
    id: 'seed-oms-order-003',
    orderNumber: 'SEED-OMS-003',
    status: OrderStatus.PROCESSING,
    paymentStatus: OrderPaymentStatus.PAID,
    paymentMethod: PaymentMethod.ONLINE,
    statusPath: [OrderStatus.PENDING, OrderStatus.ACCEPTED, OrderStatus.PROCESSING],
    stockCommitted: true,
    notes: 'Items being packed in warehouse',
    shippingFee: 0,
    paymentRecordStatus: PaymentStatus.PAID,
  },
  {
    key: '004',
    id: 'seed-oms-order-004',
    orderNumber: 'SEED-OMS-004',
    status: OrderStatus.SHIPPED,
    paymentStatus: OrderPaymentStatus.PAID,
    paymentMethod: PaymentMethod.ONLINE,
    statusPath: [
      OrderStatus.PENDING,
      OrderStatus.ACCEPTED,
      OrderStatus.PROCESSING,
      OrderStatus.PACKED,
      OrderStatus.SHIPPED,
    ],
    stockCommitted: true,
    notes: 'Handed over to courier partner',
    shippingFee: 0,
    paymentRecordStatus: PaymentStatus.PAID,
  },
  {
    key: '005',
    id: 'seed-oms-order-005',
    orderNumber: 'SEED-OMS-005',
    status: OrderStatus.DELIVERED,
    paymentStatus: OrderPaymentStatus.PAID,
    paymentMethod: PaymentMethod.COD,
    statusPath: [
      OrderStatus.PENDING,
      OrderStatus.ACCEPTED,
      OrderStatus.PROCESSING,
      OrderStatus.PACKED,
      OrderStatus.SHIPPED,
      OrderStatus.OUT_FOR_DELIVERY,
      OrderStatus.DELIVERED,
    ],
    stockCommitted: true,
    notes: 'Delivered successfully and COD collected',
    shippingFee: 0,
  },
  {
    key: '006',
    id: 'seed-oms-order-006',
    orderNumber: 'SEED-OMS-006',
    status: OrderStatus.CANCELLED,
    paymentStatus: OrderPaymentStatus.PENDING,
    paymentMethod: PaymentMethod.COD,
    statusPath: [OrderStatus.PENDING, OrderStatus.ACCEPTED, OrderStatus.CANCELLED],
    stockCommitted: false,
    notes: 'Cancelled before shipment due to address confirmation issue',
    shippingFee: 0,
  },
  {
    key: '007',
    id: 'seed-oms-order-007',
    orderNumber: 'SEED-OMS-007',
    status: OrderStatus.RETURN_REQUESTED,
    paymentStatus: OrderPaymentStatus.PAID,
    paymentMethod: PaymentMethod.ONLINE,
    statusPath: [
      OrderStatus.PENDING,
      OrderStatus.ACCEPTED,
      OrderStatus.PROCESSING,
      OrderStatus.PACKED,
      OrderStatus.SHIPPED,
      OrderStatus.OUT_FOR_DELIVERY,
      OrderStatus.DELIVERED,
      OrderStatus.RETURN_REQUESTED,
    ],
    stockCommitted: true,
    notes: 'Customer requested return from support channel',
    shippingFee: 0,
    paymentRecordStatus: PaymentStatus.PAID,
  },
  {
    key: '008',
    id: 'seed-oms-order-008',
    orderNumber: 'SEED-OMS-008',
    status: OrderStatus.RETURNED,
    paymentStatus: OrderPaymentStatus.PAID,
    paymentMethod: PaymentMethod.ONLINE,
    statusPath: [
      OrderStatus.PENDING,
      OrderStatus.ACCEPTED,
      OrderStatus.PROCESSING,
      OrderStatus.PACKED,
      OrderStatus.SHIPPED,
      OrderStatus.OUT_FOR_DELIVERY,
      OrderStatus.DELIVERED,
      OrderStatus.RETURN_REQUESTED,
      OrderStatus.RETURNED,
    ],
    stockCommitted: true,
    notes: 'Returned parcel received at return hub',
    shippingFee: 0,
    paymentRecordStatus: PaymentStatus.PAID,
  },
  {
    key: '009',
    id: 'seed-oms-order-009',
    orderNumber: 'SEED-OMS-009',
    status: OrderStatus.REFUNDED,
    paymentStatus: OrderPaymentStatus.PAID,
    paymentMethod: PaymentMethod.ONLINE,
    statusPath: [
      OrderStatus.PENDING,
      OrderStatus.ACCEPTED,
      OrderStatus.PROCESSING,
      OrderStatus.PACKED,
      OrderStatus.SHIPPED,
      OrderStatus.OUT_FOR_DELIVERY,
      OrderStatus.DELIVERED,
      OrderStatus.RETURN_REQUESTED,
      OrderStatus.RETURNED,
      OrderStatus.REFUNDED,
    ],
    stockCommitted: true,
    notes: 'Refund completed after QC confirmation',
    shippingFee: 0,
    paymentRecordStatus: PaymentStatus.REFUNDED,
    createRefund: true,
  },
  {
    key: '010',
    id: 'seed-oms-order-010',
    orderNumber: 'SEED-OMS-010',
    status: OrderStatus.PENDING,
    paymentStatus: OrderPaymentStatus.FAILED,
    paymentMethod: PaymentMethod.ONLINE,
    statusPath: [OrderStatus.PENDING],
    stockCommitted: false,
    notes: 'Payment failed and awaiting retry',
    shippingFee: 0,
    paymentRecordStatus: PaymentStatus.FAILED,
  },
];

function toDecimal(value) {
  const numeric = Number(value ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return new Prisma.Decimal(safe.toFixed(2));
}

function formatStatusNote(status) {
  switch (status) {
    case OrderStatus.PENDING:
      return 'Order created by seed script';
    case OrderStatus.ACCEPTED:
      return 'Accepted by operations';
    case OrderStatus.PROCESSING:
      return 'Processing in warehouse';
    case OrderStatus.PACKED:
      return 'Packed and ready for shipment';
    case OrderStatus.SHIPPED:
      return 'Shipped with courier';
    case OrderStatus.OUT_FOR_DELIVERY:
      return 'Out for delivery';
    case OrderStatus.DELIVERED:
      return 'Delivered successfully';
    case OrderStatus.CANCELLED:
      return 'Cancelled by operations';
    case OrderStatus.RETURN_REQUESTED:
      return 'Customer requested return';
    case OrderStatus.RETURNED:
      return 'Return received at hub';
    case OrderStatus.REFUNDED:
      return 'Refund processed successfully';
    default:
      return `Status updated to ${status}`;
  }
}

function chooseItems(variants, offset) {
  const itemCount = variants.length >= 4 ? 3 : 2;
  const items = [];

  for (let i = 0; i < itemCount; i += 1) {
    const variant = variants[(offset + i) % variants.length];
    const quantity = i % 2 === 0 ? 1 : 2;
    const unitPrice = Number(variant.price);
    const discountRate = i === 0 ? 0.12 : 0.05;
    const unitDiscount = Number((unitPrice * discountRate).toFixed(2));
    const effectivePrice = Number((unitPrice - unitDiscount).toFixed(2));

    items.push({
      productId: variant.productId,
      variantId: variant.id,
      quantity,
      productName: variant.product.title,
      variantDetails: {
        form: variant.form,
        strength: variant.strength,
        packSize: variant.packSize,
        sku: variant.sku,
      },
      unitPrice,
      unitDiscount,
      effectivePrice,
    });
  }

  return items;
}

function buildTimelineAndHistory(statusPath, baseDate, adminId) {
  const timeline = [];
  const statusHistory = [];

  for (let i = 0; i < statusPath.length; i += 1) {
    const status = statusPath[i];
    const timestamp = new Date(baseDate.getTime() + i * 30 * 60 * 1000);
    const isFirst = i === 0;

    const updatedBy = isFirst
      ? OrderStatusUpdatedBy.SYSTEM
      : adminId
        ? OrderStatusUpdatedBy.ADMIN
        : OrderStatusUpdatedBy.SYSTEM;

    timeline.push({
      status,
      at: timestamp.toISOString(),
      note: formatStatusNote(status),
      actor: updatedBy === OrderStatusUpdatedBy.ADMIN ? 'admin' : 'system',
      ...(adminId && updatedBy === OrderStatusUpdatedBy.ADMIN ? { adminId } : {}),
    });

    statusHistory.push({
      status,
      updatedBy,
      updatedById: updatedBy === OrderStatusUpdatedBy.ADMIN ? adminId : null,
      note: formatStatusNote(status),
      timestamp,
    });
  }

  return { timeline, statusHistory };
}

async function ensureSeedUser() {
  const existing = await prisma.user.findFirst({
    where: {
      role: Role.USER,
      isActive: true,
      deletedAt: null,
    },
    orderBy: { createdAt: 'asc' },
  });

  if (existing) {
    return existing;
  }

  const passwordHash = await bcrypt.hash(SEED_USER_PASSWORD, 12);

  return prisma.user.upsert({
    where: { email: SEED_USER_EMAIL },
    update: {
      passwordHash,
      fullName: 'Seed Orders User',
      phone: '9000000001',
      role: Role.USER,
      isActive: true,
      blockedAt: null,
      blockedReason: null,
      deletedAt: null,
    },
    create: {
      email: SEED_USER_EMAIL,
      passwordHash,
      fullName: 'Seed Orders User',
      phone: '9000000001',
      role: Role.USER,
      isActive: true,
    },
  });
}

async function ensureDefaultAddress(userId) {
  const existing = await prisma.address.findFirst({
    where: { userId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });

  if (existing) {
    if (!existing.isDefault) {
      await prisma.address.update({
        where: { id: existing.id },
        data: { isDefault: true },
      });
    }
    return existing;
  }

  return prisma.address.create({
    data: {
      userId,
      label: 'Home',
      line1: '42 Seed Street',
      line2: 'Near Operations Hub',
      city: 'Bangalore',
      state: 'Karnataka',
      postalCode: '560001',
      country: 'India',
      isDefault: true,
    },
  });
}

async function cleanupOrder(orderId) {
  await prisma.refund.deleteMany({ where: { orderId } });
  await prisma.payment.deleteMany({ where: { orderId } });
  await prisma.orderStatusHistory.deleteMany({ where: { orderId } });
  await prisma.orderItem.deleteMany({ where: { orderId } });
  await prisma.order.delete({ where: { id: orderId } });
}

async function cleanupExistingScenarioOrder(orderId, orderNumber) {
  const existingById = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true },
  });

  const existingByOrderNumber = await prisma.order.findUnique({
    where: { orderNumber },
    select: { id: true },
  });

  const ids = new Set([
    existingById?.id,
    existingByOrderNumber?.id,
  ].filter(Boolean));

  for (const id of ids) {
    await cleanupOrder(id);
  }
}

async function getSeedContext() {
  const user = await ensureSeedUser();
  const address = await ensureDefaultAddress(user.id);

  const admin = await prisma.user.findFirst({
    where: {
      role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
      isActive: true,
      deletedAt: null,
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true },
  });

  const variants = await prisma.productVariant.findMany({
    where: {
      isActive: true,
      stock: { gt: 0 },
      product: { isPublished: true },
    },
    include: {
      product: {
        select: {
          id: true,
          title: true,
        },
      },
    },
    orderBy: [{ updatedAt: 'desc' }],
    take: 30,
  });

  if (variants.length < 2) {
    throw new Error(
      'Not enough active product variants to seed orders. Run npm run seed:products:fresh first.',
    );
  }

  return {
    user,
    address,
    adminId: admin?.id,
    adminEmail: admin?.email || null,
    variants,
  };
}

async function createSeedOrder(scenario, context, scenarioIndex) {
  await cleanupExistingScenarioOrder(scenario.id, scenario.orderNumber);

  const items = chooseItems(context.variants, scenarioIndex * 2);
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const discountAmount = items.reduce((sum, item) => sum + item.unitDiscount * item.quantity, 0);
  const shippingFee = Number(scenario.shippingFee || 0);
  const finalAmount = Number((subtotal - discountAmount + shippingFee).toFixed(2));
  const shippingAddress = [
    context.address.line1,
    context.address.line2,
    context.address.city,
    context.address.state,
    context.address.postalCode,
    context.address.country,
  ]
    .filter(Boolean)
    .join(', ');

  const baseDate = new Date(Date.now() - (ORDER_SCENARIOS.length - scenarioIndex) * 2 * 60 * 60 * 1000);
  const { timeline, statusHistory } = buildTimelineAndHistory(scenario.statusPath, baseDate, context.adminId);

  const order = await prisma.order.create({
    data: {
      id: scenario.id,
      orderNumber: scenario.orderNumber,
      userId: context.user.id,
      clientRequestId: `seed-order-request-${scenario.key}`,
      addressId: context.address.id,
      shippingAddress,
      status: scenario.status,
      paymentStatus: scenario.paymentStatus,
      paymentMethod: scenario.paymentMethod,
      fullName: context.user.fullName,
      phone: context.user.phone || '9000000001',
      addressLine1: context.address.line1,
      addressLine2: context.address.line2,
      city: context.address.city,
      state: context.address.state,
      postalCode: context.address.postalCode,
      country: context.address.country,
      notes: scenario.notes,
      subtotal: toDecimal(subtotal),
      discountAmount: toDecimal(discountAmount),
      finalAmount: toDecimal(finalAmount),
      discount: toDecimal(discountAmount),
      shippingFee: toDecimal(shippingFee),
      total: toDecimal(finalAmount),
      stockCommitted: Boolean(scenario.stockCommitted),
      timeline,
      items: {
        create: items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
          productName: item.productName,
          variantDetails: item.variantDetails,
          priceAtPurchase: toDecimal(item.unitPrice),
          discountAtPurchase: toDecimal(item.unitDiscount),
          unitPrice: toDecimal(item.unitPrice),
          unitDiscount: toDecimal(item.unitDiscount),
          effectivePrice: toDecimal(item.effectivePrice),
        })),
      },
      statusHistory: {
        create: statusHistory,
      },
    },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      paymentMethod: true,
      finalAmount: true,
      createdAt: true,
    },
  });

  let paymentId = null;

  if (scenario.paymentMethod === PaymentMethod.ONLINE || scenario.paymentStatus !== OrderPaymentStatus.PENDING) {
    const payment = await prisma.payment.create({
      data: {
        id: `seed-oms-payment-${scenario.key}`,
        userId: context.user.id,
        orderId: order.id,
        provider: 'SEED_GATEWAY',
        providerRef: `seed-ref-${scenario.key}`,
        amount: toDecimal(finalAmount),
        currency: 'INR',
        status: scenario.paymentRecordStatus || PaymentStatus.PAID,
        failureReason:
          scenario.paymentRecordStatus === PaymentStatus.FAILED
            ? 'Seeded payment failure for QA'
            : null,
        metadata: {
          seeded: true,
          scenario: scenario.orderNumber,
        },
      },
      select: { id: true },
    });

    paymentId = payment.id;
  }

  if (scenario.createRefund && paymentId) {
    await prisma.refund.create({
      data: {
        id: `seed-oms-refund-${scenario.key}`,
        paymentId,
        orderId: order.id,
        amount: toDecimal(finalAmount),
        reason: 'Seeded refund for completed return',
        status: RefundStatus.PROCESSED,
        initiatedBy: context.adminId || 'seed-script',
        initiatedAt: new Date(),
        completedAt: new Date(),
        metadata: {
          seeded: true,
          scenario: scenario.orderNumber,
        },
      },
    });
  }

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    amount: order.finalAmount.toString(),
    paymentId,
  };
}

async function main() {
  const context = await getSeedContext();
  const seeded = [];

  for (let index = 0; index < ORDER_SCENARIOS.length; index += 1) {
    const scenario = ORDER_SCENARIOS[index];
    const result = await createSeedOrder(scenario, context, index);
    seeded.push(result);
  }

  console.log(
    JSON.stringify(
      {
        message: 'OMS seed orders are ready',
        note: 'Use order.id for /admin/orders/:orderId endpoints, not orderNumber.',
        seedUser: {
          id: context.user.id,
          email: context.user.email,
          password: context.user.email === SEED_USER_EMAIL ? SEED_USER_PASSWORD : '(existing user)',
        },
        adminActor: context.adminEmail || '(no admin found, SYSTEM used in history)',
        orders: seeded,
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
