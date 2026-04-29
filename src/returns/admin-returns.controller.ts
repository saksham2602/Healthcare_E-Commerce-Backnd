import { Body, Controller, Get, Headers, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from '../admin/guards/admin-jwt-auth.guard';
import { AdminInitiateReturnRefundDto } from './dto/admin-initiate-return-refund.dto';
import { AdminMarkReceivedDto } from './dto/admin-mark-received.dto';
import { AdminReturnDecisionDto } from './dto/admin-return-decision.dto';
import { AdminReturnPickupDto } from './dto/admin-return-pickup.dto';
import { AdminReturnQueryDto } from './dto/admin-return-query.dto';
import { UpdateReturnPolicyDto } from './dto/update-return-policy.dto';
import { ReturnsService } from './returns.service';

@ApiTags('admin-returns')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/returns', version: '1' })
export class AdminReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get()
  @ApiOperation({ summary: 'List returns with admin filters (status, risk, date, flags)' })
  list(@Query() query: AdminReturnQueryDto) {
    return this.returnsService.listAdminReturns(query);
  }

  @Get('metrics')
  @ApiOperation({ summary: 'Return/refund operational metrics for dashboard' })
  metrics() {
    return this.returnsService.getReturnMetrics();
  }

  @Get('policy')
  @ApiOperation({ summary: 'Get current return policy settings (enabled, window days, save payment details)' })
  getPolicy() {
    return this.returnsService.getReturnPolicy();
  }

  @Put('policy')
  @ApiOperation({ summary: 'Update return policy settings (enable/disable, window days, save payment details)' })
  updatePolicy(
    @Body() dto: UpdateReturnPolicyDto,
  ) {
    return this.returnsService.updateReturnPolicy(dto);
  }

  @Get(':returnId')
  @ApiOperation({ summary: 'Get full return detail including timeline, evidence, and audit logs' })
  getById(@Param('returnId') returnId: string) {
    return this.returnsService.getReturnByIdForAdmin(returnId);
  }

  @Post(':returnId/approve')
  @ApiOperation({ summary: 'Approve return in under-review state' })
  approve(
    @CurrentUser('sub') adminId: string,
    @Param('returnId') returnId: string,
    @Body() dto: AdminReturnDecisionDto,
  ) {
    return this.returnsService.approveReturn(adminId, returnId, dto);
  }

  @Post(':returnId/reject')
  @ApiOperation({ summary: 'Reject return in under-review state' })
  reject(
    @CurrentUser('sub') adminId: string,
    @Param('returnId') returnId: string,
    @Body() dto: AdminReturnDecisionDto,
  ) {
    return this.returnsService.rejectReturn(adminId, returnId, dto);
  }

  @Post(':returnId/pickup')
  @ApiOperation({ summary: 'Schedule pickup and optionally mark as in-transit' })
  pickup(
    @CurrentUser('sub') adminId: string,
    @Param('returnId') returnId: string,
    @Body() dto: AdminReturnPickupDto,
  ) {
    return this.returnsService.schedulePickup(adminId, returnId, dto);
  }

  @Post(':returnId/mark-received')
  @ApiOperation({ summary: 'Mark in-transit return as received at warehouse' })
  markReceived(
    @CurrentUser('sub') adminId: string,
    @Param('returnId') returnId: string,
    @Body() dto: AdminMarkReceivedDto,
  ) {
    return this.returnsService.markReceived(adminId, returnId, dto);
  }

  @Post(':returnId/initiate-refund')
  @ApiOperation({ summary: 'Initiate idempotent refund workflow for eligible received return' })
  initiateRefund(
    @CurrentUser('sub') adminId: string,
    @Param('returnId') returnId: string,
    @Body() dto: AdminInitiateReturnRefundDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.returnsService.initiateRefund(adminId, returnId, dto, idempotencyKey);
  }
}
