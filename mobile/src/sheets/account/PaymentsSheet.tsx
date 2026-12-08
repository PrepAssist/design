// Source: PrepAssist.html L6930-L6930 (SHEETS.payments)
// Computed from reference/android/sheet-payments: .sh-list rows with a receipt tile and an amount
// (<b style="flex:none;font-size:14.5px">).
import React from 'react';
import { StyleSheet } from 'react-native';
import { act } from '../../actions';
import { SheetFrame, SheetList, SheetListItem } from '../../components';
import { closeSheet, push } from '../../navigation/nav';
import { inr } from '../../screens/account/PaymentsScreen';
import { downloadPaymentInvoiceById } from '../../services/accountHelpers';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { useStore } from '../../store';
import { font, palettes, Txt } from '../../theme';

const ROWS: [string, string, string][] = [
  ['12 Mar 2026', 'PrepAssist Pro · Annual', '₹8,999'],
  ['2 Feb 2026', 'AI credits · 300', '₹499'],
  ['14 Nov 2025', 'Test Series 2026', '₹1,499'],
];

function PaymentsSheet(): React.JSX.Element {
  const payments = useStore(st => st.me.payments);
  const live = isLiveSession() && !isDemoHarnessMode();
  return (
    <SheetFrame title="Payments" testID="sheet.payments">
      <SheetList>
        {live ? (
          payments.length > 0 ? (
            payments.map((p, i) => (
              <SheetListItem
                key={p.id}
                icon="receipt"
                title={p.t}
                subtitle={`${p.d} · ${p.m}`}
                after={<Txt style={s.amt}>{'₹' + inr(p.amt)}</Txt>}
                onPress={() => downloadPaymentInvoiceById(p.id)}
                testID={`sheet.payments.${i}`}
              />
            ))
          ) : (
            <SheetListItem
              icon="receipt"
              title="No payments recorded yet"
              subtitle="Plans and credit packs appear here"
              after={<Txt style={s.amt}>Upgrade</Txt>}
              onPress={() => {
                closeSheet();
                push('upgrade');
              }}
              testID="sheet.payments.empty"
            />
          )
        ) : (
          ROWS.map(([d, t, amt], i) => (
            <SheetListItem
              key={t}
              icon="receipt"
              title={t}
              subtitle={`${d} · UPI`}
              after={<Txt style={s.amt}>{amt}</Txt>}
              onPress={() => act('toast:Invoice downloaded')}
              testID={`sheet.payments.${i}`}
            />
          ))
        )}
      </SheetList>
    </SheetFrame>
  );
}

const s = StyleSheet.create({
  amt: {
    ...font('sans', 600),
    fontSize: 14.5,
    lineHeight: 21.025,
    color: palettes.free.ink,
  },
});

export default PaymentsSheet;
