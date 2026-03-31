import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Role } from '../../common/constants/roles.enum';
import { JwtPayload } from '../../common/types/jwt-payload.type';

@Injectable()
export class AdminJwtStrategy extends PassportStrategy(Strategy, 'admin-jwt') {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('ADMIN_JWT_ACCESS_SECRET') || config.get('JWT_ACCESS_SECRET', 'change-me-access'),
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
