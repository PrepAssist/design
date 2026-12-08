// Source: PrepAssist.html L6527-L6532 (VIEWS.courses), L96 (.chips), L2503-L2509 (.course-list, .crs, .sp, ::after, h4, p)
// Computed (reference/android/view-courses):
//   .chips        row, no wrap, horizontal scroll, gap 8px, padding 0 20px, margin-bottom 8px (inline)
//   .course-list  padding 0 20px
//   .crs          grid 44px 1fr auto, gap 14px, centred; padding 14px 0; border-bottom 1px --rule
//     .sp         44 x 58, radius 2 5 5 2, background --c, box-shadow 2px 2px 0 --rule-2;
//                 ::after 1px rgba(255,255,255,.3) at left 4px, full height
//     h4          Inter (--read) 600 15.5px / 18.6px, ls -0.155px  ·  p 12.5px / 18.125px --muted, margin-top 3px
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { ChipGroup, Icon } from '../../components';
import { COURSES, MORE_COURSES, SUBJ } from '../../data';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { toast } from '../../navigation/nav';
import { getLiveCourseProgress, getLiveCourses, subscribeLiveHydration } from '../../services/bootstrap';
import { auth } from '../../services/firebase';
import { isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import { cssColor, font, palettes, Txt, useTheme } from '../../theme';
import { HeroTitle, pageStyles } from './pages/PageParts';
import { Spin } from './pages/PlanParts';

const C = palettes.free;

const styles = StyleSheet.create({
  chips: { flexGrow: 0, marginBottom: 8 },
  chipsIn: { flexDirection: 'row', gap: 8, paddingHorizontal: 20 },
  list: { paddingHorizontal: 20 },
  crs: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.rule },
  sp: { width: 44, height: 58, borderTopLeftRadius: 2, borderTopRightRadius: 5, borderBottomRightRadius: 5, borderBottomLeftRadius: 2, boxShadow: `2px 2px 0px 0px ${C.rule2}` },
  spAfter: { position: 'absolute', left: 4, top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.3)' },
  body: { flex: 1, minWidth: 0 },
  h4: { ...font('read', 600), fontSize: 15.5, lineHeight: 18.6, letterSpacing: -0.155 },
  p: { fontSize: 12.5, lineHeight: 18.125, color: C.muted, marginTop: 3 },
  spinBadge: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#1B8AD3', alignItems: 'center', justifyContent: 'center' },
  emptyBox: { paddingVertical: 20 },
  emptyT: { ...font('sans', 600), fontSize: 14.5, color: C.ink },
  emptyS: { fontSize: 12.5, color: C.muted, marginTop: 4 },
});

const CHIPS = ['All', 'GS I', 'GS II', 'GS III', 'GS IV', 'CSAT', 'Optional'];

const SUBJECT_PAPER: Record<string, string> = {
  history: 'GS I',
  geo: 'GS I',
  art: 'GS I',
  polity: 'GS II',
  ir: 'GS II',
  eco: 'GS III',
  env: 'GS III',
  snt: 'GS III',
  ethics: 'GS IV',
};

function coursePaper(c: { s: keyof typeof SUBJ; t: string; paper?: string; category?: string }): string {
  const explicit = (c.paper || c.category || '').trim().toUpperCase().replace(/[-_]+/g, ' ');
  if (explicit) {
    if (explicit.includes('CSAT')) return 'CSAT';
    if (explicit.includes('OPTIONAL')) return 'Optional';
    if (/\bGS\s*IV\b|\bGS\s*4\b/.test(explicit)) return 'GS IV';
    if (/\bGS\s*III\b|\bGS\s*3\b/.test(explicit)) return 'GS III';
    if (/\bGS\s*II\b|\bGS\s*2\b/.test(explicit)) return 'GS II';
    if (/\bGS\s*I\b|\bGS\s*1\b/.test(explicit)) return 'GS I';
  }
  const title = (c.t || '').toUpperCase();
  if (title.includes('CSAT')) return 'CSAT';
  if (title.includes('OPTIONAL')) return 'Optional';
  if (/\bGS\s*IV\b|\bGS\s*4\b/.test(title)) return 'GS IV';
  if (/\bGS\s*III\b|\bGS\s*3\b/.test(title)) return 'GS III';
  if (/\bGS\s*II\b|\bGS\s*2\b/.test(title)) return 'GS II';
  if (/\bGS\s*I\b|\bGS\s*1\b/.test(title)) return 'GS I';
  return SUBJECT_PAPER[c.s] || 'GS II';
}

/** L6530: COURSES as rows, then MORE_COURSES */
const ROWS = [...COURSES.map(c => ({ s: c.s, t: c.t, m: c.l + ' lectures · ' + c.p + '%', id: c.id as string | undefined })), ...MORE_COURSES.map(c => ({ s: c.s, t: c.t, m: c.m, id: undefined }))];

