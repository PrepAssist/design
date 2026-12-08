import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Icon } from '../../components';
import { auth } from '../../services/firebase';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { getS, useStore } from '../../store';
import { font, Txt, useInsets } from '../../theme';
import { Spin } from '../practice/parts/Spin';

const SSO_LOGIN_URL = 'https://learn.prepassist.in/sso/login';
const LOGIN_FALLBACK_URL = 'https://learn.prepassist.in/login';

const SPA_HISTORY_PATCH = `
(function() {
  if (window.__paHistoryPatched) return true;
  window.__paHistoryPatched = true;
  function notify(kind) {
    try {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'nav',
          kind: kind,
          url: window.location.href
        }));
      }
    } catch (e) {}
  }
  var origPush = window.history.pushState;
  window.history.pushState = function() {
    var ret = origPush.apply(this, arguments);
    notify('push');
    return ret;
  };
  var origReplace = window.history.replaceState;
  window.history.replaceState = function() {
    var ret = origReplace.apply(this, arguments);
    notify('replace');
    return ret;
  };
  window.addEventListener('popstate', function() { notify('pop'); });
})();
true;
`;

function getWebViewComponent(): React.ComponentType<Record<string, unknown>> | null {
  try {
    const mod = require('react-native-webview') as {
      WebView?: React.ComponentType<Record<string, unknown>>;
      default?: React.ComponentType<Record<string, unknown>>;
    };
    return mod?.WebView ?? mod?.default ?? null;
  } catch {
    return null;
  }
}

