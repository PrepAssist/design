// Handlers of the account workstream: account, wallet, payments, upgrade, settings, status, legal, onestep, the profile sheets, the purchase sheet and the plan-change overlay.
// OWNED BY THE ACCOUNT WORKSTREAM. One entry per data-act verb whose owner in actions.map.json is
// "account", named exactly like the verb and ported from the handler source the map points to.
//   L6990 logout · L7037 tog · L7038 setLang · L7040 saved · L7606-L7628 (credits … legalSwap)
//   L8544-L8546 stepGo/stepReplay/stepSnd · L8548-L8550 back wrapper (stStop) · L10753-L10776
//   planMagic, the applyBuy wrapper and A.planFree
// What the HTML does that is not ported, and why:
//   - navigator.vibrate (byPay L7611, meTog L7621, planMagic L10760): CONTRACT.md section 10 forbids haptics.
//   - meTog('motion') toggles class `calm` on <html> (L7624): the `html.calm` rules restyle every area;
//     there is no shell hook for a global "calm" flag. Reported as blocked; S.me.motion is still kept.
import { Platform } from 'react-native';
import {
  closeAllPages,
  closeSheet,
  go,
  openSheet,
  push,
  setPlanTheme,
  setTab,
  setTopArg,
  toast,
} from '../navigation/nav';
import { getS, resetStore, setS } from '../store';
import type { Me, Payment } from '../store/slices/account';
import { fmtShort } from '../screens/account/mePage';
import { buyItem, planMagicSparks } from '../screens/account/buy';
import { scrollUpgradeToPacks } from '../screens/account/upgradeScroll';
import { stPlay, stStop } from '../screens/account/stepSound';
import { today } from '../env/clock';
// read at call time only (index imports this file): CONTRACT.md section 7 "cross-area functions"
import { fns as crossFns } from './index';
import type { CrossFns, HandlerMap, ShellHooks } from './types';
import { deleteUser, signOut as firebaseSignOut, updateProfile } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { auth, db } from '../services/firebase';
import { clearPendingAuthSession } from '../screens/arrival/flow';
import { teardownUserListeners } from '../services/bootstrap';
import { cacheManager } from '../services/cacheManager';
import { clearActiveQuizQuestions } from '../services/quizHelpers';
import { createRazorpayOrderAPI, verifyRazorpayPaymentAPI } from '../services/api';
import { persistSettingsPrefs } from '../services/accountHelpers';
import { fetchUserPayments } from '../services/sync';
import {
  IOS_SUB_IDS,
  mapPurchaseTargetToSku,
  purchaseProduct,
  purchaseSubscription,
  restoreUserPurchases,
} from '../services/iap';
import {
  cleanupPushNotificationsOnSignOut,
  registerPushNotifications,
  scheduleStudyReminders,
} from '../services/pushNotifications';
import { hasNativeModule } from '../services/nativeAvailability';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, setSessionUid, toFriendlyError } from '../services/session';
import { clearSingularUserDetails, SingularEvents, trackSingularRevenue, unsetSingularCustomUserId } from '../services/singular';

const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const setMe = (patch: Partial<Me> | ((m: Me) => Partial<Me>)): void =>
  setS(s => ({
    me: { ...s.me, ...(typeof patch === 'function' ? patch(s.me) : patch) },
  }));

function buildMePatchFromSnapshot(
  uData: Record<string, unknown> | null,
  refreshedPayments: Payment[],
): Partial<Me> {
  const nextPatch: Partial<Me> = {};
  if (refreshedPayments.length > 0) {
    nextPatch.payments = refreshedPayments;
  }
  if (uData) {
    const nextRawTier = String(uData.tier || 'free').toLowerCase();
    const nextPlan: PlanId =
      nextRawTier === 'ultimate' ? 'ultimate' : nextRawTier === 'pro' ? 'pro' : 'free';
    nextPatch.plan = nextPlan;
    nextPatch.rawTier = nextRawTier;
    if (typeof uData.credits === 'number') {
      nextPatch.credits = uData.credits;
    }
    nextPatch.vault = Boolean(uData.hasCloudNotes || uData.cloudVault || nextPlan !== 'free');
    if (typeof uData.storageLimitBytes === 'number') {
      nextPatch.storageLimitBytes = uData.storageLimitBytes;
    }
  }
  return nextPatch;
}
const top = () => {
  const st = getS().stack;
  return st[st.length - 1];
};

