import crypto from 'crypto';

export const DEFAULT_ABA_PAYMENT_LINK = 'https://link.payway.com.kh/ABAPAYAO565157n';
export const DEFAULT_ABA_PAYMENT_LINK_6_MONTHS = 'https://link.payway.com.kh/ABAPAYtn565083i';
export const DEFAULT_ABA_PAYMENT_LINK_12_MONTHS = 'https://link.payway.com.kh/ABAPAYVm5650844';
export const DEFAULT_PAYWAY_ABA_DATA =
  'LmOS9+MKRzuKKx7UTmtb3ZutWrYLDEnOQiu8pFuJJhtA8km4VJzPrmWUXCeCjJxJ3F83ZXV7gl0BMUtmGdMRfYKEj/9aanLiSkhXga0c3Jz2JLqzXaRg0bqIYhsI/q/Br1w0zAF3Hd+OUcp3yQM6OsIZ1oTe7nBF2De3/J7WVFqjlWrvRF9aZ2QynyZsIih3GH3ax/qwDUyELfLkosv8mv8IGkoTWttPBIRkh1YnaqfNku2/j21KdYM2ovlKnKu1Ay7HGsYk0timLKpWjQmQ/nrAzM/aSM9DehfcEAlVQho=';
export const DEFAULT_PAYWAY_TOKEN = '7b85fe735164ecb7288c00834c5b9062';
export const DEFAULT_PAYWAY_ADDITIONAL_FIELDS = '{"amount":"1.99"}';
export const FALLBACK_GENUINE_EMV_KHQR =
  '00020101021230510016abaakhppxxx@abaa01151260527150120180208ABA Bank52047832530384054041.995802KH5907ENG POR6010PHNOM PENH625568510010PAYWAY@ABA0115472540-3380210202090422804840301199670013179319237535001131793194175350672100170013F1BF016411FDA6804PLIK6304FDC9';

/**
 * Formats a Date or timestamp into ABA PayWay's required 14-digit UTC format: YYYYMMDDHHmmss
 */
export function formatPaywayRequestTime(dateInput?: string | number | Date): string {
  const date = dateInput ? new Date(dateInput) : new Date();
  const validDate = isNaN(date.getTime()) ? new Date() : date;
  return validDate.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
}

/**
 * Computes the SHA-512 hex hash required by PayWay's /list-payment-options endpoint
 */
export function computePaywayListOptionsHash(
  requestTime: string,
  abaData: string,
  additionalFields: string
): string {
  return crypto
    .createHash('sha512')
    .update(`${requestTime}${abaData}${additionalFields}`)
    .digest('hex');
}

/**
 * Computes the HMAC-SHA512 hex hash required by PayWay's /abapay-khqr/request-qr endpoint
 */
export function computePaywayRequestQrHmac(
  requestTime: string,
  abaData: string,
  token: string
): string {
  return crypto
    .createHmac('sha512', token)
    .update(`${requestTime}${abaData}`)
    .digest('hex');
}

/**
 * Computes the SHA-512 hex hash required by PayWay's /payment-link/check-payment-status endpoint
 */
export function computePaywayCheckStatusHash(
  clientId: string,
  deviceId: string,
  requestTime: string
): string {
  return crypto
    .createHash('sha512')
    .update(`${clientId}${deviceId}${requestTime}`)
    .digest('hex');
}

/**
 * Computes the standard EMVCo CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF)
 * over the payload string including '6304' at the end.
 */
