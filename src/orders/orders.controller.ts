import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import { RequestReturnDto } from './dto/request-return.dto';
import { Public } from '../common/decorators/public.decorator';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller({ path: 'orders', version: '1' })
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  create(@CurrentUser('sub') userId: string, @Body() dto: CreateOrderDto) {
    return this.ordersService.create(userId, dto);
  }

  @Get(['me', 'my'])
  findMine(@CurrentUser('sub') userId: string) {
    return this.ordersService.findMine(userId);
  }

  @Public()
  @Get('refund-policy')
  @ApiOperation({ summary: 'Get current customer return/refund policy window' })
  getRefundPolicy() {
    return this.ordersService.getRefundPolicy();
  }

  @Get(':orderId')
  findById(@CurrentUser('sub') userId: string, @Param('orderId') orderId: string) {
    return this.ordersService.findById(userId, orderId);
  }

  @Post(':orderId/cancel')
  @ApiOperation({ summary: 'Cancel own order before shipment starts; auto-queues refund request if payment was captured' })
  cancel(
    @CurrentUser('sub') userId: string,
    @Param('orderId') orderId: string,
    @Body() dto: CancelOrderDto,
  ) {
    return this.ordersService.cancelByUser(userId, orderId, dto);
  }

  @Post(':orderId/return')
  @ApiOperation({ summary: 'Request return/refund for delivered order within policy window' })
  requestReturn(
    @CurrentUser('sub') userId: string,
    @Param('orderId') orderId: string,
    @Body() dto: RequestReturnDto,
  ) {
    return this.ordersService.requestReturnByUser(userId, orderId, dto);
  }
}
