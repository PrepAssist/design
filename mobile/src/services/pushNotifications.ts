import { Linking, Platform } from 'react-native';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { go, openSheet, pushRaw, setTab } from '../navigation/nav';
import { isSheetKey, isTab, isViewId, SHEET_TALL, type SheetKey, type Stage, type TabId, type ViewId } from '../navigation/routes';
import { getS } from '../store';
import { auth, db } from './firebase';
import { hasNativeModule } from './nativeAvailability';

type NotifeeSdk = typeof import('@notifee/react-native');
type MessagingModule = typeof import('@react-native-firebase/messaging');
type MessagingInstance = ReturnType<MessagingModule['getMessaging']>;

export type NotificationRouteAction =
  | { type: 'go'; stage: Stage }
  | { type: 'setTab'; tab: TabId }
  | { type: 'push'; view: ViewId; arg?: string }
  | { type: 'openSheet'; sheet: SheetKey; arg?: string; tall?: boolean };

export const VALID_SCREENS = new Set<string>([
  'Index',
  'Login',
  'Onboarding',
  'VerifyEmail',
  'Tabs',
  'Account',
  'AiMentor',
  'Articles',
  'Calendar',
  'CloudVault',
  'CreditLedger',
  'CurrentAffairs',
  'EvaluateMains',
  'MainsBank',
  'Mindmaps',
  'Notes',
  'PaymentSuccess',
  'Payments',
  'PdfQuiz',
  'Pricing',
  'PrivacyPolicy',
  'Profile',
  'Progress',
  'QuestionBank',
  'QuizSession',
  'RagNotes',
  'RawNotes',
  'Settings',
  'Telemetry',
  'TermsAndConditions',
  'Upgrade',
  'Version',
  'WeakAreas',
  'Xray',
  'VaultChatSession',
  'MainsResultDetail',
]);

const SLUG_TO_SCREEN: Readonly<Record<string, string>> = {
  'current-affairs': 'CurrentAffairs',
  currentaffairs: 'CurrentAffairs',
  'pdf-quiz': 'PdfQuiz',
  pdfquiz: 'PdfQuiz',
  'evaluate-mains': 'EvaluateMains',
  'ai-mentor': 'AiMentor',
  aimentor: 'AiMentor',
  'cloud-vault': 'CloudVault',
  cloudvault: 'CloudVault',
  'mains-bank': 'MainsBank',
  mainsbank: 'MainsBank',
  'question-bank': 'QuestionBank',
  questionbank: 'QuestionBank',
  pricing: 'Pricing',
  upgrade: 'Pricing',
  articles: 'Articles',
  notes: 'Notes',
  progress: 'Progress',
  calendar: 'Calendar',
};

const SCREEN_TO_ACTION: Readonly<Record<string, NotificationRouteAction>> = {
  Index: { type: 'go', stage: 'book' },
  Login: { type: 'go', stage: 'auth' },
  Onboarding: { type: 'go', stage: 'intro' },
  VerifyEmail: { type: 'go', stage: 'verify' },
  Tabs: { type: 'go', stage: 'app' },
  Account: { type: 'push', view: 'account' },
  AiMentor: { type: 'openSheet', sheet: 'mentor', tall: true },
  Articles: { type: 'push', view: 'saved' },
  Calendar: { type: 'push', view: 'calendar' },
  CloudVault: { type: 'push', view: 'cloud' },
  CreditLedger: { type: 'openSheet', sheet: 'ledger' },
  CurrentAffairs: { type: 'setTab', tab: 'current' },
  EvaluateMains: { type: 'push', view: 'mains' },
  MainsBank: { type: 'push', view: 'answerbank' },
  Mindmaps: { type: 'push', view: 'mindmaps' },
  Notes: { type: 'push', view: 'tracker' },
  PaymentSuccess: { type: 'push', view: 'payments' },
  Payments: { type: 'push', view: 'payments' },
  PdfQuiz: { type: 'push', view: 'testquiz' },
  Pricing: { type: 'push', view: 'upgrade' },
  PrivacyPolicy: { type: 'push', view: 'legal', arg: 'privacy' },
  Profile: { type: 'setTab', tab: 'profile' },
  Progress: { type: 'push', view: 'history' },
  QuestionBank: { type: 'push', view: 'pqb' },
  QuizSession: { type: 'push', view: 'quiz' },
  RagNotes: { type: 'push', view: 'querydb' },
  RawNotes: { type: 'push', view: 'upload' },
  Settings: { type: 'push', view: 'settings' },
  Telemetry: { type: 'push', view: 'status' },
  TermsAndConditions: { type: 'push', view: 'legal', arg: 'terms' },
  Upgrade: { type: 'push', view: 'upgrade' },
  Version: { type: 'push', view: 'status' },
  WeakAreas: { type: 'push', view: 'syllabus' },
  Xray: { type: 'push', view: 'xrayhome' },
  VaultChatSession: { type: 'push', view: 'cloud' },
  MainsResultDetail: { type: 'push', view: 'mainsResult' },
  FlashcardExpand: { type: 'openSheet', sheet: 'flashcardExpand', tall: true },
};

