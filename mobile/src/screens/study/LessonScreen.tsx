// Source: PrepAssist.html L6510-L6520 (VIEWS.lesson)
// Lecture page: player, hero with actions, chapter lectures, the note taken in this lecture.
// Computed (reference/android/view-lesson): see pages/PageParts.tsx (.pg-hero, .sec-label, .lec),
// pages/LessonVideo.tsx (.video) and the `.nt` card below:
//   .nt   (inline width 100%, height auto, no transform) padding 12px 12px 10px, 1px --rule-2, radius 3, #fff,
//         box-shadow 0 10px 20px -16px rgba(0,0,0,.4), ruled background (pages/RuledLines.tsx)
//     .k  Inter 700 10.5px / 15.225px, ls 1.26px, uppercase, --c (--polity)
//     h5  Inter (--read) 500 15.5px / 18.6px, margin-top 6px
//     p   Caveat 400 (-> 500 face) 18px / 22px, #0F5E99, margin-top 2px
// The `.tag .sw` square is restyled by the unrelated auth rule `.sw` (L924): margin-top 12px and colour #7A7262.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Btn, Tag } from '../../components';
import { SUBJ } from '../../data';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { toast } from '../../navigation/nav';
import { getLiveCourseProgress, getLiveCourses, updateLiveCourseProgressCache } from '../../services/bootstrap';
import { getCurrentUid, isDemoHarnessMode, isLiveSession } from '../../services/session';
import { fetchCourseProgress, pickLiveActiveCourse, saveCourseProgress } from '../../services/studyHelpers';
import { incrementStudyMinute } from '../../services/sync';
import { cssColor, font, palettes, Txt, useTheme } from '../../theme';
import { LessonVideo } from './pages/LessonVideo';
import { HeroTitle, Lec, pageStyles, SecLabel, swatchFix } from './pages/PageParts';
import { RuledLines } from './pages/RuledLines';

const C = palettes.free;

/** L6516: [title, length, state] */
const LECS: readonly (readonly [string, string, '' | 'dn' | 'cur'])[] = [
  ['Articles 12–13 · State & laws', '42 min', 'dn'],
  ['Right to Equality · Art. 14–18', '55 min', 'dn'],
  ['Right to Freedom · Art. 19–22', '61 min', 'dn'],
  ['Constitutional Remedies · Art. 32', '49 min · 65%', 'cur'],
  ['Saving of certain laws · Art. 31A–C', '38 min', ''],
  ['PYQ discussion · 2013–2025', '44 min', ''],
];

const styles = StyleSheet.create({
  hero: { paddingTop: 18 },
  mt26: { marginTop: 26 },
  btns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  nt: {
    paddingTop: 12,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderWidth: 1,
    borderColor: C.rule2,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
    boxShadow: '0px 10px 20px -16px rgba(0, 0, 0, 0.4)',
  },
  k: { ...font('sans', 700), fontSize: 10.5, lineHeight: 15.225, letterSpacing: 1.26, textTransform: 'uppercase' },
  h5: { ...font('read', 500), fontSize: 15.5, lineHeight: 18.6, marginTop: 6 },
  p: { ...font('hand', 400), fontSize: 18, lineHeight: 22, color: '#0F5E99', marginTop: 2 },
});

function parseLessonArg(arg: string | undefined, live: boolean): { courseId: string; lecNum: number } {
  const defaultLec = live ? 1 : 4;
  if (!arg) {
    const active = live ? pickLiveActiveCourse() : null;
    return { courseId: active?.id || 'c1', lecNum: active?.currentLecture || defaultLec };
  }
  const parts = arg.split(':');
  if (parts.length === 2) {
    const num = Number(parts[1]);
    return { courseId: parts[0] || 'c1', lecNum: Number.isFinite(num) && num >= 1 ? num : defaultLec };
  }
  const num = Number(arg);
  if (Number.isFinite(num) && num >= 1) return { courseId: 'c1', lecNum: num };
  return { courseId: arg, lecNum: defaultLec };
}

