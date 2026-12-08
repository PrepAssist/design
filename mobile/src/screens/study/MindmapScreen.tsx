// Source: PrepAssist.html L6551-L6560 (VIEWS.mindmap, kept as _mmView L8010), L6666-L6677 (mindmapSVG), L6678-L6685 (MM_NOTES), L7028 (A.mm), L8011-L8022 (VIEWS.mindmap(t)), L2923-L2924 (.mm), L2944-L2946 (.xr-pop), L2255 (@keyframes tabIn), L80 (.eyebrow)
// Computed (reference/android/view-mindmap, -topic, -branch, -generated):
//   .sec        padding 0 20
//   .eyebrow    inline in a 22.475px line (glyph box 6px below the line top)
//   h1.display  EB Garamond 500 28px / 30.8px, -0.28px, #14161C, margin 6 0 14
//   .mm         #fff, 1px --rule, radius 14, overflow hidden; svg 100 % wide, viewBox 360 x 400 (370 x 411.11)
//   p           12.5px / 18.125px --muted, margin-top 10
//   #mmNote     .xr-pop.on with inline overrides: #fff, --ink, 1px --rule-2; margin-top 12, padding 14, radius 12,
//               13.5px / 20.25px; b block Inter 700 10.5px / 15.75px, 1.47px, uppercase, --polity (inline), margin-bottom 4;
//               animation tabIn .3s ease (opacity 0 -> 1, translateY 6 -> 0), restarted by A.mm
//   buttons     row, gap 8, margin-top 14 (the topic map's row wraps)
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { act } from '../../actions';
import { Btn, Eyebrow, Icon, pageHeaderActStyle } from '../../components';
import { INLINE_mindmapSVG_L6667, MM_NOTES } from '../../data';
import { openSheet, push, toast } from '../../navigation/nav';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { generateQuizAIAPI } from '../../services/api';
import { getLiveMindmapById } from '../../services/bootstrap';
import { saveCloudNote } from '../../services/cloud_notes';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../services/credits';
import { mapBackendQuizToStore, setActiveQuizQuestions } from '../../services/quizHelpers';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import { computeMindmapNodes } from '../../services/studyHelpers';
import { easeCss } from '../../shell/anim';
import { getS, setS, useStore } from '../../store';
import { font, palettes, Txt } from '../../theme';
import { ProcBox } from '../practice/parts/Proc';
import { isFrMap, mmCentre, MM_TOPIC_BRANCHES, MM_TOPIC_COLOURS, MM_TOPIC_POS } from './maps/mapsLogic';

const C = palettes.free;
const INTER = font('sans', 400).fontFamily;
const INTER_600 = font('sans', 600).fontFamily;
const INTER_700 = font('sans', 700).fontFamily;

