import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CreateRefundMethodDto } from './dto/create-refund-method.dto';
import { UpdateRefundMethodDto } from './dto/update-refund-method.dto';
import { ReturnsService } from './returns.service';

@ApiTags('refund-methods')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller({ path: 'refund-methods', version: '1' })
export class RefundMethodsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a saved refund payout method (UPI or bank)' })
  create(@CurrentUser('sub') userId: string, @Body() dto: CreateRefundMethodDto) {
    return this.returnsService.createRefundMethod(userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List saved refund methods (masked response)' })
  list(@CurrentUser('sub') userId: string) {
    return this.returnsService.listRefundMethods(userId);
  }

  @Patch(':refundMethodId')
  @ApiOperation({ summary: 'Update refund method details and re-validate method state' })
  update(
    @CurrentUser('sub') userId: string,
    @Param('refundMethodId') refundMethodId: string,
    @Body() dto: UpdateRefundMethodDto,
  ) {
    return this.returnsService.updateRefundMethod(userId, refundMethodId, dto);
  }

  @Delete(':refundMethodId')
  @ApiOperation({ summary: 'Delete saved refund method if not locked by active return' })
  remove(@CurrentUser('sub') userId: string, @Param('refundMethodId') refundMethodId: string) {
    return this.returnsService.deleteRefundMethod(userId, refundMethodId);
  }
}
