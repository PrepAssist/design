import { Linking } from 'react-native';
import { doc, setDoc } from 'firebase/firestore';
import { toast } from '../navigation/nav';
import { getS, setS } from '../store';
import type { Me, Payment } from '../store/slices/account';
import { cacheManager } from './cacheManager';
import { auth, db } from './firebase';
import { generateStudyReportPdf } from './generate-pdf';
import { safeFs } from './safeFs';
import safeStorage from './safeStorage';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from './session';
import { openPdfNative } from './shareIntent';

export async function persistSettingsPrefs(uid: string, me: Me): Promise<void> {
  const prefs: Record<string, unknown> = {
    haptics: me.haptics,
    sound: me.sound,
    push: me.push,
    plan7: me.plan7,
    nudges: me.nudges,
    dataSaver: me.dataSaver,
    wifi: me.wifi,
    motion: me.motion,
    bigText: me.bigText,
    arSize: getS().arSize,
  };
  if (me.studyGoal !== undefined) prefs.studyGoal = me.studyGoal;
  if (me.preferredPaper !== undefined) prefs.preferredPaper = me.preferredPaper;
  if (me.weeklySummary !== undefined) prefs.weeklySummary = me.weeklySummary;
  if (me.quietHours !== undefined) prefs.quietHours = me.quietHours;
  if (me.darkMode !== undefined) prefs.darkMode = me.darkMode;
  if (me.privacyImprove !== undefined) prefs.privacyImprove = me.privacyImprove;
  if (me.privacyLeaderboard !== undefined) prefs.privacyLeaderboard = me.privacyLeaderboard;
  if (me.privacyRecs !== undefined) prefs.privacyRecs = me.privacyRecs;
  if (me.readArticleIds !== undefined) prefs.readArticleIds = me.readArticleIds;
  await safeStorage.setJson(`prepassist_settings_${uid}`, prefs).catch(() => {});
  await setDoc(doc(db, 'users', uid), { preferences: prefs }, { merge: true }).catch(() => {});
}

export type ExtraPrefKey =
  | 'studyGoal'
  | 'preferredPaper'
  | 'weeklySummary'
  | 'quietHours'
  | 'darkMode'
  | 'privacyImprove'
  | 'privacyLeaderboard'
  | 'privacyRecs';

export function persistPreferenceValue(key: ExtraPrefKey, val: string | boolean): void {
  setS(s => ({ me: { ...s.me, [key]: val } }));
  const uid = getCurrentUid();
  if (isLiveSession() && !isDemoHarnessMode() && uid) {
    persistSettingsPrefs(uid, getS().me).catch(() => {});
  }
  if (key === 'studyGoal') toast(`Daily study goal: ${val}`, 'check');
  else if (key === 'preferredPaper') toast(`Newspaper source: ${val}`, 'check');
}

export function formatCacheBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function clearOfflineAppCache(variant: 'screen' | 'sheet' = 'screen'): Promise<void> {
  if (isDemoHarnessMode() || !isLiveSession()) {
    toast(variant === 'sheet' ? 'Cache cleared · 312 MB freed' : 'Cleared · 312 MB freed', 'check');
    return;
  }
  await cacheManager.clearAll().catch(() => {});
  if (safeFs.isAvailable() && safeFs.CachesDirectoryPath) {
    await safeFs.unlink(`${safeFs.CachesDirectoryPath}/app_cache`).catch(() => {});
  }
  toast('Offline cache cleared', 'check');
}

export async function requestUserDataExport(): Promise<void> {
  const uid = getCurrentUid();
  if (!isLiveSession() || isDemoHarnessMode() || !uid) {
    toast('We’ll email your data export within 24 hours', 'mail');
    return;
  }
  try {
    const email = getS().user.email || auth.currentUser?.email || '';
    await setDoc(doc(db, 'users', uid, 'export_requests', `exp_${Date.now()}`), {
      userId: uid,
      email,
      status: 'requested',
      createdAt: Date.now(),
    });
    toast('Data export requested · check your email within 24h', 'check');
  } catch (err) {
    toast(toFriendlyError(err, 'Could not request data export.'), 'x');
  }
}

export function downloadPaymentInvoice(p: Payment): void {
  if (!isLiveSession() || isDemoHarnessMode()) {
    toast(`Invoice ${p.id} saved to Downloads`, 'check');
    return;
  }
  toast('Generating PDF invoice…', null);
  generateStudyReportPdf({
    title: `PrepAssist Invoice ${p.id}`,
    subject: 'BILLING RECEIPT',
    badge: 'PAID RECEIPT',
    summary: `Payment Reference: ${p.id} · Date: ${p.d} · Method: ${p.m}`,
    bodyMarkdown: `## Tax Invoice & Payment Receipt\n\n- **Item:** ${p.t}\n- **Amount Paid:** INR ${p.amt}\n- **Transaction ID:** ${p.id}\n- **Payment Date:** ${p.d}\n- **Payment Method:** ${p.m}\n- **Status:** Paid & Verified\n`,
  })
    .then(filePath => {
      if (filePath) {
        toast(`Invoice ${p.id} saved`, 'check');
        openPdfNative(filePath, `Invoice ${p.id}`).catch(() => {});
      } else {
        toast('Could not create PDF invoice.', 'x');
      }
    })
    .catch(() => toast('Could not export invoice.', 'x'));
}

export function downloadPaymentInvoiceById(id: string): void {
  const pay = getS().me.payments.find(p => p.id === id);
  if (pay) {
    downloadPaymentInvoice(pay);
    return;
  }
  toast('Invoice downloaded', 'check');
}

export function openSupportContact(): void {
  if (!isLiveSession() || isDemoHarnessMode()) {
    toast('Support chat would open here', null);
    return;
  }
  Linking.openURL('https://prepassist.in/support').catch(() =>
    Linking.openURL('mailto:support@prepassist.in').catch(() =>
      toast('Email support@prepassist.in for help', 'mail'),
    ),
  );
}