const SLUG_TO_ACTION: Readonly<Record<string, NotificationRouteAction>> = {
  flashcards: { type: 'openSheet', sheet: 'flashcardExpand', tall: true },
  flashcardexpand: { type: 'openSheet', sheet: 'flashcardExpand', tall: true },
};

const CHANNEL_ID = 'prepassist_v4';
const MORNING_NOTIFICATION_ID = 'prepassist_daily_morning';
const REVISION_NOTIFICATION_ID = 'prepassist_daily_revision';

let pendingBackgroundRoute: string | null = null;
let activeTokenRefreshUnsub: (() => void) | null = null;

function getNotifeeSdk(): NotifeeSdk | null {
  if (Platform.OS === 'web' || !hasNativeModule('NotifeeApiModule')) return null;
  try {
    return require('@notifee/react-native') as NotifeeSdk;
  } catch {
    return null;
  }
}

function getMessagingSdk(): MessagingModule | null {
  if (Platform.OS === 'web' || !hasNativeModule('RNFBMessagingModule')) return null;
  try {
    const mod = require('@react-native-firebase/messaging') as MessagingModule;
    return typeof mod?.getMessaging === 'function' ? mod : null;
  } catch {
    return null;
  }
}

function getMessagingInstance(mod: MessagingModule): MessagingInstance | null {
  try {
    return mod.getMessaging();
  } catch {
    return null;
  }
}

export function normalizeRoute(route: unknown): NotificationRouteAction | null {
  if (!route || typeof route !== 'string') return null;
  let cleanRoute = route.trim();
  if (!cleanRoute) return null;

  if (
    cleanRoute.startsWith('http://') ||
    cleanRoute.startsWith('https://') ||
    cleanRoute.toLowerCase().includes('prepassist.in')
  ) {
    const url = cleanRoute.startsWith('http') ? cleanRoute : `https://${cleanRoute}`;
    Linking.openURL(url).catch(() => {});
    return null;
  }

  cleanRoute = cleanRoute.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  if (!cleanRoute) return null;

  const slugMapped = SLUG_TO_SCREEN[cleanRoute.toLowerCase()];
  if (slugMapped && SCREEN_TO_ACTION[slugMapped]) {
    return SCREEN_TO_ACTION[slugMapped];
  }
  const slugAction = SLUG_TO_ACTION[cleanRoute.toLowerCase()];
  if (slugAction) {
    return slugAction;
  }

  const candidate = cleanRoute.length > 0 ? cleanRoute.charAt(0).toUpperCase() + cleanRoute.slice(1) : '';
  if (candidate && VALID_SCREENS.has(candidate) && SCREEN_TO_ACTION[candidate]) {
    return SCREEN_TO_ACTION[candidate];
  }

  if (isTab(cleanRoute)) {
    return { type: 'setTab', tab: cleanRoute };
  }
  if (isViewId(cleanRoute)) {
    return { type: 'push', view: cleanRoute };
  }
  if (isSheetKey(cleanRoute)) {
    return { type: 'openSheet', sheet: cleanRoute, tall: Boolean(SHEET_TALL[cleanRoute]) };
  }

  return null;
}

export function dispatchNotificationRoute(route: unknown): boolean {
  const action = normalizeRoute(route);
  if (!action) return false;
  switch (action.type) {
    case 'go':
      go(action.stage);
      return true;
    case 'setTab':
      if (getS().stage !== 'app') go('app');
      setTab(action.tab);
      return true;
    case 'push':
      if (getS().stage !== 'app') go('app');
      pushRaw(action.view, action.arg);
      return true;
    case 'openSheet':
      if (getS().stage !== 'app') go('app');
      openSheet(action.sheet, { arg: action.arg, tall: action.tall });
      return true;
  }
}

