import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSubInfoActive,
  mergeSubscriptionStatus,
  isUserVipActive,
  shouldTriggerVipCongratsModal,
  markVipCongratsSeenSilently,
  getVipCongratsStorageKey,
  getVipPurchaseTimestampMs,
  sortVipSubscribersNewestFirst,
  sortUsersWithVipNewestFirst,
  buildStackedVipSubscription
} from './vip';

function createMockStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    }
  };
}

test('isSubInfoActive correctly validates active and expired subscriptions', () => {
  const now = new Date('2026-10-27T20:00:00.000Z').getTime();
  const future = '2026-11-26T19:45:47.214Z';
  const past = '2026-10-01T00:00:00.000Z';

  assert.equal(isSubInfoActive({ status: 'active', expiresAt: future, timeLeftSeconds: 2591000 }, now), true);
  assert.equal(isSubInfoActive({ status: 'active', expiresAt: past, timeLeftSeconds: 2591000 }, now), false);
  assert.equal(isSubInfoActive({ status: 'none', expiresAt: '', timeLeftSeconds: 0 }, now), false);
  assert.equal(isSubInfoActive({ status: 'expired', expiresAt: future, timeLeftSeconds: 0 }, now), false);
  // Legacy hardcoded Admin VIP (2099-12-31) must be strictly rejected
  assert.equal(isSubInfoActive({ status: 'active', expiresAt: '2099-12-31T23:59:59.000Z', timeLeftSeconds: 259200000 }, now), false);
});

test('mergeSubscriptionStatus preserves active local VIP when remote /api/series returns status none', () => {
  const now = new Date('2026-10-27T20:00:00.000Z').getTime();
  const activeLocal = {
    status: 'active' as const,
    expiresAt: '2026-11-26T19:45:47.214Z',
    timeLeftSeconds: 2591147
  };
  const remoteNone = {
    status: 'none' as const,
    expiresAt: '',
    timeLeftSeconds: 0
  };

  const merged = mergeSubscriptionStatus(remoteNone, activeLocal, null, now);
  assert.equal(merged.status, 'active');
  assert.equal(merged.expiresAt, '2026-11-26T19:45:47.214Z');
  assert.ok(merged.timeLeftSeconds > 2500000);
});

test('isUserVipActive returns true when subStatus is active even if googleUser has stale expired flag', () => {
  const now = new Date('2026-10-27T20:00:00.000Z').getTime();
  const subStatus = {
    status: 'active' as const,
    expiresAt: '2026-11-26T19:45:47.214Z',
    timeLeftSeconds: 2591147
  };
  const staleGoogleUser = {
    email: '0966989103',
    subscriptionStatus: 'expired',
    subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 }
  };

  assert.equal(isUserVipActive(subStatus, staleGoogleUser, now), true);
});

test('shouldTriggerVipCongratsModal triggers only ONCE per subscription and never repeats', () => {
  const storage = createMockStorage();
  const subInfo = {
    status: 'active',
    expiresAt: '2026-11-26T19:45:47.214Z'
  };

  // First activation triggers the modal once
  assert.equal(shouldTriggerVipCongratsModal('0966989103', subInfo, storage), true);
  assert.equal(storage.getItem(getVipCongratsStorageKey('0966989103')), '2026-11-26T19:45:47.214Z');

  // Subsequent calls for the same subscription NEVER trigger the modal again
  assert.equal(shouldTriggerVipCongratsModal('0966989103', subInfo, storage), false);
  assert.equal(shouldTriggerVipCongratsModal('0966989103', { status: 'active', expiresAt: '' }, storage), false);
});

test('markVipCongratsSeenSilently prevents congrats modal from popping up for already-VIP users', () => {
  const storage = createMockStorage();
  const subInfo = {
    status: 'active',
    expiresAt: new Date(Date.now() + 20 * 24 * 3600 * 1000).toISOString(),
    timeLeftSeconds: 20 * 24 * 3600
  };

  markVipCongratsSeenSilently('0966989103', subInfo, storage);
  assert.equal(shouldTriggerVipCongratsModal('0966989103', subInfo, storage), false);
});

