import { Body, Controller, Delete, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from './guards/admin-jwt-auth.guard';
import { AdminService } from './admin.service';
import { AdminUserQueryDto } from './dto/admin-user-query.dto';
import { BlockUserDto } from './dto/block-user.dto';

@ApiTags('admin-users')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/users', version: '1' })
export class AdminUsersController {
  constructor(private readonly adminService: AdminService) {}

  @Get()
  @ApiOperation({ summary: 'Get all users' })
  getUsers(@Query() query: AdminUserQueryDto) {
    return this.adminService.getUsers(query);
  }

  @Get(':userId')
  @ApiOperation({ summary: 'Get user details' })
  getUser(@Param('userId') userId: string) {
    return this.adminService.getUserDetails(userId);
  }

  @Patch(':userId/block')
  @ApiOperation({ summary: 'Block user' })
  block(
    @CurrentUser('sub') adminId: string,
    @Param('userId') userId: string,
    @Body() dto: BlockUserDto,
  ) {
    return this.adminService.blockUser(adminId, userId, dto);
  }

  @Patch(':userId/unblock')
  @ApiOperation({ summary: 'Unblock user' })
  unblock(@CurrentUser('sub') adminId: string, @Param('userId') userId: string) {
    return this.adminService.unblockUser(adminId, userId);
  }

  @Delete(':userId')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Delete user (super admin only)' })
  delete(@CurrentUser('sub') adminId: string, @Param('userId') userId: string) {
    return this.adminService.deleteUser(adminId, userId);
  }
}
