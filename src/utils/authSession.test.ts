import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAuthSessionGuard,
  advanceAuthSession,
  isAuthSessionValid,
  hasUserProfileChanged,
  buildPhoneVariations,
  normalizeCambodiaLocalPhone,
  sanitizePasswordErrorMessage,
  buildTelegramResetUrl
} from './authSession';

test('authSession guard invalidates in-flight requests after logout or account switch', () => {
  const initial = createAuthSessionGuard('0961234567');
  assert.equal(initial.version, 1);
  assert.equal(initial.email, '0961234567');

  const capturedVersion = initial.version;
  const capturedEmail = initial.email;

  // Still valid while logged in as same user
  assert.equal(
    isAuthSessionValid(initial, capturedVersion, capturedEmail, JSON.stringify({ email: '0961234567' })),
    true
  );

  // User logs out -> session advances to empty email
  const afterLogout = advanceAuthSession(initial, '');
  assert.equal(afterLogout.version, 2);
  assert.equal(afterLogout.email, '');

  // In-flight request from before logout MUST be rejected
  assert.equal(
    isAuthSessionValid(afterLogout, capturedVersion, capturedEmail, null),
    false
  );

  // Even if user logs back into the SAME account right away, old in-flight request from version 1 is rejected
  const reloginSameUser = advanceAuthSession(afterLogout, '0961234567');
  assert.equal(reloginSameUser.version, 3);
  assert.equal(
    isAuthSessionValid(reloginSameUser, capturedVersion, capturedEmail, JSON.stringify({ email: '0961234567' })),
    false
  );
});

test('hasUserProfileChanged prevents redundant React state updates when profile is identical', () => {
  const userA = {
    email: 'user@gmail.com',
    name: 'Sokha',
    picture: 'https://example.com/pic.png',
    phone: '0961234567',
    chakraId: 'CK-123456',
    isVip: false,
    isSubscribed: false,
    subscriptionStatus: 'none',
    subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 }
  };

  const userAClone = {
    ...userA,
    subscriptionInfo: { status: 'none', expiresAt: '', timeLeftSeconds: 0 }
  };

  assert.equal(hasUserProfileChanged(userA, userAClone), false);

  const userBVip = {
    ...userA,
    isVip: true,
    isSubscribed: true,
    subscriptionStatus: 'active',
    subscriptionInfo: { status: 'active', expiresAt: '2027-01-01T00:00:00.000Z', timeLeftSeconds: 3600 }
  };

  assert.equal(hasUserProfileChanged(userA, userBVip), true);
});

test('buildPhoneVariations converts Khmer numerals and generates Cambodia phone variations from both 0... and +855...', () => {
  const vars = buildPhoneVariations('០៩៦ ១២៣ ៤៥៦៧');
  assert.ok(vars.includes('0961234567'));
  assert.ok(vars.includes('+855961234567'));
  assert.ok(vars.includes('855961234567'));
  assert.ok(vars.includes('961234567'));

  const fromTelegram = buildPhoneVariations('+855966989103');
  assert.ok(fromTelegram.includes('0966989103'));
  assert.ok(fromTelegram.includes('+855966989103'));
  assert.ok(fromTelegram.includes('855966989103'));
  assert.ok(fromTelegram.includes('966989103'));
  assert.equal(normalizeCambodiaLocalPhone('+855966989103'), '0966989103');

  // Never extract bogus phone digits from email addresses, Chakra IDs, or short digit strings
  assert.equal(normalizeCambodiaLocalPhone('chhamjohn1@gmail.com'), '');
  assert.equal(normalizeCambodiaLocalPhone('phansamnang112@gmail.com'), '');
  assert.equal(normalizeCambodiaLocalPhone('h3318064@gmail.com'), '');
  assert.equal(normalizeCambodiaLocalPhone('CK-123456'), '');
  assert.equal(normalizeCambodiaLocalPhone('1234'), '');
  assert.deepEqual(buildPhoneVariations('chhamjohn1@gmail.com'), []);
});

test('sanitizePasswordErrorMessage strips any lockout minute timer messages and buildTelegramResetUrl targets www.chakrapub.com', () => {
  assert.equal(
    sanitizePasswordErrorMessage('គណនីរបស់អ្នកត្រូវបានចាក់សោបណ្ដោះអាសន្ន។ សូមព្យាយាមម្ដងទៀតបន្ទាប់ពីរយៈពេល 10 នាទី!'),
    'លេខកូដសម្ងាត់ (Password) មិនត្រឹមត្រូវឡើយ! សូមពិនិត្យមើលលេខកូដសម្ងាត់របស់អ្នកម្ដងទៀត។'
  );
  assert.equal(
    sanitizePasswordErrorMessage('លេខកូដសម្ងាត់ (Password) មិនត្រឹមត្រូវឡើយ! ព្យាយាមខុស 1 ដង (នៅសល់ 2 ដងទៀត នឹងត្រូវចាក់សោ)។'),
    'លេខកូដសម្ងាត់ (Password) មិនត្រឹមត្រូវឡើយ! សូមពិនិត្យមើលលេខកូដសម្ងាត់របស់អ្នកម្ដងទៀត។'
  );
  assert.equal(
    buildTelegramResetUrl('https://chakrapub.onrender.com', '0966989103', '523284'),
    'https://www.chakrapub.com/?action=forgot-password&userid=0966989103&vcode=523284'
  );
});

