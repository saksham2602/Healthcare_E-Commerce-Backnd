import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from '../admin/guards/admin-jwt-auth.guard';
import { DiscountsService } from './discounts.service';
import { CreateDiscountDto } from './dto/create-discount.dto';
import { DiscountQueryDto } from './dto/discount-query.dto';
import { UpdateDiscountDto } from './dto/update-discount.dto';

@ApiTags('admin-discounts')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/discounts', version: '1' })
export class AdminDiscountsController {
  constructor(private readonly discountsService: DiscountsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a discount campaign' })
  create(
    @CurrentUser('sub') adminId: string,
    @Body() dto: CreateDiscountDto,
  ) {
    return this.discountsService.createDiscount(adminId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List discounts with filters and pagination' })
  list(@Query() query: DiscountQueryDto) {
    return this.discountsService.listDiscounts(query);
  }

  @Get('targets/options')
  @ApiOperation({ summary: 'Get lightweight product/variant/category options for campaign targeting' })
  getTargetOptions() {
    return this.discountsService.getDiscountTargetOptions();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get discount details by ID' })
  getById(@Param('id') id: string) {
    return this.discountsService.getDiscountById(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update discount configuration and scope mappings' })
  update(@Param('id') id: string, @Body() dto: UpdateDiscountDto) {
    return this.discountsService.updateDiscount(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete discount' })
  remove(@Param('id') id: string) {
    return this.discountsService.softDeleteDiscount(id);
  }

  @Patch(':id/activate')
  @ApiOperation({ summary: 'Activate discount' })
  activate(@Param('id') id: string) {
    return this.discountsService.activateDiscount(id);
  }

  @Patch(':id/deactivate')
  @ApiOperation({ summary: 'Deactivate discount' })
  deactivate(@Param('id') id: string) {
    return this.discountsService.deactivateDiscount(id);
  }
}
