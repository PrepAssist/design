// Source: PrepAssist.html L8006-L8006 (VIEWS.note2)
// Source: PrepAssist.html L8028-L8054 (nrHTML)
// Source: PrepAssist.html L8055-L8059 (nrMount)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { NotePdfView } from '../../components/notes/NotePdfView';
import { openPdfNative } from '../../services/shareIntent';
import { act } from '../../actions';
import { Btn, Icon, RichText } from '../../components';
import type { RichTextStyles } from '../../components';
import { NOTESYS } from '../../data';
import { back, toast } from '../../navigation/nav';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { getLiveNotesSystem, subscribeLiveHydration } from '../../services/bootstrap';
import { saveUserFlashcard } from '../../services/flashcards';
import { incrementNoteView } from '../../services/notes-system';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import { adminNoteToReaderView } from '../../services/studyHelpers';
import { useStore } from '../../store';
import { font, Txt, useInsets } from '../../theme';
import { ProcBox } from '../practice/parts/Proc';
import { Spin } from '../practice/parts/Spin';
import { getNsBusyState, subscribeNsBusyState, type NsBusyState } from './notes/nsActions';

const BODY_TYPO: Record<number, { fontSize: number; lineHeight: number; glanceSize: number; glanceLine: number }> = {
  1: { fontSize: 14, lineHeight: 22, glanceSize: 13, glanceLine: 18 },
  2: { fontSize: 16, lineHeight: 25, glanceSize: 14.5, glanceLine: 20 },
  3: { fontSize: 18, lineHeight: 28, glanceSize: 16, glanceLine: 22 },
};

function subjectMatchesFolder(subj: string, folderKey: string): boolean {
  const sLow = (subj || '').toLowerCase();
  const fLow = (folderKey || '').toLowerCase();
  if (!sLow || !fLow) return false;
  if (sLow.includes(fLow) || fLow.includes(sLow)) return true;
  if (fLow === 'eco' && sLow.includes('econom')) return true;
  if (fLow === 'geo' && sLow.includes('geograph')) return true;
  if (fLow === 'env' && sLow.includes('environ')) return true;
  if (fLow === 'snt' && sLow.includes('science')) return true;
  if (fLow === 'ir' && sLow.includes('international')) return true;
  return false;
}

interface RelatedItem {
  id: string;
  title: string;
  meta: string;
  kind: 'note2' | 'ntNote';
}