const styles = StyleSheet.create({
  sec: { paddingHorizontal: 20 },
  ebLine: { height: 22.475 },
  eb: { marginTop: 4.9 },
  h1: { ...font('book', 500), fontSize: 28, lineHeight: 30.8, letterSpacing: -0.28, color: '#14161C', marginTop: 6, marginBottom: 14 },
  mm: { backgroundColor: C.sheet, borderWidth: 1, borderColor: C.rule, borderRadius: 14, overflow: 'hidden' },
  p: { fontSize: 12.5, lineHeight: 18.125, color: C.muted, marginTop: 10 },
  note: {
    marginTop: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: C.sheet,
    borderWidth: 1,
    borderColor: C.rule2,
  },
  noteT: { fontSize: 13.5, lineHeight: 20.25, color: C.ink },
  noteB: { ...font('sans', 700), fontSize: 10.5, lineHeight: 15.75, letterSpacing: 1.47, textTransform: 'uppercase', color: C.polity, marginBottom: 4 },
  row: { flexDirection: 'row', gap: 8, marginTop: 14 },
  wrap: { flexWrap: 'wrap' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8 },
  toolGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toolBtn: { height: 30, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: C.rule2, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  toolBtnOn: { backgroundColor: '#0A97B8', borderColor: '#0A97B8' },
  toolBtnT: { ...font('sans', 600), fontSize: 11.5, lineHeight: 16, color: C.ink },
  toolBtnTOn: { color: '#FFFFFF' },
  treeBox: { backgroundColor: C.sheet, borderWidth: 1, borderColor: C.rule, borderRadius: 14, padding: 14, maxHeight: 420 },
  treeRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 5 },
  treeNode0: { backgroundColor: '#0A97B8', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  treeNodeSub: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: C.rule2, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  treeNode0T: { ...font('sans', 700), fontSize: 13, lineHeight: 18, color: '#FFFFFF' },
  treeNodeSubT: { ...font('sans', 600), fontSize: 12, lineHeight: 17, color: C.ink },
  treeBadge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: '#EAF4FC' },
  treeBadgeT: { ...font('sans', 700), fontSize: 10, lineHeight: 14, color: '#0A97B8' },
  treeConn: { width: 12, height: 1.5, backgroundColor: '#CBD5E1' },
  treeCol: { borderLeftWidth: 1.5, borderLeftColor: '#CBD5E1', paddingLeft: 8, gap: 4 },
  zoomScroll: { maxHeight: 420 },
  procMt: { marginTop: 14 },
});

interface TreeNode {
  title: string;
  children?: TreeNode[];
}

function normalizeTreeNode(raw: unknown): TreeNode | null {
  if (typeof raw === 'string') {
    const t = raw.trim();
    return t ? { title: t } : null;
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as { title?: unknown; children?: unknown[] };
    const title = String(obj.title || '').trim();
    if (!title) return null;
    const children = Array.isArray(obj.children)
      ? obj.children.map(normalizeTreeNode).filter((x): x is TreeNode => x !== null)
      : undefined;
    return children && children.length > 0 ? { title, children } : { title };
  }
  return null;
}

