// Source: PrepAssist.html L6567-L6575 (VIEWS.calendar), L6662-L6665 (calSlots), L2925-L2936 (.cal-strip, .slot, .tm, .bx)
// Study Calendar. Computed (reference/android/view-calendar, view-calendar-other-day):
//   .cal-strip      7 equal columns, gap 4px, margin-bottom 16px
//     button        padding 8px 0, radius 10, content centred; Inter 700 10.5px / 15.225px, ls .63px, --muted
//       b           Inter Tight 700 18px / 26.1px, ls -0.54px, --ink (block)
//       i           4 x 4 round --brand, margin 4px auto 0 (days with sessions)
//     button.on     background --brand, text rgba(255,255,255,.75), b #fff
//   .slot           grid 52px 1fr, gap 12px; padding 10px 0; border-bottom 1px --rule
//     .tm           Inter 12.5px / 18.125px --muted, tabular, padding-top 3px (key dates: ic('calendar') in --muted)
//     .bx           border-left 3px --c, padding 2px 0 2px 12px; b 600 14.5px / 21.025px block; small 12.5px --muted
//     .slot.dn b    line-through, --muted
//   .sec-label      inline margin 28px 0 8px
// A.calDay (pages/handlers.ts) moves .on to the pressed day and dims #calSlots to .3 for 180 ms (no transition).
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { act } from '../../actions';
import { Btn, Chip, Icon, pageHeaderActStyle } from '../../components';
import { INLINE_calSlots_L6663, MONL } from '../../data';
import { toast } from '../../navigation/nav';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import {
  addCalendarSessionToFirestore,
  deleteCalendarSessionFromFirestore,
  fetchCalendarSessionsFromFirestore,
  type StudySessionItem,
} from '../../services/studyHelpers';
import { useStore } from '../../store';
import { cssColor, font, fontPx, palettes, Txt, useTheme } from '../../theme';
import { BySpin } from '../practice/parts/Proc';
import { Spin } from '../practice/parts/Spin';
import { HeroTitle, pageStyles, SecLabel } from './pages/PageParts';

const C = palettes.free;

/** L6570: [day, date, has sessions] */
const DAYS: readonly (readonly [string, number, number?])[] = [
  ['MON', 19, 1],
  ['TUE', 20, 1],
  ['WED', 21, 1],
  ['THU', 22, 1],
  ['FRI', 23],
  ['SAT', 24, 1],
  ['SUN', 25, 1],
];
/** `d[1] === 22 ? 'on' : ''` */
const INITIAL_ON = 3;

/** L6573 */
const KEY_DATES: readonly (readonly [string, string])[] = [
  ['Notification & applications open', 'January 2027'],
  ['Preliminary Examination', 'In 126 days'],
  ['Mains (Written)', 'As per UPSC calendar'],
  ['Your Mock 4 · Full length', 'Sun, 25 Oct'],
];

const WEEKDAYS_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const SUBJECT_COLORS: Record<string, string> = {
  Polity: '#1B8AD3',
  Economy: '#E8890C',
  History: '#6C5DD3',
  Geography: '#2F8A4A',
  Environment: '#0E9A8A',
  'Sci & Tech': '#0A97B8',
  IR: '#3B5BCC',
  Ethics: '#C8622B',
};

