import { Body, Controller, Get, Headers, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Public } from '../common/decorators/public.decorator';
import { CreateReturnEvidenceDto } from './dto/create-return-evidence.dto';
import { CreateReturnDto } from './dto/create-return.dto';
import { SubmitSelfShipDto } from './dto/submit-self-ship.dto';
import { ReturnsService } from './returns.service';

@ApiTags('returns')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller({ path: 'returns', version: '1' })
export class ReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Post()
  @ApiOperation({ summary: 'Create return request with strict validation and idempotency support' })
  createReturn(
    @CurrentUser('sub') userId: string,
    @Body() dto: CreateReturnDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.returnsService.createReturn(userId, dto, idempotencyKey);
  }

  @Post(':returnId/evidence')
  @ApiOperation({ summary: 'Upload return evidence metadata with file validation checks' })
  addEvidence(
    @CurrentUser('sub') userId: string,
    @Param('returnId') returnId: string,
    @Body() dto: CreateReturnEvidenceDto,
  ) {
    return this.returnsService.addEvidence(userId, returnId, dto);
  }

  @Post(':returnId/self-ship')
  @ApiOperation({ summary: 'Submit self-ship tracking and move approved return to in-transit state' })
  submitSelfShip(
    @CurrentUser('sub') userId: string,
    @Param('returnId') returnId: string,
    @Body() dto: SubmitSelfShipDto,
  ) {
    return this.returnsService.submitSelfShipTracking(userId, returnId, dto);
  }

  @Public()
  @Get('policy')
  @ApiOperation({ summary: 'Get current return policy (window days, enabled, save payment details)' })
  getPolicy() {
    return this.returnsService.getReturnPolicy();
  }

  @Get()
  @ApiOperation({ summary: 'List current user returns' })
  listMine(@CurrentUser('sub') userId: string) {
    return this.returnsService.listUserReturns(userId);
  }

  @Get(':returnId')
  @ApiOperation({ summary: 'Get return status and timeline' })
  getReturn(@CurrentUser('sub') userId: string, @Param('returnId') returnId: string) {
    return this.returnsService.getReturnById(userId, returnId);
  }
}
