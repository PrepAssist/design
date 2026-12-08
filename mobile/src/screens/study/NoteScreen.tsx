// Source: PrepAssist.html L6533-L6541 (VIEWS.note)
// The note editor. Computed (reference/android/view-note, arg n1):
//   .act       38 x 38 header button with ic('check') (v.action), data-act="toast:Note saved & synced"
//   .sec       padding 0 20px; .tag with the subject colour (pages/PageParts.tsx swatchFix)
//   input      (inline style) block, no border/background; Inter Tight 500 28px / 40.6px; margin 10px 0 14px; 40.59 high
//   .big-ta    min-height 200px, padding 16px, 1px --rule-2, radius 6, #fff, Inter Tight 400 (-> 500 face) 16.5px / 28px,
//              ruled background every 28px at position 14px (pages/RuledLines.tsx), pre-wrap, scrolls
//   .eyebrow   margin 18px 0 8px (inline); chips row: wrap, gap 8px
// The input and textarea are uncontrolled, like the HTML's (their text lives only in the element).
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { act } from '../../actions';
import { Chip, Eyebrow, Icon, pageHeaderActStyle, Tag } from '../../components';
import { NOTES, SUBJ } from '../../data';
import { toast, openSheet } from '../../navigation/nav';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { notesGenerateAPI } from '../../services/api';
import { getLiveCloudNotesMap, getRawCloudNoteContent } from '../../services/bootstrap';
import { saveCloudNote, updateCloudNote } from '../../services/cloud_notes';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../services/credits';
import { saveUserFlashcard } from '../../services/flashcards';
import { extractUPSCKeywords, recordUserKeywordAttendance } from '../../services/keywords';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import { getS } from '../../store';
import { cssColor, font, fontPx, palettes, useTheme } from '../../theme';
import { ProcBox } from '../practice/parts/Proc';
import { pageStyles, swatchFix } from './pages/PageParts';
import { RuledLines } from './pages/RuledLines';

const C = palettes.free;

/** L6537: the text the textarea holds for n1 (the other notes show n.b). */
const N1_TEXT =
  'Art 12 — definition of “State”.\nArt 13 — laws inconsistent with FRs void (judicial review).\n\nArt 32 — right to move SC for enforcement of FRs. Itself a FR.\nArt 226 — HCs: FRs + “any other purpose” → wider than 32.\n\nWrits: Habeas Corpus, Mandamus, Prohibition, Certiorari, Quo Warranto.\nArt 359 — enforcement suspended in Emergency (except 20, 21).';

const styles = StyleSheet.create({
  title: {
    ...font('serif', 500),
    fontSize: fontPx(28),
    lineHeight: 40.6,
    height: 40.59,
    marginTop: 10,
    marginBottom: 14,
    padding: 0,
    color: C.ink,
  },
  taBox: { height: 200, borderWidth: 1, borderColor: C.rule2, borderRadius: 6, backgroundColor: '#FFFFFF' },
  ta: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: Platform.select({ ios: 14, default: 16 }),
    paddingBottom: Platform.select({ ios: 14, default: 16 }),
    ...font('serif', 400),
    fontSize: fontPx(16.5),
    lineHeight: Platform.select({ ios: 24, default: 28 }),
    color: C.ink,
    textAlignVertical: 'top',
  },
  eyebrow: { marginTop: 18, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  procMt: { marginTop: 14 },
});

function noteOf(id: string | undefined): { id?: string; s: string; t: string; b: string } {
  if (!id || id === 'new') return { s: 'polity', t: '', b: '' };
  const live = isLiveSession() && !isDemoHarnessMode();
  const liveContent = getRawCloudNoteContent(id);
  const rawCloud = getLiveCloudNotesMap()[id];
  const storeMatch = getS().NOTES.find(x => x.id === id);
  if (liveContent || rawCloud || storeMatch) {
    const rawSubj = (rawCloud?.subject || storeMatch?.s || 'polity').toLowerCase();
    const validSubj = rawSubj in SUBJ ? rawSubj : 'polity';
    return {
      id,
      s: validSubj,
      t: rawCloud?.title || storeMatch?.t || 'Study Note',
      b: liveContent || storeMatch?.b || '',
    };
  }
  if (!live) {
    const staticMatch = NOTES.find(x => x.id === id);
    if (staticMatch) return staticMatch;
  }
  return { id: live ? id : undefined, s: 'polity', t: '', b: '' };
}