function LessonScreen({ arg }: ViewProps): React.JSX.Element {
  const t = useTheme();
  const polity = cssColor('var(--polity)', t);
  const live = isLiveSession() && !isDemoHarnessMode();
  const uid = getCurrentUid();
  const parsed = parseLessonArg(arg, live);
  const [courseId] = useState(parsed.courseId);
  const cachedProgress = live ? getLiveCourseProgress(parsed.courseId) : undefined;
  const [activeLec, setActiveLec] = useState(() =>
    live && !arg && cachedProgress?.currentLecture ? cachedProgress.currentLecture : parsed.lecNum,
  );
  const [completed, setCompleted] = useState<number[]>(() =>
    live ? (cachedProgress?.completedLectures ?? []) : [1, 2, 3],
  );
  const [playing, setPlaying] = useState(false);
  const [posSec, setPosSec] = useState(() => (live ? (cachedProgress?.positionSec ?? 0) : 1902));
  const durationSec = (live ? cachedProgress?.durationSec : undefined) || 2950;

  useEffect(() => {
    if (!live || !uid) return;
    let alive = true;
    fetchCourseProgress(uid, courseId).then(rec => {
      if (!alive || !rec) return;
      if (rec.completedLectures.length) setCompleted(rec.completedLectures);
      if (!arg && rec.currentLecture) setActiveLec(rec.currentLecture);
      if (rec.positionSec > 0) setPosSec(rec.positionSec);
      updateLiveCourseProgressCache(courseId, rec);
    });
    return () => {
      alive = false;
    };
  }, [live, uid, courseId, arg]);

  useEffect(() => {
    if (!live || !playing) return;
    const id = setInterval(() => {
      setPosSec(prev => Math.min(durationSec, prev + 1));
    }, 1000);
    return () => clearInterval(id);
  }, [live, playing, durationSec]);

  const persistProgress = (nextLec: number, nextPos: number, nextDone: number[]) => {
    if (!live) return;
    const nextRec = {
      completedLectures: nextDone,
      currentLecture: nextLec,
      positionSec: nextPos,
      durationSec,
    };
    updateLiveCourseProgressCache(courseId, nextRec);
    if (uid) {
      saveCourseProgress(uid, courseId, nextRec).catch(() => {});
    }
  };

  const togglePlay = () => {
    if (!live) {
      act('toast:Resuming at 31:42');
      return;
    }
    const nextPlaying = !playing;
    setPlaying(nextPlaying);
    if (nextPlaying) {
      toast(`Playing Lecture ${activeLec}`, 'play');
      if (uid) incrementStudyMinute(uid).catch(() => {});
    } else {
      persistProgress(activeLec, posSec, completed);
      toast('Playback progress saved', 'check');
    }
  };

  const selectLecture = (idx: number, state: '' | 'dn' | 'cur') => {
    const num = idx + 1;
    if (!live) {
      act('toast:' + (state === 'cur' ? 'You’re on this lecture' : 'Lecture would open here'));
      return;
    }
    if (num === activeLec) {
      toast('You’re on this lecture', 'play');
      return;
    }
    const nextDone = completed.includes(num) ? completed : [...completed, activeLec];
    setCompleted(nextDone);
    setActiveLec(num);
    setPosSec(0);
    setPlaying(true);
    persistProgress(num, 0, nextDone);
    toast(`Switched to Lecture ${num}`, 'play');
  };

  const liveCourse = live ? getLiveCourses().find(c => c.id === courseId) : undefined;
  const subjKey =
    liveCourse?.subject && liveCourse.subject.toLowerCase() in SUBJ
      ? (liveCourse.subject.toLowerCase() as keyof typeof SUBJ)
      : 'polity';
  const subjInfo = SUBJ[subjKey] || SUBJ.polity;
  const liveLectureRows: readonly (readonly [string, string, '' | 'dn' | 'cur'])[] = Array.from(
    { length: 8 },
    (_, i) => [`Lecture ${i + 1}${liveCourse ? ` · ${liveCourse.title}` : ''}`, `${40 + ((i * 7) % 25)} min`, ''],
  );
  const lectureRows = live ? liveLectureRows : LECS;
  const currentInfo = lectureRows[Math.min(lectureRows.length - 1, Math.max(0, activeLec - 1))];

  return (
    <View>
      <LessonVideo
        playing={live ? playing : false}
        positionSec={live ? posSec : undefined}
        durationSec={durationSec}
        lectureTitle={
          live
            ? `Lecture ${activeLec} · ${liveCourse ? subjInfo.n : 'Course'}`
            : undefined
        }
        slideHeading={live ? (liveCourse?.title || currentInfo[0]) : undefined}
        slideSubheading={live ? (liveCourse?.subtitle || `Lecture ${activeLec} of ${lectureRows.length}`) : undefined}
        subjectLabel={live ? subjInfo.n : undefined}
        onTogglePlay={live ? togglePlay : undefined}
      />
      <View style={[pageStyles.hero, styles.hero]}>
        <Tag color={live ? cssColor(subjInfo.c, t) : polity} swatch swatchStyle={swatchFix}>
          {live
            ? `${liveCourse?.title || subjInfo.n} · Lecture ${activeLec} of ${lectureRows.length}`
            : `Fundamental Rights · Lecture 4 of ${LECS.length}`}
        </Tag>
        <HeroTitle
          title={live ? (liveCourse ? `${liveCourse.title} — Lecture ${activeLec}` : `Lecture ${activeLec}`) : 'Right to Constitutional Remedies'}
          style={pageStyles.mt8}
        />
        <Txt style={pageStyles.p}>
          {live
            ? liveCourse?.subtitle || `${subjInfo.n} syllabus module · Progress synced to your account.`
            : 'Article 32, the five writs, and how the Supreme Court expanded access through PIL. With Prof. Meera Iyer.'}
        </Txt>
        <View style={styles.btns}>
          <Btn
            variant="ink"
            small
            icon={playing ? 'clock' : 'play'}
            label={live && playing ? 'Pause' : 'Resume'}
            onPress={togglePlay}
            testID="lesson.resume"
          />
          <Btn variant="line" small icon="mindmap" label="Mindmap" onPress={() => act('push:mindmap')} testID="lesson.mindmap" />
          <Btn variant="line" small icon="test" label="5-question check" onPress={() => act('quiz')} testID="lesson.quiz" />
        </View>
      </View>
      <SecLabel>In this chapter</SecLabel>
      <View style={pageStyles.sec}>
        {lectureRows.map((l, i) => {
          const lecNum = i + 1;
          const rowState: '' | 'dn' | 'cur' = live
            ? lecNum === activeLec
              ? 'cur'
              : completed.includes(lecNum)
                ? 'dn'
                : ''
            : l[2];
          return (
            <Lec
              key={i}
              n={lecNum}
              state={rowState}
              title={l[0]}
              sub={l[1]}
              onPress={() => selectLecture(i, rowState)}
              testID={`lesson.lec.${i}`}
            />
          );
        })}
      </View>
      <SecLabel style={styles.mt26}>Your notes from this lecture</SecLabel>
      <View style={pageStyles.sec}>
        {live ? (
          <Pressable style={styles.nt} onPress={() => act('push:tracker')} accessibilityRole="button" testID="lesson.note">
            <RuledLines period={22} pos={34} height={600} radius={2} />
            <Txt style={[styles.k, { color: cssColor(subjInfo.c, t) }]}>{subjInfo.n} · Notes Tracker</Txt>
            <Txt style={styles.h5}>Open your synced study notes</Txt>
            <Txt style={styles.p}>Capture key takeaways and link them to your {subjInfo.n} folder.</Txt>
          </Pressable>
        ) : (
          <Pressable style={styles.nt} onPress={() => act('push:note:n1')} accessibilityRole="button" testID="lesson.note">
            <RuledLines period={22} pos={34} height={600} radius={2} />
            <Txt style={[styles.k, { color: polity }]}>Polity · 2 h ago</Txt>
            <Txt style={styles.h5}>Fundamental Rights — Art. 12–35</Txt>
            <Txt style={styles.p}>Art 32 → SC only for FRs. Art 226 → HC, FRs + “any other purpose” (wider!). Ambedkar: heart & soul. Suspended under Art 359 except 20, 21.</Txt>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const view: ViewDef = {
  useTitle: arg => {
    if (isLiveSession() && !isDemoHarnessMode()) {
      const parsed = parseLessonArg(arg, true);
      const found = getLiveCourses().find(c => c.id === parsed.courseId);
      return found ? `${found.title} · Lecture ${parsed.lecNum}` : `Course · Lecture ${parsed.lecNum}`;
    }
    return 'Indian Polity · Lecture 4';
  },
  Screen: LessonScreen,
};

export default view;
