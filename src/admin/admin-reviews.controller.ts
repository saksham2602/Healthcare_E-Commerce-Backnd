import { Body, Controller, Delete, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AdminJwtAuthGuard } from './guards/admin-jwt-auth.guard';
import { AdminService } from './admin.service';
import { AdminReviewQueryDto } from './dto/admin-review-query.dto';
import { FlagReviewDto } from './dto/flag-review.dto';

@ApiTags('admin-reviews')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/reviews', version: '1' })
export class AdminReviewsController {
  constructor(private readonly adminService: AdminService) {}

  @Get()
  @ApiOperation({ summary: 'Get all reviews' })
  getReviews(@Query() query: AdminReviewQueryDto) {
    return this.adminService.getReviews(query);
  }

  @Delete(':reviewId')
  @ApiOperation({ summary: 'Delete review' })
  delete(@CurrentUser('sub') adminId: string, @Param('reviewId') reviewId: string) {
    return this.adminService.deleteReview(adminId, reviewId);
  }

  @Patch(':reviewId/flag')
  @ApiOperation({ summary: 'Flag inappropriate review content' })
  flag(
    @CurrentUser('sub') adminId: string,
    @Param('reviewId') reviewId: string,
    @Body() dto: FlagReviewDto,
  ) {
    return this.adminService.flagReview(adminId, reviewId, dto);
  }
}
