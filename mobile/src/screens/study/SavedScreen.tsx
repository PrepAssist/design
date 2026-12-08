// Source: PrepAssist.html L7908-L7915 (VIEWS.saved), L8025 (liftFloat), L4222-L4232 (.sv-tip, .sv-card, .sv-src, .sv-rm, .sv-fab), L3454-L3459 (.py-empty, .py-cta), L9312-L9347 (ds overrides)
// Computed (reference/android/view-saved, -empty, -with-link):
//   .me-page.tlp.sv  padding 4 20 40
//   .sv-tip   row, gap 10, padding 12 14, radius 18, #F0F6FD, box-shadow 0 0 0 1px #D6E6F7, margin-bottom 6
//             ic share 18px #1B8AD3, margin-top 1; p 12.5px / 18.125px #2B4A69 (b 700)
//   .sv-card  row centred, gap 12, margin-top 12, padding 13, radius 18, #fff, box-shadow 0 0 0 1px #E6EBF1
//             .sv-src 28 x 28 (.cx-mg); small Inter 600 11.5px / 16.675px #8A93A0; b EB Garamond 500 16.5px / 20.625px
//             #14161C, margin-top 3; .sv-rm 34 round #FDECEC, ic 16px #B42318 filled (L4229 `use{fill:currentColor}`)
//   .py-empty column centred, margin-top 16, padding 26 22 22, radius 18, #fff, box-shadow 0 0 0 1px #E6EBF1
//             svg 160 x 128; b EB Garamond 500 22px / 31.9px #14161C margin-top 6; p 13.5px / 20.25px #7A8494 max 260, margin-top 6
//             .py-cta row, gap 7, 46 high, padding 0 20, margin-top 18, radius 14, #14161C; Inter 600 14.5px / 21.025px #fff; ic 16 #FFD27A
//   .sv-fab   absolute right 20, bottom 28 + --sab, 56 x 56, radius 18, linear-gradient(140deg, #D63A2F, #B42318),
//             box-shadow 0 16px 26px -12px rgba(180,35,24,.8); ic plus 24px #fff.
// liftFloat moves the FAB from the scroller to the page. The shell gives a non-focus view no slot outside
// its scroller, so the FAB is placed at the page's bottom edge measured from the top of the content: it is
// exact while the list does not scroll (all captured states) and scrolls with the content otherwise
// (needs a shell slot for page-level floats to be exact: reported).
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { act } from '../../actions';
import { Btn, Chip, Icon, pageHeaderHeight } from '../../components';
import { ARTICLES } from '../../data';
import { toast } from '../../navigation/nav';
import type { ViewDef } from '../../navigation/routes';
import { getLiveCurrentAffairs, getLiveSavedArticles, subscribeLiveHydration } from '../../services/bootstrap';
import { saveCloudNote } from '../../services/cloud_notes';
import { CREDIT_COSTS } from '../../services/credits';
import { getMarkdownContent } from '../../services/normalize-content';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import { useAppSize } from '../../shell/AppSize';
import { useStore } from '../../store';
import { font, fontPx, Txt, useInsets } from '../../theme';
import { ProcBox } from '../practice/parts/Proc';
import { Spin } from '../practice/parts/Spin';
import { SrcMg } from './common/SrcMg';
import { extractSavedLinks, validateArticleContent } from './maps/handlers';
import type { SavedLink } from './maps/mapsLogic';
import { TlHero } from './maps/TlHero';

