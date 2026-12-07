export interface AuthSessionGuard {
  version: number;
  email: string;
}

export function createAuthSessionGuard(initialEmail = ''): AuthSessionGuard {
  return {
    version: 1,
    email: normalizeAuthIdentifier(initialEmail)
  };
}

export function normalizeAuthIdentifier(value?: string | null): string {
  if (!value || typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

export function advanceAuthSession(
  current: AuthSessionGuard,
  nextEmail?: string | null
): AuthSessionGuard {
  return {
    version: current.version + 1,
    email: normalizeAuthIdentifier(nextEmail)
  };
}

export function isAuthSessionValid(
  current: AuthSessionGuard,
  capturedVersion: number,
  capturedEmail: string,
  storedUserJson?: string | null
): boolean {
  const normCaptured = normalizeAuthIdentifier(capturedEmail);
  if (!normCaptured) return false;
  if (current.version !== capturedVersion) return false;
  if (current.email !== normCaptured) return false;

  if (storedUserJson !== undefined) {
    if (!storedUserJson) return false;
    try {
      const parsed = JSON.parse(storedUserJson);
      const storedEmail = normalizeAuthIdentifier(parsed?.email || parsed?.phone || parsed?.id);
      if (storedEmail !== normCaptured) return false;
    } catch {
      return false;
    }
  }

  return true;
}

export function hasUserProfileChanged(prevUser: any, nextUser: any): boolean {
  if (!prevUser && !nextUser) return false;
  if (!prevUser || !nextUser) return true;

  return (
    normalizeAuthIdentifier(prevUser.email) !== normalizeAuthIdentifier(nextUser.email) ||
    (prevUser.name || '') !== (nextUser.name || '') ||
    (prevUser.picture || '') !== (nextUser.picture || '') ||
    (prevUser.phone || '') !== (nextUser.phone || '') ||
    (prevUser.chakraId || '') !== (nextUser.chakraId || '') ||
    (prevUser.adminToken || '') !== (nextUser.adminToken || '') ||
    Boolean(prevUser.isVip) !== Boolean(nextUser.isVip) ||
    Boolean(prevUser.isSubscribed) !== Boolean(nextUser.isSubscribed) ||
    (prevUser.subscriptionStatus || 'none') !== (nextUser.subscriptionStatus || 'none') ||
    (prevUser.subscriptionInfo?.status || 'none') !== (nextUser.subscriptionInfo?.status || 'none') ||
    (prevUser.subscriptionInfo?.expiresAt || '') !== (nextUser.subscriptionInfo?.expiresAt || '')
  );
}

export function buildPhoneVariations(rawInput: string): string[] {
  if (!rawInput || typeof rawInput !== 'string') return [];
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.includes('@') || /[a-zA-Z]/.test(trimmed)) return [];

  const khmerDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  let ascii = trimmed;
  for (let i = 0; i < 10; i++) {
    ascii = ascii.replaceAll(khmerDigits[i], String(i));
  }
  const clean = ascii.replace(/[^0-9+]/g, '');
  const digitsOnly = ascii.replace(/[^0-9]/g, '');
  if ((!clean && !digitsOnly) || digitsOnly.length < 8 || digitsOnly.length > 15) return [];

  const set = new Set<string>();
  if (clean) set.add(clean);
  if (clean.startsWith('+')) {
    set.add(clean.substring(1));
  } else if (clean) {
    set.add('+' + clean);
  }

  let localCambodia = clean;
  if (localCambodia.startsWith('+855')) {
    const rest = localCambodia.substring(4);
    localCambodia = rest.startsWith('0') ? rest : '0' + rest;
  } else if (localCambodia.startsWith('855')) {
    const rest = localCambodia.substring(3);
    localCambodia = rest.startsWith('0') ? rest : '0' + rest;
  }
  if (localCambodia) set.add(localCambodia);

  if (localCambodia.startsWith('0') && localCambodia.length > 1) {
    set.add('+855' + localCambodia.substring(1));
    set.add('855' + localCambodia.substring(1));
    set.add(localCambodia.substring(1));
  }

  if (digitsOnly) set.add(digitsOnly);
  return Array.from(set).filter(Boolean);
}

export function normalizeCambodiaLocalPhone(rawPhone: string): string {
  if (!rawPhone || typeof rawPhone !== 'string') return '';
  const trimmed = rawPhone.trim();
  if (!trimmed || trimmed.includes('@') || /[a-zA-Z]/.test(trimmed)) return '';

  const khmerDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  let ascii = trimmed;
  for (let i = 0; i < 10; i++) {
    ascii = ascii.replaceAll(khmerDigits[i], String(i));
  }
  const clean = ascii.replace(/[^0-9+]/g, '');
  const digitsOnly = clean.replace(/[^0-9]/g, '');
  if (!clean || digitsOnly.length < 8 || digitsOnly.length > 15) return '';
  if (clean.startsWith('+855')) {
    const rest = clean.substring(4);
    return rest.startsWith('0') ? rest : '0' + rest;
  }
  if (clean.startsWith('855') && digitsOnly.length >= 10) {
    const rest = clean.substring(3);
    return rest.startsWith('0') ? rest : '0' + rest;
  }
  if (clean.startsWith('+')) {
    return clean.substring(1);
  }
  return clean.startsWith('0') ? clean : '0' + clean;
}

export function sanitizePasswordErrorMessage(rawError?: string | null): string {
  const msg = String(rawError || '').trim();
  if (!msg) {
    return 'លេខកូដសម្ងាត់ (Password) មិនត្រឹមត្រូវឡើយ! សូមពិនិត្យមើលលេខកូដសម្ងាត់របស់អ្នកម្ដងទៀត។';
  }
  if (
    msg.includes('ត្រូវបានចាក់សោ') ||
    msg.includes('នឹងត្រូវចាក់សោ') ||
    msg.includes('ចាក់សោបណ្ដោះអាសន្ន') ||
    msg.includes('ព្យាយាមខុស') ||
    msg.includes('៣ថ្ងៃ') ||
    msg.includes('3 ថ្ងៃ')
  ) {
    return 'លេខកូដសម្ងាត់ (Password) មិនត្រឹមត្រូវឡើយ! សូមពិនិត្យមើលលេខកូដសម្ងាត់របស់អ្នកម្ដងទៀត។';
  }
  return msg;
}

export function buildTelegramResetUrl(
  baseHost: string | undefined | null,
  userIdentifier: string,
  verificationCode: string
): string {
  let host = String(baseHost || '').trim().replace(/\/$/, '');
  if (
    !host ||
    host.includes('chakrapub.onrender.com') ||
    host.includes('localhost') ||
    host.includes('127.0.0.1')
  ) {
    host = 'https://www.chakrapub.com';
  }
  return `${host}/?action=forgot-password&userid=${encodeURIComponent(String(userIdentifier || '').trim())}&vcode=${encodeURIComponent(String(verificationCode || '').trim())}`;
}

