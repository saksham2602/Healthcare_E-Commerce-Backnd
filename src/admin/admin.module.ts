import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { AdminAuditService } from './admin-audit.service';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { AdminCategoriesController } from './admin-categories.controller';
import { AdminHealthCategoriesController } from './admin-health-categories.controller';
import { AdminCouponsController } from './admin-coupons.controller';
import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminOrdersController } from './admin-orders.controller';
import { AdminPaymentsController } from './admin-payments.controller';
import { AdminProductsController } from './admin-products.controller';
import { AdminReviewsController } from './admin-reviews.controller';
import { AdminUsersController } from './admin-users.controller';
import { AdminService } from './admin.service';
import { AdminJwtStrategy } from './strategies/admin-jwt.strategy';
import { DiscountsModule } from '../discounts/discounts.module';

@Module({
  imports: [ConfigModule, JwtModule, DiscountsModule],
  controllers: [
    AdminAuthController,
    AdminProductsController,
    AdminOrdersController,
    AdminUsersController,
    AdminReviewsController,
    AdminPaymentsController,
    AdminDashboardController,
    AdminCategoriesController,
    AdminHealthCategoriesController,
    AdminCouponsController,
  ],
  providers: [AdminService, AdminAuthService, AdminAuditService, AdminJwtStrategy],
})
export class AdminModule {}
