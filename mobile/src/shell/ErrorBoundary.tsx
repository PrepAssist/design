import React, { Component } from 'react';
import type { ErrorInfo, PropsWithChildren } from 'react';
import { DevSettings, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { font, Txt } from '../theme';

export interface ErrorBoundaryProps extends PropsWithChildren {
  onError?: (error: Error, info: ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  showDebug: boolean;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F4F7FB',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingTop: 28,
    paddingHorizontal: 24,
    paddingBottom: 24,
    borderWidth: 1,
    borderColor: '#E6EBF1',
    alignItems: 'center',
    boxShadow: '0px 24px 48px -24px rgba(20, 40, 80, 0.22)',
  },
  iconBox: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: '#EAF4FC',
    borderWidth: 1,
    borderColor: '#D0E8F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  eyebrow: {
    ...font('sans', 700),
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 2,
    textTransform: 'uppercase',
    color: '#B86E00',
    marginBottom: 6,
  },
  title: {
    ...font('serif', 800),
    fontSize: 23,
    lineHeight: 30,
    letterSpacing: -0.5,
    color: '#14161C',
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    ...font('sans', 400),
    fontSize: 14,
    lineHeight: 20.5,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 22,
  },
  btn: {
    height: 48,
    paddingHorizontal: 24,
    borderRadius: 14,
    backgroundColor: '#1B8AD3',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  btnText: {
    ...font('sans', 700),
    fontSize: 15,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  btnSec: {
    marginTop: 10,
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: '#F4F7FB',
    borderWidth: 1,
    borderColor: '#E3E7ED',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  btnSecText: {
    ...font('sans', 600),
    fontSize: 14,
    lineHeight: 18,
    color: '#25272D',
  },
  debugToggle: {
    marginTop: 16,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  debugToggleText: {
    ...font('sans', 600),
    fontSize: 12,
    lineHeight: 16,
    color: '#8A909B',
  },
  debugBox: {
    marginTop: 10,
    maxHeight: 140,
    alignSelf: 'stretch',
    backgroundColor: '#F4F7FB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6EBF1',
    padding: 12,
  },
  debugText: {
    fontFamily: 'monospace',
    fontSize: 11,
    lineHeight: 16,
    color: '#4A5568',
  },
});

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, showDebug: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary caught error]:', error, info?.componentStack);
    this.props.onError?.(error, info);
  }

  recoverInPlace = (): void => {
    this.setState({ hasError: false, error: null, showDebug: false });
  };

  resetError = (): void => {
    this.setState({ hasError: false, error: null, showDebug: false });
    try {
      if (DevSettings && DevSettings.reload) {
        DevSettings.reload();
      }
    } catch {
      // ignore
    }
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <View style={styles.container}>
          <View style={styles.card}>
            <View style={styles.iconBox}>
              <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
                <Circle cx="12" cy="12" r="9.5" stroke="#1B8AD3" strokeWidth="1.9" />
                <Path
                  d="M12 7.5v5l3.2 2"
                  stroke="#1B8AD3"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
            <Txt style={styles.eyebrow}>PrepAssist · Recovery</Txt>
            <Txt style={styles.title}>Let’s pick up where you left off</Txt>
            <Txt style={styles.message}>
              A quick hiccup interrupted this screen. Your notes, progress, and account are completely safe.
            </Txt>
            <Pressable style={styles.btn} onPress={this.recoverInPlace} accessibilityRole="button" accessibilityLabel="Continue">
              <Txt style={styles.btnText}>Continue</Txt>
            </Pressable>
            <Pressable style={styles.btnSec} onPress={this.resetError} accessibilityRole="button" accessibilityLabel="Reload App">
              <Txt style={styles.btnSecText}>Reload App</Txt>
            </Pressable>
            {__DEV__ && this.state.error ? (
              <>
                <Pressable
                  style={styles.debugToggle}
                  onPress={() => this.setState(s => ({ showDebug: !s.showDebug }))}>
                  <Txt style={styles.debugToggleText}>
                    {this.state.showDebug ? 'Hide technical details' : 'Show technical details'}
                  </Txt>
                </Pressable>
                {this.state.showDebug ? (
                  <ScrollView style={styles.debugBox}>
                    <Txt style={styles.debugText}>
                      {this.state.error.message || String(this.state.error)}
                      {'\n'}
                      {this.state.error.stack?.slice(0, 300)}
                    </Txt>
                  </ScrollView>
                ) : null}
              </>
            ) : null}
          </View>
        </View>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
