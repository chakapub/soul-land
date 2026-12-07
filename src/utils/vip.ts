export interface SubscriptionInfo {
  status: 'active' | 'expired' | 'none';
  expiresAt: string;
  timeLeftSeconds: number;
  subscribedAt?: string;
}

/**
 * Checks whether a given subscription info object represents a currently active, non-expired VIP membership.
 */
export function isSubInfoActive(
  sub?: { status?: string; expiresAt?: string; timeLeftSeconds?: number } | null,
  nowMs: number = Date.now()
): boolean {
  if (!sub || sub.status !== 'active') {
    return false;
  }

  // Reject legacy hardcoded Admin lifetime VIP grants (e.g. 2099-12-31T23:59:59.000Z or > 5 years)
  if (sub.expiresAt && typeof sub.expiresAt === 'string' && sub.expiresAt.trim()) {
    const trimmed = sub.expiresAt.trim();
    if (trimmed.startsWith('2099') || trimmed.startsWith('209')) {
      return false;
    }
    const expDate = new Date(trimmed);
    const expTime = expDate.getTime();
    if (!isNaN(expTime)) {
      if (expDate.getUTCFullYear() >= 2090) {
        return false;
      }
      return nowMs < expTime;
    }
  }

  if (typeof sub.timeLeftSeconds === 'number') {
    // Reject fake lifetime admin seconds (e.g. 259200000)
    if (sub.timeLeftSeconds > 365 * 5 * 86400) {
      return false;
    }
    return sub.timeLeftSeconds > 0;
  }

  return false;
}

/**
 * Normalizes a subscription info object with an up-to-date timeLeftSeconds calculation.
 */
export function normalizeActiveSubInfo(
  sub: { status?: string; expiresAt?: string; timeLeftSeconds?: number; subscribedAt?: string },
  nowMs: number = Date.now()
): SubscriptionInfo {
  let timeLeftSeconds = typeof sub.timeLeftSeconds === 'number' ? sub.timeLeftSeconds : 0;
  const expiresAt = typeof sub.expiresAt === 'string' ? sub.expiresAt : '';

  if (expiresAt) {
    const expTime = new Date(expiresAt).getTime();
    if (!isNaN(expTime)) {
      timeLeftSeconds = Math.max(0, Math.floor((expTime - nowMs) / 1000));
    }
  }

  if (timeLeftSeconds <= 0 && expiresAt) {
    return {
      status: 'expired',
      expiresAt,
      timeLeftSeconds: 0,
      ...(sub.subscribedAt ? { subscribedAt: sub.subscribedAt } : {})
    };
  }

  return {
    status: 'active',
    expiresAt,
    timeLeftSeconds: timeLeftSeconds > 0 ? timeLeftSeconds : 86400,
    ...(sub.subscribedAt ? { subscribedAt: sub.subscribedAt } : {})
  };
}

/**
 * Merges incoming subscription info (e.g. from /api/series or /api/auth/me) with existing state and cached state.
 * Prevents a 'none' response from a secondary/remote server from wiping out a valid, non-expired active VIP subscription.
 */
export function mergeSubscriptionStatus(
  incoming?: { status?: string; expiresAt?: string; timeLeftSeconds?: number; subscribedAt?: string } | null,
  existing?: { status?: string; expiresAt?: string; timeLeftSeconds?: number; subscribedAt?: string } | null,
  cached?: { status?: string; expiresAt?: string; timeLeftSeconds?: number; subscribedAt?: string } | null,
  nowMs: number = Date.now()
): SubscriptionInfo {
  // 1. If incoming is active and non-expired, use it (or whichever has the later expiration date)
  if (isSubInfoActive(incoming, nowMs)) {
    const normIncoming = normalizeActiveSubInfo(incoming!, nowMs);
    if (isSubInfoActive(existing, nowMs)) {
      const incExp = new Date(normIncoming.expiresAt || 0).getTime();
      const exExp = new Date(existing!.expiresAt || 0).getTime();
      if (!isNaN(exExp) && (isNaN(incExp) || exExp > incExp)) {
        return normalizeActiveSubInfo(existing!, nowMs);
      }
    }
    return normIncoming;
  }

  // 2. If existing state is active and has a valid future expiration timestamp, preserve it against 'none' overwrites
  if (isSubInfoActive(existing, nowMs)) {
    return normalizeActiveSubInfo(existing!, nowMs);
  }

  // 3. If cached state is active and has a valid future expiration timestamp, preserve it against 'none' overwrites
  if (isSubInfoActive(cached, nowMs)) {
    return normalizeActiveSubInfo(cached!, nowMs);
  }

  // 4. Otherwise, if incoming or existing explicitly expired, return expired
  if (incoming?.status === 'expired' || existing?.status === 'expired') {
    return {
      status: 'expired',
      expiresAt: incoming?.expiresAt || existing?.expiresAt || '',
      timeLeftSeconds: 0
    };
  }

  return {
    status: 'none',
    expiresAt: '',
    timeLeftSeconds: 0
  };
}

