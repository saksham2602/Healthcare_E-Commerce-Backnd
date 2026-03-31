import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from './guards/admin-jwt-auth.guard';
import { AdminService } from './admin.service';
import { CreateHealthCategoryDto } from './dto/create-health-category.dto';
import { UpdateHealthCategoryDto } from './dto/update-health-category.dto';

@ApiTags('admin-health-categories')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/health-categories', version: '1' })
export class AdminHealthCategoriesController {
  constructor(private readonly adminService: AdminService) {}

  @Get()
  @ApiOperation({ summary: 'Get all health categories' })
  getHealthCategories() {
    return this.adminService.getHealthCategories();
  }

  @Post()
  @ApiOperation({ summary: 'Create health category' })
  create(@CurrentUser('sub') adminId: string, @Body() dto: CreateHealthCategoryDto) {
    return this.adminService.createHealthCategory(adminId, dto);
  }

  @Patch(':healthCategoryId')
  @ApiOperation({ summary: 'Update health category' })
  update(
    @CurrentUser('sub') adminId: string,
    @Param('healthCategoryId') healthCategoryId: string,
    @Body() dto: UpdateHealthCategoryDto,
  ) {
    return this.adminService.updateHealthCategory(adminId, healthCategoryId, dto);
  }

  @Delete(':healthCategoryId')
  @ApiOperation({ summary: 'Delete health category' })
  delete(@CurrentUser('sub') adminId: string, @Param('healthCategoryId') healthCategoryId: string) {
    return this.adminService.deleteHealthCategory(adminId, healthCategoryId);
  }
}