const styles = StyleSheet.create({
  page: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 40 },
  tip: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: '#F0F6FD',
    boxShadow: '0px 0px 0px 1px #D6E6F7',
    marginBottom: 6,
  },
  tipIc: { marginTop: 1 },
  tipP: { flex: 1, fontSize: 12.5, lineHeight: 18.125, color: '#2B4A69' },
  tipB: { ...font('sans', 700) },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    padding: 13,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    boxShadow: '0px 0px 0px 1px #E6EBF1',
  },
  src: { width: 28, height: 28, flexShrink: 0 },
  body: { flex: 1, minWidth: 0 },
  small: { ...font('sans', 600), fontSize: 11.5, lineHeight: 16.675, color: '#8A93A0' },
  b: { ...font('book', 500), fontSize: 16.5, lineHeight: 20.625, color: '#14161C', marginTop: 3 },
  rm: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FDECEC', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  empty: {
    alignItems: 'center',
    marginTop: 16,
    paddingTop: 26,
    paddingHorizontal: 22,
    paddingBottom: 22,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    boxShadow: '0px 0px 0px 1px #E6EBF1',
  },
  emptyB: { ...font('book', 500), fontSize: 22, lineHeight: 31.9, color: '#14161C', marginTop: 6, textAlign: 'center' },
  emptyP: { fontSize: 13.5, lineHeight: 20.25, color: '#7A8494', marginTop: 6, maxWidth: 260, textAlign: 'center' },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 46, paddingHorizontal: 20, marginTop: 18, borderRadius: 14, backgroundColor: '#14161C' },
  ctaT: { ...font('sans', 600), fontSize: 14.5, lineHeight: 21.025, color: '#FFFFFF' },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundImage: 'linear-gradient(140deg, #D63A2F, #B42318)',
    boxShadow: '0px 16px 26px -12px rgba(180, 35, 24, 0.8)',
    zIndex: 9,
  },
  barRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 2 },
  barTitle: { ...font('sans', 700), fontSize: 12.5, lineHeight: 18, color: '#475467', textTransform: 'uppercase', letterSpacing: 0.8 },
  selBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#FFFFFF', boxShadow: '0px 0px 0px 1px #E1E8F0' },
  selBtnOn: { backgroundColor: '#FDECEC', boxShadow: '0px 0px 0px 1px #F5C2C0' },
  selBtnT: { ...font('sans', 600), fontSize: 12, lineHeight: 16, color: '#1B8AD3' },
  selBtnTOn: { color: '#B42318' },
  chk: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  chkOn: { borderColor: '#1B8AD3', backgroundColor: '#1B8AD3' },
  cardSel: { boxShadow: '0px 0px 0px 1.5px #1B8AD3' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: '#EAF4FC' },
  badgeT: { ...font('sans', 700), fontSize: 10.5, lineHeight: 14, color: '#1B8AD3' },
  badgeOk: { backgroundColor: '#E6F4EA' },
  badgeOkT: { color: '#2F8A4A' },
  badgeWarn: { backgroundColor: '#FEF3C7' },
  badgeWarnT: { color: '#B45309' },
  badgeErr: { backgroundColor: '#FDECEC' },
  badgeErrT: { color: '#B42318' },
  mergeBar: { marginTop: 12, padding: 12, borderRadius: 16, backgroundColor: '#EAF4FC', boxShadow: '0px 0px 0px 1px #CFE5F7', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  mergeMeta: { flex: 1, fontSize: 12.5, lineHeight: 18, color: '#1B4965' },
  panel: { marginTop: 14, padding: 16, borderRadius: 18, backgroundColor: '#FFFFFF', boxShadow: '0px 0px 0px 1px #E6EBF1', gap: 10 },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  panelTitle: { flex: 1, ...font('book', 600), fontSize: 18, lineHeight: 23, color: '#14161C' },
  panelBody: { maxHeight: 280, borderRadius: 12, backgroundColor: '#F8FAFC', padding: 12 },
  panelP: { fontSize: 14, lineHeight: 22, color: '#2E333C', marginBottom: 10 },
  panelSubLabel: { ...font('sans', 700), fontSize: 11.5, lineHeight: 16, color: '#475467', textTransform: 'uppercase', letterSpacing: 0.7 },
  panelInput: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#E3E7ED', paddingHorizontal: 12, backgroundColor: '#FFFFFF', ...font('sans', 500), fontSize: fontPx(14.5), color: '#14161C' },
  subjRow: { flexDirection: 'row', gap: 6 },
  panelActs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4 },
  procMt: { marginTop: 14 },
});

