import { PrismaService } from '../database/prisma.service';
import { ProductsService } from './products.service';

describe('ProductsService', () => {
  const prisma = {
    product: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn(),
  } as unknown as PrismaService;

  const cache = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
    clear: jest.fn(),
  } as any;

  const config = {
    get: jest.fn(),
  } as any;

  const discountEngine = {
    calculateVariantPricingBatch: jest.fn().mockResolvedValue([]),
  } as any;

  const service = new ProductsService(prisma, cache, config, discountEngine);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns cached list when available', async () => {
    const cached = { items: [{ id: 'p1' }], meta: { total: 1, page: 1, limit: 12, pages: 1 } };
    cache.get.mockResolvedValue(cached);

    const result = await service.findAll({ page: 1, limit: 12, sortBy: 'createdAt', sortOrder: 'desc' });

    expect(result).toEqual(cached);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