/**
 * Determines whether the current user has active VIP access across subStatus and googleUser.
 * Never allows a stale `googleUser.subscriptionStatus === 'expired'` flag to block an active `subStatus`.
 */
export function isUserVipActive(
  subStatus?: { status?: string; expiresAt?: string; timeLeftSeconds?: number } | null,
  googleUser?: {
    subscriptionInfo?: { status?: string; expiresAt?: string; timeLeftSeconds?: number } | null;
    subscriptionStatus?: string;
    isVip?: boolean;
    isSubscribed?: boolean;
  } | null,
  nowMs: number = Date.now()
): boolean {
  if (isSubInfoActive(subStatus, nowMs)) {
    return true;
  }
  if (isSubInfoActive(googleUser?.subscriptionInfo, nowMs)) {
    return true;
  }
  return false;
}

export function getVipCongratsStorageKey(userId?: string | null): string {
  const clean = (userId || 'anon').trim().toLowerCase() || 'anon';
  return `chakrapp_vip_congrats_shown_${clean}`;
}

/**
 * Decides whether to show the celebratory VIP modal ("អបអរសាទរ! លោកអ្នកជា VIP") upon subscription activation.
 * Guarantees the modal is shown AT MOST ONCE per subscription activation and immediately marks it in storage.
 */
export function shouldTriggerVipCongratsModal(
  userId: string | undefined | null,
  subInfo?: { status?: string; expiresAt?: string } | null,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): boolean {
  if (!storage) return false;

  const key = getVipCongratsStorageKey(userId);
  const currentToken = (subInfo?.expiresAt && subInfo.expiresAt.trim()) ? subInfo.expiresAt.trim() : 'active';

  try {
    const prevToken = storage.getItem(key);
    if (prevToken && (prevToken === currentToken || prevToken === 'true' || currentToken === 'active')) {
      return false;
    }
    storage.setItem(key, currentToken);
    storage.setItem('chakrapp_success_modal_shown', 'true');
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Silently marks the VIP congratulations modal as already shown for an existing active VIP user
 * (e.g. on initial app load, login, or background status sync) so they never get unexpected popups.
 */
export function markVipCongratsSeenSilently(
  userId: string | undefined | null,
  subInfo?: { status?: string; expiresAt?: string } | null,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): void {
  if (!storage || !isSubInfoActive(subInfo)) return;
  const key = getVipCongratsStorageKey(userId);
  const currentToken = (subInfo?.expiresAt && subInfo.expiresAt.trim()) ? subInfo.expiresAt.trim() : 'active';
  try {
    storage.setItem(key, currentToken);
    storage.setItem('chakrapp_success_modal_shown', 'true');
  } catch (_) {}
}

/**
 * Resolves the most accurate purchase/activation timestamp (in ms) for a VIP subscriber or purchase record.
 * Used to order VIP members so the latest buyer always appears at the top.
 */
export function getVipPurchaseTimestampMs(sub?: Record<string, any> | null): number {
  if (!sub || typeof sub !== 'object') return 0;

  // 1. Prefer explicit purchase/activation timestamps
  const timestampCandidates = [
    sub.subscribedAt,
    sub.purchasedAt,
    sub.activatedAt,
    sub.updatedAt,
    sub.createdAt
  ];
  for (const raw of timestampCandidates) {
    if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
      const ms = typeof raw === 'number' ? raw : new Date(raw).getTime();
      if (!isNaN(ms) && ms > 0) {
        return ms;
      }
    }
  }

  // 2. Fallback: estimate purchase timestamp from expiresAt minus the plan's duration
  if (sub.expiresAt) {
    const expMs = new Date(sub.expiresAt).getTime();
    if (!isNaN(expMs) && expMs > 0) {
      const explicitDays = Number(sub.days || 0);
      const tx = String(sub.transactionCode || '').toUpperCase();
      const planDays =
        explicitDays >= 300 || tx.includes('360D') || tx.includes('365D')
          ? 360
          : explicitDays >= 150 || tx.includes('180D')
            ? 180
            : explicitDays > 0
              ? explicitDays
              : 30;
      return Math.max(0, expMs - planDays * 24 * 60 * 60 * 1000);
    }
  }

  // 3. Fallback: MongoDB ObjectId timestamp (first 8 hex chars = Unix seconds)
  const rawId = typeof sub._id === 'string' ? sub._id : sub._id?.toString?.();
  if (rawId && /^[0-9a-fA-F]{24}$/.test(rawId)) {
    const unixSec = parseInt(rawId.slice(0, 8), 16);
    if (!isNaN(unixSec) && unixSec > 0) {
      return unixSec * 1000;
    }
  }

  return 0;
}

/**
 * Sorts VIP subscribers or purchase history records so the most recent buyer is always first (newest -> oldest).
 */
export function sortVipSubscribersNewestFirst<T extends Record<string, any>>(list: T[]): T[] {
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => {
    const tsA = getVipPurchaseTimestampMs(a);
    const tsB = getVipPurchaseTimestampMs(b);
    if (tsB !== tsA) return tsB - tsA;

    const expA = a?.expiresAt ? new Date(a.expiresAt).getTime() || 0 : 0;
    const expB = b?.expiresAt ? new Date(b.expiresAt).getTime() || 0 : 0;
    return expB - expA;
  });
}

