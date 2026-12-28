import { existsSync } from 'node:fs';
import { hash } from '@node-rs/argon2';
import { BookCondition, ListingCategory, ListingStatus, PrismaClient } from '@prisma/client';
import { normalizeTitleForSearch } from '../src/listings/title-search';
import { hashInviteCode } from '../src/verification/invite-code.util';
import { hashStudentId, maskStudentId } from '../src/auth/student-id.util';
import {
  backfillMissingListingImages,
  placePlaceholderListingImage,
  resolvePlaceholderListingAsset,
} from './seed-listing-images';

for (const envFile of ['.env.local', '.env']) {
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}
if (process.env.NODE_ENV === 'production') {
  throw new Error('Refusing to seed demo data in production');
}

const prisma = new PrismaClient();
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Shuxiang-Admin-2026!';
const operatorPassword = process.env.SEED_OPERATOR_PASSWORD ?? 'Shuxiang-Admin-2026!';
const demoInviteCode = process.env.SEED_INVITE_CODE ?? 'SHUXIANG-DEMO-2026';
const demoTimestampBase = Date.parse('2026-12-22T00:00:00.000Z');
const rosterSecret = process.env.ROSTER_HASH_SECRET ?? 'shuxiang-dev-roster-secret-change-me';
const demoStudentPassword = process.env.SEED_STUDENT_PASSWORD ?? 'Shuxiang2026';
const rosterSampleIds = ['20230001', '20230002', '20230003', '20230004', '20230005', '20240001'] as const;

