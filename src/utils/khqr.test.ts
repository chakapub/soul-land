import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPaywayRequestTime,
  computePaywayListOptionsHash,
  computePaywayCheckStatusHash,
  computeEmvCrc16,
  buildGenuinePaywayEmvKhqr,
  FALLBACK_GENUINE_EMV_KHQR,
  isValidEmvKhqrString,
  parseEmvKhqrPayload,
  unescapePaywayAbaData,
  isPaywayLinkConfigFresh,
  isLiveRegisteredPaywayQrSession
} from './khqr.ts';

describe('ABA PayWay & Bakong KHQR Utilities', () => {
  const sampleRealKhqr = FALLBACK_GENUINE_EMV_KHQR;

  it('validates genuine EMVCo KHQR strings and rejects plain URLs', () => {
    assert.equal(isValidEmvKhqrString(sampleRealKhqr), true);
    assert.equal(isValidEmvKhqrString('https://link.payway.com.kh/ABAPAYXN472540I'), false);
    assert.equal(isValidEmvKhqrString(''), false);
  });

  it('computes exact EMVCo CRC-16/CCITT-FALSE checksum matching ABA PayWay', () => {
    const payloadWith6304 = sampleRealKhqr.slice(0, -4);
    const expectedCrc = sampleRealKhqr.slice(-4);
    assert.equal(computeEmvCrc16(payloadWith6304), expectedCrc);
  });

  it('builds a valid EMVCo Bakong KHQR payload with verified CRC-16', () => {
    const generated = buildGenuinePaywayEmvKhqr({
      amount: '1.99',
      merchantName: 'ENG POR',
      timestampMs: 1793192375350,
      billIdSuffix: '33802102'
    });
    assert.equal(isValidEmvKhqrString(generated), true);
    assert.equal(generated, sampleRealKhqr);
    const parsed = parseEmvKhqrPayload(generated);
    assert.equal(parsed.merchantName, 'ENG POR');
    assert.equal(parsed.amount, '1.99');
    assert.equal(parsed.currency, 'USD');
  });

  it('parses merchant name, amount, and currency from EMVCo KHQR TLV tags', () => {
    const parsed = parseEmvKhqrPayload(sampleRealKhqr);
    assert.equal(parsed.merchantName, 'ENG POR');
    assert.equal(parsed.amount, '1.99');
    assert.equal(parsed.currency, 'USD');
    assert.equal(parsed.merchantCity, 'PHNOM PENH');
  });

  it('formats PayWay request_time as 14-digit YYYYMMDDHHmmss UTC timestamp', () => {
    const formatted = formatPaywayRequestTime('2026-04-20T05:14:21.000Z');
    assert.equal(formatted, '20260420051421');
    assert.equal(formatted.length, 14);
  });

  it('computes deterministic SHA-512 hashes for PayWay APIs', () => {
    const listHash = computePaywayListOptionsHash('20260420051421', 'ABA_DATA_SAMPLE', '{"amount":"1.99"}');
    assert.equal(listHash.length, 128);
    const statusHash = computePaywayCheckStatusHash('client123', 'device456', '20260420051421');
    assert.equal(statusHash.length, 128);
    assert.notEqual(listHash, statusHash);
  });

  it('unescapes Nuxt \\u002F sequences in aba_data strings', () => {
    const raw = 'LmOS9+MKRzu\\u002F9aanLiSkhXga0c3Jz2\\u002Fq\\u002FBr1w0z=';
    assert.equal(unescapePaywayAbaData(raw), 'LmOS9+MKRzu/9aanLiSkhXga0c3Jz2/q/Br1w0z=');
    assert.equal(unescapePaywayAbaData(''), '');
  });

  it('enforces strict TTL freshness on cached PayWay link configs', () => {
    const now = 1_700_000_000_000;
    assert.equal(isPaywayLinkConfigFresh(undefined, now), false);
    assert.equal(isPaywayLinkConfigFresh(0, now), false);
    assert.equal(isPaywayLinkConfigFresh(now - 30_000, now, 85_000), true);
    assert.equal(isPaywayLinkConfigFresh(now - 90_000, now, 85_000), false);
  });

  it('accepts only live-registered PayWay QR sessions with valid client_id and rejects synthetic sessions', () => {
    const now = 1_700_000_000_000;
    assert.equal(
      isLiveRegisteredPaywayQrSession(
        {
          qr_string: sampleRealKhqr,
          client_id: '2280484-472540-33831082',
          expiresAt: now + 120_000,
          simulated: false
        },
        now
      ),
      true
    );
    // Rejects synthetic fallback session without server-issued client_id
    assert.equal(
      isLiveRegisteredPaywayQrSession(
        {
          qr_string: sampleRealKhqr,
          client_id: '',
          expiresAt: now + 120_000,
          simulated: false
        },
        now
      ),
      false
    );
    // Rejects nearly-expired session (<20s left)
    assert.equal(
      isLiveRegisteredPaywayQrSession(
        {
          qr_string: sampleRealKhqr,
          client_id: '2280484-472540-33831082',
          expiresAt: now + 10_000,
          simulated: false
        },
        now
      ),
      false
    );
  });
});

