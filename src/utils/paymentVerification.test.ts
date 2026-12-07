import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPhoneIdentifierVariants,
  isPaywayCheckStatusPaid,
  inferVipDaysFromAmount,
  parseTelegramAbaPaymentMessage,
  selectCandidatePendingPayments,
  selectBestActiveSessionForTelegram,
  mergeReceivedPaymentSafely
} from './paymentVerification';

test('getPhoneIdentifierVariants normalizes Cambodian phone formats cleanly', () => {
  const fromLocal = getPhoneIdentifierVariants('096 123 4567');
  assert.ok(fromLocal.includes('0961234567'));
  assert.ok(fromLocal.includes('855961234567'));
  assert.ok(fromLocal.includes('+855961234567'));

  const fromIntl = getPhoneIdentifierVariants('+855 96-123-4567');
  assert.ok(fromIntl.includes('0961234567'));
  assert.ok(fromIntl.includes('855961234567'));
  assert.ok(fromIntl.includes('+855961234567'));

  // Emails should not generate bogus phone variants
  assert.deepEqual(getPhoneIdentifierVariants('User123@Gmail.com'), ['user123@gmail.com']);
});

test('isPaywayCheckStatusPaid recognizes all valid PayWay paid states and rejects unpaid states', () => {
  assert.equal(isPaywayCheckStatusPaid({ action: 'approved' }), true);
  assert.equal(isPaywayCheckStatusPaid({ data: { action: 'APPROVED' } }), true);
  assert.equal(isPaywayCheckStatusPaid({ payment_status: 'PAID' }), true);
  assert.equal(isPaywayCheckStatusPaid({ data: { transaction_status: 'COMPLETED' } }), true);
  assert.equal(isPaywayCheckStatusPaid({ is_paid: true }), true);

  assert.equal(isPaywayCheckStatusPaid({ action: 'pending' }), false);
  assert.equal(isPaywayCheckStatusPaid({ status: 'DECLINED' }), false);
  assert.equal(isPaywayCheckStatusPaid({ payment_status: 'FAILED' }), false);
  assert.equal(isPaywayCheckStatusPaid({ status: { code: '00' } }), false);
  assert.equal(isPaywayCheckStatusPaid(null), false);
});

test('inferVipDaysFromAmount maps tier amounts accurately', () => {
  assert.equal(inferVipDaysFromAmount('1.99'), 30);
  assert.equal(inferVipDaysFromAmount('9.99'), 180);
  assert.equal(inferVipDaysFromAmount('18.99'), 360);
  assert.equal(inferVipDaysFromAmount('1.99', 180), 180);
});

test('parseTelegramAbaPaymentMessage parses Khmer and English ABA alerts', () => {
  const khmerMsg =
    '✅ $9.99 ត្រូវបានបង់ដោយ MR. SOK DARA (ABA Bank) លេខប្រតិបត្តិការ៖ 612345678901 APV: 889911 ជោគជ័យ';
  const parsedKh = parseTelegramAbaPaymentMessage(khmerMsg);
  assert.equal(parsedKh.transactionId, '612345678901');
  assert.equal(parsedKh.payerName, 'MR. SOK DARA');
  assert.equal(parsedKh.amount, '9.99');
  assert.equal(parsedKh.apvCode, '889911');
  assert.equal(parsedKh.isPaid, true);
  assert.equal(parsedKh.inferredDays, 180);

  const englishMsg =
    'USD 18.99 paid by CHAN SOPHEA via ABA KHQR. Trx. ID: 998877665544 APV: 112233';
  const parsedEn = parseTelegramAbaPaymentMessage(englishMsg);
  assert.equal(parsedEn.transactionId, '998877665544');
  assert.equal(parsedEn.payerName, 'CHAN SOPHEA');
  assert.equal(parsedEn.amount, '18.99');
  assert.equal(parsedEn.apvCode, '112233');
  assert.equal(parsedEn.isPaid, true);
  assert.equal(parsedEn.inferredDays, 360);
});