const noteDraft: { id?: string; title: string; body: string; subject: string } = {
  id: undefined,
  title: '',
  body: '',
  subject: 'Polity',
};

function NoteAction(): React.JSX.Element {
  return (
    <Pressable
      style={pageHeaderActStyle}
      onPress={() => {
        const uid = getCurrentUid();
        if (!isLiveSession() || isDemoHarnessMode() || !uid) {
          act('toast:Note saved & synced');
          return;
        }
        const title = noteDraft.title.trim() || 'Untitled Study Note';
        const content = noteDraft.body.trim();
        if (!content) {
          toast('Write something before saving', 'x');
          return;
        }
        const editId = noteDraft.id && noteDraft.id !== 'new' ? noteDraft.id : undefined;
        if (editId) {
          updateCloudNote(editId, {
            title,
            content,
            subject: noteDraft.subject,
          })
            .then(() => toast('Note updated & synced to Cloud', 'check'))
            .catch(err => toast(toFriendlyError(err), 'x'));
        } else {
          saveCloudNote({
            userId: uid,
            title,
            content,
            subject: noteDraft.subject,
            categoryType: 'core',
            type: 'text',
          })
            .then(createdId => {
              if (createdId) noteDraft.id = createdId;
              toast('Note saved & synced to Cloud', 'check');
            })
            .catch(err => toast(toFriendlyError(err), 'x'));
        }
      }}
      accessibilityRole="button"
      testID="note.save">
      <Icon name="check" />
    </Pressable>
  );
}

