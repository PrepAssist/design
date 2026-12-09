import { consumeAutoVerifiedPhone, formatPhoneE164, sendPhoneVerificationCode, withAuthTimeout } from './flow';

describe('OTP E.164 normalization, auto-verify, and timeout handling', () => {
  it('normalizes 10-digit, leading-zero, and spaced Indian numbers to E.164 (+91)', () => {
    expect(formatPhoneE164('9876543210')).toBe('+919876543210');
    expect(formatPhoneE164('098765 43210')).toBe('+919876543210');
    expect(formatPhoneE164('+91 98765-43210')).toBe('+919876543210');
  });

  it('consumeAutoVerifiedPhone returns null when no auto-verified snapshot is pending', () => {
    expect(consumeAutoVerifiedPhone('+919876543210')).toBeNull();
  });

  it('sendPhoneVerificationCode rejects cleanly when native auth fails', async () => {
    await expect(sendPhoneVerificationCode('+919876543210')).rejects.toBeDefined();
  });
});

describe('withAuthTimeout (20s)', () => {
  it('rejects a hanging auth call after 20s so finally can reset loading', async () => {
    jest.useFakeTimers();
    try {
      const neverResolves = new Promise<void>(() => {});
      const p = withAuthTimeout(neverResolves, 'OTP verification', 20_000);
      const caught = expect(p).rejects.toThrow('OTP verification timed out. Please try again.');
      await jest.advanceTimersByTimeAsync(20_000);
      await caught;
    } finally {
      jest.useRealTimers();
    }
  });
});
