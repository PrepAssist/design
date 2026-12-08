import React from 'react';
import ReactTestRenderer, { act as testAct } from 'react-test-renderer';
import { getS, setS } from '../store';
import {
  clearPendingSharePayload,
  dismissShareIntent,
  getPendingSharePayload,
  handleIncomingSharePayload,
  markShareDispatched,
  resetShareIntentState,
  setProfileCheckResolved,
  type SharePayload,
} from './shareIntent';

jest.mock('../screens/library/vault/vlActions', () => ({
  consumeVaultShareIntent: jest.fn(() => true),
}));

jest.mock('../screens/library/xray/x4Actions', () => ({
  consumeXrayShareIntent: jest.fn(() => true),
}));

import ShareIntentSheet from '../sheets/library/ShareIntentSheet';

describe('Android Share Intent end-to-end flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetShareIntentState();
    setS({
      stage: 'app',
      sheet: { n: 0, key: null, arg: undefined, tall: false, on: false },
      stack: [],
      layer: [],
      me: {
        ...getS().me,
        plan: 'pro',
        vault: true,
        profileIncomplete: false,
      },
    });
  });

  test('allows re-sharing the same PDF after dispatch while blocking rapid duplicate triggers', () => {
    const pdfPayload: SharePayload = {
      type: 'document',
      files: [
        {
          uri: 'file:///data/user/0/com.prepassist.app/cache/shared_files/polity.pdf',
          name: 'polity.pdf',
          mimeType: 'application/pdf',
          size: 240_000,
        },
      ],
    };

    handleIncomingSharePayload(pdfPayload);
    expect(getS().sheet.key).toBe('shareIntent');
    expect(getS().sheet.on).toBe(true);
    const firstSheetN = getS().sheet.n;

    // Duplicate event within 2s window (e.g. AppState active + onShareIntentReceived) is deduped
    handleIncomingSharePayload(pdfPayload);
    expect(getS().sheet.n).toBe(firstSheetN);

    // User dispatches to a destination (closes shareIntent sheet), then re-shares the exact same PDF again
    markShareDispatched();
    setS(s => ({ sheet: { ...s.sheet, on: false } }));
    expect(getPendingSharePayload()).toBeNull();

    handleIncomingSharePayload(pdfPayload);
    expect(getS().sheet.key).toBe('shareIntent');
    expect(getS().sheet.on).toBe(true);
    expect(getS().sheet.n).toBeGreaterThan(firstSheetN);

    // Dismissing also allows re-sharing immediately
    dismissShareIntent();
    handleIncomingSharePayload(pdfPayload);
    expect(getPendingSharePayload()?.files?.[0]?.name).toBe('polity.pdf');
    clearPendingSharePayload();
  });

  test('defers share during pre-login / unresolved profile check and resumes when resolved', () => {
    const linkPayload: SharePayload = {
      type: 'link',
      url: 'https://www.thehindu.com/news/national/article123.ece',
      text: 'https://www.thehindu.com/news/national/article123.ece',
    };

    setS({ stage: 'auth' });
    setProfileCheckResolved(false);
    handleIncomingSharePayload(linkPayload);

    expect(getS().sheet.key).not.toBe('shareIntent');
    expect(getPendingSharePayload()?.url).toBe(linkPayload.url);

    // Moving to app while profileCheckResolved is still false stays deferred
    setS({ stage: 'app' });
    expect(getS().sheet.key).not.toBe('shareIntent');

    // Resolving profile check automatically opens ShareIntentSheet
    setProfileCheckResolved(true);
    expect(getS().sheet.key).toBe('shareIntent');
    expect(getS().sheet.on).toBe(true);
  });

  test('prioritizes shared PDF/image file over caption URL in ShareIntentSheet', () => {
    const mixedPayload: SharePayload = {
      type: 'document',
      text: 'Shared via Telegram https://t.me/upsc_channel/42',
      url: 'https://t.me/upsc_channel/42',
      files: [
        {
          uri: 'file:///cache/shared_files/budget_2026.pdf',
          name: 'budget_2026.pdf',
          mimeType: 'application/pdf',
          size: 512_000,
        },
      ],
    };

    handleIncomingSharePayload(mixedPayload);
    let tree!: ReactTestRenderer.ReactTestRenderer;
    testAct(() => {
      tree = ReactTestRenderer.create(React.createElement(ShareIntentSheet, { arg: undefined }));
    });

    // Must render PDF options (X-Ray, Notes, Test Series, Split, Cloud Vault) and NOT Saved Articles
    expect(tree.root.findAllByProps({ testID: 'sheet.shareIntent.opt.xray-pdf' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'sheet.shareIntent.opt.notes-single-pdf' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'sheet.shareIntent.opt.cloud-vault-pdf' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'sheet.shareIntent.opt.saved-articles' }).length).toBe(0);

    testAct(() => {
      tree.unmount();
    });
  });

  test('hides Cloud Vault share option for Free users without vault unlock and switches to noteNew cleanly', () => {
    setS({
      me: { ...getS().me, plan: 'free', vault: false },
    });

    const pdfPayload: SharePayload = {
      type: 'document',
      files: [
        {
          uri: 'file:///cache/shared_files/laxmikanth.pdf',
          name: 'laxmikanth.pdf',
          mimeType: 'application/pdf',
          size: 120_000,
        },
      ],
    };

    handleIncomingSharePayload(pdfPayload);
    let tree!: ReactTestRenderer.ReactTestRenderer;
    testAct(() => {
      tree = ReactTestRenderer.create(React.createElement(ShareIntentSheet, { arg: undefined }));
    });

    expect(tree.root.findAllByProps({ testID: 'sheet.shareIntent.opt.cloud-vault-pdf' }).length).toBe(0);
    const notesBtn = tree.root.findByProps({ testID: 'sheet.shareIntent.opt.notes-single-pdf' });

    testAct(() => {
      notesBtn.props.onPress();
    });

    expect(getS().sheet.key).toBe('noteNew');
    expect(getS().nn?.file).toBe('laxmikanth.pdf');
    expect(getS().nn?.mode).toBe('pdf');

    testAct(() => {
      tree.unmount();
    });
  });
});
