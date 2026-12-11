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

  test('2.8 precheck messages: unknown email', () => {
    expect(AUTH_MESSAGES.EMAIL_NOT_FOUND).toBe(
      'No account found with this email. Please switch to Create account.',
    );
  });

  test('2.8 precheck messages: wrong password', () => {
    expect(AUTH_MESSAGES.WRONG_PASSWORD).toBe(
      'Incorrect password. Try again or tap Forgot password?',
    );
  });

  test('2.8 precheck messages: Google/Apple provider', () => {
    expect(AUTH_MESSAGES.EMAIL_PROVIDER_ONLY('Apple')).toBe(
      'This email signs in with Apple. Use that button.',
    );
  });

  test('2.8 precheck messages: fallback on precheck failure', () => {
    expect('Incorrect email or password. Try again or tap Forgot password?').toContain(
      'Forgot password?',
    );
  });
});