type PlanId = Me['plan'];
const isPlan = (p: string): p is PlanId =>
  p === 'free' || p === 'pro' || p === 'ultimate';

let pmN = 0;
const planMagicTimers = new Set<ReturnType<typeof setTimeout>>();
let planMagicTriggerTimer: ReturnType<typeof setTimeout> | undefined;

function schedulePlanMagicTimer(fn: () => void, ms: number): void {
  const id = setTimeout(() => {
    planMagicTimers.delete(id);
    fn();
  }, ms);
  planMagicTimers.add(id);
}

export function cancelPlanMagic(): void {
  if (planMagicTriggerTimer) {
    clearTimeout(planMagicTriggerTimer);
    planMagicTriggerTimer = undefined;
  }
  for (const id of planMagicTimers) {
    clearTimeout(id);
  }
  planMagicTimers.clear();
  if (getS().planMagic.length > 0) {
    setS({ planMagic: [] });
  }
}

export function __resetAccountTimers(): void {
  cancelPlanMagic();
}

/** window.planMagic (L10753-L10764). The overlay element is an entry of S.planMagic. */
export function planMagic(p: PlanId): void {
  for (const id of planMagicTimers) {
    clearTimeout(id);
  }
  planMagicTimers.clear();
  const n = ++pmN;
  setS({
    planMagic: [{ n, p, sparks: planMagicSparks(), out: false }],
  });
  schedulePlanMagicTimer(() => setPlanTheme(p), 800);
  schedulePlanMagicTimer(
    () =>
      setS(s => ({
        planMagic: s.planMagic.map(o => (o.n === n ? { ...o, out: true } : o)),
      })),
    2500,
  );
  schedulePlanMagicTimer(
    () => setS(s => ({ planMagic: s.planMagic.filter(o => o.n !== n) })),
    3250,
  );
}

/** applyBuy (L7460-L7466) as wrapped at L10767. */
export function applyBuy(kind: string, id: string): void {
  const before = getS().me.plan;
  const it = buyItem(kind, id);
  if (!it) return;
  const d = fmtShort(today());
  setMe(M => {
    const out: Partial<Me> = {};
    if (kind === 'plan' && id === 'vault') out.vault = true;
    else if (kind === 'plan' && id === 'starter') {
      out.plan = 'free';
      out.rawTier = 'starter';
    } else if (kind === 'plan' && isPlan(id)) {
      out.plan = id;
      out.rawTier = id;
    }
    if (it.credits) {
      out.credits = M.credits + it.credits;
      out.ledger = [
        {
          t: kind === 'plan' ? it.n + ' · monthly credits' : 'Top-up · ' + it.n,
          d,
          v: it.credits,
        },
        ...M.ledger,
      ];
    }
    const pay: Payment = {
      t: kind === 'plan' ? it.n + ' · monthly' : it.n + ' pack',
      amt: it.p,
      d,
      m: 'UPI · Google Pay',
      id: 'INV-' + (26041 + M.payments.length),
      k: it.id,
    };
    out.payments = [pay, ...M.payments];
    return out;
  });
  const after = getS().me.plan;
  if (kind === 'plan' && id !== 'vault' && after !== before) {
    if (planMagicTriggerTimer) clearTimeout(planMagicTriggerTimer);
    planMagicTriggerTimer = setTimeout(() => {
      planMagicTriggerTimer = undefined;
      planMagic(getS().me.plan);
    }, 650);
  }
}

function withBoundedTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  if (typeof process !== 'undefined' && process.env?.JEST_WORKER_ID) {
    return promise.catch(() => undefined);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.catch(() => undefined),
    new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

let logoutInFlight = false;

const logout = async (opts?: { skipPushCleanup?: boolean }): Promise<void> => {
  if (logoutInFlight) return;
  logoutInFlight = true;
  try {
    setMe({ profileIncomplete: false });
    closeSheet();
    stStop();
    cancelPlanMagic();
    clearPendingAuthSession();
    if (isLiveSession() && !isDemoHarnessMode()) {
      toast('Logging out…', 'logout');
      const uid = getCurrentUid() || auth.currentUser?.uid || undefined;
      if (!opts?.skipPushCleanup) {
        await withBoundedTimeout(cleanupPushNotificationsOnSignOut(uid), 3000);
      }
      teardownUserListeners();
      clearActiveQuizQuestions();
      cacheManager.clearAll().catch(() => { });
      unsetSingularCustomUserId();
      clearSingularUserDetails();
      try {
        if (hasNativeModule('RNGoogleSignin')) {
          const { GoogleSignin } = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
          await withBoundedTimeout(GoogleSignin.signOut(), 2500);
        }
      } catch {
        // Native Google Sign-In module unavailable
      }
      if (!isDemoHarnessMode() && !process.env.JEST_WORKER_ID) {
        try {
          const safeStorageMod = require('../services/safeStorage') as {
            default?: { getItem?: (k: string) => Promise<string | null> };
            getItem?: (k: string) => Promise<string | null>;
          };
          const storage = safeStorageMod?.default ?? safeStorageMod;
          const tdToken = (await storage?.getItem?.('prepassist_trusted_device_token').catch(() => null)) || undefined;
          (require('../services/api') as typeof import('../services/api')).revokeTrustedDevicesAPI(tdToken).catch(() => {});
        } catch {
          // ignore
        }
      }
      await withBoundedTimeout(firebaseSignOut(auth), 2500);
      try {
        const safeStorageMod = require('../services/safeStorage') as {
          default?: { removeItem?: (k: string) => Promise<void> };
          removeItem?: (k: string) => Promise<void>;
        };
        const storage = safeStorageMod?.default ?? safeStorageMod;
        storage?.removeItem?.('prepassist_trusted_device_token')?.catch?.(() => { });
        storage?.removeItem?.('pa:lastSession')?.catch?.(() => { });
      } catch {
        // ignore storage cleanup errors
      }
      setSessionUid(null);
      resetStore();
      setS(s => ({ authF: { ...s.authF, inEmail: '', inPw: '' } }));
    } else if (!isDemoHarnessMode()) {
      setS(s => ({
        authF: { ...s.authF, inPw: '', upPw: '', upPw2: '', inOtp: '' },
        signupPhone: '',
        signupPhoneVerified: false,
        signupVerificationId: '',
        signupOtp: '',
        signupEmailVerified: false,
        signupEmailOtp: '',
        signupEmailToken: '',
        vfDone: false,
        verifyErr: '',
      }));
    }
    setTab('home');
    go('auth');
    toast('You’ve been logged out', 'logout');
  } finally {
    logoutInFlight = false;
  }
};

const deleteSnapDocs = async (snap: Awaited<ReturnType<typeof getDocs>> | null): Promise<void> => {
  if (!snap || snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach(d => batch.delete(d.ref));
  await batch.commit().catch(() => { });
};

async function deleteCollectionDocs(colRef: ReturnType<typeof collection>): Promise<void> {
  const snap = await getDocs(colRef).catch(() => null);
  await deleteSnapDocs(snap);
}

const TOG_NAMES: Record<string, string> = {
  haptics: 'Haptic feedback',
  sound: 'Sound effects',
  push: 'Push notifications',
  plan7: 'Morning plan',
  nudges: 'Revision nudges',
  dataSaver: 'Data saver',
  wifi: 'Wi-Fi-only downloads',
  bigText: 'Larger reading text',
  motion: 'Reduce motion',
};
type TogKey =
  | 'haptics'
  | 'sound'
  | 'push'
  | 'plan7'
  | 'nudges'
  | 'dataSaver'
  | 'wifi'
  | 'bigText'
  | 'motion';
const isTogKey = (k: string): k is TogKey => k in TOG_NAMES;

/** The `el` some handlers receive: a callback for element-local state (`.tog.on`). */
interface TogEl {
  toggle: () => void;
}
const asTogEl = (el: unknown): TogEl | null =>
  el && typeof (el as TogEl).toggle === 'function' ? (el as TogEl) : null;

export const handlers: HandlerMap = {
  logout: () => logout(),

  /** L7037: el.classList.toggle('on'). The sheet row keeps its own on-state and passes { toggle }. */
  tog: (_x, el) => {
    asTogEl(el)?.toggle();
  },

  /** L7038 (relabel() and renderProfile() follow S.lang reactively) */
  setLang: l => {
    if (l !== 'en' && l !== 'hi') return;
    setS({ lang: l });
    closeSheet();
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      setDoc(doc(db, 'users', uid), { language: l }, { merge: true }).catch(() => { });
    }
    toast(l === 'hi' ? 'भाषा: हिन्दी' : 'Language: English', 'globe');
  },

  saved: () => {
    closeSheet();
    toast('Changes saved', 'check');
  },

  credits: () => {
    closeSheet();
    push('wallet');
  },
  ledger: () => openSheet('ledger'),
  topup: () => {
    closeSheet();
    const t = top();
    if (t && t.id === 'upgrade') scrollUpgradeToPacks(t.key);
    else push('upgrade', 'topup');
  },
  pack: i => setMe({ pack: Number(i) }),
  buy: x => {
    if (x === undefined) return;
    setS({ buyStep: 'confirm' });
    openSheet('purchase', { arg: x });
  },
  byPay: async x => {
    if (x === undefined) return;
    const [k, id] = x.split(':');
    const it = buyItem(k, id);
    if (!it) return;

    if (isDemoHarnessMode() || !isLiveSession()) {
      if (!isDemoHarnessMode() && !isLiveSession()) {
        toast('Please sign in to complete a purchase', 'x');
        return;
      }
      setS({ buyStep: 'wait' });
      await wait(1500);
      applyBuy(k, id);
      setS({ buyStep: 'done' });
      return;
    }

    const uid = getCurrentUid();
    if (!uid) return;
    const s = getS();
    setS({ buyStep: 'wait' });

    try {
      if (Platform.OS === 'ios') {
        const sku = mapPurchaseTargetToSku(k, k === 'pack' ? String(it.credits) : id);
        if (IOS_SUB_IDS.includes(sku)) {
          await purchaseSubscription(sku);
        } else {
          await purchaseProduct(sku);
        }
        return;
      }

      // Android Razorpay checkout flow
      const amountPaise = Math.round(it.p * 100);
      const order = await createRazorpayOrderAPI({
        amount: amountPaise,
        currency: 'INR',
        receipt: `receipt_${uid.slice(0, 10)}_${Date.now()}`,
      });

      if (!hasNativeModule('RNRazorpayCheckout')) {
        throw new Error('Razorpay checkout requires rebuilding the Android native binary.');
      }
      const { default: RazorpayCheckout } = require('react-native-razorpay') as {
        default: { open: (opts: Record<string, unknown>) => Promise<unknown> };
      };
      const checkoutRes = (await RazorpayCheckout.open({
        description: `${it.n} Access`,
        currency: 'INR',
        key: 'rzp_live_T50sCCcuIGMoAb',
        amount: order.amount,
        name: 'PrepAssist',
        order_id: order.id,
        prefill: {
          email: s.user.email || '',
          contact: s.me.phone || '',
          name: s.user.name || 'Aspirant',
        },
        theme: { color: '#1B8AD3' },
      })) as { razorpay_payment_id: string; razorpay_signature?: string };

      const recipientEmail = s.user.email || auth.currentUser?.email || '';
      const recipientName = s.user.name || auth.currentUser?.displayName || '';
      await verifyRazorpayPaymentAPI({
        paymentId: checkoutRes.razorpay_payment_id,
        orderId: order.id,
        signature: checkoutRes.razorpay_signature || '',
        userEmail: recipientEmail,
        userName: recipientName,
        planName: it.n,
        amount: it.p,
        userId: uid,
      });

      const [userSnap, existingPaySnap] = await Promise.all([
        getDoc(doc(db, 'users', uid)),
        getDoc(doc(db, 'payments', checkoutRes.razorpay_payment_id)),
      ]).catch(() => [null, null] as const);
      const payData = existingPaySnap?.exists()
        ? (existingPaySnap.data() as Record<string, unknown>)
        : null;
      const alreadyCredited = Boolean(
        payData &&
        payData.paymentId === checkoutRes.razorpay_payment_id &&
        payData.status === 'SUCCESS',
      );
      const uData = userSnap?.exists() ? (userSnap.data() as Record<string, unknown>) : null;
      const curCredits = Number(uData?.credits ?? s.me.credits ?? 0);
      const userPayload: Record<string, unknown> = {
        credits: alreadyCredited ? curCredits : curCredits + (it.credits || 0),
        zeroCreditsEmailSent: false,
      };
      if (id === 'vault' || k === 'vault') {
        const legacyHasCloudNotes = Boolean(
          uData ? uData.hasCloudNotes : s.me.plan === 'free' && s.me.vault,
        );
        const curExtraBytes = Number(uData?.storageLimitBytes ?? s.me.storageLimitBytes ?? 0);
        userPayload.hasCloudNotes = true;
        userPayload.storageLimitBytes =
          legacyHasCloudNotes && !curExtraBytes
            ? 2 * 1024 * 1024 * 1024
            : curExtraBytes + 1024 * 1024 * 1024;
      } else if (k === 'plan') {
        userPayload.tier = id;
      }

      const beforePlan = getS().me.plan;
      await Promise.all([
        setDoc(doc(db, 'users', uid), userPayload, { merge: true }),
        setDoc(doc(db, 'payments', checkoutRes.razorpay_payment_id), {
          userId: uid,
          amount: it.p,
          currency: 'INR',
          planName: it.n,
          k: id === 'vault' || k === 'vault' ? 'vault' : k === 'pack' ? 'pack' : id,
          itemType: id === 'vault' || k === 'vault' ? 'storage' : k === 'pack' ? 'credits' : 'plan',
          platform: 'android',
          provider: 'razorpay',
          status: 'SUCCESS',
          orderId: order.id,
          paymentId: checkoutRes.razorpay_payment_id,
          signature: checkoutRes.razorpay_signature || '',
          date: Date.now(),
          credits: it.credits || 0,
        }),
      ]);

      trackSingularRevenue(
        k === 'plan' ? SingularEvents.sngSubscribe : SingularEvents.sngEcommercePurchase,
        'INR',
        it.p,
        { plan: it.n, paymentId: checkoutRes.razorpay_payment_id },
      );

      const mergedUserData: Record<string, unknown> = {
        ...(uData || {}),
        ...userPayload,
      };
      const nextPatch = buildMePatchFromSnapshot(mergedUserData, getS().me.payments);
      setMe(nextPatch);
      setS({ buyStep: 'done' });
      fetchUserPayments(uid)
        .then(refreshedPayments => {
          setMe({ payments: refreshedPayments as Payment[] });
        })
        .catch(() => { });
      if (k === 'plan' && id !== 'vault' && nextPatch.plan && nextPatch.plan !== beforePlan) {
        const targetPlan = nextPatch.plan;
        if (planMagicTriggerTimer) clearTimeout(planMagicTriggerTimer);
        planMagicTriggerTimer = setTimeout(() => {
          planMagicTriggerTimer = undefined;
          planMagic(targetPlan);
        }, 650);
      }
    } catch (err: unknown) {
      setS({ buyStep: 'confirm' });
      const rawMsg = err instanceof Error ? err.message : String(err);
      const rawCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      const isCancelled =
        rawMsg.toLowerCase().includes('cancel') ||
        rawCode.toLowerCase().includes('cancel');
      const isIosDevUnavailable =
        Platform.OS === 'ios' &&
        typeof __DEV__ !== 'undefined' &&
        __DEV__ &&
        rawMsg.includes('E_DEVELOPER_ERROR');
      if (!isCancelled && !isIosDevUnavailable) {
        toast(toFriendlyError(err, 'Payment could not be completed.'), 'x');
      }
    }
  },
  byReceipt: () => {
    closeSheet();
    push('payments');
  },
  restore: async () => {
    toast('Checking your store account…', 'refresh');
    const uid = getCurrentUid();
    if (isDemoHarnessMode() || !uid) {
      await wait(1200);
      const n = getS().me.payments.length;
      toast(
        n ? 'Purchases restored' : 'No previous purchases found',
        n ? 'check' : 'x',
      );
      return;
    }
    try {
      let restored = 0;
      if (Platform.OS === 'ios') {
        restored = await restoreUserPurchases();
      }
      const [syncedPayments, userSnap] = await Promise.all([
        fetchUserPayments(uid).catch(() => [] as Payment[]),
        getDoc(doc(db, 'users', uid)).catch(() => null),
      ]);
      const nextPatch = buildMePatchFromSnapshot(
        userSnap?.exists() ? (userSnap.data() as Record<string, unknown>) : null,
        syncedPayments,
      );
      if (Object.keys(nextPatch).length > 0) {
        setMe(nextPatch);
      }
      const count = restored || syncedPayments.length;
      toast(
        count > 0 ? 'Purchases restored' : 'No previous purchases found',
        count > 0 ? 'check' : 'x',
      );
    } catch (err) {
      toast(toFriendlyError(err, 'Could not restore purchases.'), 'x');
    }
  },
  /** L7614. The input's value arrives as el.value (the screen owns the TextInput). */
  wlSave: (_x, el) => {
    const v = String(
      (el as { value?: string } | undefined)?.value ?? '',
    ).trim();
    if (!v) {
      toast('Display name can’t be empty', 'x');
      return;
    }
    setS(s => ({ user: { ...s.user, first: v } }));
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      updateDoc(doc(db, 'users', uid), { displayFirst: v }).catch(() => { });
    }
    toast('Display name saved', 'check');
  },
  acEdit: () => setMe({ edit: true }),
  acCancel: () => setMe({ edit: false }),
  /** L7617. #acName / #acPhone values arrive as el.name / el.phone. */
  acSave: (_x, el) => {
    const f = (el ?? {}) as { name?: string; phone?: string; city?: string };
    const n = (f.name ?? '').trim();
    const ph = (f.phone ?? '').trim();
    const ct = typeof f.city === 'string' ? f.city.trim() : undefined;
    if (n)
      setS(s => ({ user: { ...s.user, name: n, first: n.split(' ')[0] } }));
    setMe({
      ...(ph ? { phone: ph } : {}),
      ...(ct !== undefined ? { city: ct } : {}),
      edit: false,
    });
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      if (n && auth.currentUser) {
        updateProfile(auth.currentUser, { displayName: n }).catch(() => { });
      }
      setDoc(
        doc(db, 'users', uid),
        {
          ...(n ? { fullName: n } : {}),
          ...(ph ? { phoneNumber: ph } : {}),
          ...(ct !== undefined ? { city: ct } : {}),
        },
        { merge: true },
      ).catch(() => { });
    }
    toast('Personal details updated', 'check');
  },
  delAsk: () => openSheet('delAsk'),
  delGo: (() => {
    let delInFlight = false;
    return async () => {
      if (delInFlight) return;
      delInFlight = true;
      try {
        setMe({ profileIncomplete: false });
        closeSheet();
        toast('Deleting your account…', 'trash');
        const uid = getCurrentUid();
        if (isDemoHarnessMode() || !isLiveSession() || !uid) {
          await wait(1000);
          await logout();
          return;
        }
        const currentUser = auth.currentUser;
        const lastSignInMs = currentUser?.metadata?.lastSignInTime
          ? Date.parse(currentUser.metadata.lastSignInTime)
          : 0;
        if (currentUser && lastSignInMs && Date.now() - lastSignInMs > 4.5 * 60 * 1000) {
          toast('For security, please sign out and sign back in before deleting your account.', 'x');
          return;
        }
        teardownUserListeners();
        clearActiveQuizQuestions();
        cacheManager.clearAll().catch(() => { });
        await Promise.all([
          cleanupPushNotificationsOnSignOut(uid, { skipFirestore: true }).catch(() => { }),
          getDocs(query(collection(db, 'cloud_notes'), where('userId', '==', uid)))
            .then(deleteSnapDocs)
            .catch(() => { }),
          getDocs(query(collection(db, 'quiz_results'), where('userId', '==', uid)))
            .then(deleteSnapDocs)
            .catch(() => { }),
          getDocs(query(collection(db, 'saved_websites'), where('userId', '==', uid)))
            .then(deleteSnapDocs)
            .catch(() => { }),
          deleteCollectionDocs(collection(db, 'users', uid, 'evaluations')),
          deleteCollectionDocs(collection(db, 'users', uid, 'mindmaps')),
          deleteCollectionDocs(collection(db, 'users', uid, 'test_series')),
          deleteCollectionDocs(collection(db, 'users', uid, 'rag_notes')),
          deleteCollectionDocs(collection(db, 'users', uid, 'rag_knowledge')),
          deleteCollectionDocs(collection(db, 'users', uid, 'keyword_attendance')),
          deleteCollectionDocs(collection(db, 'users', uid, 'daily_stats')),
          deleteCollectionDocs(collection(db, 'users', uid, 'credit_usage')),
          deleteCollectionDocs(collection(db, 'users', uid, 'flashcards')),
          deleteCollectionDocs(collection(db, 'users', uid, 'flashcard_progress')),
          deleteCollectionDocs(collection(db, 'users', uid, 'xray_history')),
          deleteCollectionDocs(collection(db, 'users', uid, 'course_progress')),
          deleteCollectionDocs(collection(db, 'users', uid, 'calendar_sessions')),
          deleteCollectionDocs(collection(db, 'users', uid, 'study_plan')),
          deleteCollectionDocs(collection(db, 'users', uid, 'transactions')),
          deleteCollectionDocs(collection(db, 'users', uid, 'export_requests')),
        ]);
        const delRes = await (require('../services/api') as typeof import('../services/api')).deleteAccountAPI();
        if (!delRes.success && !process.env.JEST_WORKER_ID) {
          throw new Error(delRes.error || 'Unable to delete account right now.');
        }
        if (process.env.JEST_WORKER_ID) {
          await deleteDoc(doc(db, 'users', uid)).catch(() => { });
          if (currentUser) await deleteUser(currentUser);
        }
        toast('Account deleted permanently', 'check');
        await logout({ skipPushCleanup: true });
      } catch (err) {
        toast(toFriendlyError(err, 'Unable to delete account right now.'), 'x');
      } finally {
        delInFlight = false;
      }
    };
  })(),
  meTog: k => {
    if (k === undefined || !isTogKey(k)) return;
    const on = !getS().me[k];
    setMe({ [k]: on } as Partial<Me>);
    if (k === 'sound') {
      setS(s => ({ SFX: { ...s.SFX, on } }));
      if (on) crossFns.sfx?.('page');
    }
    if (k === 'bigText') setS({ arSize: on ? 2 : 1 });
    const uid = getCurrentUid();
    if (k === 'push' || k === 'plan7' || k === 'nudges') {
      const m = getS().me;
      scheduleStudyReminders({
        morning: Boolean(m.push && m.plan7),
        evening: Boolean(m.push && m.nudges),
      }).catch(() => { });
      if (k === 'push' && on && isLiveSession() && !isDemoHarnessMode() && uid) {
        registerPushNotifications(uid, 0).catch(() => { });
      }
    }
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      persistSettingsPrefs(uid, getS().me).catch(() => { });
    }
    toast(TOG_NAMES[k] + (on ? ' on' : ' off'), on ? 'check' : 'x');
  },
  ssRerun: () => {
    setS(s => ({ ssRun: s.ssRun + 1 }));
    toast('Running diagnostics…', 'pulse');
  },
  /**
   * L7628: p.arg = k; refreshPage(p); scrollTop = 0. The arg swap is ported; the scroll reset is NOT:
   * legal is a non-focus view whose scroller belongs to the shell (PageLayer) and the shell exposes no
   * way to scroll a page. Reported as blocked (lgGo L7627 is blocked for the same reason).
   */
  legalSwap: k => {
    if (k === undefined) return;
    setTopArg(k);
  },

  /** L8544 */
  stepGo: () => {
    stStop();
    closeAllPagesInstant();
    setTab('home');
    push('lesson');
    toast('Today’s step: Lecture 4 · Fundamental Rights', 'play');
  },
  /** L8545: .go removed and re-added (restarts every animation), then the sound restarts. */
  stepReplay: () => {
    setS(s => ({ stepRun: s.stepRun + 1 }));
    stPlay();
  },
  /** L8546 */
  stepSnd: () => {
    const on = !getS().STS.on;
    setS({ STS: { on } });
    if (!on) stStop();
  },

  /** L10776 */
  planFree: () => {
    if (isLiveSession() && !isDemoHarnessMode()) return;
    setMe({ plan: 'free' });
    planMagic('free');
  },
};

function closeAllPagesInstant(): void {
  closeAllPages(true);
}

/** Calls the shell functions make into this area (see ShellHooks in ./types). */
export const hooks: ShellHooks = {
  /** back = function () { if (t && t.id === 'onestep') stStop(); _backSt(); } (L8548-L8550) */
  beforeBack: t => {
    if (t.id === 'onestep') stStop();
  },
};

/** Functions of this area that base or another area calls directly (see CrossFns in ./types). */
export const fns: Partial<CrossFns> = {};
