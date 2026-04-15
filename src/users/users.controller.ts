import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/constants/roles.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { UpsertAddressDto } from './dto/upsert-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller({ path: 'users', version: '1' })
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  getProfile(@CurrentUser('sub') userId: string) {
    return this.usersService.getProfile(userId);
  }

  @Patch('me')
  updateProfile(@CurrentUser('sub') userId: string, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(userId, dto);
  }

  @Get('me/addresses')
  listAddresses(@CurrentUser('sub') userId: string) {
    return this.usersService.listAddresses(userId);
  }

  @Get('me/addresses/:addressId')
  getAddress(@CurrentUser('sub') userId: string, @Param('addressId') addressId: string) {
    return this.usersService.getAddress(userId, addressId);
  }

  @Post('me/addresses')
  addAddress(@CurrentUser('sub') userId: string, @Body() dto: UpsertAddressDto) {
    return this.usersService.addAddress(userId, dto);
  }

  @Patch('me/addresses/:addressId/default')
  setDefaultAddress(@CurrentUser('sub') userId: string, @Param('addressId') addressId: string) {
    return this.usersService.setDefaultAddress(userId, addressId);
  }

  @Patch('me/addresses/:addressId')
  updateAddress(
    @CurrentUser('sub') userId: string,
    @Param('addressId') addressId: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.usersService.updateAddress(userId, addressId, dto);
  }

  @Delete('me/addresses/:addressId')
  removeAddress(@CurrentUser('sub') userId: string, @Param('addressId') addressId: string) {
    return this.usersService.removeAddress(userId, addressId);
  }

  @Post('admin/make-admin')
  @Roles(Role.SUPER_ADMIN)
  makeAdmin(@Body() body: { email: string }) {
    return this.usersService.createAdmin(body.email);
  }
}