export function consumePendingBackgroundNotificationRoute(): string | null {
  const route = pendingBackgroundRoute;
  pendingBackgroundRoute = null;
  return route;
}

async function ensureChannel(): Promise<string> {
  if (Platform.OS !== 'android') return CHANNEL_ID;
  const sdk = getNotifeeSdk();
  if (!sdk) return CHANNEL_ID;
  return sdk.default.createChannel({
    id: CHANNEL_ID,
    name: 'PrepAssist Notifications',
    importance: sdk.AndroidImportance.HIGH,
    vibration: true,
  });
}

function nextTimestampForHourMinute(hour: number, minute: number): number {
  const now = new Date();
  const target = new Date();
  target.setHours(hour, minute, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime();
}

async function persistFcmToken(userId: string, token: string): Promise<void> {
  if (!userId || !token) return;
  const ref = doc(db, 'users', userId);
  try {
    const snap = await getDoc(ref).catch(() => null);
    const existing =
      snap && snap.exists() && Array.isArray(snap.data()?.fcmTokens)
        ? (snap.data().fcmTokens as unknown[]).map(String).filter(Boolean)
        : [];
    const fcmTokens = existing.includes(token) ? existing : [...existing, token];
    await setDoc(
      ref,
      {
        fcmTokens,
        fcmToken: token,
        fcmUpdatedAt: Date.now(),
        platform: Platform.OS,
      },
      { merge: true },
    );
  } catch {
    // Non-fatal
  }
}

export function unregisterTokenRefreshListener(): void {
  if (activeTokenRefreshUnsub) {
    try {
      activeTokenRefreshUnsub();
    } catch {
      // Non-fatal
    }
    activeTokenRefreshUnsub = null;
  }
}

export async function registerPushNotifications(
  userId: string,
  delayMs = typeof process !== 'undefined' && process.env?.JEST_WORKER_ID ? 0 : 1500,
): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const earlyPendingRoute = consumePendingBackgroundNotificationRoute();
  if (earlyPendingRoute) {
    dispatchNotificationRoute(earlyPendingRoute);
  }
  if (delayMs > 0) {
    await new Promise<void>(resolve => setTimeout(() => resolve(), delayMs));
    if (auth.currentUser && auth.currentUser.uid !== userId) return null;
  }
  const notifeeSdk = getNotifeeSdk();
  const messagingMod = getMessagingSdk();
  if (!notifeeSdk || !messagingMod) return null;
  const messaging = getMessagingInstance(messagingMod);
  if (!messaging) return null;
  try {
    await ensureChannel().catch(() => CHANNEL_ID);
    await notifeeSdk.default.requestPermission().catch(() => {});
    const authStatus = await messagingMod
      .requestPermission(messaging, {
        alert: true,
        badge: true,
        sound: true,
        provisional: false,
      })
      .catch(() => messagingMod.AuthorizationStatus.DENIED);
    const enabled =
      authStatus === messagingMod.AuthorizationStatus.AUTHORIZED ||
      authStatus === messagingMod.AuthorizationStatus.PROVISIONAL;
    if (!enabled) return null;

    if (Platform.OS === 'ios') {
      await messagingMod.registerDeviceForRemoteMessages(messaging).catch(() => {});
    }

    const fcmToken = await messagingMod.getToken(messaging).catch(() => null);
    if (fcmToken && userId) {
      await persistFcmToken(userId, fcmToken);
    }

    unregisterTokenRefreshListener();
    if (typeof messagingMod.onTokenRefresh === 'function') {
      try {
        activeTokenRefreshUnsub = messagingMod.onTokenRefresh(messaging, async newToken => {
          const activeUid = userId || auth.currentUser?.uid;
          if (newToken && activeUid) {
            await persistFcmToken(activeUid, newToken);
          }
        });
      } catch {
        // Non-fatal
      }
    }

    const pendingRoute = consumePendingBackgroundNotificationRoute();
    if (pendingRoute) {
      dispatchNotificationRoute(pendingRoute);
    }

    return fcmToken;
  } catch {
    return null;
  }
}

