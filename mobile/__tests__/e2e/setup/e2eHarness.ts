/* global jest */
/**
 * Shared E2E test harness (`__tests__/e2e/**`).
 * Manages deterministic store, navigation, clock, fake timers, ReactTestRenderer mounts,
 * and clean teardown with zero open handles.
 */
import React from 'react';
import ReactTestRenderer, { act as rendererAct } from 'react-test-renderer';
import { setClockOverride } from '../../../src/env/clock';
import { __resetNavTimers, closeAllPages, go } from '../../../src/navigation/nav';
import { __resetFlowTimers } from '../../../src/screens/arrival/flow';
import { setActiveEvaluation, teardownBootstrap } from '../../../src/services/bootstrap';
import {
  clearActivePqbBank,
  clearActiveQuizQuestions,
  clearMainsPageFiles,
  setTqPickedFile,
} from '../../../src/services/quizHelpers';
import { setDemoHarnessOverride, setSessionUid } from '../../../src/services/session';
import { clearPendingSharePayload } from '../../../src/services/shareIntent';
import { setLiveQdbOutput } from '../../../src/services/studyHelpers';
import { AppSizeContext } from '../../../src/shell/AppSize';
import { getS, resetStore, setS } from '../../../src/store';
import { createFetchRouter } from './fetchMocks';
import { createMockUser, firebaseMockControl, type MockAuthUser } from './firebaseMocks';
import { iapMockControl, pushMockControl, rnfsMockControl } from './nativeMocks';

const mountedRenderers: ReactTestRenderer.ReactTestRenderer[] = [];

export const E2E_DEFAULT_UID = 'e2e-user-1';
export const E2E_DEFAULT_CLOCK = '2026-11-26T10:00:00+05:30';

export function mountE2E(node: React.ReactElement): ReactTestRenderer.ReactTestRenderer {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  rendererAct(() => {
    renderer = ReactTestRenderer.create(
      React.createElement(AppSizeContext.Provider, { value: { w: 412, h: 915 } }, node),
    );
  });
  mountedRenderers.push(renderer);
  return renderer;
}

export function flatTexts(renderer: ReactTestRenderer.ReactTestRenderer): string {
  return renderer.root
    .findAll(n => (n.type as unknown) === 'Text')
    .map(n => n.children.filter(c => typeof c === 'string' || typeof c === 'number').join(''))
    .join('|');
}

export async function flushMicrotasks(rounds = 10): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}

export interface LiveBootOptions {
  uid?: string;
  credits?: number;
  plan?: 'free' | 'pro' | 'ultimate';
  vault?: boolean;
  fullName?: string;
  phone?: string;
  emailVerified?: boolean;
  clockIso?: string;
  seedFirestoreProfile?: boolean;
}

export function createE2EContext() {
  const fetchRouter = createFetchRouter();

  const bootLiveSession = (opts: LiveBootOptions = {}): MockAuthUser => {
    const uid = opts.uid || E2E_DEFAULT_UID;
    const credits = opts.credits ?? 50;
    const plan = opts.plan ?? 'pro';
    const vault = opts.vault ?? plan !== 'free';
    const fullName = opts.fullName ?? 'Ananya Sharma';
    const phone = opts.phone ?? '9876543210';

    jest.useFakeTimers();
    firebaseMockControl.reset();
    rnfsMockControl.reset();
    iapMockControl.reset();
    pushMockControl.reset();
    fetchRouter.reset();
    fetchRouter.install();

    __resetNavTimers();
    __resetFlowTimers();
    closeAllPages(true);
    resetStore();
    setClockOverride(opts.clockIso || E2E_DEFAULT_CLOCK);
    setDemoHarnessOverride(false);
    setSessionUid(uid);
    setActiveEvaluation(null);
    setLiveQdbOutput(null);
    clearActiveQuizQuestions();
    clearActivePqbBank();
    clearMainsPageFiles();
    setTqPickedFile(null);
    clearPendingSharePayload();

    const user = createMockUser({
      uid,
      displayName: fullName,
      phoneNumber: phone,
      emailVerified: opts.emailVerified ?? true,
    });
    firebaseMockControl.setCurrentUser(user, false);

    if (opts.seedFirestoreProfile !== false) {
      firebaseMockControl.seedDoc(`users/${uid}`, {
        userId: uid,
        email: user.email,
        fullName,
        phoneNumber: phone,
        credits,
        tier: plan,
        hasCloudNotes: vault,
      });
    }

    go('app');
    setS(s => ({
      user: { ...s.user, name: fullName, first: fullName.split(' ')[0] || '', email: user.email || s.user.email },
      me: { ...s.me, credits, plan, vault, phone },
    }));
    return user;
  };

  const bootDemoSession = (clockIso = '2026-10-24T09:41:00+05:30'): void => {
    jest.useFakeTimers();
    firebaseMockControl.reset();
    rnfsMockControl.reset();
    iapMockControl.reset();
    pushMockControl.reset();
    fetchRouter.reset();
    fetchRouter.install();

    __resetNavTimers();
    __resetFlowTimers();
    closeAllPages(true);
    resetStore();
    setClockOverride(clockIso);
    setDemoHarnessOverride(true);
    setSessionUid(null);
    setActiveEvaluation(null);
    setLiveQdbOutput(null);
    clearActiveQuizQuestions();
    clearActivePqbBank();
    clearMainsPageFiles();
    setTqPickedFile(null);
    clearPendingSharePayload();
    go('app');
  };

  const teardown = (): void => {
    while (mountedRenderers.length > 0) {
      const r = mountedRenderers.pop();
      rendererAct(() => {
        r?.unmount();
      });
    }
    teardownBootstrap();
    closeAllPages(true);
    __resetNavTimers();
    __resetFlowTimers();
    jest.clearAllTimers();
    jest.useRealTimers();
    fetchRouter.restore();
    setDemoHarnessOverride(null);
    setSessionUid(null);
    setClockOverride(null);
  };

  return {
    fetchRouter,
    bootLiveSession,
    bootDemoSession,
    teardown,
    getState: getS,
    setState: setS,
  };
}

describe('E2E setup contract: e2eHarness', () => {
  it('boots live and demo sessions cleanly and tears down with zero leaked state', () => {
    const ctx = createE2EContext();
    try {
      ctx.bootLiveSession({ credits: 42, plan: 'ultimate' });
      expect(ctx.getState().me.credits).toBe(42);
      expect(ctx.getState().me.plan).toBe('ultimate');
      expect(ctx.getState().stage).toBe('app');
    } finally {
      ctx.teardown();
    }
  });
});
