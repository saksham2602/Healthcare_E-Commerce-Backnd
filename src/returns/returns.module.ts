import { Module } from '@nestjs/common';
import { AdminReturnsController } from './admin-returns.controller';
import { RefundMethodsController } from './refund-methods.controller';
import { ReturnsController } from './returns.controller';
import { ReturnsService } from './returns.service';

@Module({
  controllers: [ReturnsController, RefundMethodsController, AdminReturnsController],
  providers: [ReturnsService],
  exports: [ReturnsService],
})
export class ReturnsModule {}
