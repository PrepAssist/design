// Source: PrepAssist.html L10508-L10520 (VIEWS.ntNote)
// Source: PrepAssist.html L10504-L10507 (noteBody), L10126-L10143 + L10302-L10309 (.n2-doc, .n2-eb, .n2-tags, .n2-ubar, .n2-mg, .n2-body, .n2-ai), L10083 (.n2-k), L10081 (.n2-sa)
// Computed (reference/android/view-ntNote, -no-updates, -merged):
//   .n2-doc    padding 22 18 20, radius 22, white, ring 1px #E6EBF1; ::before 110 high linear(mix(fc 12%, #fff), #fff)
//   .n2-eb     row gap 6, 11.5px 700 fc, icon 14; em margin-left auto 500 #8A93A0
//   h1         EB Garamond 500 27 / 32.4 #14161C, margin-top 8
//   .n2-tags   margin-top 10, gap 6; span padding 3 8 radius 7 #F1F4F8 11.5px 600 #5B6472
//   .n2-ubar   margin-top 14, padding 10 12, radius 14, #F0F9F3 + inset ring #D4EEDD; 30 box radius 9 #1FA463; b 13.5 700; small 11.5 #4E7A62
//   .n2-mg     margin-top 14, padding 12 14, radius 14, #F3F1FD, inset 3px 0 #6C5DD3; h6 11px 800 ls .88 uppercase #5A4CC0
//   .n2-body   margin-top 14, padding-top 14, border-top 1px #F0F2F6; h5 14.5 700 #14161C (margin-top 14, first 0);
//              p 14.5 / 23.2 #2A2E36 margin-top 6; ul padding-left 18 margin-top 6; li 14 / 21.7 #2A2E36 margin-top 5
//   .n2-k      margin 20 2 10, 10.5px 800 ls 1.47 uppercase #8A93A0
//   .n2-ai     wrap, gap 8; buttons 38 high padding 0 14 radius 12 white ring #E8ECF2 13px 600; icons 15 #3E9A55
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Icon, pageHeaderActStyle, RichText } from '../../components';
import type { RichTextStyles } from '../../components';
import type { IconName } from '../../icons/iconPaths.generated';
import { openSheet, toast } from '../../navigation/nav';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { generateQuizAIAPI, notesGenerateAPI } from '../../services/api';
import { getLiveCloudNotesMap, getRawCloudNoteContent, subscribeLiveHydration } from '../../services/bootstrap';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../services/credits';
import { saveUserFlashcard } from '../../services/flashcards';
import { markdownToRichHtml } from '../../services/normalize-content';
import { mapBackendQuizToStore, setActiveQuizQuestions } from '../../services/quizHelpers';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import { openPdfNative } from '../../services/shareIntent';
import { N2In, N2Lab } from '../../sheets/library/trackerParts';
import { setS, useStore } from '../../store';
import { font, Txt } from '../../theme';
import { ProcBox } from '../practice/parts/Proc';
import { Spin } from '../practice/parts/Spin';
import { mix } from './mix';
import { foldKey, noteBy } from './tracker/nt';
import type { NtNote } from './tracker/nt';
import { deleteTrackerNote, editTrackerNote, getEditedNoteContent } from './tracker/ntActions';

const esc = (v: string): string =>
  v.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c);

/** noteBody (L10504-L10507). `esc(n.p)` is text inside <p>: escaped here so the string stays literal. */
export function noteBody(n: NtNote): string {
  const liveMd = getEditedNoteContent(n.id) ?? getRawCloudNoteContent(n.id);
  if (liveMd) {
    return markdownToRichHtml(liveMd);
  }
  return n.t === 'Cooperatives'
    ? '<h5>Constitutional status</h5><ul><li><b>97th Amendment (2011):</b> right to form cooperatives under Art 19(1)(c); Art 43B (DPSP); Part IX-B.</li><li><b>Entry 32, List II</b> — cooperative societies are a State subject; multi-State societies under the Union.</li></ul><h5>Institutions</h5><ul><li>Ministry of Cooperation created in July 2021.</li><li>NCDC, NAFED, IFFCO, AMUL as leading examples.</li></ul><h5>Issues</h5><ul><li>Political interference, weak governance, poor audit and low professional management.</li></ul>'
    : `<p>${esc(n.p)}</p><h5>Key points</h5><ul><li>Definition, constitutional or statutory basis</li><li>Important committees, reports and judgments</li><li>Recent developments and PYQ angles</li></ul>`;
}

