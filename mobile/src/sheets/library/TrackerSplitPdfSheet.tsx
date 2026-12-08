// Source: PrepAssist.html L8192-L8192 (A.nsSplit)
// Source: PrepAssist.html L4290-L4293 (.sp-p, .sp-f, accent-color #2F8A4A), L4083 (.tq-pdf), L4133 (.mv-lab), L3584 + L4232 (.dl-in.sv-in), L3546 (.by-pay)
// Computed (reference/android/sheet-tracker-split-pdf):
//   .sp-p      13.5 / 19.575 #5B6472, margin-bottom 10
//   .sp-f      label row, padding 10, radius 14, ring 1px #E6EBF1, margin-top 8, gap 10; radio 18 (accent #2F8A4A);
//              .tq-pdf 34x40 radius 8 14 8 8 #E5484D, 9px 800 ls .54 white; b 13.5 700 nowrap ellipsis; small 11.5 #7A8494 (inline, 22.475 line)
// The radio is the browser's native control (accent-color): drawn as the reference shows it, a ring with a dot when checked.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Icon, SheetFrame } from '../../components';
import { closeSheet, push } from '../../navigation/nav';
import type { SheetProps } from '../../navigation/routes';
import {
  clearStagedSplitShareFile,
  consumeSplitShareIntent,
  getStagedSplitShareFile,
  pickSplitPdfFile,
} from '../../screens/library/tracker/ntActions';
import { ProcBox } from '../../screens/practice/parts/Proc';
import { formatFileSizeLabel } from '../../services/pickers';
import { formatPdfSplitCredits } from '../../services/credits';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { setS, useStore } from '../../store';
import { font, Txt } from '../../theme';
import { ByPay, DlIn, MvLab } from './trackerParts';

export function Radio({ on }: { on: boolean }): React.JSX.Element {
  return <View style={[s.radio, on && s.radioOn]}>{on ? <View style={s.dot} /> : null}</View>;
}

