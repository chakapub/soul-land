/**
 * Pure, deterministic helpers for ABA PayWay & Telegram payment verification,
 * phone identifier normalization, pending payment reconciliation, and safe
 * multi-user payment isolation.
 */

export const MAX_PENDING_PAYMENT_AGE_MS = 30 * 60 * 1000; // 30 minutes (matches ABA KHQR real validity)
export const MAX_PENDING_PAYMENTS_TO_CHECK = 5;

export interface ParsedTelegramAbaPayment {
  transactionId: string;
  payerName: string;
  amount: string;
  apvCode: string;
  isPaid: boolean;
  hasCheckmark: boolean;
  hasPaidText: boolean;
  inferredDays: number;
}

export interface ActivePaymentSessionLike {
  userId: string;
  name?: string;
  tranId?: string;
  days?: number;
  lastSeen: number;
}

/**
 * Generates normalized Cambodian phone & raw identifier variants so users who
 * sign in with "096 123 4567", "+855961234567", "855961234567", or "0961234567"
 * always match their subscriber and pending payment records.
 */
export function getPhoneIdentifierVariants(raw: string | undefined | null): string[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];

  const lower = trimmed.toLowerCase();
  const variants = new Set<string>([lower]);

  // Only generate phone digit variants if input is phone-like (not an email with letters)
  if (!lower.includes('@') && !/[a-z]/i.test(trimmed)) {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 15) {
      variants.add(digits);
      if (digits.startsWith('855') && digits.length >= 10) {
        const localNoZero = digits.slice(3).replace(/^0+/, '');
        if (localNoZero.length >= 8) {
          variants.add(localNoZero);
          variants.add(`0${localNoZero}`);
          variants.add(`855${localNoZero}`);
          variants.add(`+855${localNoZero}`);
        }
      } else if (digits.startsWith('0') && digits.length >= 8 && digits.length <= 11) {
        const withoutZero = digits.slice(1);
        if (withoutZero.length >= 7) {
          variants.add(withoutZero);
          variants.add(`855${withoutZero}`);
          variants.add(`+855${withoutZero}`);
        }
      } else if (digits.length >= 8 && digits.length <= 10) {
        variants.add(`0${digits}`);
        variants.add(`855${digits}`);
        variants.add(`+855${digits}`);
      }
    }
  }

  return Array.from(variants);
}

/**
 * Determines whether an ABA PayWay `check-payment-status` response indicates
 * that the payment is genuinely PAID / APPROVED.
 * Strictly rejects pending / declined / failed / cancelled / expired responses.
 */
