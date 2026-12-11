import { AUTH_MESSAGES, normalizeEmail, normalizePhoneE164 } from './messages';

describe('auth normalization & messages', () => {
  test('normalizeEmail trims and lowercases', () => {
    expect(normalizeEmail('  Test.User@Example.COM  ')).toBe('test.user@example.com');
  });

  test('normalizePhoneE164 handles spaces, dashes, leading 0, 91 without +, and +91', () => {
    expect(normalizePhoneE164('9876543210')).toBe('+919876543210');
    expect(normalizePhoneE164('09876543210')).toBe('+919876543210');
    expect(normalizePhoneE164('919876543210')).toBe('+919876543210');
    expect(normalizePhoneE164('+91 98765-43210')).toBe('+919876543210');
  });

  test('AUTH_MESSAGES returns specific provider messages', () => {
    expect(AUTH_MESSAGES.EMAIL_PROVIDER_ONLY('Google')).toBe(
      'This email signs in with Google. Use that button.',
    );
    expect(AUTH_MESSAGES.PHONE_UNVERIFIED_PROVIDER('Apple')).toContain('Apple');
  });
});
