import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivationStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { UpdateProfileDto } from './dto/user.dto';

const SAFE_USER_SELECT = {
  id: true,
  fullName: true,
  phoneNumber: true,
  email: true,
  role: true,
  activationStatus: true,
  createdAt: true,
  updatedAt: true,
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...SAFE_USER_SELECT,
        accounts: {
          select: {
            id: true,
            accountNumber: true,
            accountType: true,
            balance: true,
            currency: true,
            isActive: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async updateMe(userId: string, dto: UpdateProfileDto) {
    let normalizedFullName: string | undefined;
    if (dto.fullName !== undefined) {
      normalizedFullName = dto.fullName.trim().replace(/\s+/g, ' ');
      if (/[\x00-\x1F\x7F]/.test(normalizedFullName)) {
        throw new BadRequestException(
          'Account holder name contains invalid characters',
        );
      }
      if (normalizedFullName.length < 2 || normalizedFullName.length > 80) {
        throw new BadRequestException(
          'Account holder name must be between 2 and 80 characters',
        );
      }
    }

    if (dto.phoneNumber) {
      const existing = await this.prisma.user.findUnique({
        where: { phoneNumber: dto.phoneNumber },
      });
      if (existing && existing.id !== userId) {
        throw new ConflictException('Phone number is already assigned to another user');
      }
    }

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(normalizedFullName !== undefined ? { fullName: normalizedFullName } : {}),
        ...(dto.phoneNumber !== undefined ? { phoneNumber: dto.phoneNumber } : {}),
      },
      select: SAFE_USER_SELECT,
    });
  }

  async listActivatedUsers() {
    return this.prisma.user.findMany({
      where: { activationStatus: ActivationStatus.ACTIVATED },
      orderBy: { createdAt: 'desc' },
      select: SAFE_USER_SELECT,
    });
  }
}

