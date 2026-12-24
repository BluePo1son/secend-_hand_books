import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { StudentRosterEntry } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Authoritative roster lookup used by "学号即核验".
 *
 * The default implementation compares the HMAC of the normalized student ID against the
 * imported roster table. An official school API adapter can replace this provider without
 * changing the auth controller or the registration UX.
 */
@Injectable()
export class StudentRosterService {
  constructor(private readonly prisma: PrismaService) {}

  async lookup(studentIdHash: string): Promise<StudentRosterEntry | null> {
    try {
      return await this.prisma.studentRosterEntry.findUnique({ where: { studentIdHash } });
    } catch {
      throw new ServiceUnavailableException({
        code: 'VERIFY_SERVICE_UNAVAILABLE',
        message: '核验服务暂时不可用，请稍后再试',
      });
    }
  }

  async assertRosterReady(): Promise<void> {
    try {
      const sample = await this.prisma.studentRosterEntry.findFirst({ select: { id: true } });
      if (!sample) {
        throw new Error('ROSTER_EMPTY');
      }
    } catch {
      throw new ServiceUnavailableException({
        code: 'VERIFY_SERVICE_UNAVAILABLE',
        message: '核验服务暂时不可用，请稍后再试',
      });
    }
  }
}
