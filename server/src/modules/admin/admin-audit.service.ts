import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AdminAuditLogQueryDto } from './dto/admin.dto';

export interface RecordAuditParams {
  adminUserId?: string | null;
  adminIdentifier: string;
  actionType: string;
  targetType: string;
  targetId?: string | null;
  outcome?: 'SUCCESS' | 'FAILURE';
  metadata?: Record<string, unknown>;
}

const REDACTED_KEYS = new Set([
  'password',
  'passwordHash',
  'pin',
  'pinHash',
  'token',
  'accessToken',
  'tokenHash',
  'activationCode',
  'activationCodeHash',
  'secret',
]);

function sanitizeMetadata(
  raw?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!raw) {
    return undefined;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!REDACTED_KEYS.has(key)) {
      clean[key] = value;
    }
  }
  return clean;
}

@Injectable()
export class AdminAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    params: RecordAuditParams,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    const sanitized = sanitizeMetadata(params.metadata);

    await client.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId ?? null,
        adminIdentifier: params.adminIdentifier,
        actionType: params.actionType,
        targetType: params.targetType,
        targetId: params.targetId ?? null,
        outcome: params.outcome ?? 'SUCCESS',
        metadata: sanitized ? (sanitized as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
    });
  }

  async listLogs(query: AdminAuditLogQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.AdminAuditLogWhereInput = {
      ...(query.actionType ? { actionType: query.actionType } : {}),
      ...(query.outcome ? { outcome: query.outcome } : {}),
      ...(query.search
        ? {
            OR: [
              {
                adminIdentifier: {
                  contains: query.search.trim(),
                  mode: 'insensitive',
                },
              },
              {
                actionType: {
                  contains: query.search.trim(),
                  mode: 'insensitive',
                },
              },
              {
                targetType: {
                  contains: query.search.trim(),
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          adminUserId: true,
          adminIdentifier: true,
          actionType: true,
          targetType: true,
          targetId: true,
          outcome: true,
          metadata: true,
          createdAt: true,
        },
      }),
      this.prisma.adminAuditLog.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }
}

