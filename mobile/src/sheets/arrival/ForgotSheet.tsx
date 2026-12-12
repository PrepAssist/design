// Source: PrepAssist.html L6922-L6922 (SHEETS.forgot)
// sheetFrame('Reset your password', p + .fld (value of #inEmail) + .btn.btn-brand.btn-wide). Values from
// reference/android/sheet-forgot: p Inter 400 14.5px / 21.025px --ink-2, margin-bottom 14.
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { act } from '../../actions';
import { Fld, SheetFrame } from '../../components';
import { AuthButton } from '../../components/AuthButton';
import { AUTH_LOADING_LABELS } from '../../auth/messages';
import { closeSheet, toast } from '../../navigation/nav';
import { auth } from '../../services/firebase';
import { isDemoHarnessMode } from '../../services/session';
import { dismissKeyboard } from '../../shell/keyboard';
import { getS, setS, useStore } from '../../store';
import { font, palettes } from '../../theme';
import { Txt } from '../../theme/Txt';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ForgotSheet(): React.JSX.Element {
  const authBusy = useStore(s => s.authBusy);
  const signedInEmail = auth.currentUser?.email || '';
  const [email, setEmail] = useState(() => {
    if (signedInEmail) return signedInEmail;
    const candidate = getS().authF.inEmail.trim();
    return /@/.test(candidate) ? candidate : '';
  });
  const [err, setErr] = useState('');

  const submit = () => {
    if (authBusy) return;
    dismissKeyboard();
    const cleaned = email.trim();
    if (!isDemoHarnessMode()) {
      if (!cleaned) {
        const msg = 'Enter your email address first.';
        setErr(msg);
        toast(msg, 'x');
        return;
      }
      if (!EMAIL_RE.test(cleaned)) {
        const msg = 'Please enter a valid email address.';
        setErr(msg);
        toast(msg, 'x');
        return;
      }
    }
    setErr('');
    act('forgotSend', cleaned);
  };

  return (
    <SheetFrame
      title="Reset your password"
      onClose={() => {
        dismissKeyboard();
        closeSheet();
      }}
      scrollProps={{ keyboardDismissMode: 'on-drag', keyboardShouldPersistTaps: 'handled' }}
      testID="sheet.forgot">
      <Txt style={styles.p}>We’ll email you a link to set a new password.</Txt>
      <Fld
        label="Email"
        value={email}
        editable={!signedInEmail}
        error={Boolean(err)}
        onChangeText={v => {
          if (signedInEmail) return;
          setEmail(v);
          if (err) setErr('');
          setS(s => ({ authF: { ...s.authF, inEmail: v } }));
        }}
        keyboardType="email-address"
        autoCapitalize="none"
        returnKeyType="done"
        onSubmitEditing={submit}
        testID="sheet.forgot.email"
      />
      {err ? (
        <Txt style={styles.err} testID="sheet.forgot.error">
          {err}
        </Txt>
      ) : null}
      <AuthButton
        variant="brand"
        label="Send reset link"
        loadingLabel={AUTH_LOADING_LABELS.SEND_RESET_LINK}
        loading={authBusy}
        disabled={authBusy}
        onPress={submit}
        testID="sheet.forgot.send"
      />
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  p: { fontSize: 14.5, lineHeight: 21.025, color: palettes.free.ink2, marginBottom: 14 },
  err: { ...font('sans', 600), fontSize: 12.5, lineHeight: 17, color: palettes.free.bad, marginBottom: 10 },
});

export default ForgotSheet;