export async function scheduleStudyReminders(
  enabled: boolean | { morning: boolean; evening: boolean },
): Promise<void> {
  if (Platform.OS === 'web') return;
  const sdk = getNotifeeSdk();
  if (!sdk) return;
  const morningOn = typeof enabled === 'boolean' ? enabled : enabled.morning;
  const eveningOn = typeof enabled === 'boolean' ? enabled : enabled.evening;
  try {
    await sdk.default.cancelNotification(MORNING_NOTIFICATION_ID).catch(() => {});
    await sdk.default.cancelNotification(REVISION_NOTIFICATION_ID).catch(() => {});
    if (!morningOn && !eveningOn) return;

    const channelId = await ensureChannel();
    if (morningOn) {
      await sdk.default.createTriggerNotification(
        {
          id: MORNING_NOTIFICATION_ID,
          title: 'Daily Current Affairs Ready',
          body: 'Today’s UPSC editorial brief and Prelims drills are waiting.',
          android: { channelId, smallIcon: 'ic_notification', largeIcon: 'ic_brand_logo', pressAction: { id: 'default' } },
          data: { route: 'current-affairs' },
        },
        {
          type: sdk.TriggerType.TIMESTAMP,
          timestamp: nextTimestampForHourMinute(7, 30),
          repeatFrequency: sdk.RepeatFrequency.DAILY,
        },
      );
    }

    if (eveningOn) {
      await sdk.default.createTriggerNotification(
        {
          id: REVISION_NOTIFICATION_ID,
          title: 'Evening Flashcard Revision',
          body: 'Lock in today’s topics with a 5-minute spaced repetition deck.',
          android: { channelId, smallIcon: 'ic_notification', largeIcon: 'ic_brand_logo', pressAction: { id: 'default' } },
          data: { route: 'flashcards' },
        },
        {
          type: sdk.TriggerType.TIMESTAMP,
          timestamp: nextTimestampForHourMinute(20, 30),
          repeatFrequency: sdk.RepeatFrequency.DAILY,
        },
      );
    }
  } catch {
    // Simulator / test-safe
  }
}

export async function showDownloadNotification(title: string, body: string): Promise<void> {
  if (Platform.OS !== 'android') return;
  const sdk = getNotifeeSdk();
  if (!sdk) return;
  try {
    const channelId = await sdk.default.createChannel({
      id: 'downloads',
      name: 'Downloads',
      importance: sdk.AndroidImportance.HIGH,
    });
    await sdk.default.displayNotification({
      title,
      body,
      android: {
        channelId,
        smallIcon: 'ic_launcher',
        pressAction: { id: 'default' },
      },
    });
  } catch {
    // Non-fatal
  }
}

export async function showLocalNotification(
  title: string,
  body: string,
  data?: Record<string, string | object>,
): Promise<void> {
  if (Platform.OS === 'web') return;
  const sdk = getNotifeeSdk();
  if (!sdk) return;
  try {
    const channelId = await ensureChannel();
    await sdk.default.displayNotification({
      title,
      body,
      android: {
        channelId,
        smallIcon: 'ic_notification',
        largeIcon: 'ic_brand_logo',
        pressAction: { id: 'default' },
      },
      ios: {
        foregroundPresentationOptions: {
          badge: true,
          sound: true,
          banner: true,
          list: true,
        },
      },
      data,
    });
  } catch {
    // Non-fatal
  }
}

