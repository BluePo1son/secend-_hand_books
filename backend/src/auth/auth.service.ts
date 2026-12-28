import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, User } from '@prisma/client';
import { hash, verify } from '@node-rs/argon2';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  WECHAT_LOGIN_PROVIDER,
  WechatLoginProvider,
} from '../integrations/wechat/wechat-login.port';
import { PrismaService } from '../prisma/prisma.service';
import { AvatarImagesService } from './avatar-images.service';
import { type UploadedImageFile } from '../common/image-upload.util';
import { PublicUser, toPublicUser } from './public-user';
import { StudentRosterService } from './student-roster.service';
import {
  defaultNickname,
  hashStudentId,
  isValidAvatarKey,
  isValidNickname,
  isValidStudentId,
  maskStudentId,
  normalizeNickname,
  normalizeStudentId,
  validatePassword,
} from './student-id.util';
import { TokenService } from './token.service';

export interface LoginResult {
  token: string;
  user: PublicUser;
  nextStep: 'verification' | 'home';
}

export interface StudentVerifyResult {
  verified: true;
  ticket: string;
  expiresAt: string;
  message: string;
}

export interface AuthenticatedRequestUser {
  user: User;
  sessionToken: string;
}

export const ACCOUNT_LOCK_THRESHOLD = 5;
export const ACCOUNT_LOCK_MINUTES = 15;
const TICKET_TTL_MS = 10 * 60 * 1000;
const INVALID_CREDENTIALS_MESSAGE = '学号或密码不正确';

interface TicketPayload {
  sid: string;
  sub: string;
  exp: number;
}