function Note2Screen({ arg }: ViewProps): React.JSX.Element {
  const { sat, sab } = useInsets();
  const live = isLiveSession() && !isDemoHarnessMode();
  const id = arg || (live ? '' : 'ns1');
  const [, setHydrationTick] = useState(0);
  const [busy, setBusy] = useState<NsBusyState>(() => getNsBusyState());
  const [helpful, setHelpful] = useState<boolean | null>(null);
  const arSize = useStore(s => s.arSize);
  const ntMap = useStore(s => s.NT);

  useEffect(() => {
    const unsubBusy = subscribeNsBusyState(setBusy);
    const unsubHydration = live ? subscribeLiveHydration(() => setHydrationTick(t => t + 1)) : undefined;
    return () => {
      unsubBusy();
      unsubHydration?.();
    };
  }, [live]);

  const liveRaw = live ? getLiveNotesSystem() : [];
  const isLiveNotePresent = liveRaw.some(x => x.id === id);
  const sourceNotes = live ? liveRaw.map(adminNoteToReaderView) : NOTESYS;
  const n = live ? sourceNotes.find(x => x.id === id) : (sourceNotes.find(x => x.id === id) || sourceNotes[0]);
  const idx = n ? sourceNotes.indexOf(n) : -1;
  const nx = sourceNotes.length > 1 && idx >= 0 ? sourceNotes[(idx + 1) % sourceNotes.length] : undefined;

  const viewedIdRef = useRef<string | null>(null);
  useEffect(() => {
    setHelpful(null);
    viewedIdRef.current = null;
  }, [id]);

  useEffect(() => {
    if (live && id && viewedIdRef.current !== id && isLiveNotePresent) {
      viewedIdRef.current = id;
      incrementNoteView(id).catch(() => {});
    }
  }, [live, id, isLiveNotePresent]);

  const nsSaved = useStore(s => s.nsSaved);
  const isSaved = Boolean(id && nsSaved.has(id));
  const typo = BODY_TYPO[arSize] ?? BODY_TYPO[1];

  const bodyRichStyles = useMemo<RichTextStyles>(
    () => ({
      base: { fontSize: typo.fontSize, lineHeight: typo.lineHeight, color: '#25272D' },
      b: font('sans', 700),
      p: { marginTop: 6 },
      ul: { paddingLeft: 18, marginTop: 6 },
      li: { fontSize: typo.fontSize, lineHeight: typo.lineHeight, color: '#25272D', marginTop: 4 },
      first: { p: { marginTop: 0 }, ul: { marginTop: 0 } },
    }),
    [typo.fontSize, typo.lineHeight],
  );

  const relatedNotes: RelatedItem[] = [];
  if (n) {
    const seen = new Set<string>([n.id]);

    for (const cand of sourceNotes) {
      if (relatedNotes.length >= 3) break;
      if (!seen.has(cand.id) && cand.subj === n.subj) {
        seen.add(cand.id);
        relatedNotes.push({
          id: cand.id,
          title: cand.t,
          meta: `${cand.min} min read · ${cand.subj}`,
          kind: 'note2',
        });
      }
    }

    if (live && relatedNotes.length < 3) {
      const ntEntries = Object.entries(ntMap || {});
      for (const [folderKey, folderNotes] of ntEntries) {
        if (!subjectMatchesFolder(n.subj, folderKey)) continue;
        for (const tn of folderNotes) {
          if (relatedNotes.length >= 3) break;
          if (!seen.has(tn.id)) {
            seen.add(tn.id);
            relatedNotes.push({
              id: tn.id,
              title: tn.t,
              meta: `${tn.d || 'Recent'} · Your Tracker note`,
              kind: 'ntNote',
            });
          }
        }
      }

      if (relatedNotes.length < 3) {
        for (const cand of sourceNotes) {
          if (relatedNotes.length >= 3) break;
          if (!seen.has(cand.id)) {
            seen.add(cand.id);
            relatedNotes.push({
              id: cand.id,
              title: cand.t,
              meta: `${cand.min} min read · ${cand.subj}`,
              kind: 'note2',
            });
          }
        }
      }

      if (relatedNotes.length < 3) {
        for (const folderNotes of Object.values(ntMap || {})) {
          for (const tn of folderNotes) {
            if (relatedNotes.length >= 3) break;
            if (!seen.has(tn.id)) {
              seen.add(tn.id);
              relatedNotes.push({
                id: tn.id,
                title: tn.t,
                meta: `${tn.d || 'Recent'} · Your Tracker note`,
                kind: 'ntNote',
              });
            }
          }
        }
      }
    }
  }

  const [progress, setProgress] = useState(0);
  const scrollRef = useRef<any>(null);
  const sectionsTopRef = useRef(0);
  const sectionYRef = useRef<Record<number, number>>({});

  const handleScroll = (event: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }): void => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const maxScroll = contentSize.height - layoutMeasurement.height;
    if (maxScroll > 0) {
      const p = Math.min(100, Math.max(0, (contentOffset.y / maxScroll) * 100));
      setProgress(prev => (Math.abs(prev - p) >= 2 || p === 0 || p === 100 ? p : prev));
    }
  };

  const viewedRef = useRef<string | null>(null);
  useEffect(() => {
    const id = n?.id;
    if (id && viewedRef.current !== id) {
      viewedRef.current = id;
      const { incrementNoteView } = require('../../services/notes-system') as typeof import('../../services/notes-system');
      incrementNoteView(id).catch(() => {});
    }
  }, [n?.id]);

  if (!n) {
    return (
      <View style={s.root} testID="note2.empty">
        <View style={[s.topBar, { paddingTop: sat, height: 48 + sat }]}>
          <Pressable style={s.topIb} hitSlop={6} onPress={() => act('back')} accessibilityLabel="Back" testID="note2.back">
            <Icon name="back" size={18} color="#14161C" />
          </Pressable>
          <View style={s.srcWrap}>
            <Icon name="logo" size={16} color="#1B8AD3" />
            <Txt style={s.srcTx}>PrepAssist Notes</Txt>
          </View>
          <View style={s.topIb} />
        </View>
        <View style={s.emptyWrap}>
          <Txt style={s.emptyTitle}>Compendium unavailable</Txt>
          <Txt style={s.emptySub}>This compendium is no longer available or has not finished syncing yet.</Txt>
          <Btn variant="ink" small label="Go back" onPress={() => act('back')} testID="note2.empty.back" />
        </View>
      </View>
    );
  }

  const isDownloadingPdf = busy.downloadingPdfId === n.id;
  const isGeneratingQuiz = busy.generatingQuizId === n.id;

  const handleShare = (): void => {
    Share.share({
      title: n.t,
      message: `${n.t} (${n.subj})\n\nOfficial PrepAssist UPSC Study Note.\n\nRead on PrepAssist: https://prepassist.in/notes`,
    }).catch(() => {});
  };

  const handleHelpfulVote = (vote: boolean): void => {
    setHelpful(vote);
    toast(vote ? 'Glad this note helped!' : 'Thanks for the feedback!', 'check');
  };

  const rawAdminNote = liveRaw.find(x => x.id === id);
  const pdfUrl = rawAdminNote?.pdfUrl || '';
  const isPdfNote = rawAdminNote?.contentType === 'pdf' || Boolean(pdfUrl);

  if (isPdfNote) {
    return (
      <View style={s.root} testID="view.note2.pdf">
        <NotePdfView pdfUrl={pdfUrl} title={n.t} onBack={() => back()} />
      </View>
    );
  }

  return (
    <View style={s.root} testID="view.note2">
      <View style={[s.topBar, { paddingTop: sat, height: 48 + sat }]}>
        <Pressable style={s.topIb} hitSlop={6} onPress={() => act('back')} accessibilityLabel="Back" testID="note2.back">
          <Icon name="back" size={18} color="#14161C" />
        </Pressable>
        <View style={s.srcWrap}>
          <Icon name="logo" size={16} color="#1B8AD3" />
          <Txt style={s.srcTx} numberOfLines={1}>PrepAssist Notes</Txt>
        </View>
        <Pressable
          style={[s.topIb, arSize > 1 && s.aaOn]}
          hitSlop={6}
          onPress={() => act('arSize')}
          accessibilityLabel="Text size"
          testID="note2.arSize"
        >
          <Txt style={[s.aaTx, arSize > 1 && s.aaTxOn]}>Aa</Txt>
        </Pressable>
        <Pressable
          style={[s.topIb, isSaved && s.saveOn]}
          hitSlop={6}
          onPress={() => act('nrSave', n.id)}
          accessibilityLabel="Bookmark compendium"
          testID="note2.save"
        >
          <Icon name="bookmark" size={18} color={isSaved ? '#1B8AD3' : '#14161C'} />
        </Pressable>
        <Pressable style={s.topIb} hitSlop={6} onPress={handleShare} accessibilityLabel="Share compendium" testID="note2.share">
          <Icon name="share" size={18} color="#14161C" />
        </Pressable>
        <Pressable
          style={s.topIb}
          hitSlop={6}
          onPress={() => act('nrDl', n.id)}
          disabled={isDownloadingPdf}
          accessibilityLabel="Download PDF"
          testID="note2.download"
        >
          {isDownloadingPdf ? (
            <View style={s.spinPillBlue}>
              <Spin />
            </View>
          ) : (
            <Icon name="download" size={18} color="#14161C" />
          )}
        </Pressable>
        <View style={s.progTrack}>
          <View style={[s.progFill, { width: `${progress}%` }]} />
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={s.scroller}
        contentContainerStyle={s.scrollerContent}
        onScroll={handleScroll}
        scrollEventThrottle={64}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={s.hero}>
          <View style={[s.heroBadge, { backgroundColor: n.c }]}>
            <Icon name={n.ic as any} size={13} color="#FFFFFF" />
            <Txt style={s.heroBadgeTx}>{n.subj}</Txt>
          </View>
          <Txt style={s.h1}>{n.t}</Txt>
          <View style={s.metaRow}>
            <View style={s.metaItem}>
              <Icon name="clock" size={12} color="#7A8494" />
              <Txt style={s.metaTx}>{`${n.min} min read`}</Txt>
            </View>
            <Txt style={s.metaTag}>{n.tag}</Txt>
            {n.pyq ? (
              <View style={s.metaItem}>
                <Icon name="target" size={12} color="#6C5DD3" />
                <Txt style={[s.metaTx, s.metaTxPurple]}>{`${n.pyq} PYQs linked`}</Txt>
              </View>
            ) : null}
          </View>
          <View style={s.verBox}>
            <Icon name="shield" size={18} color="#2F8A4A" />
            <View style={s.verTxt}>
              <Txt style={s.verB}>Verified faculty compendium</Txt>
              <Txt style={s.verSm}>{`Published ${n.date} · reviewed by the PrepAssist faculty`}</Txt>
            </View>
          </View>
        </View>

        <View style={s.glanceBox}>
          <View style={s.glanceH}>
            <Icon name="spark" size={14} color="#6C5DD3" />
            <Txt style={s.glanceHTx}>At a glance</Txt>
          </View>
          {n.glance.map((g, gi) => (
            <View key={gi} style={s.glanceRow}>
              <Txt style={s.glanceNum}>{`${gi + 1}.`}</Txt>
              <Txt style={[s.glanceTx, { fontSize: typo.glanceSize, lineHeight: typo.glanceLine }]}>{g}</Txt>
            </View>
          ))}
        </View>

        <View style={s.tocBox}>
          <Txt style={s.tocH}>IN THIS NOTE</Txt>
          <View style={s.tocList}>
            {n.sec.map((sec, ki) => (
              <Pressable
                key={ki}
                style={s.tocBtn}
                onPress={() => {
                  const y = sectionYRef.current[ki];
                  if (typeof y === 'number') {
                    scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
                  }
                  act('nrJump', String(ki));
                }}
                testID={`note2.toc.${ki}`}
              >
                <View style={[s.tocIdx, sec[2] === 'trap' && s.tocIdxTrap]}>
                  <Txt style={s.tocIdxTx}>{sec[2] === 'trap' ? '!' : String(ki + 1)}</Txt>
                </View>
                <Txt style={s.tocTitle} numberOfLines={1}>{sec[0]}</Txt>
              </Pressable>
            ))}
          </View>
        </View>

        {(() => {
          const pdfUrl = (n as unknown as { pdfUrl?: string }).pdfUrl;
          if (!pdfUrl) return null;
          return (
            <View style={{ marginBottom: 16 }}>
              <Btn
                variant="brand"
                label="Open PDF"
                onPress={() => {
                  openPdfNative(pdfUrl, n.t).catch(() => {
                    toast('Could not open PDF', 'x');
                  });
                }}
              />
            </View>
          );
        })()}
        <View style={s.sectionsWrap} onLayout={e => { sectionsTopRef.current = e.nativeEvent.layout.y; }}>
          {!(n as unknown as { pdfUrl?: string }).pdfUrl ? n.sec.map((sec, ki) => {
            const isTrap = sec[2] === 'trap';
            return (
              <View
                key={ki}
                style={[s.secBox, isTrap && s.secTrap]}
                onLayout={e => {
                  sectionYRef.current[ki] = sectionsTopRef.current + e.nativeEvent.layout.y;
                }}
              >
                <View style={s.secH}>
                  <View style={[s.secNumBadge, isTrap && s.secNumTrap]}>
                    <Txt style={s.secNumTx}>{isTrap ? '!' : String(ki + 1).padStart(2, '0')}</Txt>
                  </View>
                  <Txt style={s.secTitle}>{sec[0]}</Txt>
                </View>
                {sec[2] === 'grid' && Array.isArray(sec[1]) ? (
                  <View style={s.gridWrap}>
                    {sec[1].map(([a, b], idx2) => (
                      <View key={idx2} style={s.gridItem}>
                        <Txt style={s.gridB}>{a}</Txt>
                        <Txt style={s.gridSm}>{b}</Txt>
                      </View>
                    ))}
                  </View>
                ) : (
                  <RichText html={String(sec[1])} styles={bodyRichStyles} />
                )}
              </View>
            );
          }) : null}
        </View>

        <View style={s.endWrap}>
          {isDownloadingPdf ? (
            <View testID="note2.pdf.proc">
              <ProcBox
                title="Preparing official PDF…"
                steps={['Formatting A4 compendium layout', 'Saving PDF to Downloads']}
                done={1}
              />
            </View>
          ) : null}

          {isGeneratingQuiz ? (
            <View testID="note2.quiz.proc">
              <ProcBox
                title="Generating 5 MCQs…"
                steps={['Analyzing compendium sections', 'Building UPSC Prelims questions']}
                done={1}
              />
            </View>
          ) : null}

          {n.pyq ? (
            <Pressable
              style={s.testBtn}
              onPress={() => act('nrTest')}
              disabled={isGeneratingQuiz}
              testID="note2.test"
            >
              {isGeneratingQuiz ? (
                <View style={s.spinPillPurple}>
                  <Spin />
                </View>
              ) : (
                <Icon name="test" size={20} color="#6C5DD3" />
              )}
              <View style={s.testInfo}>
                <Txt style={s.testB}>{isGeneratingQuiz ? 'Generating 5 MCQs…' : 'Test yourself'}</Txt>
                <Txt style={s.testSm}>5 quick MCQs from this note</Txt>
              </View>
              <Icon name="arrow" size={16} color="#6C5DD3" />
            </Pressable>
          ) : null}

          <View style={s.helpfulBox}>
            <Txt style={s.helpfulPrompt}>Was this study note helpful for your revision?</Txt>
            <View style={s.helpfulBtnRow}>
              <Pressable
                style={[s.helpfulBtn, helpful === true && s.helpfulBtnYes]}
                onPress={() => handleHelpfulVote(true)}
                testID="note2.helpful.yes"
              >
                <Icon name="check" size={14} color={helpful === true ? '#FFFFFF' : '#2F8A4A'} />
                <Txt style={[s.helpfulBtnTx, helpful === true && s.helpfulBtnTxActive]}>Yes, Helpful</Txt>
              </Pressable>
              <Pressable
                style={[s.helpfulBtn, helpful === false && s.helpfulBtnNo]}
                onPress={() => handleHelpfulVote(false)}
                testID="note2.helpful.no"
              >
                <Icon name="help" size={14} color={helpful === false ? '#FFFFFF' : '#7A8494'} />
                <Txt style={[s.helpfulBtnTx, helpful === false && s.helpfulBtnTxActive]}>Needs Details</Txt>
              </Pressable>
            </View>
            {helpful !== null ? (
              <Txt style={s.helpfulThanks} testID="note2.helpful.thanks">Thank you for your feedback!</Txt>
            ) : null}
          </View>

          {relatedNotes.length > 0 ? (
            <View style={s.relatedWrap}>
              <View style={s.relatedH}>
                <Icon name="layers" size={14} color="#2F8A4A" />
                <Txt style={s.relatedHTx}>{`MORE IN ${n.subj.toUpperCase()}`}</Txt>
              </View>
              <View style={s.relatedList}>
                {relatedNotes.map(rel => (
                  <Pressable
                    key={`${rel.kind}-${rel.id}`}
                    style={s.relatedCard}
                    onPress={() => act(rel.kind === 'note2' ? 'nrNext' : 'push', rel.kind === 'note2' ? rel.id : `ntNote:${rel.id}`)}
                    testID={`note2.related.${rel.id}`}
                  >
                    <View style={s.nextInfo}>
                      <Txt style={s.relatedTitle} numberOfLines={2}>{rel.title}</Txt>
                      <Txt style={s.relatedMeta}>{rel.meta}</Txt>
                    </View>
                    <Icon name="arrow" size={15} color="#7A8494" />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {nx && nx.id !== n.id ? (
            <Pressable style={s.nextBtn} onPress={() => act('nrNext', nx.id)} testID="note2.next">
              <View style={s.nextInfo}>
                <Txt style={s.nextSm}>{`Up next · ${nx.subj}`}</Txt>
                <Txt style={s.nextB} numberOfLines={1}>{nx.t}</Txt>
              </View>
              <Icon name="arrow" size={18} color="#14161C" />
            </Pressable>
          ) : null}
        </View>
      </ScrollView>

      <View style={[s.dock, { paddingBottom: Math.max(6, sab) }]}>
        <Pressable style={s.dockBtn} onPress={() => act('mentor')} testID="note2.dock.ask">
          <Icon name="spark" size={18} color="#6C5DD3" />
          <Txt style={s.dockTx}>Ask</Txt>
        </Pressable>
        <Pressable
          style={s.dockBtn}
          onPress={() => act('nrTest')}
          disabled={isGeneratingQuiz}
          testID="note2.dock.practise"
        >
          {isGeneratingQuiz ? (
            <View style={s.spinPillPurple}>
              <Spin />
            </View>
          ) : (
            <Icon name="test" size={18} color="#3B5BCC" />
          )}
          <Txt style={s.dockTx}>{isGeneratingQuiz ? 'Quiz…' : 'Practise'}</Txt>
        </Pressable>
        <Pressable
          style={s.dockBtn}
          onPress={() => {
            const uid = getCurrentUid();
            if (!live || !uid) {
              act('toast', '8 flashcards made from this note');
              return;
            }
            const summary = n.glance[0] || n.t;
            saveUserFlashcard(uid, { topic: n.subj, frontText: `Key takeaways: ${n.t}`, backText: summary })
              .then(() => toast('Flashcard saved to Home revision deck', 'layers'))
              .catch(err => toast(toFriendlyError(err), 'x'));
          }}
          testID="note2.dock.fc"
        >
          <Icon name="layers" size={18} color="#E8890C" />
          <Txt style={s.dockTx}>Flashcards</Txt>
        </Pressable>
        <Pressable
          style={s.dockBtn}
          onPress={() => act('nrDl', n.id)}
          disabled={isDownloadingPdf}
          testID="note2.dock.pdf"
        >
          {isDownloadingPdf ? (
            <View style={s.spinPillInk}>
              <Spin />
            </View>
          ) : (
            <Icon name="download" size={18} color="#14161C" />
          )}
          <Txt style={s.dockTx}>{isDownloadingPdf ? 'PDF…' : 'PDF'}</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  topBar: { flexDirection: 'row', alignItems: 'center', height: 48, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#F1F4F8', position: 'relative' },
  topIb: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  aaOn: { backgroundColor: '#EDF6FD' },
  aaTx: { ...font('book', 600), fontSize: 15, color: '#14161C' },
  aaTxOn: { color: '#1B8AD3' },
  saveOn: {},
  spinPillBlue: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#1B8AD3', alignItems: 'center', justifyContent: 'center' },
  spinPillPurple: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#6C5DD3', alignItems: 'center', justifyContent: 'center' },
  spinPillInk: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#14161C', alignItems: 'center', justifyContent: 'center' },
  srcWrap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  srcTx: { ...font('sans', 700), fontSize: 13, color: '#14161C' },
  progTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: '#F1F4F8' },
  progFill: { height: '100%', backgroundColor: '#1B8AD3' },
  scroller: { flex: 1 },
  scrollerContent: { paddingHorizontal: 16, paddingBottom: 64 },
  hero: { paddingTop: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: '#F1F4F8' },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6 },
  heroBadgeTx: { ...font('sans', 700), fontSize: 11, color: '#FFFFFF' },
  h1: { ...font('book', 500), fontSize: 24, lineHeight: 28, color: '#14161C', marginVertical: 10 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaTx: { fontSize: 12, color: '#7A8494' },
  metaTxPurple: { color: '#6C5DD3' },
  metaTag: { ...font('sans', 600), fontSize: 11.5, color: '#4A505B', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, backgroundColor: '#F1F4F8' },
  verBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: '#F3F9F5', marginTop: 14 },
  verTxt: { flex: 1 },
  verB: { ...font('sans', 700), fontSize: 12.5, color: '#1B6A3A' },
  verSm: { fontSize: 11, color: '#5A7F67', marginTop: 1 },
  glanceBox: { padding: 14, borderRadius: 16, backgroundColor: '#F8F9FD', marginVertical: 14 },
  glanceH: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  glanceHTx: { ...font('sans', 700), fontSize: 12.5, color: '#6C5DD3' },
  glanceRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  glanceNum: { ...font('sans', 700), fontSize: 12.5, color: '#6C5DD3' },
  glanceTx: { flex: 1, fontSize: 13, lineHeight: 18, color: '#3A404B' },
  tocBox: { marginBottom: 16 },
  tocH: { ...font('sans', 800), fontSize: 10.5, letterSpacing: 1.4, color: '#8A93A0', marginBottom: 8 },
  tocList: { gap: 6 },
  tocBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 6 },
  tocIdx: { width: 22, height: 22, borderRadius: 6, backgroundColor: '#F1F4F8', alignItems: 'center', justifyContent: 'center' },
  tocIdxTrap: { backgroundColor: '#FDECEC' },
  tocIdxTx: { ...font('sans', 700), fontSize: 11, color: '#14161C' },
  tocTitle: { flex: 1, fontSize: 13, color: '#4A505B' },
  sectionsWrap: { gap: 18 },
  secBox: { paddingVertical: 10 },
  secTrap: { padding: 12, borderRadius: 14, backgroundColor: '#FFF7F7', borderWidth: 1, borderColor: '#FADBD8' },
  secH: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  secNumBadge: { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: '#F1F4F8' },
  secNumTrap: { backgroundColor: '#FDECEC' },
  secNumTx: { ...font('sans', 700), fontSize: 11, color: '#14161C' },
  secTitle: { ...font('book', 600), fontSize: 18, color: '#14161C', flex: 1 },
  secBody: { fontSize: 14, lineHeight: 22, color: '#25272D' },
  gridWrap: { gap: 8 },
  gridItem: { padding: 10, borderRadius: 10, backgroundColor: '#F8F9FA' },
  gridB: { ...font('sans', 700), fontSize: 13, color: '#14161C' },
  gridSm: { fontSize: 12, color: '#5B6472', marginTop: 2 },
  endWrap: { marginTop: 24, gap: 10 },
  testBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: '#F5F3FF', borderWidth: 1, borderColor: '#E5E1FA' },
  testInfo: { flex: 1 },
  testB: { ...font('sans', 700), fontSize: 14, color: '#6C5DD3' },
  testSm: { fontSize: 12, color: '#7A8494', marginTop: 1 },
  nextBtn: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1' },
  nextInfo: { flex: 1 },
  nextSm: { fontSize: 11.5, color: '#7A8494' },
  nextB: { ...font('book', 600), fontSize: 15, color: '#14161C', marginTop: 2 },
  dock: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: '#F1F4F8', backgroundColor: '#FFFFFF', paddingVertical: 6 },
  dockBtn: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
  dockTx: { ...font('sans', 600), fontSize: 10.5, color: '#5B6472', marginTop: 2 },
  helpfulBox: { padding: 14, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1', gap: 10 },
  helpfulPrompt: { ...font('sans', 700), fontSize: 13, color: '#14161C' },
  helpfulBtnRow: { flexDirection: 'row', gap: 8 },
  helpfulBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 10, backgroundColor: '#F6F8FB', borderWidth: 1, borderColor: '#E6EBF1' },
  helpfulBtnYes: { backgroundColor: '#2F8A4A', borderColor: '#2F8A4A' },
  helpfulBtnNo: { backgroundColor: '#4A505B', borderColor: '#4A505B' },
  helpfulBtnTx: { ...font('sans', 600), fontSize: 12.5, color: '#3A404B' },
  helpfulBtnTxActive: { color: '#FFFFFF' },
  helpfulThanks: { ...font('sans', 600), fontSize: 12, color: '#2F8A4A' },
  relatedWrap: { gap: 8, marginTop: 4 },
  relatedH: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  relatedHTx: { ...font('sans', 800), fontSize: 10.5, letterSpacing: 1.2, color: '#2F8A4A' },
  relatedList: { gap: 8 },
  relatedCard: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1' },
  relatedTitle: { ...font('sans', 600), fontSize: 13.5, color: '#14161C' },
  relatedMeta: { fontSize: 11.5, color: '#7A8494', marginTop: 2 },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 10 },
  emptyTitle: { ...font('book', 500), fontSize: 22, lineHeight: 28, color: '#14161C', textAlign: 'center' },
  emptySub: { fontSize: 14, lineHeight: 21, color: '#7A8494', textAlign: 'center', marginBottom: 8 },
});

const view: ViewDef = {
  Screen: Note2Screen,
};

export default view;