export function subscribeForegroundMessages(
  onMessageReceived?: (title: string, body: string, data?: Record<string, string | object>) => void,
): () => void {
  if (Platform.OS === 'web') return () => {};
  const notifeeSdk = getNotifeeSdk();
  const messagingMod = getMessagingSdk();
  if (!messagingMod) return () => {};
  const messaging = getMessagingInstance(messagingMod);
  if (!messaging) return () => {};

  const unsubs: Array<() => void> = [];
  let initialTimer: ReturnType<typeof setTimeout> | undefined;
  let notifeeInitialTimer: ReturnType<typeof setTimeout> | undefined;

  try {
    const unsubMessage = messagingMod.onMessage(messaging, async remoteMessage => {
      const title =
        remoteMessage.notification?.title || (remoteMessage.data?.title as string) || 'PrepAssist Update';
      const body = remoteMessage.notification?.body || (remoteMessage.data?.body as string) || '';
      if (title || body) {
        await showLocalNotification(title, body, remoteMessage.data);
        onMessageReceived?.(title, body, remoteMessage.data);
      }
    });
    unsubs.push(unsubMessage);
  } catch {
    // Non-fatal
  }

  if (notifeeSdk && typeof notifeeSdk.default?.onForegroundEvent === 'function') {
    try {
      const unsubNotifee = notifeeSdk.default.onForegroundEvent(({ type, detail }) => {
        if (type === notifeeSdk.EventType.PRESS) {
          dispatchNotificationRoute(detail.notification?.data?.route);
        }
      });
      unsubs.push(unsubNotifee);
    } catch {
      // Non-fatal
    }
  }

  if (typeof messagingMod.onNotificationOpenedApp === 'function') {
    try {
      const unsubOpened = messagingMod.onNotificationOpenedApp(messaging, remoteMessage => {
        const route = remoteMessage.data?.route;
        if (typeof route === 'string' && route.trim() && !auth.currentUser) {
          pendingBackgroundRoute = route;
          return;
        }
        dispatchNotificationRoute(route);
      });
      unsubs.push(unsubOpened);
    } catch {
      // Non-fatal
    }
  }

  let active = true;
  if (typeof messagingMod.getInitialNotification === 'function') {
    try {
      messagingMod
        .getInitialNotification(messaging)
        .then(remoteMessage => {
          if (!active) return;
          const route = remoteMessage?.data?.route;
          if (typeof route === 'string' && route.trim()) {
            if (!auth.currentUser) {
              pendingBackgroundRoute = route;
              return;
            }
            initialTimer = setTimeout(() => {
              if (active) dispatchNotificationRoute(route);
            }, 500);
          }
        })
        .catch(() => {});
    } catch {
      // Non-fatal
    }
  }

  if (notifeeSdk && typeof notifeeSdk.default?.getInitialNotification === 'function') {
    try {
      notifeeSdk.default
        .getInitialNotification()
        .then(initial => {
          if (!active) return;
          const route = initial?.notification?.data?.route;
          if (typeof route === 'string' && route.trim()) {
            if (!auth.currentUser) {
              pendingBackgroundRoute = route;
              return;
            }
            notifeeInitialTimer = setTimeout(() => {
              if (active) dispatchNotificationRoute(route);
            }, 500);
          }
        })
        .catch(() => {});
    } catch {
      // Non-fatal
    }
  }

  return () => {
    active = false;
    if (initialTimer) {
      clearTimeout(initialTimer);
      initialTimer = undefined;
    }
    if (notifeeInitialTimer) {
      clearTimeout(notifeeInitialTimer);
      notifeeInitialTimer = undefined;
    }
    unregisterTokenRefreshListener();
    unsubs.forEach(unsub => {
      try {
        unsub();
      } catch {
        // Non-fatal
      }
    });
  };
}

export function registerBackgroundNotificationHandlers(): void {
  if (Platform.OS === 'web') return;
  const notifeeSdk = getNotifeeSdk();
  const messagingMod = getMessagingSdk();

  if (messagingMod && typeof messagingMod.setBackgroundMessageHandler === 'function') {
    const messaging = getMessagingInstance(messagingMod);
    if (messaging) {
      try {
        messagingMod.setBackgroundMessageHandler(messaging, async remoteMessage => {
          if (remoteMessage?.data?.title && !remoteMessage.notification && notifeeSdk) {
            try {
              const channelId = await ensureChannel();
              await notifeeSdk.default.displayNotification({
                title: String(remoteMessage.data.title || 'PrepAssist Update'),
                body: String(remoteMessage.data.body || ''),
                android: {
                  channelId,
                  smallIcon: 'ic_notification',
                  largeIcon: 'ic_brand_logo',
                  pressAction: { id: 'default' },
                },
                ios: {
                  foregroundPresentationOptions: {
                    badge: true,
                    sound: true,
                    banner: true,
                    list: true,
                  },
                },
                data: remoteMessage.data,
              });
            } catch {
              // Non-fatal
            }
          }
        });
      } catch {
        // Non-fatal
      }
    }
  }

  if (notifeeSdk && typeof notifeeSdk.default?.onBackgroundEvent === 'function') {
    try {
      notifeeSdk.default.onBackgroundEvent(async ({ type, detail }) => {
        if (type === notifeeSdk.EventType.PRESS) {
          const route = detail?.notification?.data?.route;
          if (typeof route === 'string' && route.trim()) {
            if (!auth.currentUser) {
              pendingBackgroundRoute = route;
              return;
            }
            dispatchNotificationRoute(route);
          }
        }
      });
    } catch {
      // Non-fatal
    }
  }
}
