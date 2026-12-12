import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AuthButton } from './AuthButton';

describe('AuthButton', () => {
  test('renders idle label and handles press', () => {
    const onPress = jest.fn();
    let r!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      r = ReactTestRenderer.create(
        <AuthButton label="Sign In" loadingLabel="Signing in…" onPress={onPress} testID="auth.btn" />,
      );
    });
    const btn = r.root.findAll(n => n.props.accessibilityLabel !== undefined && typeof n.props.onPress === 'function')[0];
    expect(btn.props.accessibilityLabel).toBe('Sign In');
    expect(btn.props.accessibilityState.busy).toBe(false);
    ReactTestRenderer.act(() => {
      btn.props.onPress();
    });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('shows loadingLabel, busy accessibilityState, and ignores taps while loading', () => {
    const onPress = jest.fn();
    let r!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      r = ReactTestRenderer.create(
        <AuthButton
          label="Sign In"
          loadingLabel="Signing in…"
          loading
          onPress={onPress}
          testID="auth.btn"
        />,
      );
    });
    const btn = r.root.findAll(n => n.props.accessibilityLabel !== undefined && typeof n.props.onPress === 'function')[0];
    expect(btn.props.accessibilityLabel).toBe('Signing in…');
    expect(btn.props.accessibilityState.busy).toBe(true);
    expect(r.root.findAll(n => n.props.testID === 'auth.btn.spinner').length).toBeGreaterThanOrEqual(1);
    ReactTestRenderer.act(() => {
      btn.props.onPress();
    });
    expect(onPress).not.toHaveBeenCalled();
  });

  test('renders success and error states without crashing', () => {
    let r!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      r = ReactTestRenderer.create(
        <AuthButton
          label="Verify"
          loadingLabel="Verifying…"
          status="success"
          onPress={jest.fn()}
          testID="auth.btn"
        />,
      );
    });
    expect(r.root.findByProps({ testID: 'auth.btn' })).toBeTruthy();

    ReactTestRenderer.act(() => {
      r.update(
        <AuthButton
          label="Verify"
          loadingLabel="Verifying…"
          status="error"
          onPress={jest.fn()}
          testID="auth.btn"
        />,
      );
    });
    expect(r.root.findByProps({ testID: 'auth.btn' })).toBeTruthy();
  });
});
