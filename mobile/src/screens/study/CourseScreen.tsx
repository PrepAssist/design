// Source: PrepAssist.html L6521-L6526 (VIEWS.course), L2338-L2341 (.nu-prog, .track, i, span)
// One course: hero with progress and Resume, then its 8 lectures. Computed (reference/android/view-course, arg c2):
//   .nu-prog   row, centred, gap 10px, margin-top 14px (inline)
//     .track   flex 1, 4px, radius 2, --paper-3, overflow hidden; i = c.p %, radius 2, --brand (final colour rule)
//     span     Inter 600 12.5px / 18.125px, tabular numbers
//   .btn-ink.btn-sm margin-top 16px (inline). The rest: pages/PageParts.tsx.
// The fill has `transition: width 1.2s .3s` but its width is in the markup from the start: nothing moves.
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Btn, Tag } from '../../components';
import { COURSES, SUBJ } from '../../data';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { pushRaw } from '../../navigation/nav';
import { getLiveCourseProgress, getLiveCourses, updateLiveCourseProgressCache } from '../../services/bootstrap';
import { getCurrentUid, isDemoHarnessMode, isLiveSession } from '../../services/session';
import { fetchCourseProgress, saveCourseProgress } from '../../services/studyHelpers';
import { incrementStudyMinute } from '../../services/sync';
import { cssColor, font, palettes, Txt, useTheme } from '../../theme';
import { HeroTitle, Lec, pageStyles, swatchFix } from './pages/PageParts';

const C = palettes.free;

const styles = StyleSheet.create({
  btn: { marginTop: 16 },
  prog: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  track: { flex: 1, height: 4, borderRadius: 2, backgroundColor: C.paper3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2 },
  span: { ...font('sans', 600), fontSize: 12.5, lineHeight: 18.125, fontVariant: ['tabular-nums'] },
});

const course = (id: string | undefined) => {
  if (isLiveSession() && !isDemoHarnessMode()) {
    const live = getLiveCourses().find(x => x.id === id);
    if (live) {
      const sk = (live.subject || 'polity').toLowerCase() in SUBJ ? (live.subject || 'polity').toLowerCase() : 'polity';
      return { id: live.id, s: sk as keyof typeof SUBJ, t: live.title, l: 8, p: live.progress ?? 0, last: 'Lecture 1' };
    }
    const cachedProg = id ? getLiveCourseProgress(id) : undefined;
    if (cachedProg && id) {
      return { id, s: 'polity' as keyof typeof SUBJ, t: 'Course', l: 8, p: 0, last: `Lecture ${cachedProg.currentLecture}` };
    }
    return undefined;
  }
  return COURSES.find(x => x.id === id);
};

function CourseScreen({ arg }: ViewProps): React.JSX.Element | null {
  const t = useTheme();
  const c = course(arg);
  const courseId = c?.id;
  const live = isLiveSession() && !isDemoHarnessMode();
  const uid = getCurrentUid();
  const cachedProgress = live && courseId ? getLiveCourseProgress(courseId) : undefined;
  const [completed, setCompleted] = useState<number[]>(() => cachedProgress?.completedLectures ?? []);
  const [currentLec, setCurrentLec] = useState<number>(() => cachedProgress?.currentLecture || 1);
  const [posSec, setPosSec] = useState<number>(() => cachedProgress?.positionSec || 0);

  useEffect(() => {
    if (!live || !uid || !courseId) return;
    let alive = true;
    fetchCourseProgress(uid, courseId).then(rec => {
      if (!alive || !rec) return;
      setCompleted(rec.completedLectures);
      setCurrentLec(rec.currentLecture || 1);
      setPosSec(rec.positionSec || 0);
      updateLiveCourseProgressCache(courseId, rec);
    });
    return () => {
      alive = false;
    };
  }, [live, uid, courseId]);

  if (!c) return null; // VIEWS.course(id) throws for an unknown id in the HTML: nothing is rendered
  const sj = SUBJ[c.s];
  const col = cssColor(sj.c, t);
  const totalShown = 8;
  const livePct = live
    ? Math.round((completed.length / totalShown) * 100)
    : c.p;

  const openLecture = (lecNum: number) => {
    if (!live) {
      act(`toast:Lecture ${lecNum} would open here`);
      return;
    }
    const nextDone = completed.includes(lecNum) ? completed : [...completed, lecNum];
    const nextRec = {
      completedLectures: nextDone,
      currentLecture: lecNum,
      positionSec: posSec,
      durationSec: 2950,
    };
    setCompleted(nextDone);
    setCurrentLec(lecNum);
    updateLiveCourseProgressCache(c.id, nextRec);
    if (uid) {
      saveCourseProgress(uid, c.id, nextRec).catch(() => {});
      incrementStudyMinute(uid).catch(() => {});
    }
    pushRaw('lesson', `${c.id}:${lecNum}`);
  };

  return (
    <View>
      <View style={pageStyles.hero}>
        <Tag color={col} swatch swatchStyle={swatchFix}>
          {sj.n}
        </Tag>
        <HeroTitle title={c.t} style={pageStyles.mt8} />
        <Txt style={pageStyles.p}>
          {`${c.l} lectures · ${livePct}% complete · Last: ${live ? `Lecture ${currentLec}` : c.last}`}
        </Txt>
        <View style={styles.prog}>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${livePct}%`, backgroundColor: t.brand }]} />
          </View>
          <Txt style={styles.span}>{`${livePct}%`}</Txt>
        </View>
        <Btn
          variant="ink"
          small
          icon="play"
          label="Resume"
          style={styles.btn}
          onPress={() => {
            if (!live) {
              act(`toast:Resuming ${c.last}`);
              return;
            }
            pushRaw('lesson', `${c.id}:${currentLec}`);
          }}
          testID="course.resume"
        />
      </View>
      <View style={pageStyles.sec}>
        {Array.from({ length: totalShown }, (_, i) => {
          const n = i + 1;
          const d = live
            ? completed.includes(n)
            : (n / totalShown) * 100 <= c.p;
          return (
            <Lec
              key={i}
              n={n}
              state={d ? 'dn' : ''}
              title={`Lecture ${n}`}
              sub={`${40 + ((i * 7) % 25)} min`}
              onPress={() => openLecture(n)}
              testID={`course.lec.${i}`}
            />
          );
        })}
      </View>
    </View>
  );
}

const view: ViewDef = {
  useTitle: arg => course(arg)?.t ?? '',
  Screen: CourseScreen,
};

export default view;
