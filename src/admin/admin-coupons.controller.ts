import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from './guards/admin-jwt-auth.guard';
import { AdminService } from './admin.service';
import { ApplyCouponRulesDto } from './dto/apply-coupon-rules.dto';
import { CreateCouponDto } from './dto/create-coupon.dto';
import { ValidateCouponDto } from './dto/validate-coupon.dto';

@ApiTags('admin-coupons')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/coupons', version: '1' })
export class AdminCouponsController {
  constructor(private readonly adminService: AdminService) {}

  @Get()
  @ApiOperation({ summary: 'Get coupons' })
  getCoupons() {
    return this.adminService.getCoupons();
  }

  @Post()
  @ApiOperation({ summary: 'Create coupon' })
  create(@CurrentUser('sub') adminId: string, @Body() dto: CreateCouponDto) {
    return this.adminService.createCoupon(adminId, dto);
  }

  @Patch(':couponId/rules')
  @ApiOperation({ summary: 'Apply coupon rules' })
  applyRules(
    @CurrentUser('sub') adminId: string,
    @Param('couponId') couponId: string,
    @Body() dto: ApplyCouponRulesDto,
  ) {
    return this.adminService.applyCouponRules(adminId, couponId, dto);
  }

  @Post('validate')
  @ApiOperation({ summary: 'Validate coupon' })
  validate(@Body() dto: ValidateCouponDto) {
    return this.adminService.validateCoupon(dto);
  }

  @Delete(':couponId')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Delete coupon (super admin only)' })
  delete(@CurrentUser('sub') adminId: string, @Param('couponId') couponId: string) {
    return this.adminService.deleteCoupon(adminId, couponId);
  }
}
