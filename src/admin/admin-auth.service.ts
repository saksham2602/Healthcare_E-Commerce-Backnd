import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Role } from '../common/constants/roles.enum';
import { JwtPayload } from '../common/types/jwt-payload.type';
import { getRequiredSecret } from '../common/security/secret-resolver';
import { PrismaService } from '../database/prisma.service';
import { AdminAuditService } from './admin-audit.service';

@Injectable()
export class AdminAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AdminAuditService,
  ) {}

  async login(email: string, password: string, userAgent?: string, ipAddress?: string) {
    const admin = (await this.prisma.user.findUnique({ where: { email } })) as any;
    if (!admin || admin.deletedAt || !(await bcrypt.compare(password, admin.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (admin.role !== Role.ADMIN && admin.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Admin access denied');
    }

    if (!admin.isActive || admin.blockedAt) {
      throw new ForbiddenException('Admin account is inactive or blocked');
    }

    const payload: JwtPayload = {
      sub: admin.id,
      email: admin.email,
      role: admin.role as Role,
      tokenType: 'admin_access',
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      secret: getRequiredSecret(this.config, 'ADMIN_JWT_ACCESS_SECRET', {
        fallbackKeys: ['JWT_ACCESS_SECRET'],
      }),
      expiresIn: this.config.get('ADMIN_JWT_ACCESS_EXPIRES_IN', '7d'),
    });

    await this.audit.log({
      adminId: admin.id,
      action: 'LOGIN',
      entity: 'AUTH',
      metadata: { email: admin.email },
      ipAddress,
      userAgent,
    });

    return {
      admin: {
        id: admin.id,
        email: admin.email,
        fullName: admin.fullName,
        role: admin.role,
      },
      accessToken,
    };
  }
}
