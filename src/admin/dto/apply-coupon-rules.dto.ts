import { PartialType } from '@nestjs/swagger';
import { CreateCouponDto } from './create-coupon.dto';

export class ApplyCouponRulesDto extends PartialType(CreateCouponDto) {}