function NoteScreen({ arg }: ViewProps): React.JSX.Element {
  const t = useTheme();
  const live = isLiveSession() && !isDemoHarnessMode();
  const n = noteOf(arg);
  const initialTitle = n.t;
  const initialBody = !live && arg === 'n1' ? N1_TEXT : n.b;
  const [titleVal, setTitleVal] = useState(initialTitle);
  const [bodyVal, setBodyVal] = useState(initialBody);
  const [aiBusy, setAiBusy] = useState(false);
  useEffect(() => {
    noteDraft.id = n.id;
    noteDraft.title = initialTitle;
    noteDraft.subject = SUBJ[n.s].n;
    setTitleVal(initialTitle);
    setBodyVal(initialBody);
  }, [arg, n.id, initialTitle, initialBody, n.s]);
  useEffect(() => {
    noteDraft.body = bodyVal;
  }, [bodyVal]);

  return (
    <View style={pageStyles.sec}>
      <Tag color={cssColor(SUBJ[n.s].c, t)} swatch swatchStyle={swatchFix}>{`${SUBJ[n.s].n} · linked to syllabus`}</Tag>
      <TextInput
        allowFontScaling={false}
        value={titleVal}
        onChangeText={v => {
          setTitleVal(v);
          noteDraft.title = v;
        }}
        placeholder="Title"
        style={styles.title}
        testID="note.title"
      />
      <View style={styles.taBox}>
        <RuledLines period={28} pos={14} height={200} radius={5} />
        <TextInput
          allowFontScaling={false}
          multiline
          value={bodyVal}
          onChangeText={v => {
            setBodyVal(v);
            noteDraft.body = v;
          }}
          placeholder="Start writing…"
          style={styles.ta}
          testID="note.body"
        />
      </View>
      <Eyebrow style={styles.eyebrow}>With PrepAssist AI</Eyebrow>
      <View style={styles.chips}>
        <Chip
          icon="spark"
          label={aiBusy ? 'Summarising…' : 'Summarise'}
          onPress={() => {
            if (aiBusy) return;
            const uid = getCurrentUid();
            if (!live || !uid) {
              act('toast:Summary added at the top');
              return;
            }
            const cleanTitle = noteDraft.title.trim();
            const cleanBody = noteDraft.body.trim();
            if (!cleanTitle && !cleanBody) {
              toast('Write a title or note text before summarising', 'x');
              return;
            }
            setAiBusy(true);
            toast('Summarising note…', 'spark');
            let charged = false;
            deductCredit(uid, CREDIT_COSTS.aiNoteGen, `AI Note Summary · ${cleanTitle || noteDraft.subject}`)
              .then(() => {
                charged = true;
                return notesGenerateAPI(
                  `Summarise for UPSC revision:\n${cleanTitle}\n${cleanBody}`,
                  noteDraft.subject,
                );
              })
              .then(res => {
                const generated = (res.text || '').trim();
                if (!generated) {
                  throw new Error('AI returned an empty summary. Please try again.');
                }
                const nextText = `Summary: ${generated.slice(0, 320)}${noteDraft.body ? `\n\n${noteDraft.body}` : ''}`;
                noteDraft.body = nextText;
                setBodyVal(nextText);
                toast('Summary added at the top', 'spark');
              })
              .catch(err => {
                const msg = err instanceof Error ? err.message : '';
                if (msg.includes('INSUFFICIENT_CREDITS')) {
                  openSheet('lowCredits');
                } else {
                  if (charged) {
                    refundCredit(uid, CREDIT_COSTS.aiNoteGen, 'AI note summary failed').catch(() => {});
                  }
                  toast(toFriendlyError(err), 'x');
                }
              })
              .finally(() => {
                setAiBusy(false);
              });
          }}
        />
        <Chip
          icon="layers"
          label="Make flashcards"
          onPress={() => {
            const uid = getCurrentUid();
            if (!live || !uid) {
              act('toast:6 flashcards created from this note');
              return;
            }
            if (!noteDraft.title.trim() && !noteDraft.body.trim()) {
              toast('Write a title or note text first', 'x');
              return;
            }
            saveUserFlashcard(uid, {
              topic: noteDraft.subject,
              frontText: noteDraft.title.trim() || 'Quick Revision Note',
              backText: noteDraft.body.trim().slice(0, 400) || noteDraft.title.trim(),
            })
              .then(() => toast('Flashcard created & synced to Home deck', 'layers'))
              .catch(err => toast(toFriendlyError(err), 'x'));
          }}
        />
        <Chip icon="mindmap" label="Mindmap" onPress={() => act('push:mindmap', noteDraft.title || initialTitle)} />
        <Chip
          icon="target"
          label="Link to syllabus"
          onPress={() => {
            const uid = getCurrentUid();
            if (!live || !uid) {
              act('toast:Linked to GS II › Fundamental Rights');
              return;
            }
            const kws = extractUPSCKeywords(`${noteDraft.title} ${noteDraft.body}`, noteDraft.subject);
            const first = kws[0] || noteDraft.subject;
            recordUserKeywordAttendance(uid, kws.length ? kws : [first], 'prelims')
              .then(() => toast(`Linked to ${first}`, 'target'))
              .catch(() => toast(`Linked to ${noteDraft.subject}`, 'target'));
          }}
        />
      </View>
      {aiBusy ? (
        <View style={styles.procMt} testID="note.aiBusy">
          <ProcBox
            title="Generating UPSC note summary…"
            steps={['Validating note context', 'Synthesizing crisp revision summary']}
            done={1}
          />
        </View>
      ) : null}
    </View>
  );
}

const view: ViewDef = {
  useTitle: arg => (arg === 'new' ? 'New note' : 'Note'),
  Action: NoteAction,
  Screen: NoteScreen,
};

export default view;
