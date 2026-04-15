import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { Role } from '../common/constants/roles.enum';
import { UpsertAddressDto } from './dto/upsert-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

const MAX_ADDRESSES_PER_USER = 10;
const DEFAULT_ADDRESS_LABEL = 'Home';

type NormalizedAddressPayload = {
  label?: string;
  phone?: string;
  line1?: string;
  line2?: string | null;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  isDefault?: boolean;
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async createAdmin(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.prisma.user.update({ where: { id: user.id }, data: { role: Role.ADMIN as any } });
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        createdAt: true,
        addresses: {
          orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    return this.prisma.user.update({
      where: { id: userId },
      data: dto,
      select: { id: true, email: true, fullName: true, phone: true, role: true },
    });
  }

  async listAddresses(userId: string) {
    return this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
  }

  async getAddress(userId: string, addressId: string) {
    const address = await this.prisma.address.findFirst({
      where: { id: addressId, userId },
    });

    if (!address) {
      throw new NotFoundException('Address not found');
    }

    return address;
  }

  async addAddress(userId: string, dto: UpsertAddressDto) {
    const normalized = this.normalizeAddressPayload(dto, false);

    return this.prisma.$transaction(async (tx) => {
      const addressCount = await tx.address.count({ where: { userId } });
      if (addressCount >= MAX_ADDRESSES_PER_USER) {
        throw new BadRequestException(
          `Address limit reached. Maximum ${MAX_ADDRESSES_PER_USER} addresses are allowed per user`,
        );
      }

      const existingDefault = await tx.address.findFirst({
        where: { userId, isDefault: true },
        select: { id: true },
      });

      const shouldSetDefault = normalized.isDefault === true || !existingDefault;

      if (shouldSetDefault) {
        await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
      }

      return tx.address.create({
        data: {
          userId,
          label: normalized.label ?? this.getAddressLabel(addressCount),
          phone: normalized.phone!,
          line1: normalized.line1!,
          line2: normalized.line2 ?? null,
          city: normalized.city!,
          state: normalized.state!,
          postalCode: normalized.postalCode!,
          country: normalized.country!,
          isDefault: shouldSetDefault,
        },
      });
    });
  }

  async setDefaultAddress(userId: string, addressId: string) {
    return this.prisma.$transaction(async (tx) => {
      const address = await tx.address.findFirst({ where: { id: addressId, userId } });
      if (!address) {
        throw new NotFoundException('Address not found');
      }

      await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });

      return tx.address.update({
        where: { id: addressId },
        data: { isDefault: true },
      });
    });
  }

  async updateAddress(userId: string, addressId: string, dto: UpdateAddressDto) {
    const normalized = this.normalizeAddressPayload(dto, true);
    if (Object.keys(normalized).length === 0) {
      throw new BadRequestException('No address fields provided for update');
    }

    return this.prisma.$transaction(async (tx) => {
      const address = await tx.address.findFirst({ where: { id: addressId, userId } });
      if (!address) {
        throw new NotFoundException('Address not found');
      }

      if (normalized.isDefault === true) {
        await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
      }

      const updated = await tx.address.update({ where: { id: addressId }, data: normalized });
      await this.ensureDefaultAddress(tx, userId);

      return updated;
    });
  }

  async removeAddress(userId: string, addressId: string) {
    await this.prisma.$transaction(async (tx) => {
      const address = await tx.address.findFirst({ where: { id: addressId, userId } });
      if (!address) {
        throw new NotFoundException('Address not found');
      }

      await tx.address.delete({ where: { id: addressId } });
      await this.ensureDefaultAddress(tx, userId);
    });

    return { message: 'Address removed' };
  }

  private normalizeAddressPayload(
    dto: Partial<UpsertAddressDto>,
    allowPartial: boolean,
  ): NormalizedAddressPayload {
    const payload: NormalizedAddressPayload = {};

    const label = this.normalizeText(dto.label);
    const phone = this.normalizeText(dto.phone);
    const line1 = this.normalizeText(dto.line1);
    const city = this.normalizeText(dto.city);
    const state = this.normalizeText(dto.state);
    const postalCode = this.normalizeText(dto.postalCode);
    const country = this.normalizeText(dto.country);

    if (label !== undefined) payload.label = label;
    if (phone !== undefined) payload.phone = phone;
    if (line1 !== undefined) payload.line1 = line1;
    if (city !== undefined) payload.city = city;
    if (state !== undefined) payload.state = state;
    if (postalCode !== undefined) payload.postalCode = postalCode;
    if (country !== undefined) payload.country = country;
    if (dto.isDefault !== undefined) payload.isDefault = dto.isDefault;

    if (dto.line2 !== undefined) {
      const line2 = this.normalizeText(dto.line2);
      payload.line2 = line2 ?? null;
    }

    if (!allowPartial) {
      if (!payload.phone) throw new BadRequestException('phone is required');
      if (!payload.line1) throw new BadRequestException('line1 is required');
      if (!payload.city) throw new BadRequestException('city is required');
      if (!payload.state) throw new BadRequestException('state is required');
      if (!payload.postalCode) throw new BadRequestException('postalCode is required');
      if (!payload.country) throw new BadRequestException('country is required');
    }

    return payload;
  }

  private normalizeText(value: unknown): string | undefined {
    if (typeof value !== 'string') {
      return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }

  private getAddressLabel(addressCount: number): string {
    if (addressCount === 0) {
      return DEFAULT_ADDRESS_LABEL;
    }

    return `Address ${addressCount + 1}`;
  }

  private async ensureDefaultAddress(tx: Prisma.TransactionClient, userId: string) {
    const existingDefault = await tx.address.findFirst({
      where: { userId, isDefault: true },
      select: { id: true },
    });

    if (existingDefault) {
      return;
    }

    const fallback = await tx.address.findFirst({
      where: { userId },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true },
    });

    if (fallback) {
      await tx.address.update({
        where: { id: fallback.id },
        data: { isDefault: true },
      });
    }
  }
}
