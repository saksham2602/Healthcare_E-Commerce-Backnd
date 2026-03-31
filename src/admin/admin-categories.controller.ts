import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from './guards/admin-jwt-auth.guard';
import { AdminService } from './admin.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@ApiTags('admin-categories')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/categories', version: '1' })
export class AdminCategoriesController {
  constructor(private readonly adminService: AdminService) {}

  @Get()
  @ApiOperation({ summary: 'Get all categories' })
  getCategories() {
    return this.adminService.getCategories();
  }

  @Post()
  @ApiOperation({ summary: 'Create category' })
  create(@CurrentUser('sub') adminId: string, @Body() dto: CreateCategoryDto) {
    return this.adminService.createCategory(adminId, dto);
  }

  @Patch(':categoryId')
  @ApiOperation({ summary: 'Update category' })
  update(
    @CurrentUser('sub') adminId: string,
    @Param('categoryId') categoryId: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.adminService.updateCategory(adminId, categoryId, dto);
  }

  @Delete(':categoryId')
  @ApiOperation({ summary: 'Delete category' })
  delete(@CurrentUser('sub') adminId: string, @Param('categoryId') categoryId: string) {
    return this.adminService.deleteCategory(adminId, categoryId);
  }
}
