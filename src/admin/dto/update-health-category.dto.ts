import { PartialType } from '@nestjs/swagger';
import { CreateHealthCategoryDto } from './create-health-category.dto';

export class UpdateHealthCategoryDto extends PartialType(CreateHealthCategoryDto) {}
