import { auth } from './firebase';
import { getS, resetStore } from '../store';
import { startBootstrap, teardownBootstrap } from './bootstrap';
import safeStorage from './safeStorage';
import * as sessionMod from './session';

jest.useFakeTimers();

describe('bootstrap cold start (a390f36)', () => {
  beforeEach(() => {
    teardownBootstrap();
    jest.spyOn(sessionMod, 'isDemoHarnessMode').mockReturnValue(false);
    resetStore();
    jest.clearAllMocks();
    (auth as { currentUser: unknown }).currentUser = null;
  });

  it('(a) cached auth.currentUser sets stage immediately before onAuthStateChanged fires', () => {
    (auth as { currentUser: unknown }).currentUser = {
      uid: 'u-cached-1',
      email: 'cached@prepassist.in',
      displayName: 'Cached User',
      providerData: [{ providerId: 'password' }],
    };

    const unsub = startBootstrap();
    expect(getS().stage).toBe('app');
    unsub();
  });

  it('(b) no currentUser routes to auth stage when hasCompletedOnboarding is true', async () => {
    jest.spyOn(safeStorage, 'getItem').mockResolvedValue('true');
    const unsub = startBootstrap();
    await jest.advanceTimersByTimeAsync(5000);
    await Promise.resolve();
    expect(getS().stage).toBe('auth');
    unsub();
  });

  it('(c) one local cache read rejects -> startup still completes via Promise.allSettled', async () => {
    const authMod = require('firebase/auth') as {
      onAuthStateChanged: jest.Mock;
    };
    let authCb: ((u: unknown) => Promise<void>) | undefined;
    authMod.onAuthStateChanged.mockImplementationOnce((_a: unknown, cb: (u: unknown) => Promise<void>) => {
      authCb = cb;
      return jest.fn();
    });
    jest.spyOn(safeStorage, 'getJson').mockRejectedValueOnce(new Error('corrupt cache'));

    const unsub = startBootstrap();
    expect(authCb).toBeDefined();
    await expect(
      authCb!({
        uid: 'u-reject-1',
        email: 'reject@prepassist.in',
        emailVerified: true,
        displayName: 'Reject Cache',
        providerData: [{ providerId: 'password' }],
      }),
    ).resolves.toBeUndefined();
    expect(getS().stage).toBe('app');
    unsub();
  });

  it('(d) onAuthStateChanged never fires -> after 5s timeout stage is NOT null', async () => {
    const authMod = require('firebase/auth') as {
      onAuthStateChanged: jest.Mock;
    };
    authMod.onAuthStateChanged.mockImplementationOnce(() => jest.fn());
    jest.spyOn(safeStorage, 'getItem').mockResolvedValue(null);

    const unsub = startBootstrap();
    expect(getS().stage).toBeNull();
    await jest.advanceTimersByTimeAsync(5000);
    await Promise.resolve();
    expect(getS().stage).not.toBeNull();
    unsub();
  });
});