/** `.n2-body` / `.n2-ub` / `.n2-mg` content styles (L10135-L10141). */
export const bodyStyles: RichTextStyles = {
  base: { fontSize: 14.5, lineHeight: 23.2, color: '#2A2E36' },
  b: font('sans', 700),
  p: { marginTop: 6 },
  h5: { ...font('sans', 700), fontSize: 14.5, lineHeight: 21.025, color: '#14161C', marginTop: 14 },
  h4: { ...font('sans', 600), fontSize: 16, lineHeight: 23.2, letterSpacing: 0.32, textTransform: 'uppercase', color: '#14161C', marginBottom: 10 },
  ul: { paddingLeft: 18, marginTop: 6 },
  li: { fontSize: 14, lineHeight: 21.7, color: '#2A2E36', marginTop: 5 },
  first: { h5: { marginTop: 0 } },
};

function NtNoteAction({ arg }: ViewProps): React.JSX.Element {
  const NT = useStore(s => s.NT);
  const n = noteBy(arg ?? '', { NT });
  const on = !!n?.star;
  return (
    <Pressable style={[pageHeaderActStyle, nn.sa]} onPress={() => act('ntStar', arg)} accessibilityLabel="Star" testID="ntNote.star">
      <Icon name="star" color={on ? '#F5A01F' : '#8A93A0'} fill={on ? '#F5A01F' : 'none'} />
    </Pressable>
  );
}

