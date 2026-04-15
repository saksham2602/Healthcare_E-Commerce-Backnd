import {
  Body,
  Controller,
  HttpCode,
  Post,
  UnauthorizedException,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';

@ApiTags('auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register a new user' })
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response, @Req() req: Request) {
    const data = await this.authService.register(dto);
    this.setRefreshCookie(res, data.refreshToken);
    return { user: data.user, accessToken: data.accessToken };
  }

  @Public()
  @HttpCode(200)
  @Post('login')
  @ApiOperation({ summary: 'Login and get access/refresh tokens' })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response, @Req() req: Request) {
    const data = await this.authService.login(dto.email, dto.password, req.headers['user-agent'], req.ip);
    this.setRefreshCookie(res, data.refreshToken);
    return { user: data.user, accessToken: data.accessToken };
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  @ApiOperation({ summary: 'Rotate refresh token and issue new access token' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    const refreshToken = dto.refreshToken?.trim() || req.cookies?.refreshToken;
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const data = await this.authService.refresh(refreshToken, req.headers['user-agent'], req.ip);
    this.setRefreshCookie(res, data.refreshToken);
    return { accessToken: data.accessToken };
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(200)
  @Post('logout')
  async logout(
    @CurrentUser('sub') userId: string,
    @Body() body: { refreshToken?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken = body?.refreshToken ?? req.cookies?.refreshToken;
    const data = await this.authService.logout(userId, refreshToken);
    res.clearCookie('refreshToken');
    return data;
  }

  private setRefreshCookie(res: Response, token: string) {
    const isProduction = this.config.get<string>('NODE_ENV') === 'production';
    const secure = this.config.get<string>('COOKIE_SECURE')
      ? this.config.get<string>('COOKIE_SECURE') === 'true'
      : isProduction;

    const sameSiteRaw = this.config.get<string>('COOKIE_SAMESITE', 'lax').toLowerCase();
    const sameSite = (['lax', 'strict', 'none'].includes(sameSiteRaw)
      ? sameSiteRaw
      : 'lax') as 'lax' | 'strict' | 'none';

    const domain = this.config.get<string>('COOKIE_DOMAIN')?.trim();

    res.cookie('refreshToken', token, {
      httpOnly: true,
      secure,
      sameSite,
      ...(domain ? { domain } : {}),
      maxAge: this.resolveRefreshCookieMaxAge(),
      path: '/',
    });
  }

  private resolveRefreshCookieMaxAge() {
    const configured = this.config.get<string>('JWT_REFRESH_EXPIRES_IN', '30d');
    const raw = String(configured || '').trim();

    if (/^\d+$/.test(raw)) {
      return Number(raw) * 1000;
    }

    const match = raw.match(/^(\d+)(ms|s|m|h|d)$/i);
    if (!match) {
      return 30 * 24 * 60 * 60 * 1000;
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
}