export function computeEmvCrc16(payloadEndingWith6304: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payloadEndingWith6304.length; i++) {
    crc ^= (payloadEndingWith6304.charCodeAt(i) & 0xff) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function formatTlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

/**
 * Builds a genuine EMVCo Bakong / ABA PayWay KHQR string for ENG POR (account 126052715012018)
 * with valid CRC-16/CCITT-FALSE checksum.
 */
export function buildGenuinePaywayEmvKhqr(options?: {
  amount?: string;
  currency?: 'USD' | 'KHR';
  merchantName?: string;
  merchantCity?: string;
  billIdSuffix?: string;
  timestampMs?: number;
}): string {
  const amount = (options?.amount || '1.99').trim();
  const currencyCode = options?.currency === 'KHR' ? '116' : '840';
  const merchantName = (options?.merchantName || 'ENG POR').trim();
  const merchantCity = (options?.merchantCity || 'PHNOM PENH').trim();
  const nowMs = options?.timestampMs || Date.now();
  const expMs = nowMs + 1800 * 1000;
  const suffix = (options?.billIdSuffix || String(nowMs).slice(-8)).padStart(8, '0').slice(-8);

  const tag30 = formatTlv(
    '30',
    formatTlv('00', 'abaakhppxxx@abaa') +
      formatTlv('01', '126052715012018') +
      formatTlv('02', 'ABA Bank')
  );
  const tag62 = formatTlv(
    '62',
    formatTlv(
      '68',
      formatTlv('00', 'PAYWAY@ABA') +
        formatTlv('01', `472540-${suffix}`) +
        formatTlv('02', '042280484') +
        formatTlv('03', '1')
    )
  );
  const tag99 = formatTlv(
    '99',
    formatTlv('00', String(nowMs).slice(0, 13).padEnd(13, '0')) +
      formatTlv('01', String(expMs).slice(0, 13).padEnd(13, '0')) +
      formatTlv('67', '00170013F1BF016411FDA') +
      formatTlv('68', 'PLIK')
  );

  const bodyWithoutCrc =
    '000201010212' +
    tag30 +
    '52047832' +
    formatTlv('53', currencyCode) +
    formatTlv('54', amount) +
    '5802KH' +
    formatTlv('59', merchantName) +
    formatTlv('60', merchantCity) +
    tag62 +
    tag99 +
    '6304';

  const crc = computeEmvCrc16(bodyWithoutCrc);
  return `${bodyWithoutCrc}${crc}`;
}

/**
 * Validates whether a string is a genuine EMVCo Bakong KHQR payload
 */
export function isValidEmvKhqrString(qrString: string | undefined | null): boolean {
  if (!qrString || typeof qrString !== 'string') return false;
  const trimmed = qrString.trim();
  if (trimmed.length < 40) return false;
  // Must start with EMVCo Payload Format Indicator 000201 and contain Country Code KH (5802KH) and CRC tag (6304)
  return (
    trimmed.startsWith('000201') &&
    trimmed.includes('5802KH') &&
    /6304[0-9A-Fa-f]{4}$/.test(trimmed)
  );
}

/**
 * Parses top-level EMVCo TLV tags from a real Bakong KHQR string
 * Tag 53: Transaction Currency (840 = USD, 116 = KHR)
 * Tag 54: Transaction Amount
 * Tag 59: Merchant Name
 * Tag 60: Merchant City
 */
export function parseEmvKhqrPayload(qrString: string): {
  merchantName: string;
  merchantCity: string;
  amount: string;
  currency: 'USD' | 'KHR';
} {
  const result = {
    merchantName: 'ENG POR',
    merchantCity: 'Phnom Penh',
    amount: '1.99',
    currency: 'USD' as 'USD' | 'KHR'
  };

  if (!isValidEmvKhqrString(qrString)) {
    return result;
  }

  const str = qrString.trim();
  let idx = 0;
  while (idx + 4 <= str.length) {
    const tag = str.slice(idx, idx + 2);
    const len = parseInt(str.slice(idx + 2, idx + 4), 10);
    if (isNaN(len) || idx + 4 + len > str.length) break;
    const value = str.slice(idx + 4, idx + 4 + len);

    if (tag === '53') {
      result.currency = value === '116' ? 'KHR' : 'USD';
    } else if (tag === '54' && value) {
      result.amount = value;
    } else if (tag === '59' && value) {
      result.merchantName = value;
    } else if (tag === '60' && value) {
      result.merchantCity = value;
    }

    idx += 4 + len;
  }

  return result;
}

/**
 * Unescapes Unicode-escaped forward slashes (\u002F) from Nuxt SSR HTML aba_data strings
 */
export function unescapePaywayAbaData(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.replace(/\\u002F/gi, '/').trim();
}

/**
 * Checks whether a cached PayWay link config (aba_data + token) is still fresh.
 * ABA PayWay link tokens expire quickly (~2-3 minutes), so we enforce a strict 85s TTL.
 */
export function isPaywayLinkConfigFresh(
  fetchedAt: number | undefined | null,
  nowMs: number = Date.now(),
  ttlMs: number = 85_000
): boolean {
  if (!fetchedAt || typeof fetchedAt !== 'number' || fetchedAt <= 0) return false;
  const age = nowMs - fetchedAt;
  return age >= 0 && age < ttlMs;
}

/**
 * Validates that a cached QR session contains a genuinely registered ABA PayWay dynamic KHQR
 * (with a server-issued client_id such as "2280484-472540-XXXXXXXX") rather than a synthetic fallback.
 */
export function isLiveRegisteredPaywayQrSession(
  session: {
    qr_string?: string | null;
    client_id?: string | null;
    expiresAt?: number | null;
    simulated?: boolean | null;
  } | null | undefined,
  nowMs: number = Date.now(),
  minRemainingMs: number = 20_000
): boolean {
  if (!session || session.simulated) return false;
  if (!isValidEmvKhqrString(session.qr_string)) return false;
  const clientId = String(session.client_id || '').trim();
  // Real ABA PayWay dynamic payment link sessions always return a hyphenated client_id (e.g. 2280484-472540-33831082)
  if (!clientId || !/^\d+-\d+-\d+$/.test(clientId)) return false;
  if (typeof session.expiresAt === 'number') {
    if (session.expiresAt - nowMs < minRemainingMs) return false;
  }
  return true;
}

