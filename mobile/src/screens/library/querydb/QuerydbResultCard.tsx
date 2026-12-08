// Source: PrepAssist.html L7974-L7985 (VIEWS.querydb #qdOut result panel and progress state)
import Clipboard from '@react-native-clipboard/clipboard';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, RichText } from '../../../components';
import type { RichTextStyles } from '../../../components';
import { toast } from '../../../navigation/nav';
import { saveCloudNote } from '../../../services/cloud_notes';
import { generateStudyReportPdf } from '../../../services/generate-pdf';
import { markdownToRichHtml } from '../../../services/normalize-content';
import { fetchRagHistory, subscribeCustomKnowledge } from '../../../services/rag_history';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { openPdfNative } from '../../../services/shareIntent';
import { getLiveQdbOutput, setLiveQdbOutput } from '../../../services/studyHelpers';
import { setS, useStore } from '../../../store';
import { font, Txt } from '../../../theme';
import { ProcBox } from '../../practice/parts/Proc';
import { getLastQdbSources } from './qdActions';

const richStyles: RichTextStyles = {
  base: { fontSize: 13.5, lineHeight: 20.5, color: '#25272D' },
  b: font('sans', 700),
  p: { marginTop: 6 },
  ul: { paddingLeft: 16, marginTop: 6 },
  li: { fontSize: 13.5, lineHeight: 20.5, color: '#25272D', marginTop: 3 },
  first: { p: { marginTop: 0 }, ul: { marginTop: 0 } },
};

const BUSY_STEPS = [
  'Scanning your Cloud Vault & knowledge base',
  'Matching syllabus & current affairs context',
  'Structuring UPSC-ready Markdown notes',
];

