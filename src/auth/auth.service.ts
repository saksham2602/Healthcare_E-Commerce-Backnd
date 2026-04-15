import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../common/constants/roles.enum';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../database/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { JwtPayload } from '../common/types/jwt-payload.type';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const normalizedEmail = this.normalizeEmail(dto.email);
    const exists = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (exists) {
      throw new ForbiddenException('Email already registered');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = await this.prisma.user.create({
      data: {
        email: normalizedEmail,
        fullName: dto.fullName,
        passwordHash,
        role: Role.USER,
      },
      select: { id: true, email: true, fullName: true, role: true, createdAt: true },
    });

    const tokens = await this.issueTokens(user.id, user.email, user.role);
    return { user, ...tokens };
  }

  async login(email: string, password: string, userAgent?: string, ipAddress?: string) {
    const normalizedEmail = this.normalizeEmail(email);
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user || user.deletedAt || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!user.isActive || user.blockedAt) {
      throw new ForbiddenException('Account is inactive or blocked');
    }

    const tokens = await this.issueTokens(user.id, user.email, user.role, userAgent, ipAddress);
    return {
      user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
      ...tokens,
    };
  }

  async refresh(refreshToken: string, userAgent?: string, ipAddress?: string) {
    const payload = await this.verifyRefreshToken(refreshToken);
    const userId = payload.sub;

    const valid = await this.validateRefreshToken(userId, refreshToken);
    if (!valid) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    if (!user.isActive || user.blockedAt || user.deletedAt) {
      throw new UnauthorizedException('User account is inactive');
    }

    await this.revokeRefreshToken(userId, refreshToken);
    return this.issueTokens(user.id, user.email, user.role, userAgent, ipAddress);
  }

  async logout(userId: string, refreshToken?: string) {
    if (!refreshToken) {
      await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return { message: 'Logged out from all sessions' };
    }

    await this.revokeRefreshToken(userId, refreshToken);
    return { message: 'Logged out successfully' };
  }

  private async issueTokens(
    userId: string,
    email: string,
    role: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const accessSecret = this.getJwtSecret('JWT_ACCESS_SECRET', 'change-me-access');
    const refreshSecret = this.getJwtSecret('JWT_REFRESH_SECRET', 'change-me-refresh');

    const normalizedRole = role as Role;
    const accessPayload: JwtPayload = { sub: userId, email, role: normalizedRole, tokenType: 'access' };
    const refreshPayload: JwtPayload = { sub: userId, email, role: normalizedRole, tokenType: 'refresh' };

    const accessToken = await this.jwtService.signAsync(accessPayload, {
      secret: accessSecret,
      expiresIn: this.config.get('JWT_ACCESS_EXPIRES_IN', '1h'),
    });

    const refreshToken = await this.jwtService.signAsync(refreshPayload, {
      secret: refreshSecret,
      expiresIn: this.config.get('JWT_REFRESH_EXPIRES_IN', '30d'),
    });

    const refreshHash = await bcrypt.hash(refreshToken, 10);
    const expiresAt = new Date(Date.now() + this.resolveRefreshTtlMs());

    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: refreshHash,
        expiresAt,
        userAgent,
        ipAddress,
      },
    });

    return { accessToken, refreshToken };
  }

  private async verifyRefreshToken(refreshToken: string): Promise<JwtPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.getJwtSecret('JWT_REFRESH_SECRET', 'change-me-refresh'),
      });

      if (!payload?.sub || payload.tokenType !== 'refresh') {
        throw new UnauthorizedException('Invalid refresh token');
      }

      return payload;
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  private resolveRefreshTtlMs() {
    const configured = this.config.get<string>('JWT_REFRESH_EXPIRES_IN', '30d');
    const parsed = this.parseDurationToMs(configured);
    if (!parsed || parsed <= 0) {
      return 30 * 24 * 60 * 60 * 1000;
    }

    return parsed;
  }

  private parseDurationToMs(value: string) {
    const raw = String(value || '').trim();
    if (!raw) {
      return null;
    }

    if (/^\d+$/.test(raw)) {
      return Number(raw) * 1000;
    }

    const match = raw.match(/^(\d+)(ms|s|m|h|d)$/i);
    if (!match) {
      return null;
    }

    const quantity = Number(match[1]);
    const unit = match[2].toLowerCase();
    const unitFactor: Record<string, number> = {
      ms: 1,
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };

    return quantity * unitFactor[unit];
  }

  private getJwtSecret(key: string, fallback: string) {
    const configured = this.config.get<string>(key)?.trim();
    if (configured) {
      return configured;
    }

    const isProduction = this.config.get<string>('NODE_ENV') === 'production';
    if (isProduction) {
      throw new Error(`${key} must be configured in production`);
    }

    return fallback;
  }

  private normalizeEmail(email: string) {
    return email.trim().toLowerCase();
  }

  private async validateRefreshToken(userId: string, refreshToken: string) {
    const candidates = await this.prisma.refreshToken.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    for (const token of candidates) {
      if (await bcrypt.compare(refreshToken, token.tokenHash)) {
        return true;
      }
    }

    return false;
  }

  private async revokeRefreshToken(userId: string, refreshToken: string) {
    const candidates = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    for (const token of candidates) {
      if (await bcrypt.compare(refreshToken, token.tokenHash)) {
        await this.prisma.refreshToken.update({
          where: { id: token.id },
          data: { revokedAt: new Date() },
        });
        return;
      }
    }
  }
}
