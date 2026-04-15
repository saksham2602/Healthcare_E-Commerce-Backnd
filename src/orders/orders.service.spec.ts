import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { OrdersService } from './orders.service';

describe('OrdersService', () => {
  const prisma = {
    user: {
      findUnique: jest.fn(),
    },
    cart: {
      findUnique: jest.fn(),
    },
    address: {
      findFirst: jest.fn(),
    },
    order: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(),
  } as unknown as PrismaService;

  const discountEngine = {
    calculateVariantPricingBatch: jest.fn(),
    reserveDiscountUsage: jest.fn(),
  } as any;

  const config = {
    get: jest.fn(),
  } as any;

  const service = new OrdersService(prisma, discountEngine, config);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws when creating order with empty cart', async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'u1',
      fullName: 'Test User',
      phone: '9999999999',
    });
    (prisma.cart.findUnique as jest.Mock).mockResolvedValue({ id: 'c1', items: [] });

    await expect(service.create('u1', {})).rejects.toBeInstanceOf(BadRequestException);
  });
});