export function QuerydbResultCard(): React.JSX.Element | null {
  const qdb2 = useStore(s => s.qdb2);
  const [copied, setCopied] = useState(false);
  const [busyStep, setBusyStep] = useState(1);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!qdb2.busy) {
      setBusyStep(1);
      return;
    }
    const t1 = setTimeout(() => setBusyStep(2), 550);
    const t2 = setTimeout(() => setBusyStep(3), 1150);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [qdb2.busy]);

  useEffect(() => {
    const uid = getCurrentUid();
    if (!isLiveSession() || isDemoHarnessMode() || !uid) return;
    let alive = true;
    const unsub = subscribeCustomKnowledge(uid, items => {
      if (!alive) return;
      setS(st => ({
        qdb2: {
          ...st.qdb2,
          items: items.map(x => (x.text.length > 120 ? `${x.text.slice(0, 118)}…` : x.text)),
        },
      }));
    });
    fetchRagHistory(uid)
      .then(hist => {
        if (!alive || hist.length === 0 || getLiveQdbOutput()) return;
        const latest = hist[0];
        setLiveQdbOutput({
          q: latest.query,
          subj: latest.subject || 'General Studies',
          answer: latest.answer,
          ts: Date.now(),
        });
        setS(st => ({
          qdb2: {
            ...st.qdb2,
            out: { q: latest.query, subj: latest.subject || st.qdb2.subj },
          },
        }));
      })
      .catch(() => {});
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  if (!qdb2.busy && !qdb2.out) return null;

  if (qdb2.busy) {
    return (
      <View style={cs.busyWrap} testID="querydb.result">
        <ProcBox title="Synthesizing study notes…" steps={BUSY_STEPS} done={busyStep} />
      </View>
    );
  }

  const liveMode = isLiveSession() && !isDemoHarnessMode();
  const liveOut = getLiveQdbOutput();
  const queryTitle = qdb2.out?.q || liveOut?.q || '';
  const subj = qdb2.out?.subj || liveOut?.subj || qdb2.subj || 'General Studies';
  const matchedSources = liveMode ? getLastQdbSources(queryTitle) : [];
  const hasLiveAnswer = Boolean(liveOut && (!qdb2.out || liveOut.q === qdb2.out.q));
  const markdown = hasLiveAnswer
    ? liveOut!.answer
    : liveMode
      ? ''
      : `### ${queryTitle}\n\n- **Constitutional & syllabus anchor:** Key frameworks linked to ${subj}.\n- **Core analysis:** Synthesised across your vault notes, PYQ trends, and current affairs updates.\n- **Prelims & Mains takeaway:** Compress definitions into 2 lines and support arguments with statutory examples.`;

  if (liveMode && !markdown) return null;

  const handleSave = (): void => {
    const uid = getCurrentUid();
    if (!liveMode || !uid) {
      toast('Saved to Notes Tracker', 'bookmark');
      return;
    }
    saveCloudNote({
      userId: uid,
      title: queryTitle || 'Synthesised Vault Note',
      content: markdown,
      subject: subj,
      categoryType: 'core',
      type: 'text',
      tags: ['RAG', 'AI Note'],
      isStaged: false,
    })
      .then(() => toast('Saved to Notes Tracker', 'bookmark'))
      .catch(err => toast(toFriendlyError(err), 'x'));
  };

  const handleCopyMd = (): void => {
    Clipboard.setString(markdown);
    setCopied(true);
    toast('Copied markdown to clipboard', 'check');
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  const handleExportPdf = (): void => {
    toast('Generating branded PDF…', null);
    generateStudyReportPdf({
      title: queryTitle || 'Vault Research Note',
      subject: subj,
      badge: 'Query Database',
      bodyMarkdown: markdown,
    })
      .then(path => {
        if (path) {
          openPdfNative(path, queryTitle || 'Vault Note').catch(() => {});
          toast('PDF ready', 'download');
        }
      })
      .catch(err => toast(toFriendlyError(err), 'x'));
  };

  return (
    <View style={cs.card} testID="querydb.result">
      <View style={cs.head}>
        <Icon name="spark" size={16} color="#6C5DD3" />
        <View style={cs.flex1}>
          <Txt style={cs.k}>{`${subj.toUpperCase()} · SYNTHESISED NOTE`}</Txt>
          <Txt style={cs.title} numberOfLines={2}>
            {queryTitle}
          </Txt>
        </View>
      </View>
      <View style={cs.body}>
        <RichText html={markdownToRichHtml(markdown)} styles={richStyles} />
      </View>
      {matchedSources.length > 0 ? (
        <View style={cs.sourcesBox} testID="querydb.sources">
          <Txt style={cs.sourcesLbl}>SOURCES INTEGRATED</Txt>
          {matchedSources.map((src, i) => (
            <View key={i} style={cs.sourceRow}>
              <Icon name="doc" size={12} color="#6C5DD3" />
              <Txt style={cs.sourceTx} numberOfLines={1}>
                {src}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      <View style={cs.actions}>
        <Pressable style={cs.actBtn} onPress={handleSave} testID="querydb.save">
          <Icon name="bookmark" size={14} color="#6C5DD3" />
          <Txt style={cs.actTx}>Save to Tracker</Txt>
        </Pressable>
        <Pressable style={cs.actBtn} onPress={handleCopyMd} testID="querydb.copy">
          <Icon name={copied ? 'check' : 'notes'} size={14} color="#6C5DD3" />
          <Txt style={cs.actTx}>{copied ? 'Copied' : 'Copy MD'}</Txt>
        </Pressable>
        <Pressable style={cs.actBtn} onPress={handleExportPdf} testID="querydb.pdf">
          <Icon name="download" size={14} color="#6C5DD3" />
          <Txt style={cs.actTx}>Export PDF</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const cs = StyleSheet.create({
  busyWrap: { marginTop: 14 },
  flex1: { flex: 1 },
  card: {
    marginTop: 14,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E1FA',
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#F1F4F8' },
  k: { ...font('sans', 700), fontSize: 10, letterSpacing: 1.2, color: '#6C5DD3' },
  title: { ...font('book', 600), fontSize: 16, lineHeight: 20, color: '#14161C', marginTop: 2 },
  body: { paddingVertical: 10 },
  sourcesBox: { paddingTop: 8, paddingBottom: 10, borderTopWidth: 1, borderTopColor: '#F1F4F8', gap: 4 },
  sourcesLbl: { ...font('sans', 700), fontSize: 10, letterSpacing: 1.1, color: '#8A93A0', marginBottom: 2 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sourceTx: { flex: 1, fontSize: 12, color: '#4A505B' },
  actions: { flexDirection: 'row', gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F1F4F8' },
  actBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#F5F3FF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  actTx: { ...font('sans', 700), fontSize: 11.5, color: '#6C5DD3' },
});
