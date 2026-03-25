import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn(async (value: string) => `hashed-${value}`),
  compare: jest.fn(async (plain: string, hashed: string) => hashed === `hashed-${plain}`),
}));

describe('AuthService', () => {
  const prisma = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    refreshToken: {
      create: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  } as any;

  const jwt = {
    signAsync: jest.fn(async (_payload: unknown, _opts: unknown) => 'signed-token'),
  } as unknown as JwtService;

  const config = {
    get: jest.fn((_key: string, fallback: string) => fallback),
  } as unknown as ConfigService;

  const service = new AuthService(prisma, jwt, config);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws when registering duplicate email', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1' });

    await expect(
      service.register({ email: 'a@b.com', fullName: 'A', password: 'secret123' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('throws for invalid login credentials', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.login('a@b.com', 'secret123')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