export function isPaywayCheckStatusPaid(payload: any): boolean {
  if (!payload || typeof payload !== 'object') return false;

  const paidWords = new Set(['approved', 'paid', 'completed', 'success', 'successful']);
  const rejectedWords = new Set(['pending', 'declined', 'failed', 'cancelled', 'canceled', 'expired', 'rejected', 'error']);

  const candidates = [
    payload.action,
    payload.data?.action,
    payload.payment_status,
    payload.data?.payment_status,
    payload.transaction_status,
    payload.data?.transaction_status,
    typeof payload.status === 'string' ? payload.status : undefined,
    typeof payload.data?.status === 'string' ? payload.data.status : undefined,
    payload.status?.payment_status,
    payload.data?.status?.payment_status
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  if (candidates.some((c) => rejectedWords.has(c))) {
    // Only return true if an explicit higher-priority field isn't contradicted
    const actionVal = String(payload.action || payload.data?.action || '').trim().toLowerCase();
    if (paidWords.has(actionVal)) return true;
    return false;
  }

  if (candidates.some((c) => paidWords.has(c))) {
    return true;
  }

  if (payload.is_paid === true || payload.data?.is_paid === true) {
    return true;
  }

  return false;
}

/**
 * Infers VIP package days from a payment amount or explicit days field.
 */
export function inferVipDaysFromAmount(amountStr?: string | number | null, explicitDays?: number): number {
  const direct = Number(explicitDays || 0);
  if (direct === 360 || direct === 180 || direct === 30) {
    return direct;
  }
  const rawAmt = String(amountStr ?? '').replace(/[^0-9.]/g, '');
  const numericAmt = parseFloat(rawAmt);
  if (!Number.isNaN(numericAmt)) {
    if (numericAmt >= 18) return 360;
    if (numericAmt >= 8) return 180;
  }
  return direct > 0 ? direct : 30;
}

/**
 * Parses ABA PayWay / ABA Mobile Telegram alert messages (both Khmer and English formats).
 */
export function parseTelegramAbaPaymentMessage(text: string, fallbackNowMs = Date.now()): ParsedTelegramAbaPayment {
  const safeText = String(text || '');

  // 1. Transaction ID extraction across Khmer & English ABA formats
  const txPatterns = [
    /លេខប្រតិបត្តិការ[៖:\s]*([A-Za-z0-9_-]+)/i,
    /លេខយោង[៖:\s]*([A-Za-z0-9_-]+)/i,
    /(?:Tran|Trx|Transaction)\.?\s*ID[៖:\s]*([A-Za-z0-9_-]+)/i,
    /\bRef(?:erence)?\.?\s*(?:No|ID|#)?[៖:\s]*([A-Za-z0-9_-]{6,})/i
  ];

  let abaTranId = '';
  for (const regex of txPatterns) {
    const m = safeText.match(regex);
    if (m && m[1]) {
      abaTranId = m[1].trim();
      break;
    }
  }
  if (!abaTranId) {
    const digitMatch = safeText.match(/\b\d{10,18}\b/) || safeText.match(/\d{10,18}/);
    if (digitMatch) {
      abaTranId = digitMatch[0].trim();
    }
  }
  abaTranId = abaTranId.replace(/[។\s.,;)]+$/, '').trim();
  if (!abaTranId) {
    abaTranId = `ABA-TX-${fallbackNowMs}`;
  }

  // 2. Payer Name extraction (handles spaces, dots like "MR. SOK DARA", Khmer & Latin)
  const payerPatterns = [
    /ត្រូវបានបង់ដោយ\s+([A-Za-z0-9.\-'\s\u1780-\u17FF]+?)(?=\s*(?:\(|តាមរយៈ|លេខ|APV|Tran|Trx|Ref|\n|។|$))/i,
    /បង់ដោយ\s+([A-Za-z0-9.\-'\s\u1780-\u17FF]+?)(?=\s*(?:\(|តាមរយៈ|លេខ|APV|Tran|Trx|Ref|\n|។|$))/i,
    /ផ្ទេរពី\s+([A-Za-z0-9.\-'\s\u1780-\u17FF]+?)(?=\s*(?:\(|តាមរយៈ|លេខ|APV|Tran|Trx|Ref|\n|។|$))/i,
    /paid\s+by\s+([A-Za-z0-9.\-'\s]+?)(?=\s*(?:\(|via|on|Tran|Trx|APV|Ref|\n|\.|$))/i,
    /received\s+from\s+([A-Za-z0-9.\-'\s]+?)(?=\s*(?:\(|via|on|Tran|Trx|APV|Ref|\n|\.|$))/i,
    /\bfrom\s+([A-Z][A-Za-z.\-'\s]{2,}?)(?=\s*(?:\(|via|on|Tran|Trx|APV|Ref|\n|\.|$))/
  ];

  let payerName = 'ENG POR';
  for (const regex of payerPatterns) {
    const m = safeText.match(regex);
    if (m && m[1] && m[1].trim().length >= 2) {
      payerName = m[1].trim().replace(/[។.,\s]+$/, '').trim();
      break;
    }
  }

  // 3. Amount extraction ($1.99, USD 9.99, 18.99 USD, Amount: 1.99)
  const amountPatterns = [
    /\$\s*(\d+(?:\.\d+)?)/,
    /USD\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*USD/i,
    /Amount[៖:\s]*\$?(\d+(?:\.\d+)?)/i,
    /ចំនួនទឹកប្រាក់[៖:\s]*\$?(\d+(?:\.\d+)?)/
  ];
  let amountStr = '1.99';
  for (const regex of amountPatterns) {
    const m = safeText.match(regex);
    if (m && m[1]) {
      amountStr = m[1].trim();
      break;
    }
  }

  // 4. APV code
  const apvMatch = safeText.match(/APV[៖:\s]*([A-Za-z0-9]+)/i);
  const apvCode = apvMatch && apvMatch[1] ? apvMatch[1].trim() : 'រកមិនឃើញ';

  // 5. Success / Paid indicators
  const checkmarks = ['✅', '✔️', '🟢', '☑️', '☘️', '👍', '⭐', '🎉', '💚', '💙', '💜', '❤️', '👌'];
  const hasCheckmark = checkmarks.some((c) => safeText.includes(c));
  const successPhrases = [
    'is paid',
    'ispaid',
    'paid by',
    'status: paid',
    'status: success',
    'payment received',
    'received',
    'approved',
    'completed',
    'done',
    'success',
    'successful',
    'បានទូទាត់',
    'បានទូទាត់ជោគជ័យ',
    'បង់ប្រាក់រួច',
    'បង់រួច',
    'ជោគជ័យ',
    'ទទួលបានការទូទាត់',
    'បានបង់',
    'ត្រូវបានបង់'
  ];
  const textLower = safeText.toLowerCase();
  const hasPaidText = successPhrases.some((phrase) => textLower.includes(phrase));
  const isPaid = hasCheckmark || hasPaidText;

  return {
    transactionId: abaTranId,
    payerName,
    amount: amountStr,
    apvCode,
    isPaid,
    hasCheckmark,
    hasPaidText,
    inferredDays: inferVipDaysFromAmount(amountStr)
  };
}

/**
 * Selects up to `maxCount` candidate pending/unclaimed/paid payments belonging to a user
 * within `maxAgeMs`, prioritizing `preferredTranId` first and newest remaining payments next.
 * Strictly blocks payments owned by or claimed by a DIFFERENT user.
 */
export function selectCandidatePendingPayments(params: {
  allPayments: any[];
  userIdentifiers: Set<string>;
  preferredPayment?: any | null;
  nowMs?: number;
  maxAgeMs?: number;
  maxCount?: number;
}): any[] {
  const {
    allPayments,
    userIdentifiers,
    preferredPayment = null,
    nowMs = Date.now(),
    maxAgeMs = MAX_PENDING_PAYMENT_AGE_MS,
    maxCount = MAX_PENDING_PAYMENTS_TO_CHECK
  } = params;

  const normalizedIds = new Set<string>();
  for (const id of userIdentifiers) {
    for (const variant of getPhoneIdentifierVariants(id)) {
      normalizedIds.add(variant);
    }
  }

  const belongsToCurrentUser = (ownerId?: string): boolean => {
    if (!ownerId) return false;
    return getPhoneIdentifierVariants(ownerId).some((v) => normalizedIds.has(v));
  };

  const isOwnedOrClaimedByOther = (p: any): boolean => {
    if (p.userId && !belongsToCurrentUser(p.userId)) return true;
    if (p.claimedBy && !belongsToCurrentUser(p.claimedBy)) return true;
    return false;
  };

  const selected: any[] = [];
  const seenTx = new Set<string>();

  if (
    preferredPayment &&
    preferredPayment.transactionId &&
    preferredPayment.status !== 'claimed' &&
    !isOwnedOrClaimedByOther(preferredPayment)
  ) {
    selected.push(preferredPayment);
    seenTx.add(String(preferredPayment.transactionId).trim());
  }

  const userCandidates = (allPayments || [])
    .filter((p: any) => {
      if (!p || !p.transactionId) return false;
      const txKey = String(p.transactionId).trim();
      if (seenTx.has(txKey)) return false;
      if (!p.userId || !belongsToCurrentUser(p.userId)) return false;
      if (p.claimedBy && !belongsToCurrentUser(p.claimedBy)) return false;
      if (p.status === 'claimed') return false;
      if (p.status !== 'PENDING' && p.status !== 'unclaimed' && !p.isPaid) return false;
      const createdMs = p.createdAt ? new Date(p.createdAt).getTime() : nowMs;
      if (Number.isNaN(createdMs)) return true;
      return nowMs - createdMs <= maxAgeMs;
    })
    .sort((a: any, b: any) => {
      const aMs = a.createdAt ? new Date(a.createdAt).getTime() || 0 : 0;
      const bMs = b.createdAt ? new Date(b.createdAt).getTime() || 0 : 0;
      return bMs - aMs; // Newest first
    });

  for (const candidate of userCandidates) {
    if (selected.length >= maxCount) break;
    selected.push(candidate);
    seenTx.add(String(candidate.transactionId).trim());
  }

  return selected;
}

/**
 * Selects the safest matching active payment session for an incoming Telegram ABA alert.
 * Priority:
 *  1) Active session matching payer name (within 15 min)
 *  2) Most recent active session whose selected plan days match the paid amount (within 15 min)
 *  3) Most recent active session overall ONLY if it's within 10 min
 */
export function selectBestActiveSessionForTelegram(params: {
  sessions: Iterable<ActivePaymentSessionLike>;
  payerName?: string;
  paidDays?: number;
  nowMs?: number;
}): { userId: string | null; matchReason: 'name' | 'plan_amount' | 'most_recent' | 'none' } {
  const { sessions, payerName, paidDays, nowMs = Date.now() } = params;
  const sessionList = Array.from(sessions || []);
  const fifteenMinsAgo = nowMs - 15 * 60 * 1000;
  const tenMinsAgo = nowMs - 10 * 60 * 1000;

  // 1. Payer name match (skip merchant's own default name)
  const stdTelegramPayer = String(payerName || '')
    .trim()
    .replace(/[\s\-_.,/()]/g, '')
    .toUpperCase();

  if (stdTelegramPayer && stdTelegramPayer.length >= 3 && stdTelegramPayer !== 'ENGPOR') {
    let bestByName: ActivePaymentSessionLike | null = null;
    for (const sess of sessionList) {
      if (!sess.name || sess.lastSeen < fifteenMinsAgo) continue;
      const stdSessName = sess.name.trim().replace(/[\s\-_.,/()]/g, '').toUpperCase();
      if (
        stdSessName &&
        stdSessName.length >= 3 &&
        (stdTelegramPayer.includes(stdSessName) || stdSessName.includes(stdTelegramPayer))
      ) {
        if (!bestByName || sess.lastSeen > bestByName.lastSeen) {
          bestByName = sess;
        }
      }
    }
    if (bestByName) {
      return { userId: bestByName.userId, matchReason: 'name' };
    }
  }

  // 2. Plan days match (e.g., $9.99 -> 180 days matches the user currently buying 180d, not someone on 30d)
  if (paidDays && (paidDays === 30 || paidDays === 180 || paidDays === 360)) {
    let bestByPlan: ActivePaymentSessionLike | null = null;
    for (const sess of sessionList) {
      if (sess.lastSeen < fifteenMinsAgo) continue;
      if (sess.days === paidDays) {
        if (!bestByPlan || sess.lastSeen > bestByPlan.lastSeen) {
          bestByPlan = sess;
        }
      }
    }
    if (bestByPlan) {
      return { userId: bestByPlan.userId, matchReason: 'plan_amount' };
    }
  }

  // 3. Most recent active session within 10 minutes
  let mostRecent: ActivePaymentSessionLike | null = null;
  for (const sess of sessionList) {
    if (sess.lastSeen >= tenMinsAgo) {
      if (!mostRecent || sess.lastSeen > mostRecent.lastSeen) {
        mostRecent = sess;
      }
    }
  }
  if (mostRecent) {
    return { userId: mostRecent.userId, matchReason: 'most_recent' };
  }

  return { userId: null, matchReason: 'none' };
}

/**
 * Safeguards `received_payments` writes so:
 *  - An already claimed/paid payment is NEVER downgraded back to PENDING or unclaimed.
 *  - An existing payment owned by User A is NEVER silently hijacked by User B.
 */
export function mergeReceivedPaymentSafely(existing: any | null | undefined, incoming: any): any {
  if (!existing) {
    return { ...incoming };
  }

  const merged = { ...existing, ...incoming };

  // Never downgrade a claimed/paid transaction back to PENDING or unclaimed
  if (existing.status === 'claimed') {
    merged.status = 'claimed';
    merged.isPaid = true;
    if (existing.claimedBy && !incoming.claimedBy) {
      merged.claimedBy = existing.claimedBy;
    }
  } else if (existing.isPaid && incoming.status === 'PENDING') {
    merged.status = existing.status || 'unclaimed';
    merged.isPaid = true;
  }

  // Preserve original owner userId if incoming tries to overwrite with a different user on a PENDING write
  if (
    existing.userId &&
    incoming.userId &&
    String(existing.userId).trim().toLowerCase() !== String(incoming.userId).trim().toLowerCase() &&
    incoming.status === 'PENDING'
  ) {
    merged.userId = existing.userId;
  }

  // Preserve PayWay tracking fields if incoming (e.g., Telegram webhook) omits them
  if (existing.client_id && !incoming.client_id) merged.client_id = existing.client_id;
  if (existing.aba_data && !incoming.aba_data) merged.aba_data = existing.aba_data;
  if (existing.token && !incoming.token) merged.token = existing.token;
  if (existing.request_time && !incoming.request_time) merged.request_time = existing.request_time;
  if (existing.additional_fields && !incoming.additional_fields) {
    merged.additional_fields = existing.additional_fields;
  }

  return merged;
}