function TreeNodeView({ node, level = 0 }: { node: TreeNode; level?: number }): React.JSX.Element {
  const [open, setOpen] = useState(level < 2);
  const children = node.children ?? [];
  const hasChildren = children.length > 0;
  return (
    <View style={styles.treeRow}>
      <Pressable
        style={level === 0 ? styles.treeNode0 : styles.treeNodeSub}
        onPress={() => {
          if (hasChildren) setOpen(v => !v);
        }}
        testID={level === 0 ? 'mindmap.tree.root' : undefined}>
        <Txt style={level === 0 ? styles.treeNode0T : styles.treeNodeSubT}>{node.title}</Txt>
        {hasChildren ? (
          <View style={styles.treeBadge}>
            <Txt style={styles.treeBadgeT}>{open ? `−${children.length}` : `+${children.length}`}</Txt>
          </View>
        ) : null}
      </Pressable>
      {hasChildren && open ? (
        <>
          <View style={styles.treeConn} />
          <View style={styles.treeCol}>
            {children.map((ch, idx) => (
              <TreeNodeView key={`${ch.title}-${idx}`} node={ch} level={level + 1} />
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

/** The 360 x 400 map scaled to the box width (`.mm svg{width:100%}`). */
function MapSvg({ wide, zoom = 1, children }: { wide?: boolean; zoom?: number; children: React.ReactNode }): React.JSX.Element {
  const [w, setW] = useState(0);
  const vbW = wide ? 388 : 360;
  const vb = wide ? '-14 0 388 400' : '0 0 360 400';
  const scaledW = w > 0 ? Math.round(w * zoom) : 0;
  const scaledH = scaledW > 0 ? (scaledW * 400) / vbW : 0;
  if (zoom === 1) {
    return (
      <View style={styles.mm} onLayout={e => setW(e.nativeEvent.layout.width - 2)}>
        {w > 0 ? (
          <Svg width={w} height={(w * 400) / vbW} viewBox={vb}>
            {children}
          </Svg>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.mm} onLayout={e => setW(e.nativeEvent.layout.width - 2)}>
      {scaledW > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} maximumZoomScale={2.5} minimumZoomScale={0.6}>
          <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false} style={styles.zoomScroll}>
            <Svg width={scaledW} height={scaledH} viewBox={vb}>
              {children}
            </Svg>
          </ScrollView>
        </ScrollView>
      ) : null}
    </View>
  );
}

/** mindmapSVG() (L6666-L6677) */
function FrMap(): React.JSX.Element {
  const br = INLINE_mindmapSVG_L6667;
  return (
    <MapSvg wide>
      {br.map(b => (
        <Path key={`p${b[0]}`} d={`M180 200 C${(180 + b[2]) / 2} 200 ${(180 + b[2]) / 2} ${b[3]} ${b[2]} ${b[3]}`} fill="none" stroke={b[4]} strokeWidth={2} opacity={0.55} />
      ))}
      <Rect x={120} y={182} width={120} height={36} rx={8} fill="#1B8AD3" />
      <SvgText x={180} y={205} textAnchor="middle" fontSize={12} fontFamily={INTER_600} fill="#FFFFFF">
        Fundamental Rights
      </SvgText>
      {br.map((b, i) => {
        const longLabel = b[0].length > 18;
        const boxW = longLabel ? 124 : 118;
        return (
          <G key={`g${b[0]}`} onPress={() => act('mm', String(i))}>
            <Rect x={b[2] - boxW / 2} y={b[3] - 20} width={boxW} height={40} rx={8} fill="#FFFFFF" stroke={b[4]} strokeWidth={1.4} />
            <SvgText x={b[2]} y={b[3] - 3} textAnchor="middle" fontSize={longLabel ? 9.2 : 10.5} fontFamily={INTER_600} fill="#25272D">
              {b[0]}
            </SvgText>
            <SvgText x={b[2]} y={b[3] + 11} textAnchor="middle" fontSize={9.5} fontFamily={INTER} fill={b[4]}>
              {b[1]}
            </SvgText>
            {[0, 1, 5].includes(i) ? <Circle cx={b[2] + boxW / 2 - 6} cy={b[3] - 14} r={3.2} fill="#1B8AD3" /> : null}
          </G>
        );
      })}
      {['Habeas corpus', 'Mandamus', 'Prohibition', 'Certiorari', 'Quo warranto'].map((w, i) => (
        <SvgText key={w} x={210 + (i % 2) * 74} y={368 + Math.floor(i / 2) * 13} fontSize={9} fontFamily={INTER} fill="#1667B0">
          {`· ${w}`}
        </SvgText>
      ))}
    </MapSvg>
  );
}

/** The generated map of VIEWS.mindmap(t) (L8016-L8018) */
function TopicMap({
  t,
  zoom = 1,
  onSelectBranch,
}: {
  t: string;
  zoom?: number;
  onSelectBranch?: (idx: number, label: string, details: string[]) => void;
}): React.JSX.Element {
  const liveMap = isLiveSession() && !isDemoHarnessMode() ? getLiveMindmapById(t) : undefined;
  const liveNodes = liveMap ? computeMindmapNodes(liveMap.mapData) : [];
  if (liveNodes.length > 0 && liveMap) {
    return (
      <MapSvg zoom={zoom}>
        {liveNodes.map((n, i) => (
          <Path
            key={`p${i}`}
            d={`M180 200 C${(180 + n.x) / 2} 200 ${(180 + n.x) / 2} ${n.y} ${n.x} ${n.y}`}
            fill="none"
            stroke={n.color}
            strokeWidth={2}
            opacity={0.55}
          />
        ))}
        <Rect x={118} y={180} width={124} height={40} rx={10} fill="#0A97B8" />
        <SvgText x={180} y={205} textAnchor="middle" fontSize={11.5} fontFamily={INTER_700} fill="#fff">
          {mmCentre(liveMap.topic || t)}
        </SvgText>
        {liveNodes.map((n, i) => (
          <G key={`g${i}`} onPress={() => onSelectBranch?.(i, n.title, n.children)}>
            <Rect x={n.x - 56} y={n.y - 20} width={112} height={40} rx={8} fill="#fff" stroke={n.color} strokeWidth={1.4} />
            <SvgText x={n.x} y={n.y - 3} textAnchor="middle" fontSize={10} fontFamily={INTER_700} fill="#25272D">
              {n.title.length > 15 ? `${n.title.slice(0, 14)}…` : n.title}
            </SvgText>
            <SvgText x={n.x} y={n.y + 11} textAnchor="middle" fontSize={8.5} fontFamily={INTER} fill={n.color}>
              {n.sub}
            </SvgText>
          </G>
        ))}
      </MapSvg>
    );
  }
  return (
    <MapSvg zoom={zoom}>
      {MM_TOPIC_POS.map((p, i) => (
        <Path key={`p${i}`} d={`M180 200 C${(180 + p[0]) / 2} 200 ${(180 + p[0]) / 2} ${p[1]} ${p[0]} ${p[1]}`} fill="none" stroke={MM_TOPIC_COLOURS[i]} strokeWidth={2} opacity={0.55} />
      ))}
      <Rect x={122} y={180} width={116} height={40} rx={10} fill="#0A97B8" />
      <SvgText x={180} y={205} textAnchor="middle" fontSize={11.5} fontFamily={INTER_700} fill="#fff">
        {mmCentre(t)}
      </SvgText>
      {MM_TOPIC_POS.map((p, i) => (
        <G key={`g${i}`}>
          <Rect x={p[0] - 56} y={p[1] - 20} width={112} height={40} rx={8} fill="#fff" stroke={MM_TOPIC_COLOURS[i]} strokeWidth={1.4} />
          <SvgText x={p[0]} y={p[1] - 3} textAnchor="middle" fontSize={11} fontFamily={INTER_700} fill="#25272D">
            {MM_TOPIC_BRANCHES[i][0]}
          </SvgText>
          <SvgText x={p[0]} y={p[1] + 11} textAnchor="middle" fontSize={9} fontFamily={INTER} fill={MM_TOPIC_COLOURS[i]}>
            {MM_TOPIC_BRANCHES[i][1]}
          </SvgText>
        </G>
      ))}
    </MapSvg>
  );
}

/** #mmNote: `.xr-pop.on` plays tabIn .3s each time it is (re)shown. */
function NotePop({ i }: { i: number }): React.JSX.Element {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 300, easing: easeCss });
  }, [p]);
  const anim = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: 6 * (1 - p.value) }] }));
  const note = MM_NOTES[i] ?? MM_NOTES[0];
  return (
    <Animated.View style={[styles.note, anim]} testID="mindmap.note">
      <Txt style={styles.noteB}>{note[0]}</Txt>
      <Txt style={styles.noteT}>{note[1]}</Txt>
    </Animated.View>
  );
}