test('selectCandidatePendingPayments checks earlier QR #1 even after QR #2 was generated and blocks other users', () => {
  const nowMs = Date.now();
  const payments = [
    {
      transactionId: 'tx-qr-1',
      userId: '0961234567',
      status: 'PENDING',
      createdAt: new Date(nowMs - 10 * 60 * 1000).toISOString() // 10 minutes ago (within 30m!)
    },
    {
      transactionId: 'tx-qr-2',
      userId: '0961234567',
      status: 'PENDING',
      createdAt: new Date(nowMs - 2 * 60 * 1000).toISOString() // 2 minutes ago
    },
    {
      transactionId: 'tx-other-user',
      userId: '012999888',
      status: 'PENDING',
      createdAt: new Date(nowMs - 1 * 60 * 1000).toISOString()
    },
    {
      transactionId: 'tx-too-old',
      userId: '0961234567',
      status: 'PENDING',
      createdAt: new Date(nowMs - 45 * 60 * 1000).toISOString() // 45 minutes ago (expired)
    }
  ];

  // User logged in with international +855 format, polling for QR #2 — MUST STILL include QR #1!
  const selected = selectCandidatePendingPayments({
    allPayments: payments,
    userIdentifiers: new Set(['+855961234567']),
    preferredPayment: payments[1],
    nowMs
  });

  assert.deepEqual(
    selected.map((p) => p.transactionId),
    ['tx-qr-2', 'tx-qr-1']
  );

  // Already-claimed preferredPayment must be skipped so it is never re-applied to stack 30 -> 60 days
  const withClaimedPreferred = selectCandidatePendingPayments({
    allPayments: [{ ...payments[0], status: 'claimed', isPaid: true }, payments[1]],
    userIdentifiers: new Set(['0961234567']),
    preferredPayment: { ...payments[0], status: 'claimed', isPaid: true },
    nowMs
  });
  assert.deepEqual(
    withClaimedPreferred.map((p) => p.transactionId),
    ['tx-qr-2']
  );
});

test('selectBestActiveSessionForTelegram prefers matching plan amount over unrelated concurrent buyer', () => {
  const nowMs = Date.now();
  const sessions = [
    { userId: 'buyer_6m@test.com', days: 180, lastSeen: nowMs - 30_000 },
    { userId: 'buyer_1m@test.com', days: 30, lastSeen: nowMs - 5_000 }
  ];

  // Even though buyer_1m polled 5s ago, a $9.99 (180d) Telegram payment matches buyer_6m!
  const match = selectBestActiveSessionForTelegram({
    sessions,
    payerName: 'ENG POR',
    paidDays: 180,
    nowMs
  });
  assert.equal(match.userId, 'buyer_6m@test.com');
  assert.equal(match.matchReason, 'plan_amount');
});

test('mergeReceivedPaymentSafely never downgrades claimed payment or hijacks owner userId', () => {
  const existingClaimed = {
    transactionId: 'tx-100',
    userId: 'user_a@test.com',
    status: 'claimed',
    isPaid: true,
    claimedBy: 'user_a@test.com',
    client_id: '1-2-3',
    token: 'tok-abc'
  };

  // Telegram echo arrives with status='unclaimed' and missing client_id
  const afterEcho = mergeReceivedPaymentSafely(existingClaimed, {
    transactionId: 'tx-100',
    status: 'unclaimed',
    isPaid: true,
    payerName: 'SOKHA'
  });
  assert.equal(afterEcho.status, 'claimed');
  assert.equal(afterEcho.claimedBy, 'user_a@test.com');
  assert.equal(afterEcho.client_id, '1-2-3');
  assert.equal(afterEcho.token, 'tok-abc');

  // Another user tries to overwrite a PENDING tx
  const existingPending = {
    transactionId: 'tx-200',
    userId: 'user_a@test.com',
    status: 'PENDING'
  };
  const afterAttemptedHijack = mergeReceivedPaymentSafely(existingPending, {
    transactionId: 'tx-200',
    userId: 'user_b@test.com',
    status: 'PENDING'
  });
  assert.equal(afterAttemptedHijack.userId, 'user_a@test.com');
});
