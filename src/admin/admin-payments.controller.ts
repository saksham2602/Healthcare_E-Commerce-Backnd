import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from './guards/admin-jwt-auth.guard';
import { AdminService } from './admin.service';
import { AdminPaymentQueryDto } from './dto/admin-payment-query.dto';
import { InitiateRefundDto } from './dto/initiate-refund.dto';

@ApiTags('admin-payments')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/payments', version: '1' })
export class AdminPaymentsController {
  constructor(private readonly adminService: AdminService) {}

  @Get('transactions')
  @ApiOperation({ summary: 'Get all transactions' })
  getTransactions(@Query() query: AdminPaymentQueryDto) {
    return this.adminService.getTransactions(query);
  }

  @Get(':paymentId')
  @ApiOperation({ summary: 'Payment status tracking' })
  getPayment(@Param('paymentId') paymentId: string) {
    return this.adminService.trackPayment(paymentId);
  }

  @Post(':paymentId/refund')
  @ApiOperation({ summary: 'Refund initiation API' })
  initiateRefund(
    @CurrentUser('sub') adminId: string,
    @Param('paymentId') paymentId: string,
    @Body() dto: InitiateRefundDto,
  ) {
    return this.adminService.initiateRefund(adminId, paymentId, dto);
  }
}
