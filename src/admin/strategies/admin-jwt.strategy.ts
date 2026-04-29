import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Role } from '../../common/constants/roles.enum';
import { getRequiredSecret } from '../../common/security/secret-resolver';
import { JwtPayload } from '../../common/types/jwt-payload.type';

@Injectable()
export class AdminJwtStrategy extends PassportStrategy(Strategy, 'admin-jwt') {
  constructor(config: ConfigService) {
    const secret = getRequiredSecret(config, 'ADMIN_JWT_ACCESS_SECRET', {
      fallbackKeys: ['JWT_ACCESS_SECRET'],
    });

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  validate(payload: JwtPayload): JwtPayload {
    if (payload.tokenType !== 'admin_access') {
      throw new UnauthorizedException('Invalid admin token type');
    }

    if (payload.role !== Role.ADMIN && payload.role !== Role.SUPER_ADMIN) {
      throw new UnauthorizedException('Admin role required');
    }

    return payload;
  }
}