function SavedScreen(): React.JSX.Element {
  const saved = useStore(s => s.saved);
  const L = useStore(s => s.savedLinks);
  const folders = useStore(s => s.FOLDERS);
  const { h } = useAppSize();
  const { sat, sab } = useInsets();
  const live = isLiveSession() && !isDemoHarnessMode();
  const demoMode = isDemoHarnessMode();
  const [, setHydrationTick] = useState(0);
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedUrls, setSelectedUrls] = useState<string[]>([]);
  const [extractBusy, setExtractBusy] = useState(false);
  const [extractStep, setExtractStep] = useState(0);
  const [diag, setDiag] = useState<{ title: string; message: string; urls: string[] } | null>(null);
  const [reader, setReader] = useState<{ title: string; urls: string[]; content: string } | null>(null);
  const [trackerTitle, setTrackerTitle] = useState('');
  const [trackerSubject, setTrackerSubject] = useState('Polity');
  const [savingTracker, setSavingTracker] = useState(false);

  useEffect(() => subscribeLiveHydration(() => setHydrationTick(t => t + 1)), []);

  const livePool = live ? getLiveCurrentAffairs() : [];
  const mergedMap = new Map<string, (typeof ARTICLES)[number]>();
  const sourcePool = live ? livePool : [...livePool, ...ARTICLES];
  for (const item of sourcePool) {
    if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
  }
  const arts = [...mergedMap.values()].filter(a => saved.has(a.id));
  const n = arts.length + L.length;
  const rawSaved = live ? getLiveSavedArticles() : [];
  const subjectNames = folders.map(f => f[0]).filter(Boolean);

  const runExtract = (links: SavedLink[]): void => {
    if (links.length === 0 || extractBusy) return;
    setDiag(null);
    setReader(null);
    setExtractBusy(true);
    setExtractStep(0);
    extractSavedLinks(links, step => setExtractStep(step))
      .then(res => {
        if (!res.ok || !res.content) {
          setDiag({
            title: res.errorTitle || 'Extraction Restricted',
            message: res.errorMessage || 'Could not extract readable text from this link.',
            urls: links.map(l => l.u),
          });
          return;
        }
        const resolvedTitle = res.title || links[0].t;
        setReader({ title: resolvedTitle, urls: links.map(l => l.u), content: res.content });
        setTrackerTitle(resolvedTitle);
        setMultiSelect(false);
        setSelectedUrls([]);
      })
      .finally(() => setExtractBusy(false));
  };

  const toggleUrl = (u: string): void => {
    setSelectedUrls(prev => (prev.includes(u) ? prev.filter(x => x !== u) : [...prev, u]));
  };

  const handleSaveToTracker = (): void => {
    if (!reader || savingTracker) return;
    const uid = getCurrentUid();
    const cleanTitle = trackerTitle.trim() || reader.title;
    if (!live || !uid) {
      toast(`Saved “${cleanTitle}” to ${trackerSubject}`, 'check');
      setReader(null);
      return;
    }
    setSavingTracker(true);
    saveCloudNote({
      userId: uid,
      title: cleanTitle,
      content: reader.content,
      subject: trackerSubject,
      categoryType: 'core',
      type: 'url',
      sourceUrl: reader.urls[0],
      tags: ['article'],
      createdAt: Date.now(),
    })
      .then(() => {
        toast(`Saved to Tracker › ${trackerSubject}`, 'check');
        setReader(null);
      })
      .catch(err => toast(toFriendlyError(err), 'x'))
      .finally(() => setSavingTracker(false));
  };

  // The Screen sits in the shell's scroll content (paddingTop = .ph height, paddingBottom 100). The FAB is a
  // sibling of the page, positioned in that content box; the page is made at least as tall as the visible area so
  // the FAB stays inside the content box (Android only delivers touches inside a parent's bounds).
  const fabTop = h - sab - 28 - 56;
  return (
    <>
    <View style={[styles.page, { minHeight: h - pageHeaderHeight(sat) - 100 }]}>
      <TlHero
        id="saved"
        title="Your reading list"
        sub={`${n} saved · ${arts.reduce((x, a) => x + a.min, 0)} min of reading`}
        stats={[
          { v: arts.length, l: 'from Current' },
          { v: L.length, l: 'web links' },
        ]}
      />
      <View style={styles.tip}>
        <Icon name="share" size={18} color="#1B8AD3" style={styles.tipIc} />
        <Txt style={styles.tipP}>
          Tap <Txt style={styles.tipB}>+</Txt> to paste a link. On iPhone, use Share → Copy Link, then paste it here. A Share extension is coming soon.
        </Txt>
      </View>
      {!demoMode && extractBusy ? (
        <View style={styles.procMt} testID="saved.processing">
          <ProcBox
            title={selectedUrls.length > 1 ? `Merging ${selectedUrls.length} articles…` : 'Extracting webpage…'}
            steps={['Connecting to source URL', 'Validating readable content (500+ chars)', 'Formatting clean study notes']}
            done={extractStep}
          />
        </View>
      ) : null}
      {!demoMode && diag ? (
        <View style={styles.panel} testID="saved.diagnostic">
          <View style={styles.panelHead}>
            <Txt style={styles.panelTitle}>{diag.title}</Txt>
            <Pressable onPress={() => setDiag(null)} accessibilityLabel="Dismiss">
              <Icon name="close" size={16} color="#64748B" />
            </Pressable>
          </View>
          <Txt style={styles.panelP}>{diag.message}</Txt>
          <View style={styles.panelActs}>
            <Btn
              variant="ink"
              small
              icon="refresh"
              label="Retry"
              onPress={() => runExtract(L.filter(x => diag.urls.includes(x.u)))}
            />
            {diag.urls[0] ? (
              <Btn
                variant="line"
                small
                icon="link"
                label="Open in browser"
                onPress={() => Linking.openURL(diag.urls[0]).catch(() => toast('Could not open saved link', 'x'))}
              />
            ) : null}
          </View>
        </View>
      ) : null}
      {!demoMode && reader ? (
        <View style={styles.panel} testID="saved.reader">
          <View style={styles.panelHead}>
            <Txt style={styles.panelTitle}>{reader.title}</Txt>
            <Pressable onPress={() => setReader(null)} accessibilityLabel="Close reader">
              <Icon name="close" size={16} color="#64748B" />
            </Pressable>
          </View>
          <ScrollView style={styles.panelBody} nestedScrollEnabled showsVerticalScrollIndicator>
            {getMarkdownContent(reader.content)
              .split(/\n{2,}/)
              .filter(Boolean)
              .map((para, idx) => (
                <Txt key={idx} style={styles.panelP}>
                  {para.replace(/^#{1,6}\s+/, '')}
                </Txt>
              ))}
          </ScrollView>
          <Txt style={styles.panelSubLabel}>Save to Notes Tracker</Txt>
          <TextInput
            style={styles.panelInput}
            value={trackerTitle}
            onChangeText={setTrackerTitle}
            placeholder="Note title…"
            placeholderTextColor="#94A3B8"
            allowFontScaling={false}
            testID="saved.reader.title"
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.subjRow}>
            {subjectNames.map(subj => (
              <Chip
                key={subj}
                label={subj}
                on={trackerSubject === subj}
                onPress={() => setTrackerSubject(subj)}
              />
            ))}
          </ScrollView>
          <View style={styles.panelActs}>
            <Btn
              variant="brand"
              small
              icon={savingTracker ? undefined : 'notes'}
              label={savingTracker ? 'Saving…' : 'Save to Tracker'}
              disabled={savingTracker}
              onPress={handleSaveToTracker}
              testID="saved.reader.save"
            >
              {savingTracker ? <Spin /> : null}
            </Btn>
            {reader.urls[0] ? (
              <Btn
                variant="line"
                small
                icon="link"
                label="Open URL"
                onPress={() => Linking.openURL(reader.urls[0]).catch(() => toast('Could not open saved link', 'x'))}
              />
            ) : null}
          </View>
        </View>
      ) : null}
      {n ? (
        <>
          {arts.map(a => (
            <Pressable key={a.id} style={styles.card} onPress={() => act('article', a.id)} testID={`saved.article.${a.id}`}>
              <View style={styles.src}>
                <SrcMg src={a.src} />
              </View>
              <View style={styles.body}>
                <Txt style={styles.small}>{`${a.src} · ${a.gs} · ${a.min} min`}</Txt>
                <Txt style={styles.b}>{a.t}</Txt>
              </View>
              <Pressable style={styles.rm} onPress={() => act('svRm', a.id)} accessibilityLabel="Remove" testID={`saved.rm.${a.id}`}>
                <Icon name="bookmark" size={16} color="#B42318" fill="#B42318" />
              </Pressable>
            </Pressable>
          ))}
          {!demoMode && L.length > 0 ? (
            <View style={styles.barRow}>
              <Txt style={styles.barTitle}>Web Links</Txt>
              <Pressable
                style={[styles.selBtn, multiSelect && styles.selBtnOn]}
                onPress={() => {
                  setMultiSelect(v => !v);
                  setSelectedUrls([]);
                }}
                testID="saved.selectToggle"
              >
                <Icon name={multiSelect ? 'close' : 'check'} size={13} color={multiSelect ? '#B42318' : '#1B8AD3'} />
                <Txt style={[styles.selBtnT, multiSelect && styles.selBtnTOn]}>{multiSelect ? 'Cancel' : 'Select'}</Txt>
              </Pressable>
            </View>
          ) : null}
          {!demoMode && multiSelect && selectedUrls.length > 0 ? (
            <View style={styles.mergeBar} testID="saved.mergeBar">
              <Txt style={styles.mergeMeta}>
                {selectedUrls.length} selected · {selectedUrls.length > 1 ? `${CREDIT_COSTS.noteMerge} cr to merge` : 'Extract to reader'}
              </Txt>
              <Btn
                variant="brand"
                small
                icon="layers"
                label={selectedUrls.length > 1 ? 'Merge' : 'Extract'}
                onPress={() => runExtract(L.filter(x => selectedUrls.includes(x.u)))}
                testID="saved.merge"
              />
            </View>
          ) : null}
          {L.map((l, i) => {
            const raw = rawSaved.find(r => r.url === l.u);
            const val = raw?.content ? validateArticleContent(raw.content) : null;
            const isExtracted = Boolean(val?.isValid && raw?.extractedAt);
            const isFirewall = Boolean(val && !val.isValid && val.reason === 'FIREWALL');
            const isTooShort = Boolean(val && !val.isValid && val.reason === 'TOO_SHORT');
            const isSelected = selectedUrls.includes(l.u);
            return (
              <Pressable
                key={`${l.u}.${i}`}
                style={[styles.card, isSelected && styles.cardSel]}
                onPress={() => {
                  if (!demoMode && multiSelect) {
                    toggleUrl(l.u);
                  } else if (live) {
                    runExtract([l]);
                  } else if (l.u) {
                    Linking.openURL(l.u).catch(() => toast('Could not open saved link', 'x'));
                  }
                }}
                testID={`saved.link.${i}`}>
                {!demoMode && multiSelect ? (
                  <View style={[styles.chk, isSelected && styles.chkOn]}>
                    {isSelected ? <Icon name="check" size={12} color="#FFFFFF" /> : null}
                  </View>
                ) : null}
                <View style={styles.src}>
                  <SrcMg color="#475467">
                    <Icon name="link" color="#FFFFFF" />
                  </SrcMg>
                </View>
                <View style={styles.body}>
                  <Txt style={styles.small}>{`${l.dom} · added ${l.d}`}</Txt>
                  <Txt style={styles.b}>{l.t}</Txt>
                  {live ? (
                    <View style={styles.badgeRow}>
                      <View style={[styles.badge, isExtracted ? styles.badgeOk : isFirewall ? styles.badgeErr : isTooShort ? styles.badgeWarn : null]}>
                        <Txt style={[styles.badgeT, isExtracted ? styles.badgeOkT : isFirewall ? styles.badgeErrT : isTooShort ? styles.badgeWarnT : null]}>
                          {isExtracted ? 'Extracted' : isFirewall ? 'Firewall' : isTooShort ? 'Restricted' : 'Tap to extract'}
                        </Txt>
                      </View>
                    </View>
                  ) : null}
                </View>
                <Pressable style={styles.rm} onPress={() => act('svRmL', String(i))} accessibilityLabel="Remove" testID={`saved.rmL.${i}`}>
                  <Icon name="close" size={16} color="#B42318" fill="#B42318" />
                </Pressable>
              </Pressable>
            );
          })}
        </>
      ) : (
        <View style={styles.empty} testID="saved.empty">
          <Svg width={160} height={128} viewBox="0 0 120 96">
            <Circle cx={60} cy={48} r={40} fill="#FDECEC" />
            <Path d="M46 28h28v42l-14-10-14 10Z" fill="#fff" stroke="#B42318" strokeWidth={3} strokeLinejoin="round" />
          </Svg>
          <Txt style={styles.emptyB}>No saved articles yet</Txt>
          <Txt style={styles.emptyP}>Bookmark stories in Current, or paste a link from any app.</Txt>
          <Pressable style={styles.cta} onPress={() => act('tab', 'current')}>
            <Icon name="current" size={16} color="#FFD27A" />
            <Txt style={styles.ctaT}>Open today’s edition</Txt>
          </Pressable>
        </View>
      )}
    </View>
    <Pressable style={[styles.fab, { top: fabTop }]} onPress={() => act('svAdd')} accessibilityLabel="Add a link" testID="saved.fab">
      <Icon name="plus" size={24} color="#FFFFFF" />
    </Pressable>
    </>
  );
}

const view: ViewDef = {
  useTitle: () => 'Saved Articles',
  Screen: SavedScreen,
};

export default view;