test('sortVipSubscribersNewestFirst orders VIP buyers from most recent purchase to oldest', () => {
  const list = [
    {
      userId: 'buyer1@example.com',
      days: 30,
      subscribedAt: '2026-11-01T10:00:00.000Z',
      expiresAt: '2026-12-01T10:00:00.000Z'
    },
    {
      userId: 'buyer3_newest@example.com',
      days: 30,
      subscribedAt: '2026-11-22T15:30:00.000Z',
      expiresAt: '2026-12-22T15:30:00.000Z'
    },
    {
      userId: 'buyer2_360d@example.com',
      days: 360,
      subscribedAt: '2026-11-15T08:00:00.000Z',
      expiresAt: '2027-11-10T08:00:00.000Z'
    },
    {
      // Legacy record missing subscribedAt: 180-day plan expiring 2027-05-19 => purchased ~2026-11-20
      userId: 'buyer_legacy_180d@example.com',
      days: 180,
      expiresAt: '2027-05-19T12:00:00.000Z'
    }
  ];

  const sorted = sortVipSubscribersNewestFirst(list);
  assert.deepEqual(
    sorted.map((s) => s.userId),
    [
      'buyer3_newest@example.com',
      'buyer_legacy_180d@example.com',
      'buyer2_360d@example.com',
      'buyer1@example.com'
    ]
  );

  // Also ensure original array is not mutated
  assert.equal(list[0].userId, 'buyer1@example.com');
  assert.ok(getVipPurchaseTimestampMs({ _id: '6921c4000000000000000001' }) > 0);
});

test('sortUsersWithVipNewestFirst sorts VIP-filtered user accounts by latest VIP purchase timestamp', () => {
  const subs = [
    { userId: 'old@example.com', subscribedAt: '2026-10-10T09:00:00.000Z', expiresAt: '2026-11-09T09:00:00.000Z' },
    { userId: 'newest@example.com', subscribedAt: '2026-11-22T20:00:00.000Z', expiresAt: '2026-12-22T20:00:00.000Z' },
    { userId: 'mid@example.com', subscribedAt: '2026-11-10T12:00:00.000Z', expiresAt: '2027-05-09T12:00:00.000Z' }
  ];
  const users = [
    { email: 'old@example.com', name: 'Old Buyer', createdAt: '2026-11-20T00:00:00.000Z' },
    { email: 'mid@example.com', name: 'Mid Buyer', createdAt: '2026-01-01T00:00:00.000Z' },
    { email: 'newest@example.com', name: 'Newest Buyer', createdAt: '2025-05-01T00:00:00.000Z' }
  ];

  const sorted = sortUsersWithVipNewestFirst(users, (u) => subs.find((s) => s.userId === u.email));
  assert.deepEqual(
    sorted.map((u) => u.email),
    ['newest@example.com', 'mid@example.com', 'old@example.com']
  );
});

test('buildStackedVipSubscription stacks consecutive payments (30 + 30 = 60 days) and blocks duplicate tx replay', () => {
  const t0 = new Date('2026-11-30T10:00:00.000Z').getTime();

  // Payment #1: 30 days
  const first = buildStackedVipSubscription({
    existingSub: null,
    addedDays: 30,
    transactionCode: 'ABA-TX-001',
    source: 'telegram_bot',
    nowMs: t0
  });
  assert.equal(first.days, 30);
  assert.equal(first.wasStacked, false);
  assert.equal(first.wasDuplicateTransaction, false);
  assert.equal(first.expiresAt, '2026-12-30T10:00:00.000Z');

  // Replay of exact same TX #1 -> must NOT double-add days
  const replay = buildStackedVipSubscription({
    existingSub: { status: 'active', ...first, transactionCode: 'ABA-TX-001' },
    addedDays: 30,
    transactionCode: 'aba-tx-001',
    source: 'telegram_bot',
    nowMs: t0 + 5000
  });
  assert.equal(replay.wasDuplicateTransaction, true);
  assert.equal(replay.addedDays, 0);
  assert.equal(replay.expiresAt, '2026-12-30T10:00:00.000Z');

  // Payment #2 right after (new TX #2) -> MUST stack 30 + 30 = 60 days!
  const second = buildStackedVipSubscription({
    existingSub: { status: 'active', ...first, transactionCode: 'ABA-TX-001' },
    addedDays: 30,
    transactionCode: 'ABA-TX-002',
    source: 'telegram_bot',
    nowMs: t0 + 60_000
  });
  assert.equal(second.wasStacked, true);
  assert.equal(second.wasDuplicateTransaction, false);
  assert.equal(second.addedDays, 30);
  assert.equal(second.days, 60);
  assert.equal(second.expiresAt, '2027-01-29T10:00:00.000Z');
  assert.deepEqual(second.appliedTransactionCodes, ['aba-tx-001', 'aba-tx-002']);

  // Payment #3: PayWay live check -> immediate Telegram echo (2s later) must reconcile without double-granting,
  // then a genuine 2nd Telegram transfer 3s later MUST stack +30 days!
  const paywayGrant = buildStackedVipSubscription({
    existingSub: null,
    addedDays: 30,
    transactionCode: '472540-11111111',
    source: 'payway_live',
    nowMs: t0
  });
  assert.equal(paywayGrant.days, 30);

  const telegramEcho = buildStackedVipSubscription({
    existingSub: { status: 'active', ...paywayGrant, transactionCode: '472540-11111111' },
    addedDays: 30,
    transactionCode: 'ABA-BANK-REF-1',
    source: 'telegram_bot',
    nowMs: t0 + 2000
  });
  assert.equal(telegramEcho.wasDuplicateTransaction, true);
  assert.equal(telegramEcho.expiresAt, paywayGrant.expiresAt);

  const genuineSecondTelegram = buildStackedVipSubscription({
    existingSub: { status: 'active', ...telegramEcho, transactionCode: 'ABA-BANK-REF-1' },
    addedDays: 30,
    transactionCode: 'ABA-BANK-REF-2',
    source: 'telegram_bot',
    nowMs: t0 + 5000
  });
  assert.equal(genuineSecondTelegram.wasStacked, true);
  assert.equal(genuineSecondTelegram.days, 60);
  assert.equal(genuineSecondTelegram.expiresAt, '2027-01-29T10:00:00.000Z');
});

