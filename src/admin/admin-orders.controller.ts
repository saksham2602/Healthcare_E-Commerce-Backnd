import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from './guards/admin-jwt-auth.guard';
import { AdminService } from './admin.service';
import { AdminOrderQueryDto } from './dto/admin-order-query.dto';
import { AdminOrderStatusDto } from './dto/admin-order-status.dto';
import { InitiateRefundDto } from './dto/initiate-refund.dto';

@ApiTags('admin-orders')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/orders', version: '1' })
export class AdminOrdersController {
  constructor(private readonly adminService: AdminService) {}

  @Get()
  @ApiOperation({ summary: 'Get all orders (admin view)' })
  getOrders(@Query() query: AdminOrderQueryDto) {
    return this.adminService.getOrders(query);
  }

  @Get(':orderId')
  @ApiOperation({ summary: 'Get order details' })
  getOrder(@Param('orderId') orderId: string) {
    return this.adminService.getOrderDetails(orderId);
  }

  @Patch(':orderId/status')
  @ApiOperation({ summary: 'Update order status: pending/shipped/delivered/cancelled' })
  updateStatus(
    @CurrentUser('sub') adminId: string,
    @Param('orderId') orderId: string,
    @Body() dto: AdminOrderStatusDto,
  ) {
    return this.adminService.updateOrderStatus(adminId, orderId, dto);
  }

  @Post(':orderId/refund')
  @ApiOperation({ summary: 'Handle order refund' })
  refund(
    @CurrentUser('sub') adminId: string,
    @Param('orderId') orderId: string,
    @Body() dto: InitiateRefundDto,
  ) {
    return this.adminService.refundOrder(adminId, orderId, dto);
  }
}
