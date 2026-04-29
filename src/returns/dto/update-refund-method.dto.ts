import { PartialType } from '@nestjs/swagger';
import { CreateRefundMethodDto } from './create-refund-method.dto';

export class UpdateRefundMethodDto extends PartialType(CreateRefundMethodDto) {}