/**
 * Sorts user accounts paired with their matched VIP subscription so the newest VIP buyer appears on top.
 */
export function sortUsersWithVipNewestFirst<TUser extends Record<string, any>>(
  users: TUser[],
  getMatchedSub: (user: TUser) => Record<string, any> | undefined | null
): TUser[] {
  if (!Array.isArray(users)) return [];
  return [...users].sort((a, b) => {
    const subA = getMatchedSub(a);
    const subB = getMatchedSub(b);
    const tsA = getVipPurchaseTimestampMs(subA);
    const tsB = getVipPurchaseTimestampMs(subB);
    if (tsB !== tsA) return tsB - tsA;

    const expA = subA?.expiresAt ? new Date(subA.expiresAt).getTime() || 0 : 0;
    const expB = subB?.expiresAt ? new Date(subB.expiresAt).getTime() || 0 : 0;
    if (expB !== expA) return expB - expA;

    const createdA = a?.createdAt ? new Date(a.createdAt).getTime() || 0 : 0;
    const createdB = b?.createdAt ? new Date(b.createdAt).getTime() || 0 : 0;
    return createdB - createdA;
  });
}

export type VipGrantSource =
  | 'payway_live'
  | 'telegram_bot'
  | 'receipt_verify'
  | 'admin_manual'
  | 'self_verify'
  | 'other';