function fmtDateStr(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  dim: { opacity: 0.3 },
  keyLabel: { marginTop: 28, marginBottom: 8, marginHorizontal: 0 },
  strip: { flexDirection: 'row', gap: 4, marginBottom: 16 },
  day: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  dayT: { ...font('sans', 700), fontSize: 10.5, lineHeight: 15.225, letterSpacing: 0.63, color: C.muted, textAlign: 'center' },
  dayB: { ...font('serif', 700), fontSize: 18, lineHeight: 26.1, letterSpacing: -0.54, color: C.ink, textAlign: 'center' },
  dayTOn: { color: 'rgba(255,255,255,0.75)' },
  dayBOn: { color: '#FFFFFF' },
  dot: { width: 4, height: 4, borderRadius: 2, marginTop: 4 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.rule },
  tm: { width: 52, paddingTop: 3 },
  tmT: { fontSize: 12.5, lineHeight: 18.125, color: C.muted, fontVariant: ['tabular-nums'] },
  bx: { flex: 1, borderLeftWidth: 3, paddingTop: 2, paddingBottom: 2, paddingLeft: 12 },
  b: { ...font('sans', 600), fontSize: 14.5, lineHeight: 21.025 },
  bDn: { textDecorationLine: 'line-through', color: C.muted },
  small: { fontSize: 12.5, lineHeight: 22.475, color: C.muted },
  delBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#FDECEC', alignItems: 'center', justifyContent: 'center' },
  calCard: { borderRadius: 16, borderWidth: 1, borderColor: C.rule, backgroundColor: '#FFFFFF', padding: 12, marginBottom: 16 },
  calTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  calNav: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  calNavBtn: { width: 30, height: 30, borderRadius: 10, borderWidth: 1, borderColor: C.rule2, alignItems: 'center', justifyContent: 'center' },
  calTodayBtn: { height: 30, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: C.rule2, alignItems: 'center', justifyContent: 'center' },
  calTodayT: { ...font('sans', 600), fontSize: 12, lineHeight: 16, color: C.ink },
  calMonthT: { ...font('book', 600), fontSize: 17, lineHeight: 22, color: C.ink },
  wkRow: { flexDirection: 'row', marginBottom: 4 },
  wkT: { flex: 1, textAlign: 'center', ...font('sans', 700), fontSize: 10.5, lineHeight: 15, color: C.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', paddingVertical: 5, alignItems: 'center', borderRadius: 10 },
  cellOn: { backgroundColor: '#EAF4FC' },
  cellNum: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cellNumSel: { borderWidth: 1 },
  cellNumT: { ...font('sans', 600), fontSize: 13, lineHeight: 18, color: C.ink },
  cellNumTOn: { color: '#FFFFFF' },
  dotsRow: { flexDirection: 'row', gap: 2, height: 5, marginTop: 2 },
  cellDot: { width: 4, height: 4, borderRadius: 2 },
  agendaHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  agendaT: { ...font('sans', 700), fontSize: 14, lineHeight: 20, color: C.ink },
  composer: { padding: 14, borderRadius: 16, borderWidth: 1, borderColor: C.rule2, backgroundColor: '#FFFFFF', marginBottom: 14, gap: 10 },
  compHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  compT: { ...font('sans', 700), fontSize: 14, lineHeight: 20, color: C.ink },
  compIn: { height: 42, borderRadius: 10, borderWidth: 1, borderColor: C.rule2, paddingHorizontal: 12, backgroundColor: '#F8FAFC', ...font('sans', 500), fontSize: fontPx(14), color: C.ink },
  compChips: { flexDirection: 'row', gap: 6 },
  emptyBox: { paddingVertical: 20, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: C.rule, backgroundColor: '#FFFFFF', alignItems: 'center', gap: 6 },
  emptyT: { ...font('sans', 600), fontSize: 13.5, lineHeight: 19, color: C.ink },
  emptySub: { fontSize: 12, lineHeight: 17, color: C.muted, textAlign: 'center' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
});

function Slot({
  tm,
  title,
  sub,
  c,
  dn,
  onDelete,
  deleteTestID,
}: {
  tm: React.ReactNode;
  title: string;
  sub: string;
  c: string;
  dn?: boolean;
  onDelete?: () => void;
  deleteTestID?: string;
}): React.JSX.Element {
  return (
    <View style={styles.slot}>
      <View style={styles.tm}>{typeof tm === 'string' ? <Txt style={styles.tmT}>{tm}</Txt> : tm}</View>
      <View style={[styles.bx, { borderLeftColor: c }]}>
        <Txt style={[styles.b, dn ? styles.bDn : null]}>{title}</Txt>
        <Txt style={styles.small}>{sub}</Txt>
      </View>
      {onDelete ? (
        <Pressable style={styles.delBtn} onPress={onDelete} accessibilityLabel="Delete session" testID={deleteTestID}>
          <Icon name="close" size={14} color="#B42318" />
        </Pressable>
      ) : null}
    </View>
  );
}

let onOpenComposerListener: (() => void) | null = null;

function CalendarAction(): React.JSX.Element {
  return (
    <Pressable
      style={pageHeaderActStyle}
      onPress={() => {
        const uid = getCurrentUid();
        if (!isLiveSession() || isDemoHarnessMode() || !uid) {
          act('toast:New study session added');
          return;
        }
        onOpenComposerListener?.();
      }}
      accessibilityRole="button"
      testID="calendar.add">
      <Icon name="plus" />
    </Pressable>
  );
}

function CalendarScreen({ entryKey }: ViewProps): React.JSX.Element {
  const t = useTheme();
  const live = isLiveSession() && !isDemoHarnessMode();
  const folders = useStore(s => s.FOLDERS);
  const page = useStore(s => (s.calPage && s.calPage.key === entryKey ? s.calPage : null));
  const on = page ? page.on : INITIAL_ON;
  const now = new Date();
  const [viewDate, setViewDate] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [selectedDateStr, setSelectedDateStr] = useState(() => fmtDateStr(now.getFullYear(), now.getMonth(), now.getDate()));
  const [liveSessions, setLiveSessions] = useState<StudySessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskTime, setTaskTime] = useState('20:00');
  const [taskSubject, setTaskSubject] = useState('Polity');
  const [savingTask, setSavingTask] = useState(false);

  useEffect(() => {
    onOpenComposerListener = () => setComposerOpen(v => !v);
    const uid = getCurrentUid();
    if (!live || !uid) {
      return () => {
        onOpenComposerListener = null;
      };
    }
    let alive = true;
    setLoadingSessions(true);
    fetchCalendarSessionsFromFirestore(uid)
      .then(items => {
        if (alive) setLiveSessions(items);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingSessions(false);
      });
    return () => {
      alive = false;
      onOpenComposerListener = null;
    };
  }, [live]);

  const viewYear = viewDate.getFullYear();
  const viewMonth = viewDate.getMonth();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDow = new Date(viewYear, viewMonth, 1).getDay();
  const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;
  const monthCells = Array.from({ length: totalCells }, (_, i) => {
    const dayNum = i - firstDow + 1;
    return dayNum > 0 && dayNum <= daysInMonth ? dayNum : null;
  });

  const todayStr = fmtDateStr(now.getFullYear(), now.getMonth(), now.getDate());
  const selectedDayObj = new Date(`${selectedDateStr}T00:00:00`);
  const selectedDowMon0 = (selectedDayObj.getDay() + 6) % 7;

  const selectedSessions = live
    ? liveSessions.filter(cs => (cs.dateStr ? cs.dateStr === selectedDateStr : cs.dayIndex === selectedDowMon0))
    : [];

  const subjectChoices = Array.from(new Set([...Object.keys(SUBJECT_COLORS), ...folders.map(f => f[0]).filter(Boolean)]));

  const handleSaveTask = (): void => {
    const uid = getCurrentUid();
    const cleanTitle = taskTitle.trim();
    if (!cleanTitle) {
      toast('Enter a task title', 'x');
      return;
    }
    if (!uid || savingTask) return;
    setSavingTask(true);
    const newSession: StudySessionItem = {
      id: `sess_${Date.now().toString(36)}`,
      dayIndex: selectedDowMon0,
      dateStr: selectedDateStr,
      time: taskTime.trim() || '20:00',
      title: cleanTitle,
      sub: `${taskSubject} · Study block`,
      color: SUBJECT_COLORS[taskSubject] || '#1B8AD3',
      done: false,
    };
    addCalendarSessionToFirestore(uid, newSession)
      .then(() => {
        setLiveSessions(prev => [newSession, ...prev]);
        setTaskTitle('');
        setComposerOpen(false);
        toast('Study session added & synced', 'check');
      })
      .catch(err => toast(toFriendlyError(err), 'x'))
      .finally(() => setSavingTask(false));
  };

  const handleDeleteSession = (sessionId: string): void => {
    const uid = getCurrentUid();
    if (!uid) return;
    deleteCalendarSessionFromFirestore(uid, sessionId)
      .then(() => {
        setLiveSessions(prev => prev.filter(x => x.id !== sessionId));
        toast('Session removed', 'check');
      })
      .catch(err => toast(toFriendlyError(err), 'x'));
  };

  return (
    <View>
      <View style={pageStyles.hero}>
        <HeroTitle title={live ? `${MONL[viewMonth]} ${viewYear}` : 'October 2026'} />
        <Txt style={pageStyles.p}>
          {live
            ? `${selectedSessions.length} task${selectedSessions.length === 1 ? '' : 's'} · ${selectedDateStr}`
            : 'Week 43 · 4 sessions today · 126 days to Prelims'}
        </Txt>
      </View>
      <View style={pageStyles.sec}>
        {live ? (
          <View style={styles.calCard} testID="calendar.monthGrid">
            <View style={styles.calTop}>
              <Txt style={styles.calMonthT}>{`${MONL[viewMonth]} ${viewYear}`}</Txt>
              <View style={styles.calNav}>
                <Pressable
                  style={styles.calNavBtn}
                  onPress={() => setViewDate(new Date(viewYear, viewMonth - 1, 1))}
                  accessibilityLabel="Previous month"
                  testID="calendar.prevMonth">
                  <Icon name="chevl" size={16} color={C.ink} />
                </Pressable>
                <Pressable
                  style={styles.calTodayBtn}
                  onPress={() => {
                    setViewDate(new Date(now.getFullYear(), now.getMonth(), 1));
                    setSelectedDateStr(todayStr);
                  }}
                  testID="calendar.today">
                  <Txt style={styles.calTodayT}>Today</Txt>
                </Pressable>
                <Pressable
                  style={styles.calNavBtn}
                  onPress={() => setViewDate(new Date(viewYear, viewMonth + 1, 1))}
                  accessibilityLabel="Next month"
                  testID="calendar.nextMonth">
                  <Icon name="chev" size={16} color={C.ink} />
                </Pressable>
              </View>
            </View>
            <View style={styles.wkRow}>
              {WEEKDAYS_SHORT.map((w, idx) => (
                <Txt key={`${w}-${idx}`} style={styles.wkT}>
                  {w}
                </Txt>
              ))}
            </View>
            <View style={styles.grid}>
              {monthCells.map((dayNum, idx) => {
                if (!dayNum) return <View key={`empty-${idx}`} style={styles.cell} />;
                const dStr = fmtDateStr(viewYear, viewMonth, dayNum);
                const isSel = dStr === selectedDateStr;
                const isTd = dStr === todayStr;
                const dayTasks = liveSessions.filter(cs => cs.dateStr === dStr);
                return (
                  <Pressable
                    key={dStr}
                    style={[styles.cell, isSel && styles.cellOn]}
                    onPress={() => setSelectedDateStr(dStr)}
                    testID={`calendar.cell.${dStr}`}>
                    <View style={[styles.cellNum, isTd ? { backgroundColor: t.brand } : isSel ? [styles.cellNumSel, { borderColor: t.brand }] : null]}>
                      <Txt style={[styles.cellNumT, isTd ? styles.cellNumTOn : isSel ? { color: t.brand } : null]}>{String(dayNum)}</Txt>
                    </View>
                    <View style={styles.dotsRow}>
                      {dayTasks.slice(0, 3).map(item => (
                        <View key={item.id} style={[styles.cellDot, { backgroundColor: item.color || t.brand }]} />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <View style={styles.strip}>
            {DAYS.map((d, i) => (
              <Pressable
                key={d[0]}
                style={[styles.day, i === on ? { backgroundColor: t.brand } : null]}
                onPress={() => act('calDay', undefined, { index: i })}
                accessibilityRole="button"
                testID={`calendar.day.${i}`}>
                <Txt style={[styles.dayT, i === on ? styles.dayTOn : null]}>{d[0]}</Txt>
                <Txt style={[styles.dayB, i === on ? styles.dayBOn : null]}>{String(d[1])}</Txt>
                {d[2] ? <View style={[styles.dot, { backgroundColor: t.brand }]} /> : null}
              </Pressable>
            ))}
          </View>
        )}
        {live && composerOpen ? (
          <View style={styles.composer} testID="calendar.composer">
            <View style={styles.compHead}>
              <Txt style={styles.compT}>{`New task · ${selectedDateStr}`}</Txt>
              <Pressable onPress={() => setComposerOpen(false)} accessibilityLabel="Close composer">
                <Icon name="close" size={16} color={C.muted} />
              </Pressable>
            </View>
            <TextInput
              style={styles.compIn}
              value={taskTitle}
              onChangeText={setTaskTitle}
              placeholder="e.g. Revise Fundamental Rights"
              placeholderTextColor="#94A3B8"
              allowFontScaling={false}
              testID="calendar.composer.title"
            />
            <TextInput
              style={styles.compIn}
              value={taskTime}
              onChangeText={setTaskTime}
              placeholder="20:00"
              placeholderTextColor="#94A3B8"
              allowFontScaling={false}
              testID="calendar.composer.time"
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.compChips}>
              {subjectChoices.map(subj => (
                <Chip key={subj} label={subj} on={taskSubject === subj} onPress={() => setTaskSubject(subj)} />
              ))}
            </ScrollView>
            <Btn
              variant="brand"
              small
              icon={savingTask ? undefined : 'check'}
              label={savingTask ? 'Saving…' : 'Save task'}
              disabled={savingTask}
              onPress={handleSaveTask}
              testID="calendar.composer.save">
              {savingTask ? <Spin /> : null}
            </Btn>
          </View>
        ) : null}
        {live ? (
          <View style={styles.agendaHead}>
            <Txt style={styles.agendaT}>{selectedDateStr === todayStr ? 'Today’s schedule' : `Schedule · ${selectedDateStr}`}</Txt>
            <Btn variant="line" small icon="plus" label="Task" onPress={() => setComposerOpen(v => !v)} testID="calendar.addInline" />
          </View>
        ) : null}
        <View style={page?.dim ? styles.dim : null} testID="calendar.slots">
          {live ? (
            loadingSessions ? (
              <View style={styles.loadingRow} testID="calendar.loading">
                <BySpin />
                <Txt style={styles.small}>Syncing study schedule…</Txt>
              </View>
            ) : selectedSessions.length === 0 ? (
              <View style={styles.emptyBox} testID="calendar.empty">
                <Txt style={styles.emptyT}>No tasks scheduled for this day</Txt>
                <Txt style={styles.emptySub}>Tap + above to plan a study block for {selectedDateStr}.</Txt>
              </View>
            ) : (
              selectedSessions.map(cs => (
                <Slot
                  key={cs.id}
                  tm={cs.time}
                  title={cs.title}
                  sub={cs.sub}
                  c={cs.color || cssColor('var(--polity)', t)}
                  dn={!!cs.done}
                  onDelete={() => handleDeleteSession(cs.id)}
                  deleteTestID={`calendar.del.${cs.id}`}
                />
              ))
            )
          ) : (
            INLINE_calSlots_L6663.map(s => (
              <Slot key={s[0]} tm={s[0]} title={s[1]} sub={s[2]} c={cssColor(s[3], t)} dn={!!s[4]} />
            ))
          )}
        </View>
        <SecLabel style={styles.keyLabel}>UPSC CSE 2027 · Key dates</SecLabel>
        {KEY_DATES.map(k => (
          <Slot key={k[0]} tm={<Icon name="calendar" color={C.muted} />} title={k[0]} sub={k[1]} c={cssColor('var(--polity)', t)} />
        ))}
      </View>
    </View>
  );
}

const view: ViewDef = {
  useTitle: () => 'Study Calendar',
  Action: CalendarAction,
  Screen: CalendarScreen,
};

export default view;
