import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { OrdersService } from './orders.service';

describe('OrdersService', () => {
  const prisma = {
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

  const service = new OrdersService(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws when creating order with empty cart', async () => {
    (prisma.cart.findUnique as jest.Mock).mockResolvedValue({ id: 'c1', items: [] });

    await expect(service.create('u1', {})).rejects.toBeInstanceOf(BadRequestException);
  });
});