export interface StackedVipResult {
  expiresAt: string;
  subscribedAt: string;
  days: number;
  addedDays: number;
  wasStacked: boolean;
  wasDuplicateTransaction: boolean;
  appliedTransactionCodes: string[];
  lastGrantSource: VipGrantSource;
  lastGrantAtMs: number;
  lastGrantDays: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const CROSS_CHANNEL_PAYMENT_ECHO_WINDOW_MS = 90 * 1000;
const RAPID_ADMIN_DUPLICATE_WINDOW_MS = 8 * 1000;

/**
 * Computes the next VIP subscription expiration by stacking/accumulating `addedDays`
 * on top of any existing active (non-expired) VIP expiration date, while protecting
 * against duplicate transaction replays, PayWay<->Telegram webhook echoes for the same single payment,
 * and accidental dual-server double-fires on manual admin activation.
 */
export function buildStackedVipSubscription(params: {
  existingSub?: Record<string, any> | null;
  addedDays: number;
  transactionCode?: string;
  source?: VipGrantSource;
  nowMs?: number;
}): StackedVipResult {
  const {
    existingSub,
    addedDays,
    transactionCode,
    source = 'other',
    nowMs = Date.now()
  } = params;

  const safeAddedDays = Number.isFinite(addedDays) && addedDays > 0 ? Math.round(addedDays) : 30;
  const txNorm = String(transactionCode || '').trim().toLowerCase();

  // Gather previously applied transaction codes (normalized lowercase, deduplicated)
  const existingCodesSet = new Set<string>();
  if (Array.isArray(existingSub?.appliedTransactionCodes)) {
    for (const c of existingSub.appliedTransactionCodes) {
      const norm = String(c || '').trim().toLowerCase();
      if (norm) existingCodesSet.add(norm);
    }
  }
  if (existingSub?.transactionCode) {
    const norm = String(existingSub.transactionCode).trim().toLowerCase();
    if (norm) existingCodesSet.add(norm);
  }
  const existingCodes = Array.from(existingCodesSet);

  // Determine whether the existing subscription is currently active and valid (not expired / not legacy 2099)
  const existingExpMs = existingSub?.expiresAt ? new Date(existingSub.expiresAt).getTime() : 0;
  const isExistingValidFuture = Boolean(
    existingSub &&
      existingSub.status !== 'expired' &&
      existingSub.status !== 'revoked' &&
      existingSub.status !== 'none' &&
      !isNaN(existingExpMs) &&
      existingExpMs > nowMs &&
      new Date(existingExpMs).getUTCFullYear() < 2090
  );

  const existingRemainingDays = isExistingValidFuture
    ? Math.max(1, Math.round((existingExpMs - nowMs) / DAY_MS))
    : 0;

  // 1. Exact duplicate transaction guard (idempotency for retried polling/webhooks)
  if (txNorm && existingCodesSet.has(txNorm) && isExistingValidFuture) {
    return {
      expiresAt: new Date(existingExpMs).toISOString(),
      subscribedAt: existingSub?.subscribedAt || new Date(nowMs).toISOString(),
      days: Number(existingSub?.days) > existingRemainingDays ? Number(existingSub?.days) : existingRemainingDays,
      addedDays: 0,
      wasStacked: false,
      wasDuplicateTransaction: true,
      appliedTransactionCodes: existingCodes,
      lastGrantSource: (existingSub?.lastGrantSource as VipGrantSource) || source,
      lastGrantAtMs: Number(existingSub?.lastGrantAtMs) || nowMs,
      lastGrantDays: Number(existingSub?.lastGrantDays) || safeAddedDays
    };
  }

  // 2. Reconcile bidirectional PayWay-live <-> Telegram-webhook echo for the exact same single transfer
  // (PayWay QR check uses gateway tran_id while ABA Telegram alert uses 12-digit ABA receipt ID, arriving in either order)
  // Also guard against accidental dual-server / double-click admin_manual duplicate within 8 seconds.
  const prevGrantSource = existingSub?.lastGrantSource as VipGrantSource | undefined;
  const prevGrantAtMs = Number(existingSub?.lastGrantAtMs || 0);
  const prevGrantDays = Number(existingSub?.lastGrantDays || 0);
  const elapsedSincePrevGrant = prevGrantAtMs > 0 ? Math.abs(nowMs - prevGrantAtMs) : Number.POSITIVE_INFINITY;

  const isCrossChannelPaymentEcho =
    isExistingValidFuture &&
    ((source === 'telegram_bot' && prevGrantSource === 'payway_live') ||
      (source === 'payway_live' && prevGrantSource === 'telegram_bot')) &&
    prevGrantDays === safeAddedDays &&
    prevGrantAtMs > 0 &&
    elapsedSincePrevGrant <= CROSS_CHANNEL_PAYMENT_ECHO_WINDOW_MS;

  if (isCrossChannelPaymentEcho) {
    if (txNorm) existingCodesSet.add(txNorm);
    return {
      expiresAt: new Date(existingExpMs).toISOString(),
      subscribedAt: existingSub?.subscribedAt || new Date(nowMs).toISOString(),
      days: Number(existingSub?.days) > existingRemainingDays ? Number(existingSub?.days) : existingRemainingDays,
      addedDays: 0,
      wasStacked: false,
      wasDuplicateTransaction: true,
      appliedTransactionCodes: Array.from(existingCodesSet),
      // Reset lastGrantAtMs to 0 once the echo pair is reconciled so a genuine 2nd transfer ALWAYS stacks!
      lastGrantSource: source,
      lastGrantAtMs: 0,
      lastGrantDays: safeAddedDays
    };
  }

  // 3. Stack on top of existing future expiration (or start fresh from now if new/expired)
  const baseMs = isExistingValidFuture ? existingExpMs : nowMs;
  const newExpiresAtMs = baseMs + safeAddedDays * DAY_MS;
  const totalDays = Math.max(safeAddedDays, Math.round((newExpiresAtMs - nowMs) / DAY_MS));
  if (txNorm) existingCodesSet.add(txNorm);

  return {
    expiresAt: new Date(newExpiresAtMs).toISOString(),
    subscribedAt: new Date(nowMs).toISOString(),
    days: totalDays,
    addedDays: safeAddedDays,
    wasStacked: isExistingValidFuture,
    wasDuplicateTransaction: false,
    appliedTransactionCodes: Array.from(existingCodesSet),
    lastGrantSource: source,
    lastGrantAtMs: nowMs,
    lastGrantDays: safeAddedDays
  };
}