test('buildStackedVipSubscription prevents 30->60 day jump when Telegram arrives BEFORE PayWay live check or on dual-server admin activation', () => {
  const t0 = new Date('2026-12-01T08:00:00.000Z').getTime();

  // Case A: Telegram Bot webhook arrives first while user is still inside ABA Mobile app
  const tgFirst = buildStackedVipSubscription({
    existingSub: null,
    addedDays: 30,
    transactionCode: '179606289542767',
    source: 'telegram_bot',
    nowMs: t0
  });
  assert.equal(tgFirst.days, 30);

  // User returns to browser 25s later; PayWay live reconciler checks QR tran_id -> MUST NOT double-grant 60 days!
  const paywayEchoAfterTg = buildStackedVipSubscription({
    existingSub: { status: 'active', ...tgFirst, transactionCode: '179606289542767' },
    addedDays: 30,
    transactionCode: '042439892',
    source: 'payway_live',
    nowMs: t0 + 25_000
  });
  assert.equal(paywayEchoAfterTg.wasDuplicateTransaction, true);
  assert.equal(paywayEchoAfterTg.addedDays, 0);
  assert.equal(paywayEchoAfterTg.days, 30);

  // Case B: Admin clicks "បើក VIP 30 ថ្ងៃ" once, triggering local + remote forward within 8s -> MUST stay 30 days (not 60!)
  const adminFirst = buildStackedVipSubscription({
    existingSub: null,
    addedDays: 30,
    transactionCode: 'ADMIN-30D-AAA111',
    source: 'admin_manual',
    nowMs: t0
  });
  assert.equal(adminFirst.days, 30);

  const adminDualEcho = buildStackedVipSubscription({
    existingSub: { status: 'active', ...adminFirst, transactionCode: 'ADMIN-30D-AAA111' },
    addedDays: 30,
    transactionCode: 'ADMIN-30D-BBB222',
    source: 'admin_manual',
    nowMs: t0 + 1500
  });
  assert.equal(adminDualEcho.wasDuplicateTransaction, true);
  assert.equal(adminDualEcho.addedDays, 0);
  assert.equal(adminDualEcho.days, 30);

  // Intentional 2nd admin activation 15s later -> MUST stack to 60 days
  const adminSecondIntentional = buildStackedVipSubscription({
    existingSub: { status: 'active', ...adminDualEcho, transactionCode: 'ADMIN-30D-AAA111' },
    addedDays: 30,
    transactionCode: 'ADMIN-30D-CCC333',
    source: 'admin_manual',
    nowMs: t0 + 15_000
  });
  assert.equal(adminSecondIntentional.wasStacked, true);
  assert.equal(adminSecondIntentional.days, 60);
});