function formatLockTime(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(WECHAT_LOGIN_PROVIDER) private readonly wechat: WechatLoginProvider,
    private readonly tokens: TokenService,
    private readonly config: ConfigService,
    private readonly roster: StudentRosterService,
    private readonly avatars: AvatarImagesService,
  ) {}

  private get rosterSecret(): string {
    return this.config.get<string>('ROSTER_HASH_SECRET') ?? '';
  }

  private get timeZone(): string {
    return this.config.get<string>('APP_TIMEZONE') ?? 'Asia/Shanghai';
  }

  private signTicket(payload: TicketPayload): string {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = createHmac('sha256', this.rosterSecret).update(body).digest('base64url');
    return `${body}.${signature}`;
  }

  private verifyTicket(ticket: string): TicketPayload {
    const [body, signature] = ticket.split('.');
    if (!body || !signature) {
      throw new BadRequestException({
        code: 'VERIFY_TICKET_INVALID',
        message: '学号核验结果已失效，请重新核验',
      });
    }
    const expected = createHmac('sha256', this.rosterSecret).update(body).digest('base64url');
    const actualBuffer = Buffer.from(signature, 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    if (
      actualBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(actualBuffer, expectedBuffer)
    ) {
      throw new BadRequestException({
        code: 'VERIFY_TICKET_INVALID',
        message: '学号核验结果已失效，请重新核验',
      });
    }
    let payload: TicketPayload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TicketPayload;
    } catch {
      throw new BadRequestException({
        code: 'VERIFY_TICKET_INVALID',
        message: '学号核验结果已失效，请重新核验',
      });
    }
    if (!payload.sid || !payload.sub || typeof payload.exp !== 'number') {
      throw new BadRequestException({
        code: 'VERIFY_TICKET_INVALID',
        message: '学号核验结果已失效，请重新核验',
      });
    }
    if (payload.exp <= Date.now()) {
      throw new BadRequestException({
        code: 'VERIFY_TICKET_EXPIRED',
        message: '学号核验已超过有效期，请重新核验',
      });
    }
    return payload;
  }

  private async issueSession(user: User, tx?: Prisma.TransactionClient): Promise<LoginResult> {
    const token = this.tokens.issue();
    const ttlHours = this.config.get<number>('SESSION_TTL_HOURS') ?? 168;
    const data = {
      userId: user.id,
      tokenHash: this.tokens.hash(token),
      expiresAt: new Date(Date.now() + ttlHours * 60 * 60 * 1000),
    };
    if (tx) {
      await tx.userSession.create({ data });
    } else {
      await this.prisma.userSession.create({ data });
    }
    return {
      token,
      user: toPublicUser(user),
      nextStep: this.nextStepFor(user),
    };
  }

  private nextStepFor(user: User): 'verification' | 'home' {
    return user.campusVerificationStatus === 'VERIFIED' ? 'home' : 'verification';
  }

  async verifyStudent(rawStudentId: string): Promise<StudentVerifyResult> {
    const normalized = normalizeStudentId(rawStudentId);
    if (!isValidStudentId(normalized)) {
      throw new BadRequestException({
        code: 'STUDENT_ID_INVALID',
        message: '请输入正确的学号',
      });
    }
    await this.roster.assertRosterReady();
    const studentIdHash = hashStudentId(normalized, this.rosterSecret);
    const entry = await this.roster.lookup(studentIdHash);
    if (!entry || !entry.eligible) {
      throw new UnprocessableEntityException({
        code: 'STUDENT_ID_NOT_MATCHED',
        message: '该学号暂未匹配到本校在册学生，请核对后重试',
      });
    }
    const existing = await this.prisma.user.findUnique({ where: { studentIdHash } });
    if (existing) {
      throw new ConflictException({
        code: 'STUDENT_ID_REGISTERED',
        message: '该学号已注册，可直接登录或找回密码',
      });
    }
    const expiresAt = new Date(Date.now() + TICKET_TTL_MS);
    return {
      verified: true,
      ticket: this.signTicket({ sid: normalized, sub: studentIdHash, exp: expiresAt.getTime() }),
      expiresAt: expiresAt.toISOString(),
      message: '已通过本校学号核验',
    };
  }

  async register(dto: {
    verificationTicket: string;
    password: string;
    confirmPassword: string;
    nickname?: string;
    avatarKey?: string;
    agreeTerms?: boolean;
  }): Promise<LoginResult> {
    const ticket = this.verifyTicket(dto.verificationTicket);
    if (dto.agreeTerms !== true) {
      throw new UnprocessableEntityException({
        code: 'TERMS_NOT_AGREED',
        message: '请先阅读并同意《用户协议》与《隐私政策》',
      });
    }
    if (dto.password !== dto.confirmPassword) {
      throw new UnprocessableEntityException({
        code: 'PASSWORD_MISMATCH',
        message: '两次输入的密码不一致',
      });
    }
    const passwordError = validatePassword(dto.password, ticket.sid);
    if (passwordError) {
      throw new UnprocessableEntityException({
        code: 'PASSWORD_INVALID',
        message: passwordError,
      });
    }
    const nicknameInput = normalizeNickname(dto.nickname);
    if (nicknameInput && !isValidNickname(nicknameInput)) {
      throw new UnprocessableEntityException({
        code: 'NICKNAME_INVALID',
        message: '昵称需为 2–12 个字',
      });
    }
    const avatarKey = dto.avatarKey ?? 'avatar_default';
    if (!isValidAvatarKey(avatarKey)) {
      throw new UnprocessableEntityException({
        code: 'AVATAR_INVALID',
        message: '请选择预设头像',
      });
    }
    if (ticket.sub !== hashStudentId(ticket.sid, this.rosterSecret)) {
      throw new BadRequestException({
        code: 'VERIFY_TICKET_INVALID',
        message: '学号核验结果已失效，请重新核验',
      });
    }
    const entry = await this.roster.lookup(ticket.sub);
    if (!entry || !entry.eligible) {
      throw new UnprocessableEntityException({
        code: 'STUDENT_ID_NOT_MATCHED',
        message: '该学号暂未匹配到本校在册学生，请核对后重试',
      });
    }
    const passwordHash = await hash(dto.password);
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { studentIdHash: ticket.sub } });
        if (existing) {
          throw new ConflictException({
            code: 'STUDENT_ID_REGISTERED',
            message: '该学号已注册，可直接登录或找回密码',
          });
        }
        const now = new Date();
        const created = await tx.user.create({
          data: {
            openid: `unbound:${randomUUID()}`,
            studentIdHash: ticket.sub,
            studentIdMasked: maskStudentId(ticket.sid),
            passwordHash,
            passwordChangedAt: now,
            nickname: nicknameInput || defaultNickname(),
            avatarKey,
            campusVerificationStatus: 'VERIFIED',
            verifiedAt: now,
          },
        });
        await tx.campusVerification.create({
          data: {
            userId: created.id,
            method: 'ROSTER',
            status: 'VERIFIED',
            providerRefHash: ticket.sub,
            reviewedAt: now,
          },
        });
        return created;
      });
      return this.issueSession(user);
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: 'STUDENT_ID_REGISTERED',
          message: '该学号已注册，可直接登录或找回密码',
        });
      }
      throw error;
    }
  }

  async loginWithPassword(rawStudentId: string, password: string): Promise<LoginResult> {
    const normalized = normalizeStudentId(rawStudentId);
    if (!isValidStudentId(normalized)) {
      throw new BadRequestException({
        code: 'STUDENT_ID_INVALID',
        message: '请输入正确的学号',
      });
    }
    const studentIdHash = hashStudentId(normalized, this.rosterSecret);
    const user = await this.prisma.user.findUnique({ where: { studentIdHash } });
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_CREDENTIALS',
        message: INVALID_CREDENTIALS_MESSAGE,
      });
    }
    const outcome = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      const now = new Date();
      if (current.lockedUntil && current.lockedUntil.getTime() > now.getTime()) {
        return { kind: 'locked' as const, lockedUntil: current.lockedUntil };
      }
      const valid = current.passwordHash
        ? await verify(current.passwordHash, password).catch(() => false)
        : false;
      if (!valid) {
        const attempts = current.failedLoginAttempts + 1;
        if (attempts >= ACCOUNT_LOCK_THRESHOLD) {
          await tx.user.update({
            where: { id: current.id },
            data: {
              failedLoginAttempts: 0,
              lockedUntil: new Date(now.getTime() + ACCOUNT_LOCK_MINUTES * 60 * 1000),
            },
          });
        } else {
          await tx.user.update({
            where: { id: current.id },
            data: { failedLoginAttempts: attempts, lockedUntil: null },
          });
        }
        return { kind: 'invalid' as const };
      }
      const updated = await tx.user.update({
        where: { id: current.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
      return { kind: 'ok' as const, result: await this.issueSession(updated, tx) };
    });
    if (outcome.kind === 'locked') {
      throw this.lockedException(outcome.lockedUntil);
    }
    if (outcome.kind === 'invalid') {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_CREDENTIALS',
        message: INVALID_CREDENTIALS_MESSAGE,
      });
    }
    return outcome.result;
  }

  private lockedException(lockedUntil: Date): HttpException {
    const time = formatLockTime(lockedUntil, this.timeZone);
    return new HttpException(
      {
        code: 'AUTH_ACCOUNT_LOCKED',
        message: `尝试次数过多，请 ${time} 后再试`,
        details: { lockedUntil: lockedUntil.toISOString(), retryAt: time },
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async changePassword(
    userId: string,
    currentToken: string,
    dto: { currentPassword: string; newPassword: string; confirmPassword: string },
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (!user.passwordHash) {
        throw new BadRequestException({
          code: 'PASSWORD_NOT_SET',
          message: '当前账号尚未设置密码，请联系运营处理',
        });
      }
      const valid = await verify(user.passwordHash, dto.currentPassword).catch(() => false);
      if (!valid) {
        throw new UnprocessableEntityException({
          code: 'CURRENT_PASSWORD_INCORRECT',
          message: '当前密码不正确',
        });
      }
      if (dto.newPassword !== dto.confirmPassword) {
        throw new UnprocessableEntityException({
          code: 'PASSWORD_MISMATCH',
          message: '两次输入的密码不一致',
        });
      }
      const passwordError = this.passwordRuleError(dto.newPassword, user);
      if (passwordError) {
        throw new UnprocessableEntityException({
          code: 'PASSWORD_INVALID',
          message: passwordError,
        });
      }
      if (await verify(user.passwordHash, dto.newPassword).catch(() => false)) {
        throw new UnprocessableEntityException({
          code: 'PASSWORD_UNCHANGED',
          message: '新密码不能与当前密码相同',
        });
      }
      const passwordHash = await hash(dto.newPassword);
      const now = new Date();
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, passwordChangedAt: now, failedLoginAttempts: 0, lockedUntil: null },
      });
      await tx.userSession.updateMany({
        where: { userId, revokedAt: null, tokenHash: { not: this.tokens.hash(currentToken) } },
        data: { revokedAt: now },
      });
    });
  }

  private passwordRuleError(password: string, user: User): string | null {
    const basicError = validatePassword(password, user.studentIdMasked ?? '');
    if (basicError) {
      return basicError;
    }
    if (!user.studentIdHash) {
      return null;
    }
    const candidate = normalizeStudentId(password);
    if (
      isValidStudentId(candidate) &&
      hashStudentId(candidate, this.rosterSecret) === user.studentIdHash
    ) {
      return '密码不能与学号相同';
    }
    return null;
  }

  async updateMe(
    userId: string,
    input: { nickname?: string; avatarKey?: string },
  ): Promise<PublicUser> {
    const data: Prisma.UserUpdateInput = {};
    if (input.nickname !== undefined) {
      const nickname = input.nickname.trim();
      if (!isValidNickname(nickname)) {
        throw new UnprocessableEntityException({
          code: 'NICKNAME_INVALID',
          message: '昵称需为 2–12 个字',
        });
      }
      data.nickname = nickname;
    }
    if (input.avatarKey !== undefined) {
      if (!isValidAvatarKey(input.avatarKey)) {
        throw new UnprocessableEntityException({
          code: 'AVATAR_INVALID',
          message: '请选择预设头像',
        });
      }
      data.avatarKey = input.avatarKey;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException({
        code: 'NO_PROFILE_CHANGES',
        message: '请填写要修改的个人资料',
      });
    }
    const previous =
      input.avatarKey !== undefined
        ? await this.prisma.user.findUnique({ where: { id: userId }, select: { avatarKey: true } })
        : null;
    const updated = await this.prisma.user.update({ where: { id: userId }, data });
    if (previous?.avatarKey && previous.avatarKey !== updated.avatarKey) {
      this.avatars.removeUploadedAvatar(previous.avatarKey);
    }
    return this.profileView(updated);
  }

  /** Uploads a custom avatar image, stores it under uploads/avatars/<userId>/ and updates avatarKey. */
  async updateAvatar(user: User, file?: UploadedImageFile): Promise<PublicUser> {
    const { avatarKey } = this.avatars.saveAvatar(user.id, file);
    const previousAvatarKey = user.avatarKey;
    let updated: User;
    try {
      updated = await this.prisma.user.update({ where: { id: user.id }, data: { avatarKey } });
    } catch (error) {
      this.avatars.removeUploadedAvatar(avatarKey);
      throw error;
    }
    if (previousAvatarKey && previousAvatarKey !== avatarKey) {
      this.avatars.removeUploadedAvatar(previousAvatarKey);
    }
    return this.profileView(updated);
  }

  async profileView(user: User): Promise<PublicUser> {
    const [completedDeals, onSaleCount] = await Promise.all([
      this.prisma.reservation.count({
        where: { sellerId: user.id, status: 'COMPLETED' },
      }),
      this.prisma.listing.count({
        where: { sellerId: user.id, status: 'ON_SALE' },
      }),
    ]);
    return toPublicUser(user, { completedDeals, onSaleCount });
  }

  /**
   * Legacy development adapter retained only for existing automated fixtures.
   * Student registration/login no longer calls this route; real WeChat binding is an M5 task.
   */
  async loginWithWechat(code: string): Promise<LoginResult> {
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new NotFoundException({ code: 'NOT_FOUND', message: '接口不存在' });
    }
    const identity = await this.wechat.exchangeCode(code);
    const user = await this.prisma.user.upsert({
      where: { openid: identity.openid },
      update: {},
      create: { openid: identity.openid, nickname: '书巷同学' },
    });
    return this.issueSession(user);
  }

  async authenticate(token: string): Promise<AuthenticatedRequestUser> {
    const session = await this.prisma.userSession.findUnique({
      where: { tokenHash: this.tokens.hash(token) },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_SESSION',
        message: '登录状态已失效，请重新登录',
      });
    }
    return { user: session.user, sessionToken: token };
  }

  async logout(token: string): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: { tokenHash: this.tokens.hash(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