function LearnTab(): React.JSX.Element {
  const { sat, sab } = useInsets();
  const isTabActive = useStore(st => st.tab === 'learn');
  const webViewRef = useRef<{
    goBack?: () => void;
    reload?: () => void;
    injectJavaScript?: (script: string) => void;
  } | null>(null);
  const fetchedUidRef = useRef<string | null>(null);
  const nativeCanGoBackRef = useRef(false);
  const spaDepthRef = useRef(0);
  const [loadingToken, setLoadingToken] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const live = isLiveSession() && !isDemoHarnessMode();
  const currentUser = live ? auth.currentUser : null;
  const currentUid = currentUser?.uid || null;

  const fetchSsoToken = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) {
      fetchedUidRef.current = null;
      setToken(null);
      setLoadingToken(false);
      return;
    }
    fetchedUidRef.current = user.uid;
    setLoadingToken(true);
    setError(null);
    try {
      const idToken = await user.getIdToken(false);
      if (!idToken) throw new Error('Failed to retrieve authentication token.');
      setToken(idToken);
    } catch (err) {
      fetchedUidRef.current = null;
      setError(err instanceof Error ? err.message : 'Failed to start Learning Hub session.');
    } finally {
      setLoadingToken(false);
    }
  }, []);

  useEffect(() => {
    if (!live || !isTabActive) return;
    if (!currentUid) {
      fetchedUidRef.current = null;
      setToken(null);
      setLoadingToken(false);
      return;
    }
    if (fetchedUidRef.current === currentUid && token) return;
    fetchSsoToken().catch(() => {});
  }, [live, isTabActive, currentUid, token, fetchSsoToken]);

  const webSource = useMemo(() => {
    if (live && token) {
      return {
        uri: SSO_LOGIN_URL,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `firebase_token=${encodeURIComponent(token)}`,
      };
    }
    return { uri: LOGIN_FALLBACK_URL };
  }, [live, token]);

  const handleBack = useCallback((): boolean => {
    if (nativeCanGoBackRef.current) {
      webViewRef.current?.goBack?.();
      return true;
    }
    if (spaDepthRef.current > 0) {
      webViewRef.current?.injectJavaScript?.('window.history.back(); true;');
      return true;
    }
    act('tab:home');
    return true;
  }, []);

  useEffect(() => {
    if (!isTabActive) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const s = getS();
      if (s.sheet.on || s.reel.on || s.stack.length) {
        return false;
      }
      if (nativeCanGoBackRef.current || spaDepthRef.current > 0) {
        return handleBack();
      }
      return false;
    });
    return () => sub.remove();
  }, [isTabActive, handleBack]);

  const handleRefresh = (): void => {
    nativeCanGoBackRef.current = false;
    spaDepthRef.current = 0;
    if (live && auth.currentUser) {
      fetchSsoToken()
        .then(() => setReloadNonce(n => n + 1))
        .catch(() => {});
      return;
    }
    webViewRef.current?.reload?.();
    setReloadNonce(n => n + 1);
  };

  const NativeWebView = useMemo(() => getWebViewComponent(), []);
  return (
    <View style={[styles.root, { paddingTop: sat, paddingBottom: sab }]} testID="learn.scroll">
      <View style={styles.header}>
        <Pressable
          style={styles.headerBtn}
          onPress={() => {
            handleBack();
          }}
          accessibilityLabel="Back"
          testID="learn.back"
        >
          <Icon name="back" size={18} color="#25272D" />
        </Pressable>
        <View style={styles.headerMid}>
          <Txt style={styles.headerTitle} numberOfLines={1}>
            Learning Hub
          </Txt>
          <Txt style={styles.headerSub} numberOfLines={1}>
            learn.prepassist.in
          </Txt>
        </View>
        <Pressable
          style={styles.headerBtn}
          onPress={handleRefresh}
          accessibilityLabel="Reload"
          testID="learn.refresh"
        >
          <Icon name="refresh" size={16} color="#25272D" />
        </Pressable>
      </View>

      <View style={styles.body}>
        {live && !token && !error && (Boolean(currentUid) || loadingToken) ? (
          <View style={styles.center} testID="learn.loading">
            <View style={styles.spinWrap}>
              <Spin />
            </View>
            <Txt style={styles.statusTx}>Securing Learning Hub session…</Txt>
          </View>
        ) : live && error && !token ? (
          <View style={styles.center} testID="learn.error">
            <Txt style={styles.errTitle}>Session Error</Txt>
            <Txt style={styles.errDesc}>{error}</Txt>
            <Pressable style={styles.retryBtn} onPress={handleRefresh} testID="learn.retry">
              <Txt style={styles.retryTx}>Retry SSO Login</Txt>
            </Pressable>
          </View>
        ) : NativeWebView ? (
          <NativeWebView
            key={`${currentUid || 'guest'}-${reloadNonce}`}
            ref={webViewRef}
            source={webSource}
            style={styles.webview}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            sharedCookiesEnabled={true}
            thirdPartyCookiesEnabled={true}
            startInLoadingState={true}
            injectedJavaScript={SPA_HISTORY_PATCH}
            onMessage={(ev: { nativeEvent?: { data?: string } }) => {
              try {
                const payload = JSON.parse(String(ev?.nativeEvent?.data || '{}')) as {
                  type?: string;
                  kind?: string;
                };
                if (payload.type === 'nav') {
                  if (payload.kind === 'push') spaDepthRef.current += 1;
                  else if (payload.kind === 'pop') spaDepthRef.current = Math.max(0, spaDepthRef.current - 1);
                }
              } catch {
                // ignore non-JSON messages from page
              }
            }}
            onNavigationStateChange={(navState: { canGoBack?: boolean; url?: string }) => {
              const url = String(navState?.url || '');
              const isSsoGate = url.includes('/sso/login');
              nativeCanGoBackRef.current = Boolean(navState?.canGoBack) && !isSsoGate;
            }}
            renderLoading={() => (
              <View style={styles.webLoader}>
                <View style={styles.spinWrap}>
                  <Spin />
                </View>
                <Txt style={styles.statusTx}>Loading Learning Hub…</Txt>
              </View>
            )}
            testID="learn.webview"
          />
        ) : (
          <View style={styles.center}>
            <Txt style={styles.errTitle}>WebView Unavailable</Txt>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    height: 52,
    borderBottomWidth: 1,
    borderBottomColor: '#E8EBF0',
    backgroundColor: '#FFFFFF',
  },
  headerBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4F6F9',
    borderWidth: 1,
    borderColor: '#E8EBF0',
  },
  headerMid: { flex: 1, paddingHorizontal: 10 },
  headerTitle: { ...font('sans', 700), fontSize: 15, lineHeight: 20, color: '#25272D' },
  headerSub: { fontSize: 11, lineHeight: 15, color: '#7A7F8A' },
  body: { flex: 1, backgroundColor: '#FFFFFF' },
  webview: { flex: 1, backgroundColor: '#FFFFFF' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    backgroundColor: '#F4F6F9',
    gap: 10,
  },
  webLoader: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  spinWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#1B8AD3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTx: { fontSize: 13, color: '#7A7F8A', textAlign: 'center' },
  errTitle: { ...font('sans', 700), fontSize: 16, color: '#25272D' },
  errDesc: { fontSize: 13, color: '#7A7F8A', textAlign: 'center' },
  retryBtn: {
    marginTop: 4,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#1B8AD3',
  },
  retryTx: { ...font('sans', 700), fontSize: 13.5, color: '#FFFFFF' },
});

export default LearnTab;
