import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { CONTENT_SECURITY_PROVIDER, ContentSecurityProvider } from '../integrations/content-security/content-security.port';
import { PrismaService } from '../prisma/prisma.service';

const BACKOFF_MINUTES = [1, 5, 15, 60, 240, 360];
const PROVIDER_TIMEOUT_MS = 10_000;

@Injectable()
export class GovernanceScanService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTENT_SECURITY_PROVIDER) private readonly contentSecurity: ContentSecurityProvider,
  ) {}

  async processDueTasks(
    now = new Date(),
    maxTasks = 20,
  ): Promise<{ processed: number; passed: number; flagged: number; failed: number }> {
    let processed = 0;
    let passed = 0;
    let flagged = 0;
    let failed = 0;
    for (let index = 0; index < maxTasks; index += 1) {
      const outcome = await this.prisma.$transaction(async (tx) => {
        const due = await tx.$queryRaw<Array<{ id: bigint }>>`
          SELECT id FROM content_scan_tasks
          WHERE status = 'PENDING' AND next_attempt_at <= ${now}
          ORDER BY next_attempt_at ASC, id ASC
          LIMIT 1 FOR UPDATE SKIP LOCKED
        `;
        if (!due[0]) return null;
        const task = await tx.contentScanTask.findUniqueOrThrow({ where: { id: due[0].id } });
        let text: string | null = null;
        let openid = '';
        let scene: 'report_detail' | 'appeal_statement' | null = null;
        if (task.targetType === 'REPORT') {
          const report = await tx.report.findUnique({
            where: { id: task.targetId },
            include: { reporter: { select: { openid: true } } },
          });
          if (report) {
            text = report.detail;
            openid = report.reporter.openid;
            scene = 'report_detail';
          }
        } else if (task.targetType === 'APPEAL') {
          const appeal = await tx.appeal.findUnique({
            where: { id: task.targetId },
            include: { appellant: { select: { openid: true } } },
          });
          if (appeal) {
            text = appeal.statement;
            openid = appeal.appellant.openid;
            scene = 'appeal_statement';
          }
        }
        if (text === null || scene === null) {
          await tx.contentScanTask.update({
            where: { id: task.id },
            data: { status: 'DONE', lastError: 'TARGET_NOT_FOUND' },
          });
          return 'missing' as const;
        }
        try {
          let timer: NodeJS.Timeout | undefined;
          let result: void | { flagged?: boolean };
          try {
            result = await Promise.race([
              this.contentSecurity.checkText({ scene, openid, text }),
              new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error('CONTENT_PROVIDER_TIMEOUT')), PROVIDER_TIMEOUT_MS);
              }),
            ]);
          } finally {
            if (timer) clearTimeout(timer);
          }
          const isFlagged = Boolean(result && typeof result === 'object' && result.flagged);
          const scanStatus = isFlagged ? 'FLAGGED' : 'PASSED';
          if (task.targetType === 'REPORT') {
            await tx.report.update({ where: { id: task.targetId }, data: { scanStatus } });
          } else {
            await tx.appeal.update({ where: { id: task.targetId }, data: { scanStatus } });
          }
          await tx.contentScanTask.update({
            where: { id: task.id },
            data: { status: 'DONE', lastError: null },
          });
          return scanStatus === 'FLAGGED' ? ('flagged' as const) : ('passed' as const);
        } catch {
          const attempts = task.attempts + 1;
          const delayMinutes = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)];
          await tx.contentScanTask.update({
            where: { id: task.id },
            data: {
              attempts,
              nextAttemptAt: new Date(now.getTime() + delayMinutes * 60_000),
              lastError: 'CONTENT_SCAN_FAILED',
            },
          });
          return 'failed' as const;
        }
      }, { timeout: 15_000, maxWait: 10_000 });
      if (!outcome) break;
      processed += 1;
      if (outcome === 'passed') passed += 1;
      else if (outcome === 'flagged') flagged += 1;
      else if (outcome === 'failed') failed += 1;
    }
    return { processed, passed, flagged, failed };
  }
}

@Injectable()
export class GovernanceSchedulerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(GovernanceSchedulerService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly scan: GovernanceScanService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.scan.processDueTasks().catch((error: unknown) => {
        this.logger.error(`Governance scan worker failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }, 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