function TrackerSplitPdfSheet(_: SheetProps): React.JSX.Element {
  const DOCS = useStore(st => st.DOCS);
  const splitBusy = useStore(st => st.ntSplitBusy);
  const splitResult = useStore(st => st.splitResult);
  const [sel, setSel] = useState(0);
  const live = isLiveSession() && !isDemoHarnessMode();
  const [ranges, setRanges] = useState(() => (live ? '' : '1-20, 21-42'));
  const [sharedPdf, setSharedPdf] = useState(() => getStagedSplitShareFile());

  useEffect(() => {
    const consumed = consumeSplitShareIntent();
    if (consumed) setSharedPdf(consumed);
  }, []);

  const handleClose = (): void => {
    clearStagedSplitShareFile();
    setS({ splitResult: null });
    closeSheet();
  };

  if (splitResult && splitResult.notes.length > 0) {
    const firstSubj = splitResult.notes[0]?.subject;
    const uniqueSubjects = Array.from(new Set(splitResult.notes.map(n => n.subject).filter(Boolean)));
    return (
      <SheetFrame title="Split complete" onClose={handleClose} testID="trackerSplitPdf">
        <Txt style={s.p} testID="trackerSplitPdf.resultSummary">
          {`${splitResult.documentName} extracted into ${splitResult.notes.length} subject note${splitResult.notes.length === 1 ? '' : 's'} across ${uniqueSubjects.length} folder${uniqueSubjects.length === 1 ? '' : 's'}:`}
        </Txt>
        {uniqueSubjects.length > 0 ? (
          <View style={s.subjChips} testID="trackerSplitPdf.subjects">
            {uniqueSubjects.map(subj => (
              <Pressable
                key={subj}
                style={s.subjChip}
                onPress={() => {
                  setS({ splitResult: null });
                  closeSheet();
                  push('folder', subj);
                }}
              >
                <Icon name="folder" size={12} color="#1F8A55" />
                <Txt style={s.subjChipTx}>{subj}</Txt>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={s.resultList}>
          {splitResult.notes.map((item, idx) => (
            <Pressable
              key={`${item.id}-${idx}`}
              style={s.resultCard}
              onPress={() => {
                setS({ splitResult: null });
                closeSheet();
                push('ntNote', item.id);
              }}
              testID={`trackerSplitPdf.result.${idx}`}
            >
              <View style={s.resultHead}>
                <View style={s.resultBadge}>
                  <Txt style={s.resultBadgeTx}>{item.subject}</Txt>
                </View>
                <Icon name="chev" size={14} color="#8A93A0" />
              </View>
              <Txt style={s.resultTitle} numberOfLines={1}>
                {item.title}
              </Txt>
              {item.snippet ? (
                <Txt style={s.resultSnippet} numberOfLines={2}>
                  {item.snippet}
                </Txt>
              ) : null}
            </Pressable>
          ))}
        </View>
        {firstSubj ? (
          <ByPay
            label={`Open ${firstSubj} Notes`}
            icon="folder"
            onPress={() => {
              setS({ splitResult: null });
              closeSheet();
              push('folder', firstSubj);
            }}
            testID="trackerSplitPdf.openFolder"
          />
        ) : null}
        <Pressable style={s.doneBtn} onPress={handleClose} testID="trackerSplitPdf.done">
          <Txt style={s.doneBtnTx}>Done</Txt>
        </Pressable>
      </SheetFrame>
    );
  }

  const pdfDocs = live ? [] : DOCS.filter(d => d.k === 'PDF').slice(0, 3);
  const sharedMeta = sharedPdf ? formatPdfSplitCredits(sharedPdf.size || 0) : null;
  const doneCount = splitBusy ? (splitBusy.prog >= 85 ? 3 : splitBusy.prog >= 35 ? 2 : splitBusy.prog >= 10 ? 1 : 0) : 0;

  const handlePickPdf = (): void => {
    if (splitBusy) return;
    pickSplitPdfFile()
      .then(picked => {
        if (picked) setSharedPdf(picked);
      })
      .catch(() => {});
  };

  return (
    <SheetFrame title="Split a PDF" onClose={handleClose} testID="trackerSplitPdf">
      <Txt style={s.p}>
        Upload a PDF to extract text, split it across your Notes Tracker subject folders (including custom folders), and auto-name each note.
      </Txt>
      {sharedPdf ? (
        <View style={s.f} testID="trackerSplitPdf.shared">
          <Radio on />
          <View style={s.pdf}>
            <Txt style={s.pdfTx}>PDF</Txt>
          </View>
          <View style={s.d}>
            <Txt style={s.b} numberOfLines={1}>
              {sharedPdf.name}
            </Txt>
            <Txt style={s.small}>
              <Txt style={s.sizeBold}>{formatFileSizeLabel(sharedPdf.size || 0)}</Txt>
              {sharedMeta ? (
                <>
                  {' · '}
                  <Txt style={s.creditsOrange}>{`${sharedMeta.credits} credit${sharedMeta.credits === 1 ? '' : 's'}`}</Txt>
                </>
              ) : null}
            </Txt>
          </View>
          {!splitBusy ? (
            <Pressable
              style={s.changeBtn}
              onPress={handlePickPdf}
              testID="trackerSplitPdf.change"
            >
              <Txt style={s.changeBtnTx}>Change</Txt>
            </Pressable>
          ) : null}
        </View>
      ) : pdfDocs.length > 0 ? (
        pdfDocs.map((d, i) => (
          <Pressable key={`${d.t}-${i}`} style={s.f} disabled={Boolean(splitBusy)} onPress={() => setSel(i)} testID={`trackerSplitPdf.${i}`}>
            <Radio on={sel === i} />
            <View style={s.pdf}>
              <Txt style={s.pdfTx}>PDF</Txt>
            </View>
            <View style={s.d}>
              <Txt style={s.b} numberOfLines={1}>
                {d.t}
              </Txt>
              <Txt style={s.small}>{d.m}</Txt>
            </View>
          </Pressable>
        ))
      ) : live ? (
        <Pressable style={s.pickBox} disabled={Boolean(splitBusy)} onPress={handlePickPdf} testID="trackerSplitPdf.empty">
          <View style={s.pickIcon}>
            <Icon name="upload" size={20} color="#2F8A4A" />
          </View>
          <Txt style={s.pickTitle}>Choose a PDF from your device</Txt>
          <Txt style={s.pickSub}>Up to 32 MB · auto-routed by subject folder</Txt>
        </Pressable>
      ) : null}
      <MvLab>{live ? 'Page ranges (optional)' : 'Page ranges'}</MvLab>
      <DlIn
        value={ranges}
        onChangeText={setRanges}
        placeholder={live ? 'Leave blank for full PDF, or e.g. 1-20, 21-42' : undefined}
        accessibilityLabel="Page ranges"
        testID="trackerSplitPdf.ranges"
      />
      {splitBusy ? (
        <View style={s.procWrap} testID="trackerSplitPdf.progress">
          <ProcBox
            title={`${splitBusy.label} (${splitBusy.prog}%)`}
            steps={['Preparing PDF', 'Splitting by subject', 'Saving notes to Tracker']}
            done={doneCount}
          />
          <View style={s.progTrack}>
            <View style={[s.progFill, { width: `${Math.max(5, Math.min(100, splitBusy.prog))}%` }]} />
          </View>
        </View>
      ) : null}
      <ByPay
        label={splitBusy ? `${splitBusy.label} (${splitBusy.prog}%)` : 'Split into files'}
        icon="scissors"
        disabled={Boolean(splitBusy)}
        onPress={() => act('nsSplitGo', undefined, { selIndex: sel, ranges })}
        testID="trackerSplitPdf.go"
      />
    </SheetFrame>
  );
}

const s = StyleSheet.create({
  p: { fontSize: 13.5, lineHeight: 19.575, color: '#5B6472', marginBottom: 10 },
  f: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, marginTop: 8, borderRadius: 14, boxShadow: '0px 0px 0px 1px #E6EBF1' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: '#767676', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: '#2F8A4A' },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#2F8A4A' },
  pdf: { width: 34, height: 40, borderTopLeftRadius: 8, borderTopRightRadius: 14, borderBottomRightRadius: 8, borderBottomLeftRadius: 8, backgroundColor: '#E5484D', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  pdfTx: { ...font('sans', 800), fontSize: 9, lineHeight: 13.05, letterSpacing: 0.54, color: '#FFFFFF' },
  d: { flex: 1, minWidth: 0 },
  b: { ...font('sans', 700), fontSize: 13.5, lineHeight: 19.575 },
  small: { fontSize: 11.5, lineHeight: 22.475, color: '#7A8494' },
  sizeBold: { ...font('sans', 700), fontSize: 11.5, color: '#14161C' },
  creditsOrange: { ...font('sans', 700), fontSize: 11.5, color: '#FF6B00' },
  emptyDoc: { padding: 12, marginTop: 6, borderRadius: 14, backgroundColor: '#F6F8FB', boxShadow: '0px 0px 0px 1px #E6EBF1' },
  emptyDocTx: { fontSize: 12.5, lineHeight: 18.5, color: '#5B6472' },
  pickBox: { alignItems: 'center', padding: 18, marginTop: 4, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#BFE3CB', backgroundColor: '#F3FAF5' },
  pickIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#E3F4EA', alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  pickTitle: { ...font('sans', 700), fontSize: 14, color: '#14161C' },
  pickSub: { fontSize: 11.5, color: '#5B6472', marginTop: 2 },
  changeBtn: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#F1F4F8' },
  changeBtnTx: { ...font('sans', 700), fontSize: 11.5, color: '#3A404B' },
  subjChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  subjChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, backgroundColor: '#ECF8F1' },
  subjChipTx: { ...font('sans', 700), fontSize: 12, color: '#1F8A55' },
  procWrap: { marginTop: 14 },
  progTrack: { height: 5, borderRadius: 3, backgroundColor: '#DDF3E6', marginTop: 8, overflow: 'hidden' },
  progFill: { height: '100%', borderRadius: 3, backgroundColor: '#1FA463' },
  resultList: { gap: 8, marginTop: 6 },
  resultCard: { padding: 12, borderRadius: 14, backgroundColor: '#FFFFFF', boxShadow: '0px 0px 0px 1px #E6EBF1' },
  resultHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  resultBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: '#ECF8F1' },
  resultBadgeTx: { ...font('sans', 700), fontSize: 11, color: '#1F8A55' },
  resultTitle: { ...font('sans', 700), fontSize: 13.5, color: '#14161C' },
  resultSnippet: { fontSize: 12, lineHeight: 17.5, color: '#6B7380', marginTop: 3 },
  doneBtn: { height: 46, marginTop: 10, borderRadius: 14, backgroundColor: '#EEF1F6', alignItems: 'center', justifyContent: 'center' },
  doneBtnTx: { ...font('sans', 700), fontSize: 14, color: '#14161C' },
});

export default TrackerSplitPdfSheet;