function Head({ eyebrow, title }: { eyebrow: string; title: string }): React.JSX.Element {
  return (
    <>
      <View style={styles.ebLine}>
        <Eyebrow style={styles.eb}>{eyebrow}</Eyebrow>
      </View>
      <Txt style={styles.h1}>{title}</Txt>
    </>
  );
}

/** _mmView() (L6551-L6560) */
function FrMindmap(): React.JSX.Element {
  const pick = useStore(s => s.mmPick);
  // #mmNote starts with the Constitutional Remedies note; A.mm (store counter) replaces it and replays the animation
  const [base] = useState(pick.n);
  const picked = pick.n > base;
  return (
    <View style={styles.sec}>
      <Head eyebrow="Generated from Lecture 4 + your notes" title="Fundamental Rights" />
      <FrMap />
      <Txt style={styles.p}>Tap a branch to focus it. Nodes with a dot have PYQs.</Txt>
      <NotePop key={picked ? pick.n : 'init'} i={picked ? pick.i : 5} />
      <View style={styles.row}>
        <Btn variant="ink" small icon="test" label="Quiz me on this" onPress={() => act('quiz')} />
        <Btn
          variant="line"
          small
          icon="refresh"
          label="More detail"
          onPress={() =>
            isLiveSession() && !isDemoHarnessMode()
              ? act('mmTry', 'Fundamental Rights — Detailed')
              : act('toast', 'Regenerating with more detail…')
          }
        />
      </View>
    </View>
  );
}