function CoursesScreen(_: ViewProps): React.JSX.Element {
  const t = useTheme();
  const [chipIdx, setChipIdx] = useState(0);
  const [, setHydrationTick] = useState(0);
  const [ssoBusy, setSsoBusy] = useState(false);

  useEffect(() => subscribeLiveHydration(() => setHydrationTick(x => x + 1)), []);

  const live = isLiveSession() && !isDemoHarnessMode();
  const liveCourses = live ? getLiveCourses() : [];
  const progressMap = live ? getLiveCourseProgress() : {};

  const launchSso = async (targetUrl?: string): Promise<void> => {
    if (ssoBusy) return;
    setSsoBusy(true);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Please sign in to access Courses & Lectures.');
      const idToken = await user.getIdToken(false);
      if (!idToken) throw new Error('Could not retrieve authentication token.');

      const body = `firebase_token=${encodeURIComponent(idToken)}${
        targetUrl
          ? `&redirect=${encodeURIComponent(targetUrl)}&redirect_to=${encodeURIComponent(
              targetUrl,
            )}&return_to=${encodeURIComponent(targetUrl)}`
          : ''
      }`;
      const res = await fetch('https://learn.prepassist.in/sso/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });

      let launchUrl = targetUrl || 'https://learn.prepassist.in';
      const contentType = res.headers?.get?.('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = (await res.json().catch(() => ({}))) as { redirectUrl?: string; url?: string };
        if (json.redirectUrl || json.url) launchUrl = json.redirectUrl || json.url || launchUrl;
      } else if (res.url && !res.url.includes('sso/login')) {
        launchUrl = res.url;
      }
      await Linking.openURL(launchUrl);
    } catch (err) {
      toast(toFriendlyError(err, 'Failed to start Learning Hub session.'), 'x');
    } finally {
      setSsoBusy(false);
    }
  };

  const liveRows: Array<{ s: keyof typeof SUBJ; t: string; m: string; id?: string; url?: string; paper?: string; category?: string }> =
    liveCourses.map(c => {
      const rec = progressMap[c.id];
      const pct = rec
        ? rec.completedLectures.length > 0
          ? Math.min(100, Math.round((rec.completedLectures.length / 8) * 100))
          : rec.durationSec > 0 && rec.positionSec > 0
            ? Math.min(100, Math.round((rec.positionSec / rec.durationSec) * 100))
            : (c.progress ?? 0)
        : (c.progress ?? 0);
      return {
        s: ((c.subject || 'polity').toLowerCase() in SUBJ ? (c.subject || 'polity').toLowerCase() : 'polity') as keyof typeof SUBJ,
        t: c.title,
        m: c.subtitle || (rec ? `${pct}% complete · Lecture ${rec.currentLecture}` : `${pct}% complete`),
        id: c.id,
        url: c.url,
        paper: c.paper,
        category: c.category,
      };
    });

  const allRows: Array<{ s: keyof typeof SUBJ; t: string; m: string; id?: string; url?: string; paper?: string; category?: string }> = live
    ? liveRows
    : [...ROWS];
  const activeChip = CHIPS[chipIdx] ?? 'All';
  const rows = chipIdx <= 0 ? allRows : allRows.filter(r => coursePaper(r) === activeChip);
  return (
    <View>
      <View style={pageStyles.hero}>
        <HeroTitle title="Courses & Lectures" />
        <Txt style={pageStyles.p}>Every GS subject, CSAT, optional and answer writing — organised by the syllabus.</Txt>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={styles.chipsIn}>
        <ChipGroup items={CHIPS} mode="one" initial={[0]} onChange={i => setChipIdx(i)} testID="courses.chip" />
      </ScrollView>
      <View style={styles.list}>
        {live ? (
          <Pressable
            style={styles.crs}
            onPress={() => {
              launchSso().catch(() => {});
            }}
            accessibilityRole="button"
            testID="courses.sso.launch"
          >
            <View style={[styles.sp, { backgroundColor: t.brand }]}>
              <View style={styles.spAfter} />
            </View>
            <View style={styles.body}>
              <Txt style={styles.h4}>PrepAssist Learning Hub (SSO)</Txt>
              <Txt style={styles.p}>
                {ssoBusy ? 'Securing courses session…' : 'Launch full video courses at learn.prepassist.in'}
              </Txt>
            </View>
            {ssoBusy ? (
              <View style={styles.spinBadge}>
                <Spin />
              </View>
            ) : (
              <Icon name="chev" />
            )}
          </Pressable>
        ) : null}
        {live && rows.length === 0 ? (
          <View style={styles.emptyBox}>
            <Txt style={styles.emptyT}>No courses synced to your shelf yet</Txt>
            <Txt style={styles.emptyS}>Use the Learning Hub SSO row above to browse all video courses.</Txt>
          </View>
        ) : (
          rows.map((c, i) => (
            <Pressable
              key={`${c.t}.${i}`}
              style={styles.crs}
              onPress={() => {
                if (c.url) {
                  launchSso(c.url).catch(() => {});
                } else {
                  act(c.id ? (c.id === 'c1' && !live ? 'push:lesson' : 'push:course:' + c.id) : 'toast:Course preview would open here');
                }
              }}
              accessibilityRole="button"
              testID={`courses.crs.${i}`}>
              <View style={[styles.sp, { backgroundColor: cssColor(SUBJ[c.s].c, t) }]}>
                <View style={styles.spAfter} />
              </View>
              <View style={styles.body}>
                <Txt style={styles.h4}>{c.t}</Txt>
                <Txt style={styles.p}>{c.m}</Txt>
              </View>
              <Icon name="chev" />
            </Pressable>
          ))
        )}
      </View>
    </View>
  );
}

const view: ViewDef = {
  useTitle: () => 'Courses & Lectures',
  Screen: CoursesScreen,
};

export default view;