function NtNoteScreen({ arg }: ViewProps): React.JSX.Element | null {
  const NT = useStore(s => s.NT);
  const FOLDERS = useStore(s => s.FOLDERS);
  const n = noteBy(arg ?? '', { NT });
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTags, setEditTags] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [expandedSrc, setExpandedSrc] = useState<Record<number, boolean>>({});
  const [expandedFullSrc, setExpandedFullSrc] = useState<Record<number, boolean>>({});
  const [, setHydrationTick] = useState(0);
  const live = isLiveSession() && !isDemoHarnessMode();

  useEffect(() => {
    if (!live) return;
    return subscribeLiveHydration(() => setHydrationTick(x => x + 1));
  }, [live]);

  if (!n) return null;
  const F = foldKey(n.s, { FOLDERS });
  const fc = F[1];
  const u = n.ups.length;
  const rawNote = live ? getLiveCloudNotesMap()?.[n.id] : undefined;
  const mergedSources = Array.isArray(rawNote?.mergedSources) ? rawNote.mergedSources : [];
  const fullMarkdown = (getEditedNoteContent(n.id) || getRawCloudNoteContent(n.id) || n.p || '').trim();

  const beginEdit = (): void => {
    setEditTitle(n.t);
    setEditContent(getEditedNoteContent(n.id) || getRawCloudNoteContent(n.id) || n.p);
    setEditTags((n.tags || []).join(', '));
    setConfirmDelete(false);
    setEditing(true);
  };

  const saveEdit = async (): Promise<void> => {
    const tags = editTags
      .split(',')
      .map(t => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    await editTrackerNote(n, { title: editTitle, content: editContent, tags });
    setEditing(false);
  };

  const handleShare = (): void => {
    Share.share({
      title: n.t,
      message: `${n.t}\n\n${fullMarkdown}`,
    }).catch(() => {});
  };

  const handleOpenPdf = (): void => {
    if (!rawNote?.fileUrl) return;
    openPdfNative(rawNote.fileUrl, n.t).catch(() => {
      Linking.openURL(rawNote.fileUrl!).catch(() => toast('Could not open document URL.', 'x'));
    });
  };

  const handleOpenSourceUrl = (): void => {
    if (!rawNote?.sourceUrl) return;
    Linking.openURL(rawNote.sourceUrl).catch(() => toast('Could not open source URL.', 'x'));
  };

  const handleAiAction = async (a: string, l: string): Promise<void> => {
    const uid = getCurrentUid();
    if (isDemoHarnessMode() || !isLiveSession() || !uid || l === 'Mindmap') {
      act(a);
      return;
    }
    if (aiBusy) return;

    if (l === 'Summarise') {
      if (!fullMarkdown) {
        toast('Add some note content before summarising.', 'x');
        return;
      }
      let charged = false;
      setAiBusy('Summarise');
      try {
        await deductCredit(uid, CREDIT_COSTS.aiNoteGen, `Note Summary · ${n.t}`);
        charged = true;
        const res = await notesGenerateAPI(`Summarise concisely for UPSC revision: ${n.t}\n${fullMarkdown}`, F[0]);
        const summaryPts = (res.text || '')
          .split('\n')
          .map(x => x.replace(/^[-*#\d.)\s]+/, '').trim())
          .filter(Boolean)
          .slice(0, 4);
        if (summaryPts.length === 0) {
          throw new Error('AI returned an empty summary.');
        }
        setS(s => ({
          NT: {
            ...s.NT,
            [n.s]: (s.NT[n.s] || []).map(item =>
              item.id === n.id
                ? { ...item, merged: { n: summaryPts.length, at: 'AI summary', pts: summaryPts } }
                : item,
            ),
          },
        }));
        toast('AI summary added above', 'spark');
      } catch (err) {
        if (charged) {
          await refundCredit(uid, CREDIT_COSTS.aiNoteGen, 'Note summary failed');
        }
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
        else toast(toFriendlyError(err), 'x');
      } finally {
        setAiBusy(null);
      }
      return;
    }

    if (l === 'Flashcards') {
      if (!fullMarkdown) {
        toast('Add some note content before creating flashcards.', 'x');
        return;
      }
      setAiBusy('Flashcards');
      try {
        await saveUserFlashcard(uid, {
          topic: F[0],
          frontText: `Key takeaways: ${n.t}`,
          backText: fullMarkdown.slice(0, 400),
        });
        toast('Flashcard saved to Home revision deck', 'layers');
      } catch {
        toast('Could not save flashcard', 'x');
      } finally {
        setAiBusy(null);
      }
      return;
    }

    if (l === 'Quiz me') {
      if (!fullMarkdown) {
        toast('Add some note content before generating a quiz.', 'x');
        return;
      }
      let charged = false;
      setAiBusy('Quiz me');
      try {
        await deductCredit(uid, CREDIT_COSTS.prelimsAi, `Note Quiz · ${n.t}`);
        charged = true;
        const res = await generateQuizAIAPI({ topic: `${n.t}: ${fullMarkdown.slice(0, 1200)}`, numQuestions: 5 });
        const qs = mapBackendQuizToStore(res.results, n.t);
        if (qs.length === 0) throw new Error('No questions generated.');
        setActiveQuizQuestions(qs, { source: `note:${n.t}`, title: n.t });
        setS({
          quiz: {
            i: 0,
            sel: {},
            sub: {},
            t0: Date.now(),
            done: false,
            showRes: false,
          },
        });
        act('quiz');
      } catch (err) {
        if (charged) {
          await refundCredit(uid, CREDIT_COSTS.prelimsAi, 'Note quiz generation failed');
        }
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
        else toast(toFriendlyError(err), 'x');
      } finally {
        setAiBusy(null);
      }
    }
  };

  const ai: [string, IconName, string][] = [
    ['toast:Summary added at the top', 'spark', 'Summarise'],
    ['toast:6 flashcards created from this note', 'layers', 'Flashcards'],
    ['push:mindmap:' + n.t, 'mindmap', 'Mindmap'],
    ['quiz', 'test', 'Quiz me'],
  ];

  return (
    <View style={nn.page}>
      <View style={nn.doc}>
        <View style={[nn.docBg, { backgroundImage: `linear-gradient(180deg, ${mix(fc, 12, '#FFFFFF')}, #FFFFFF)` }]} pointerEvents="none" />
        <View style={nn.eb}>
          <Icon name="learn" size={14} color={fc} />
          <Txt style={[nn.ebTx, { color: fc }]}>{F[0]}</Txt>
          <Txt style={nn.ebEm}>{`Edited ${n.d}`}</Txt>
        </View>
        {editing ? (
          <View style={nn.editWrap} testID="ntNote.editForm">
            <N2Lab label="Title" />
            <N2In value={editTitle} onChangeText={setEditTitle} placeholder="Note title…" testID="ntNote.editTitle" />
            <N2Lab label="Content (Markdown)" />
            <N2In multiline value={editContent} onChangeText={setEditContent} placeholder="Write notes…" testID="ntNote.editContent" />
            <N2Lab label="Tags" />
            <N2In value={editTags} onChangeText={setEditTags} placeholder="Comma separated tags" testID="ntNote.editTags" />
            <View style={nn.editBtns}>
              <Pressable style={nn.editCancel} onPress={() => setEditing(false)} testID="ntNote.editCancel">
                <Txt style={nn.editCancelTx}>Cancel</Txt>
              </Pressable>
              <Pressable style={nn.editSave} onPress={saveEdit} testID="ntNote.editSave">
                <Txt style={nn.editSaveTx}>Save changes</Txt>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <Txt style={nn.h1}>{n.t}</Txt>
            {n.tags.length ? (
              <View style={nn.tags}>
                {n.tags.map(tg => (
                  <View key={tg} style={nn.tag}>
                    <Txt style={nn.tagTx}>{`#${tg}`}</Txt>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={nn.metaActs}>
              <Pressable style={nn.metaBtn} onPress={beginEdit} testID="ntNote.edit">
                <Icon name="pen" size={13} color="#3A404B" />
                <Txt style={nn.metaBtnTx}>Edit</Txt>
              </Pressable>
              <Pressable style={nn.metaBtn} onPress={handleShare} testID="ntNote.share">
                <Icon name="share" size={13} color="#3A404B" />
                <Txt style={nn.metaBtnTx}>Share</Txt>
              </Pressable>
              {rawNote?.fileUrl ? (
                <Pressable style={nn.metaBtn} onPress={handleOpenPdf} testID="ntNote.fileUrl">
                  <Icon name="file" size={13} color="#0A97B8" />
                  <Txt style={[nn.metaBtnTx, nn.metaBtnInfoTx]}>PDF</Txt>
                </Pressable>
              ) : null}
              {rawNote?.sourceUrl ? (
                <Pressable style={nn.metaBtn} onPress={handleOpenSourceUrl} testID="ntNote.sourceUrl">
                  <Icon name="globe" size={13} color="#0A97B8" />
                  <Txt style={[nn.metaBtnTx, nn.metaBtnInfoTx]}>Source</Txt>
                </Pressable>
              ) : null}
              <Pressable
                style={[nn.metaBtn, nn.metaBtnDanger]}
                onPress={() => setConfirmDelete(v => !v)}
                testID="ntNote.delete">
                <Icon name="trash" size={13} color="#B42318" />
                <Txt style={[nn.metaBtnTx, nn.metaBtnDangerTx]}>Delete</Txt>
              </Pressable>
            </View>
            {confirmDelete ? (
              <View style={nn.delBar} testID="ntNote.confirmDelete">
                <Txt style={nn.delBarTx}>{`Delete “${n.t}”?`}</Txt>
                <View style={nn.delBarActs}>
                  <Pressable style={nn.delCancel} onPress={() => setConfirmDelete(false)}>
                    <Txt style={nn.delCancelTx}>Cancel</Txt>
                  </Pressable>
                  <Pressable style={nn.delGo} onPress={() => deleteTrackerNote(n)} testID="ntNote.confirmDeleteBtn">
                    <Txt style={nn.delGoTx}>Delete</Txt>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </>
        )}
        {u ? (
          <Pressable style={nn.ubar} onPress={() => act('ntUps', n.id)} testID="ntNote.ups">
            <View style={nn.ubarI}>
              <Icon name="refresh" size={15} color="#FFFFFF" />
            </View>
            <View style={nn.ubarD}>
              <Txt style={nn.ubarB}>{`${u} new update${u === 1 ? '' : 's'} for this note`}</Txt>
              <Txt style={nn.ubarSmall}>Review, then ignore or merge with AI</Txt>
            </View>
            <Icon name="chev" size={15} color="#4E7A62" />
          </Pressable>
        ) : null}
        {n.merged ? (
          <View style={nn.mg}>
            <View style={nn.mgH}>
              <Icon name="spark" size={14} color="#5A4CC0" />
              <Txt style={nn.mgHTx}>{`Merged from ${n.merged.n} update${n.merged.n === 1 ? '' : 's'} · ${n.merged.at}`}</Txt>
            </View>
            <RichText html={`<ul>${n.merged.pts.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`} styles={bodyStyles} />
          </View>
        ) : null}
        {mergedSources.length > 0 ? (
          <View style={nn.sourcesBox} testID="ntNote.mergedSources">
            <Txt style={nn.sourcesHead}>{`COMPOSED FROM · ${mergedSources.length} SOURCE${mergedSources.length === 1 ? '' : 'S'}`}</Txt>
            {mergedSources.map((src, idx) => {
              const isOpen = Boolean(expandedSrc[idx]);
              const showFull = Boolean(expandedFullSrc[idx]);
              const hasMore = Boolean(src.content && src.excerpt && src.content !== src.excerpt);
              const bodyMd = showFull ? src.content || src.excerpt || '' : src.excerpt || src.content || '';
              return (
                <View key={`${src.title}-${idx}`} style={nn.srcCard}>
                  <Pressable
                    style={nn.srcTrigger}
                    onPress={() => setExpandedSrc(prev => ({ ...prev, [idx]: !isOpen }))}
                    testID={`ntNote.mergedSource.${idx}`}>
                    <View style={nn.srcNum}>
                      <Txt style={nn.srcNumTx}>{String(idx + 1)}</Txt>
                    </View>
                    <View style={nn.srcInfo}>
                      <Txt style={nn.srcTitle} numberOfLines={1}>
                        {src.title || 'Source'}
                      </Txt>
                      <Txt style={nn.srcMeta}>{`${src.source || 'Update'} · ${src.date || ''}`}</Txt>
                    </View>
                    <Icon name={isOpen ? 'chevd' : 'chev'} size={14} color="#5A4CC0" />
                  </Pressable>
                  {isOpen && bodyMd ? (
                    <View style={nn.srcBody}>
                      <RichText html={markdownToRichHtml(bodyMd)} styles={bodyStyles} />
                      {hasMore ? (
                        <Pressable
                          style={nn.srcMore}
                          onPress={() => setExpandedFullSrc(prev => ({ ...prev, [idx]: !showFull }))}>
                          <Txt style={nn.srcMoreTx}>{showFull ? 'Show less' : 'Read full content'}</Txt>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}
        {!editing ? (
          <View style={nn.body}>
            <RichText html={noteBody(n)} styles={bodyStyles} />
          </View>
        ) : null}
      </View>
      <Txt style={nn.k}>With PrepAssist AI</Txt>
      <View style={nn.ai}>
        {ai.map(([a, ic, l]) => {
          const isThisBusy = aiBusy === l;
          return (
            <Pressable
              key={l}
              style={[nn.aiB, aiBusy && !isThisBusy && nn.aiBOff]}
              disabled={Boolean(aiBusy)}
              onPress={() => handleAiAction(a, l)}
              testID={`ntNote.ai.${l}`}
            >
              {isThisBusy ? (
                <View style={nn.spinPill}>
                  <Spin />
                </View>
              ) : (
                <Icon name={ic} size={15} color="#3E9A55" />
              )}
              <Txt style={nn.aiTx}>{l}</Txt>
            </Pressable>
          );
        })}
      </View>
      {aiBusy ? (
        <ProcBox
          title={
            aiBusy === 'Quiz me'
              ? 'Generating targeted MCQs…'
              : aiBusy === 'Flashcards'
                ? 'Saving revision flashcard…'
                : 'Summarising note with AI…'
          }
          steps={['Reading note content', 'Applying UPSC synthesis', 'Preparing result']}
          done={1}
          style={nn.proc}
        />
      ) : null}
    </View>
  );
}

const nn = StyleSheet.create({
  page: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 40 },
  sa: { alignItems: 'center', justifyContent: 'center' },
  doc: { paddingTop: 22, paddingHorizontal: 18, paddingBottom: 20, borderRadius: 22, backgroundColor: '#FFFFFF', boxShadow: '0px 0px 0px 1px #E6EBF1', overflow: 'hidden' },
  docBg: { position: 'absolute', left: 0, right: 0, top: 0, height: 110 },
  eb: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ebTx: { ...font('sans', 700), fontSize: 11.5, lineHeight: 16.675 },
  ebEm: { ...font('sans', 500), fontSize: 11.5, lineHeight: 16.675, color: '#8A93A0', marginLeft: 'auto' },
  h1: { ...font('book', 500), fontSize: 27, lineHeight: 32.4, color: '#14161C', marginTop: 8 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  tag: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 7, backgroundColor: '#F1F4F8' },
  tagTx: { ...font('sans', 600), fontSize: 11.5, lineHeight: 16.675, color: '#5B6472' },
  metaActs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  metaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 9,
    backgroundColor: '#F6F8FB',
    boxShadow: 'inset 0px 0px 0px 1px #E6EBF1',
  },
  metaBtnDanger: { backgroundColor: '#FEF3F2', boxShadow: 'inset 0px 0px 0px 1px #FECDCA' },
  metaBtnTx: { ...font('sans', 700), fontSize: 11.5, color: '#3A404B' },
  metaBtnInfoTx: { color: '#0A97B8' },
  metaBtnDangerTx: { color: '#B42318' },
  delBar: {
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#FEF3F2',
    boxShadow: 'inset 0px 0px 0px 1px #FECDCA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  delBarTx: { flex: 1, ...font('sans', 600), fontSize: 12, color: '#912018' },
  delBarActs: { flexDirection: 'row', gap: 6 },
  delCancel: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#FFFFFF' },
  delCancelTx: { ...font('sans', 600), fontSize: 12, color: '#3A404B' },
  delGo: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#D92D20' },
  delGoTx: { ...font('sans', 700), fontSize: 12, color: '#FFFFFF' },
  editWrap: { marginTop: 4 },
  editBtns: { flexDirection: 'row', gap: 8, marginTop: 14 },
  editCancel: { flex: 1, height: 42, borderRadius: 12, backgroundColor: '#EEF1F6', alignItems: 'center', justifyContent: 'center' },
  editCancelTx: { ...font('sans', 700), fontSize: 13.5, color: '#3A404B' },
  editSave: { flex: 1.5, height: 42, borderRadius: 12, backgroundColor: '#1FA463', alignItems: 'center', justifyContent: 'center' },
  editSaveTx: { ...font('sans', 700), fontSize: 13.5, color: '#FFFFFF' },
  ubar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, marginTop: 14, borderRadius: 14, backgroundColor: '#F0F9F3', boxShadow: 'inset 0px 0px 0px 1px #D4EEDD' },
  ubarI: { width: 30, height: 30, borderRadius: 9, backgroundColor: '#1FA463', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  ubarD: { flex: 1 },
  ubarB: { ...font('sans', 700), fontSize: 13.5, lineHeight: 19.575, color: '#14161C' },
  ubarSmall: { fontSize: 11.5, lineHeight: 16.675, color: '#4E7A62' },
  mg: { marginTop: 14, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: '#F3F1FD', boxShadow: 'inset 3px 0px 0px 0px #6C5DD3' },
  mgH: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mgHTx: { ...font('sans', 800), fontSize: 11, lineHeight: 15.95, letterSpacing: 0.88, textTransform: 'uppercase', color: '#5A4CC0', flexShrink: 1 },
  sourcesBox: { marginTop: 12, gap: 8 },
  sourcesHead: { ...font('sans', 800), fontSize: 10.5, letterSpacing: 1.1, color: '#5A4CC0' },
  srcCard: { borderRadius: 12, backgroundColor: '#FAF9FE', boxShadow: 'inset 0px 0px 0px 1px #E6E0FA', overflow: 'hidden' },
  srcTrigger: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  srcNum: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#EDE9FE', alignItems: 'center', justifyContent: 'center' },
  srcNumTx: { ...font('sans', 800), fontSize: 11, color: '#5A4CC0' },
  srcInfo: { flex: 1, minWidth: 0 },
  srcTitle: { ...font('sans', 700), fontSize: 12.5, color: '#14161C' },
  srcMeta: { fontSize: 11, color: '#7A8494', marginTop: 1 },
  srcBody: { paddingHorizontal: 12, paddingBottom: 10 },
  srcMore: { marginTop: 6, alignSelf: 'flex-start' },
  srcMoreTx: { ...font('sans', 700), fontSize: 12, color: '#5A4CC0' },
  body: { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#F0F2F6' },
  k: { ...font('sans', 800), fontSize: 10.5, lineHeight: 15.225, letterSpacing: 1.47, textTransform: 'uppercase', color: '#8A93A0', marginTop: 20, marginBottom: 10, marginHorizontal: 2 },
  ai: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  aiB: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 12, backgroundColor: '#FFFFFF', boxShadow: '0px 0px 0px 1px #E8ECF2' },
  aiBOff: { opacity: 0.55 },
  aiTx: { ...font('sans', 600), fontSize: 13, lineHeight: 18.85, textAlign: 'center' },
  spinPill: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#3E9A55', alignItems: 'center', justifyContent: 'center' },
  proc: { marginTop: 14 },
});

const view: ViewDef = {
  useTitle: arg => {
    const NT = useStore(s => s.NT);
    const FOLDERS = useStore(s => s.FOLDERS);
    const n = noteBy(arg ?? '', { NT });
    return n ? foldKey(n.s, { FOLDERS })[0] : '';
  },
  Action: NtNoteAction,
  Screen: NtNoteScreen,
};

export default view;