function TopicMindmap({ t }: { t: string }): React.JSX.Element {
  const demoMode = isDemoHarnessMode();
  const liveMap = isLiveSession() && !demoMode ? getLiveMindmapById(t) : undefined;
  const displayTitle = liveMap?.topic || t;
  const liveNodes = liveMap ? computeMindmapNodes(liveMap.mapData) : [];
  const [branchNote, setBranchNote] = useState<{ title: string; items: string[] } | null>(null);
  const [quizBusy, setQuizBusy] = useState(false);
  const [viewMode, setViewMode] = useState<'diagram' | 'tree'>('diagram');
  const [zoom, setZoom] = useState(1);

  const treeRoot: TreeNode = liveMap?.mapData
    ? normalizeTreeNode(liveMap.mapData) || { title: displayTitle }
    : {
        title: displayTitle,
        children: MM_TOPIC_BRANCHES.map(([bTitle, bSub]) => ({
          title: bTitle,
          children: [{ title: bSub }],
        })),
      };

  const quizTopic = (): void => {
    if (quizBusy) return;
    const uid = getCurrentUid();
    if (!isLiveSession() || demoMode || !uid) {
      act('quiz');
      return;
    }
    setQuizBusy(true);
    toast(`Generating 5 MCQs on ${displayTitle}…`, 'bolt');
    let charged = false;
    deductCredit(uid, CREDIT_COSTS.prelimsAi, `Mindmap Quiz · ${displayTitle}`)
      .then(() => {
        charged = true;
        return generateQuizAIAPI({
          topic: displayTitle,
          numQuestions: 5,
          language: getS().lang === 'hi' ? 'Hindi' : 'English',
        });
      })
      .then(res => {
        const qs = mapBackendQuizToStore(res.results, displayTitle);
        if (qs.length === 0) throw new Error('Could not generate questions.');
        setActiveQuizQuestions(qs, { source: 'ai', title: displayTitle });
        setS({ quiz: { i: 0, sel: {}, sub: {}, t0: Date.now(), done: false, showRes: false } });
        push('quiz');
      })
      .catch(err => {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
        else {
          if (charged) {
            refundCredit(uid, CREDIT_COSTS.prelimsAi, 'Mindmap quiz failed').catch(() => {});
          }
          toast(toFriendlyError(err), 'x');
        }
      })
      .finally(() => {
        setQuizBusy(false);
      });
  };

  return (
    <View style={styles.sec}>
      <Head eyebrow={liveNodes.length > 0 ? `Synced mindmap · ${liveNodes.length} branches` : 'Generated just now · 6 branches'} title={displayTitle} />
      {!demoMode ? (
        <View style={styles.toolbar}>
          <View style={styles.toolGroup}>
            <Pressable
              style={[styles.toolBtn, viewMode === 'diagram' && styles.toolBtnOn]}
              onPress={() => setViewMode('diagram')}
              testID="mindmap.mode.diagram">
              <Txt style={[styles.toolBtnT, viewMode === 'diagram' && styles.toolBtnTOn]}>Diagram</Txt>
            </Pressable>
            <Pressable
              style={[styles.toolBtn, viewMode === 'tree' && styles.toolBtnOn]}
              onPress={() => setViewMode('tree')}
              testID="mindmap.mode.tree">
              <Txt style={[styles.toolBtnT, viewMode === 'tree' && styles.toolBtnTOn]}>Full Tree</Txt>
            </Pressable>
          </View>
          {viewMode === 'diagram' ? (
            <View style={styles.toolGroup}>
              <Pressable style={styles.toolBtn} onPress={() => setZoom(z => Math.max(0.75, Number((z - 0.25).toFixed(2))))} testID="mindmap.zoomOut">
                <Txt style={styles.toolBtnT}>−</Txt>
              </Pressable>
              <Pressable style={styles.toolBtn} onPress={() => setZoom(1)}>
                <Txt style={styles.toolBtnT}>{`${Math.round(zoom * 100)}%`}</Txt>
              </Pressable>
              <Pressable style={styles.toolBtn} onPress={() => setZoom(z => Math.min(2, Number((z + 0.25).toFixed(2))))} testID="mindmap.zoomIn">
                <Txt style={styles.toolBtnT}>+</Txt>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
      {viewMode === 'tree' && !demoMode ? (
        <ScrollView horizontal style={styles.treeBox} showsHorizontalScrollIndicator={false} testID="mindmap.tree">
          <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false}>
            <TreeNodeView node={treeRoot} />
          </ScrollView>
        </ScrollView>
      ) : (
        <TopicMap t={t} zoom={zoom} onSelectBranch={(_idx, label, details) => setBranchNote({ title: label, items: details })} />
      )}
      {branchNote ? (
        <View style={styles.note}>
          <Txt style={styles.noteB}>{branchNote.title}</Txt>
          <Txt style={styles.noteT}>
            {branchNote.items.length > 0 ? branchNote.items.join(' · ') : `Key subtopics for ${branchNote.title}.`}
          </Txt>
        </View>
      ) : null}
      {quizBusy ? (
        <View style={styles.procMt} testID="mindmap.quizBusy">
          <ProcBox
            title={`Generating 5 MCQs on ${displayTitle}…`}
            steps={['Verifying credit balance', 'Synthesizing UPSC Prelims questions']}
            done={1}
          />
        </View>
      ) : null}
      <Txt style={styles.p}>Each branch follows the UPSC answer frame. Ask the Mentor to expand any branch.</Txt>
      <View style={[styles.row, styles.wrap]}>
        <Btn variant="ink" small icon="test" label={quizBusy ? 'Generating…' : 'Quiz me on this'} disabled={quizBusy} onPress={quizTopic} testID="mindmap.quiz" />
        <Btn variant="line" small icon="spark" label="Expand with Mentor" onPress={() => act('mentorAsk', `Explain the key UPSC dimensions of ${displayTitle}`)} />
      </View>
    </View>
  );
}

function MindmapScreen({ arg }: ViewProps): React.JSX.Element {
  return isFrMap(arg) ? <FrMindmap /> : <TopicMindmap t={arg as string} />;
}

/** v.action: `<button class="act" data-act="toast:…">${ic('bookmark')}</button>` */
function MindmapAction({ arg }: ViewProps): React.JSX.Element {
  const msg = isFrMap(arg) ? 'Mindmap saved to Notes' : 'Mindmap saved';
  return (
    <Pressable
      style={pageHeaderActStyle}
      onPress={() => {
        const uid = getCurrentUid();
        const liveMap = arg && isLiveSession() && !isDemoHarnessMode() ? getLiveMindmapById(arg) : undefined;
        if (!isLiveSession() || isDemoHarnessMode() || !uid || !liveMap) {
          act('toast', msg);
          return;
        }
        const branchesMd = (liveMap.mapData?.children || [])
          .map(ch => `- **${ch.title}**`)
          .join('\n');
        saveCloudNote({
          userId: uid,
          title: `Mindmap · ${liveMap.topic}`,
          content: `# ${liveMap.topic}\n\n${branchesMd || 'Structured UPSC mindmap'}`,
          subject: 'General Studies',
          categoryType: 'core',
          type: 'text',
        })
          .then(() => toast('Mindmap saved to Notes Tracker', 'bookmark'))
          .catch(err => toast(toFriendlyError(err), 'x'));
      }}
      accessibilityRole="button"
      testID="mindmap.save">
      <Icon name="bookmark" />
    </Pressable>
  );
}

const view: ViewDef = {
  useTitle: () => 'AI Mindmap',
  Action: MindmapAction,
  Screen: MindmapScreen,
};

export default view;
