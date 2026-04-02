import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '../common/constants/roles.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CreateProductVariantDto } from '../products/dto/create-product-variant.dto';
import { CreateProductDto } from '../products/dto/create-product.dto';
import { UpdateProductVariantDto } from '../products/dto/update-product-variant.dto';
import { UpdateProductDto } from '../products/dto/update-product.dto';
import { AdminJwtAuthGuard } from './guards/admin-jwt-auth.guard';
import { AdminService } from './admin.service';
import { AdminProductQueryDto } from './dto/admin-product-query.dto';
import { ManageProductImagesDto } from './dto/manage-product-images.dto';
import { UpdateStockDto } from './dto/update-stock.dto';

@ApiTags('admin-products')
@ApiBearerAuth()
@UseGuards(AdminJwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller({ path: 'admin/products', version: '1' })
export class AdminProductsController {
  constructor(private readonly adminService: AdminService) {}

  @Get()
  @ApiOperation({ summary: 'Get all products for admin with filters and pagination' })
  getProducts(@Query() query: AdminProductQueryDto) {
    return this.adminService.getProducts(query);
  }

  @Get('health-insights')
  @ApiOperation({ summary: 'Get products grouped by condition with top/low-performing summaries' })
  getHealthInsights() {
    return this.adminService.getHealthProductInsights();
  }

  @Get(':productId')
  @ApiOperation({ summary: 'Get single product with variants for admin' })
  getProductById(@Param('productId') productId: string) {
    return this.adminService.getProductById(productId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a product (admin only)' })
  create(@CurrentUser('sub') adminId: string, @Body() dto: CreateProductDto) {
    return this.adminService.createProduct(adminId, dto);
  }

  @Patch(':productId')
  @ApiOperation({ summary: 'Update product details' })
  update(
    @CurrentUser('sub') adminId: string,
    @Param('productId') productId: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.adminService.updateProduct(adminId, productId, dto);
  }

  @Delete(':productId')
  @ApiOperation({ summary: 'Delete a product' })
  delete(@CurrentUser('sub') adminId: string, @Param('productId') productId: string) {
    return this.adminService.deleteProduct(adminId, productId);
  }

  @Post(':productId/variants')
  @ApiOperation({ summary: 'Add a product variant' })
  addVariant(
    @CurrentUser('sub') adminId: string,
    @Param('productId') productId: string,
    @Body() dto: CreateProductVariantDto,
  ) {
    return this.adminService.addProductVariant(adminId, productId, dto);
  }

  @Patch(':productId/variants/:variantId')
  @ApiOperation({ summary: 'Update a product variant' })
  updateVariant(
    @CurrentUser('sub') adminId: string,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
    @Body() dto: UpdateProductVariantDto,
  ) {
    return this.adminService.updateProductVariant(adminId, productId, variantId, dto);
  }

  @Delete(':productId/variants/:variantId')
  @ApiOperation({ summary: 'Delete a product variant' })
  deleteVariant(
    @CurrentUser('sub') adminId: string,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
  ) {
    return this.adminService.deleteProductVariant(adminId, productId, variantId);
  }

  @Patch(':productId/stock')
  @ApiOperation({ summary: 'Update product stock' })
  updateStock(
    @CurrentUser('sub') adminId: string,
    @Param('productId') productId: string,
    @Body() dto: UpdateStockDto,
  ) {
    return this.adminService.updateStock(adminId, productId, dto);
  }

  @Patch(':productId/images')
  @ApiOperation({ summary: 'Upload/manage product images' })
  manageImages(
    @CurrentUser('sub') adminId: string,
    @Param('productId') productId: string,
    @Body() dto: ManageProductImagesDto,
  ) {
    return this.adminService.manageImages(adminId, productId, dto);
  }

  @Post(':productId/images/upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } }))
  @ApiOperation({ summary: 'Upload product image file to storage and attach to product' })
  uploadImage(
    @CurrentUser('sub') adminId: string,
    @Param('productId') productId: string,
    @UploadedFile()
    file: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
    @Query('variantId') variantId?: string,
  ) {
    return this.adminService.uploadProductImage(adminId, productId, file, variantId);
  }

  @Post(':productId/content-assets/upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } }))
  @ApiOperation({ summary: 'Upload product content asset image file and return URL' })
  uploadContentAsset(
    @CurrentUser('sub') adminId: string,
    @Param('productId') productId: string,
    @UploadedFile()
    file: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
  ) {
    return this.adminService.uploadProductContentAsset(adminId, productId, file);
  }
}