async function main(): Promise<void> {
  const adminHash = await hash(adminPassword);
  const studentPasswordHash = await hash(demoStudentPassword);
  for (const studentId of rosterSampleIds) {
    const studentIdHash = hashStudentId(studentId, rosterSecret);
    await prisma.studentRosterEntry.upsert({
      where: { studentIdHash },
      update: { eligible: true, source: 'seed', rosterVersion: '2026-fall-demo' },
      create: { studentIdHash, eligible: true, source: 'seed', rosterVersion: '2026-fall-demo' },
    });
  }
  const admin = await prisma.adminUser.upsert({
    where: { username: 'admin' },
    update: { passwordHash: adminHash, role: 'SUPER_ADMIN', disabledAt: null },
    create: { username: 'admin', passwordHash: adminHash, role: 'SUPER_ADMIN' },
  });
  await prisma.adminUser.upsert({
    where: { username: 'operator' },
    update: { passwordHash: await hash(operatorPassword), role: 'OPERATOR', disabledAt: null },
    create: { username: 'operator', passwordHash: await hash(operatorPassword), role: 'OPERATOR' },
  });

  const verifiedAt = new Date();
  const sellerStudentHash = hashStudentId('20230001', rosterSecret);
  const buyerStudentHash = hashStudentId('20230002', rosterSecret);
  const seller = await prisma.user.upsert({
    where: { openid: 'fake:demo-seller' },
    update: {
      studentIdHash: sellerStudentHash,
      studentIdMasked: maskStudentId('20230001'),
      passwordHash: studentPasswordHash,
      passwordChangedAt: verifiedAt,
      failedLoginAttempts: 0,
      lockedUntil: null,
      nickname: '林同学',
      campusVerificationStatus: 'VERIFIED',
      status: 'ACTIVE',
      verifiedAt,
      bannedAt: null,
      bannedReason: null,
    },
    create: {
      openid: 'fake:demo-seller',
      studentIdHash: sellerStudentHash,
      studentIdMasked: maskStudentId('20230001'),
      passwordHash: studentPasswordHash,
      passwordChangedAt: verifiedAt,
      nickname: '林同学',
      avatarKey: 'avatar_leaf',
      campusVerificationStatus: 'VERIFIED',
      verifiedAt,
    },
  });
  const buyer = await prisma.user.upsert({
    where: { openid: 'fake:demo-buyer' },
    update: {
      studentIdHash: buyerStudentHash,
      studentIdMasked: maskStudentId('20230002'),
      passwordHash: studentPasswordHash,
      passwordChangedAt: verifiedAt,
      failedLoginAttempts: 0,
      lockedUntil: null,
      nickname: '陈同学',
      campusVerificationStatus: 'VERIFIED',
      status: 'ACTIVE',
      verifiedAt,
    },
    create: {
      openid: 'fake:demo-buyer',
      studentIdHash: buyerStudentHash,
      studentIdMasked: maskStudentId('20230002'),
      passwordHash: studentPasswordHash,
      passwordChangedAt: verifiedAt,
      nickname: '陈同学',
      avatarKey: 'avatar_sun',
      campusVerificationStatus: 'VERIFIED',
      verifiedAt,
    },
  });
  // Reset only the demo-new account's verification artifacts so seed → smoke → seed stays repeatable.
  const previousDemoNew = await prisma.user.findUnique({ where: { openid: 'fake:demo-new' } });
  if (previousDemoNew) {
    const redemptions = await prisma.inviteRedemption.findMany({
      where: { userId: previousDemoNew.id },
    });
    const affectedCodeIds = [...new Set(redemptions.map((item) => item.inviteCodeId))];
    await prisma.$transaction(async (tx) => {
      await tx.inviteRedemption.deleteMany({ where: { userId: previousDemoNew.id } });
      await tx.campusVerification.deleteMany({ where: { userId: previousDemoNew.id } });
      await tx.userSession.deleteMany({ where: { userId: previousDemoNew.id } });
      for (const inviteCodeId of affectedCodeIds) {
        const usedCount = await tx.inviteRedemption.count({ where: { inviteCodeId } });
        await tx.inviteCode.update({ where: { id: inviteCodeId }, data: { usedCount } });
      }
    });
  }
  await prisma.user.upsert({
    where: { openid: 'fake:demo-new' },
    update: { nickname: '新同学', campusVerificationStatus: 'UNVERIFIED', status: 'ACTIVE', verifiedAt: null },
    create: { openid: 'fake:demo-new', nickname: '新同学', avatarKey: 'avatar_default' },
  });

  const demoInvite = await prisma.inviteCode.upsert({
    where: { codeHash: hashInviteCode(demoInviteCode) },
    update: {
      batchLabel: '本地演示邀请码',
      enabled: true,
      maxUses: 1000,
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      createdByAdminId: admin.id,
    },
    create: {
      codeHash: hashInviteCode(demoInviteCode),
      batchLabel: '本地演示邀请码',
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      maxUses: 1000,
      createdByAdminId: admin.id,
    },
  });
  const demoInviteUsedCount = await prisma.inviteRedemption.count({
    where: { inviteCodeId: demoInvite.id },
  });
  if (demoInviteUsedCount !== demoInvite.usedCount) {
    await prisma.inviteCode.update({
      where: { id: demoInvite.id },
      data: { usedCount: demoInviteUsedCount },
    });
  }

  for (const [name, sortOrder] of [
    ['图书馆门口', 1],
    ['教学楼大厅', 2],
    ['第一食堂门口', 3],
  ] as const) {
    await prisma.location.upsert({
      where: { name },
      update: { enabled: true, sortOrder },
      create: { name, sortOrder },
    });
  }
  await prisma.systemSetting.upsert({
    where: { key: 'booking' },
    create: {
      key: 'booking',
      value: { bookingDays: 7, slotMinutes: 30, dayStart: '08:00', dayEnd: '22:00', pendingTtlHours: 24 },
      updatedByAdminId: admin.id,
    },
    update: {
      value: { bookingDays: 7, slotMinutes: 30, dayStart: '08:00', dayEnd: '22:00', pendingTtlHours: 24 },
      updatedByAdminId: admin.id,
    },
  });

  const listings: Array<{
    id: string;
    category: ListingCategory;
    title: string;
    originalPriceCents: number;
    priceCents: number;
    conditionLevel: BookCondition;
    conditionNote: string;
    status?: ListingStatus;
  }> = [
    {
      id: 'a0000001-0000-4000-8000-000000000001',
      category: 'TEXTBOOK',
      title: '高等数学（第七版）上册',
      originalPriceCents: 6800,
      priceCents: 2800,
      conditionLevel: 'LIKE_NEW_90',
      conditionNote: '仅前两章有少量铅笔标注，无缺页，封面九成新。',
    },
    {
      id: 'a0000002-0000-4000-8000-000000000002',
      category: 'TEXTBOOK',
      title: '概率论与数理统计（第五版）',
      originalPriceCents: 4900,
      priceCents: 2100,
      conditionLevel: 'GOOD_70',
      conditionNote: '部分章节有公式推导笔记，书角略磨损，无缺页无水渍。',
    },
    {
      id: 'a0000003-0000-4000-8000-000000000003',
      category: 'TEXTBOOK',
      title: '线性代数（第六版）',
      originalPriceCents: 4200,
      priceCents: 1800,
      conditionLevel: 'GOOD_70',
      conditionNote: '有课堂笔记和少量划线，封面边角轻微磨损，正文完整。',
    },
    {
      id: 'a0000004-0000-4000-8000-000000000004',
      category: 'EXAM_PREP',
      title: '考研英语一历年真题解析（2026版）',
      originalPriceCents: 8900,
      priceCents: 4200,
      conditionLevel: 'LIKE_NEW_80',
      conditionNote: '前三套有答题痕迹，其余页面干净整洁，无缺页无破损。',
    },
    {
      id: 'a0000005-0000-4000-8000-000000000005',
      category: 'EXAM_PREP',
      title: '大学英语四级真题与高频词汇',
      originalPriceCents: 5600,
      priceCents: 2200,
      conditionLevel: 'GOOD_70',
      conditionNote: '真题册有少量做题笔记，词汇册基本全新，两册一起出。',
    },
    {
      id: 'a0000006-0000-4000-8000-000000000006',
      category: 'LITERATURE',
      title: '活着',
      originalPriceCents: 4500,
      priceCents: 1800,
      conditionLevel: 'LIKE_NEW_90',
      conditionNote: '读完一遍，内页干净无笔记，书脊和封面保存完好。',
    },
    {
      id: 'a0000007-0000-4000-8000-000000000007',
      category: 'LITERATURE',
      title: '百年孤独',
      originalPriceCents: 5500,
      priceCents: 2600,
      conditionLevel: 'GOOD_70',
      conditionNote: '封面有轻微折痕，前几十页有铅笔划线，其余内页干净。',
    },
    {
      id: 'a0000008-0000-4000-8000-000000000008',
      category: 'REFERENCE',
      title: '现代汉语词典（第7版）',
      originalPriceCents: 12800,
      priceCents: 7600,
      conditionLevel: 'LIKE_NEW_80',
      conditionNote: '书脊完好，内页无书写，书口有轻微翻阅痕迹，无缺页。',
    },
    {
      id: 'a0000009-0000-4000-8000-000000000009',
      category: 'REFERENCE',
      title: '牛津高阶英汉双解词典（第10版）',
      originalPriceCents: 16900,
      priceCents: 8800,
      conditionLevel: 'GOOD_70',
      conditionNote: '内页干净，封面边角有轻微磨损，书口有少量使用痕迹。',
    },
    {
      id: 'a0000010-0000-4000-8000-000000000010',
      category: 'TEXTBOOK',
      title: '大学物理实验教程',
      originalPriceCents: 3600,
      priceCents: 1200,
      conditionLevel: 'GOOD_70',
      conditionNote: '实验报告部分有书写痕迹，其余页面完整，封面有使用磨损。',
      status: 'DELISTED',
    },
  ];

  for (const [index, item] of listings.entries()) {
    const firstPublishedAt = new Date(demoTimestampBase - (index + 1) * 60 * 60 * 1000);
    const imageKey = placePlaceholderListingImage(
      seller.id,
      resolvePlaceholderListingAsset(item.title, item.category),
      `seed-${item.id}.jpg`,
    );
    const data = {
      sellerId: seller.id,
      category: item.category,
      title: item.title,
      titleSearch: normalizeTitleForSearch(item.title),
      originalPriceCents: item.originalPriceCents,
      priceCents: item.priceCents,
      conditionLevel: item.conditionLevel,
      conditionNote: item.conditionNote,
      status: item.status ?? ('ON_SALE' as ListingStatus),
      firstPublishedAt,
      coverSource: 'SELLER' as const,
      coverImageKey: imageKey,
      imageKeys: [imageKey],
    };
    await prisma.listing.upsert({
      where: { id: item.id },
      update: data,
      create: { id: item.id, ...data },
    });
  }

  // 演示/历史书目（如联调数据）没有卖家实拍图时补一张占位实拍图，保证前后端展示一致。
  const backfilledListings = await backfillMissingListingImages(prisma);

  const demoListingId = 'a0000001-0000-4000-8000-000000000001';
  const demoConversation = await prisma.conversation.upsert({
    where: { listingId_buyerId: { listingId: demoListingId, buyerId: buyer.id } },
    update: { sellerId: seller.id },
    create: { listingId: demoListingId, buyerId: buyer.id, sellerId: seller.id },
  });
  await prisma.conversationParticipant.upsert({
    where: { conversationId_userId: { conversationId: demoConversation.id, userId: buyer.id } },
    update: { role: 'BUYER' },
    create: { conversationId: demoConversation.id, userId: buyer.id, role: 'BUYER' },
  });
  await prisma.conversationParticipant.upsert({
    where: { conversationId_userId: { conversationId: demoConversation.id, userId: seller.id } },
    update: { role: 'SELLER' },
    create: { conversationId: demoConversation.id, userId: seller.id, role: 'SELLER' },
  });
  const seededMessages = [
    { actorUserId: buyer.id, clientMessageId: 'seed-m3-demo-1', body: '同学你好，这本书还在吗？' },
    { actorUserId: seller.id, clientMessageId: 'seed-m3-demo-2', body: '在的，可以约图书馆门口看看。' },
    { actorUserId: buyer.id, clientMessageId: 'seed-m3-demo-3', body: '好的，今晚七点方便吗？' },
  ];
  const seededIds: bigint[] = [];
  for (const message of seededMessages) {
    const entry = await prisma.conversationEntry.upsert({
      where: {
        conversationId_actorUserId_clientMessageId: {
          conversationId: demoConversation.id,
          actorUserId: message.actorUserId,
          clientMessageId: message.clientMessageId,
        },
      },
      update: { body: message.body },
      create: {
        conversationId: demoConversation.id,
        kind: 'TEXT',
        actorUserId: message.actorUserId,
        body: message.body,
        clientMessageId: message.clientMessageId,
      },
    });
    seededIds.push(entry.id);
  }
  const latestEntry = await prisma.conversationEntry.findFirstOrThrow({
    where: { conversationId: demoConversation.id },
    orderBy: { id: 'desc' },
  });
  const latestPreview =
    latestEntry.kind === 'TEXT'
      ? Array.from((latestEntry.body ?? '').replace(/\s+/gu, ' ').trim()).slice(0, 80).join('')
      : '预约卡片';
  await prisma.conversation.update({
    where: { id: demoConversation.id },
    data: {
      lastEntryId: latestEntry.id,
      lastEntryAt: latestEntry.createdAt,
      lastEntryKind: latestEntry.kind,
      lastEntryPreview: latestPreview,
    },
  });
  // Demo starts with one unread buyer message for demo-seller and none for demo-buyer.
  await prisma.conversationParticipant.update({
    where: { conversationId_userId: { conversationId: demoConversation.id, userId: buyer.id } },
    data: { lastReadEntryId: latestEntry.id },
  });
  await prisma.conversationParticipant.update({
    where: { conversationId_userId: { conversationId: demoConversation.id, userId: seller.id } },
    data: { lastReadEntryId: seededIds[1] ?? 0n },
  });

  console.log('M2/M3 development seed complete:');
  console.log('  admins: admin (SUPER_ADMIN), operator (OPERATOR)');
  console.log('  student accounts (学号+密码): 20230001 / 20230002, default password 由 SEED_STUDENT_PASSWORD 控制');
  console.log('  unregistered eligible roster sample: 20230003, 20230004, 20230005, 20240001');
  console.log(`  legacy invite code (admin/manual fixtures only): ${demoInviteCode}`);
  console.log(`  listings: ${listings.length} (${listings.filter((item) => !item.status || item.status === 'ON_SALE').length} ON_SALE), backfilled placeholder images: ${backfilledListings}`);
  console.log(`  demo conversation: ${demoConversation.id} (buyer/seller have 3 seeded text messages; seller has 1 unread)`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
