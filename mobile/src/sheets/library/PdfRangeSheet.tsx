// Source: PrepAssist.html L9863-L9890 (x4Home)
// Source: PrepAssist.html L9401-L9472 (.x4-hero, .x4-drop), L4290-L4293 (.sp-f, .tq-pdf), L4133 (.mv-lab), L3584 (.dl-in)
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SheetFrame } from '../../components';
import { X4SUB } from '../../data';
import { closeSheet } from '../../navigation/nav';
import type { SheetProps } from '../../navigation/routes';
import { subN } from '../../screens/library/xray/x4';
import { x4RunPdfWithRange } from '../../screens/library/xray/x4Actions';
import { CREDIT_COSTS } from '../../services/credits';
import { formatFileSizeLabel } from '../../services/pickers';
import { normalizeXraySubject } from '../../services/sync';
import { setS, useStore } from '../../store';
import { font, Txt } from '../../theme';
import { ByPay, DlIn, MvLab } from './trackerParts';

const RANGE_PRESETS: readonly [string, string][] = [
  ['All pages', ''],
  ['Pages 1–5', '1-5'],
  ['Pages 1–10', '1-10'],
];

function PdfRangeSheet({ arg }: SheetProps): React.JSX.Element {
  const draft = useStore(st => st.pdfRangeDraft);
  const sub = useStore(st => st.x4.sub);
  const busy = useStore(st => st.x4.busy);
  const [range, setRange] = useState(draft?.pageRange || '');

  useEffect(() => {
    if (draft?.pageRange !== undefined) {
      setRange(draft.pageRange);
    }
  }, [draft?.uri, draft?.pageRange]);

  const handleClose = (): void => {
    setS({ pdfRangeDraft: null });
    closeSheet();
  };

  const fileName = draft?.name || arg || 'Selected PDF';
  const fileSize = draft?.size ? formatFileSizeLabel(draft.size) : '';
  const rawActiveSub = draft?.subject && draft.subject !== 'all' ? draft.subject : sub && sub !== 'all' ? sub : 'polity';
  const activeSubject = normalizeXraySubject(rawActiveSub);
  const subjLabel = subN(activeSubject);

  return (
    <SheetFrame title="Select page range" onClose={handleClose} testID="sheet.pdfRange">
      <Txt style={s.desc}>
        Enter the exact pages to extract and analyze with X-Ray. Leave blank to process the whole document.
      </Txt>

      <View style={s.fileRow} testID="pdfRange.file">
        <View style={s.pdf}>
          <Txt style={s.pdfTx}>PDF</Txt>
        </View>
        <View style={s.fileMeta}>
          <Txt style={s.fileName} numberOfLines={1}>
            {fileName}
          </Txt>
          <Txt style={s.fileSub}>
            {[fileSize, subjLabel, `${CREDIT_COSTS.xray} credits`].filter(Boolean).join(' · ')}
          </Txt>
        </View>
      </View>

      <MvLab>Subject</MvLab>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.subRow} contentContainerStyle={s.subRowC}>
        {X4SUB.map(([sk, n]) => {
          const on = sk === activeSubject;
          return (
            <Pressable
              key={sk}
              style={[s.preset, on && s.presetOn]}
              onPress={() =>
                setS(st =>
                  st.pdfRangeDraft ? { pdfRangeDraft: { ...st.pdfRangeDraft, subject: sk } } : {},
                )
              }
              testID={`pdfRange.sub.${sk}`}
            >
              <Txt style={[s.presetTx, on && s.presetTxOn]}>{n}</Txt>
            </Pressable>
          );
        })}
      </ScrollView>

      <MvLab>Page range (optional)</MvLab>
      <DlIn
        value={range}
        onChangeText={setRange}
        placeholder="e.g. 1-5, 8 or leave empty"
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Page range"
        testID="pdfRange.input"
      />

      <View style={s.presets}>
        {RANGE_PRESETS.map(([label, val]) => {
          const on = range.trim() === val;
          return (
            <Pressable
              key={label}
              style={[s.preset, on && s.presetOn]}
              onPress={() => setRange(val)}
              testID={`pdfRange.preset.${val || 'all'}`}
            >
              <Txt style={[s.presetTx, on && s.presetTxOn]}>{label}</Txt>
            </Pressable>
          );
        })}
      </View>

      <ByPay
        label={busy ? 'Processing…' : 'Proceed with X-Ray'}
        icon="xray"
        disabled={Boolean(busy) || !draft}
        onPress={() => {
          x4RunPdfWithRange(range).catch(() => {});
        }}
        testID="pdfRange.proceed"
      />

      <Pressable style={s.btn} onPress={handleClose} testID="pdfRange.close">
        <Txt style={s.btnTx}>Cancel</Txt>
      </Pressable>
    </SheetFrame>
  );
}

const s = StyleSheet.create({
  desc: { fontSize: 13.5, lineHeight: 19.575, color: '#5B6472', marginBottom: 10 },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    boxShadow: '0px 0px 0px 1px #E6EBF1',
  },
  pdf: {
    width: 34,
    height: 40,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 14,
    borderBottomRightRadius: 8,
    borderBottomLeftRadius: 8,
    backgroundColor: '#E5484D',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pdfTx: { ...font('sans', 800), fontSize: 9, lineHeight: 13.05, letterSpacing: 0.54, color: '#FFFFFF' },
  fileMeta: { flex: 1, minWidth: 0 },
  fileName: { ...font('sans', 700), fontSize: 13.5, lineHeight: 19.575, color: '#14161C' },
  fileSub: { fontSize: 11.5, lineHeight: 18, color: '#7A8494' },
  presets: { flexDirection: 'row', gap: 8, marginTop: 12 },
  subRow: { marginHorizontal: -4, marginTop: 2, flexGrow: 0 },
  subRowC: { flexDirection: 'row', gap: 8, paddingHorizontal: 4 },
  preset: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#F3F6FA',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: 'inset 0px 0px 0px 1px #E2E8F0',
  },
  presetOn: { backgroundColor: '#14161C', boxShadow: 'none' },
  presetTx: { ...font('sans', 600), fontSize: 12, color: '#3A404B' },
  presetTxOn: { color: '#FFFFFF' },
  btn: {
    height: 46,
    marginTop: 10,
    borderRadius: 14,
    backgroundColor: '#EEF1F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTx: { ...font('sans', 700), fontSize: 14, color: '#14161C' },
});

export default PdfRangeSheet;
