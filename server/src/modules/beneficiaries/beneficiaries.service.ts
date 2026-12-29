import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class BeneficiariesService {
  constructor(private readonly prisma: PrismaService) {}

  async listForUser(userId: string) {
    return this.prisma.beneficiary.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        fullName: true,
        accountNumber: true,
        createdAt: true,
      },
    });
  }

  async getForUser(beneficiaryId: string, userId: string) {
    const beneficiary = await this.prisma.beneficiary.findUnique({
      where: { id: beneficiaryId },
      select: {
        id: true,
        userId: true,
        fullName: true,
        accountNumber: true,
      },
    });

    if (!beneficiary) {
      throw new NotFoundException('Beneficiary not found');
    }

    if (beneficiary.userId !== userId) {
      throw new ForbiddenException(
        'Access denied to beneficiary owned by another user',
      );
    }

    return {
      fullName: beneficiary.fullName,
      accountNumber: beneficiary.accountNumber,
    };
  }
}

