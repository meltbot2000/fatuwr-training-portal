/**
 * Dashboard numbers. Derived at read time from training_records + workouts; nothing
 * here is stored (portal CLAUDE.md: counts are derived, not stored).
 */
import { addDays } from "./config";

export const WORKOUT_TYPES = [
  "Run",
  "Swim",
  "Gym/Strength",
  "HIIT",
  "Mobility",
  "Others",
] as const;

/**
 * Dashboard periods (the chips):
 *   "prep"     since the competition's prep start, to today   ("Prep", the default)
 *   "year"     calendar year of the prep start, 1 Jan–31 Dec  ("2026"; capped at today)
 *   "YYYY-MM"  one calendar month, for every month from the prep-start month up to the
 *              month BEFORE the competition (Amager Cup: Nov, Dec, Jan, Feb, Mar).
 *              Every month is selectable; one that hasn't started yet simply has no
 *              data yet ("upcoming": the UI says when it starts).
 */
export type Period = string;
export const DEFAULT_PERIOD = "prep";

export interface Range { from: string | null; to: string }
export interface PeriodOption { key: string; label: string; upcoming: boolean }

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_KEY = /^(\d{4})-(\d{2})$/;

function monthKeys(prepStart: string, competitionDate: string): string[] {
  const keys: string[] = [];
  let [y, m] = prepStart.slice(0, 7).split("-").map(Number);
  const end = competitionDate.slice(0, 7);
  for (let i = 0; i < 24; i++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (key >= end) break;
    keys.push(key);
    m === 12 ? (y++, m = 1) : m++;
  }
  return keys;
}

export function periodOptions(prepStart: string, competitionDate: string, today: string): PeriodOption[] {
  return [
    { key: "prep", label: "Prep", upcoming: prepStart > today },
    { key: "year", label: prepStart.slice(0, 4), upcoming: false },
    ...monthKeys(prepStart, competitionDate).map(k => ({
      key: k,
      label: MONTHS[Number(k.slice(5)) - 1],
      upcoming: `${k}-01` > today,
    })),
  ];
}

/** A requested period if it is one of the options, else the default. */
export function parsePeriod(v: unknown, options: PeriodOption[]): Period {
  const hit = options.find(o => o.key === String(v ?? ""));
  return hit ? hit.key : DEFAULT_PERIOD;
}

export function periodRange(period: Period, today: string, prepStart: string): Range {
  if (period === "year") {
    const y = prepStart.slice(0, 4), end = `${y}-12-31`;
    return { from: `${y}-01-01`, to: end < today ? end : today };   // calendar year only
  }
  const m = MONTH_KEY.exec(period);
  if (m) {
    const [y, mo] = [Number(m[1]), Number(m[2])];
    const next = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`;
    const last = addDays(next, -1);
    // A month still in progress ends today; one that hasn't started keeps its whole span
    // (it just has no data yet).
    const from = `${period}-01`;
    return { from, to: from > today ? last : last < today ? last : today };
  }
  return { from: prepStart, to: today }; // "prep"
}

/**
 * Weekly targets per person: at least N trainings (incl. trainer sessions) and M other workouts. Set per
 * competition in Admin (competitions.target_trainings / target_workouts); these are the
 * defaults. ONE source for both screens: the Dashboard colours averages green when they
 * meet them, and Puff's team goal / glowing fish use the same numbers.
 */
export interface Targets { trainingsPerWeekMin: number; workoutsPerWeekMin: number }
export const DEFAULT_TARGETS: Targets = { trainingsPerWeekMin: 2, workoutsPerWeekMin: 1 };

/** A change of targets part-way through prep: applies from `from` (inclusive) onwards. */
export interface TargetChange { from: string; trainings: number; workouts: number }

/** The targets in force on one day: the latest change on or before it, else the base. */
export function targetsOn(base: Targets, changes: TargetChange[], date: string): Targets {
  let t = base;
  for (const c of [...changes].sort((a, b) => (a.from < b.from ? -1 : 1))) {
    if (c.from <= date) t = { trainingsPerWeekMin: c.trainings, workoutsPerWeekMin: c.workouts };
  }
  return t;
}

/**
 * Weekly targets for a period when they change part-way: the average of each elapsed day's
 * targets (e.g. 30 days at 1/week then 14 days at 2/week = 1.3/week), to one decimal so it
 * matches the averages shown. A period that hasn't started uses its first day's targets.
 */
export function targetsOver(base: Targets, changes: TargetChange[], range: Range, today: string): Targets {
  if (!changes.length) return base;
  const from = range.from ?? today;
  const end = range.to < today ? range.to : today;
  if (end < from) return targetsOn(base, changes, from);
  let t = 0, w = 0, n = 0;
  for (let d = dayNum(from); d <= dayNum(end); d++) {
    const iso = new Date(d * 86_400_000).toISOString().slice(0, 10);
    const x = targetsOn(base, changes, iso);
    t += x.trainingsPerWeekMin; w += x.workoutsPerWeekMin; n++;
  }
  return { trainingsPerWeekMin: Math.round((t / n) * 10) / 10, workoutsPerWeekMin: Math.round((w / n) * 10) / 10 };
}

const dayNum = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };

/**
 * Weeks to average over: the part of the range up to today, never less than one week
 * (otherwise one training in the first two days of prep reads as 3.5/week).
 * null when the range hasn't started — no averages for a future month.
 */
export function weeksElapsed(range: Range, today: string): number | null {
  if (!range.from) return null;
  const end = range.to < today ? range.to : today;
  const days = dayNum(end) - dayNum(range.from) + 1;
  return days <= 0 ? null : Math.max(1, days / 7);
}

/** Monday (YYYY-MM-DD) of the Mon–Sun week a date falls in. */
export function mondayOf(iso: string): string {
  const dow = new Date(dayNum(iso) * 86_400_000).getUTCDay();   // 0 = Sun
  return addDays(iso, -((dow + 6) % 7));
}

/**
 * No double counting: in each Mon–Sun week, a person's trainings FIRST fill the training
 * target (`minPerWeek`); only trainings beyond it count as OTHER WORKOUTS (the club's
 * rule: extra UWR sessions are extra work).
 *
 * Callers pass only the trainings INSIDE what's being shown (the chip's period, Puff's
 * 7 days). Splitting whole calendar weeks that stick out of the period was a bug: Mon/Tue
 * trainings before a Wednesday prep start "used up" the target, so the first training
 * inside the period showed as an other workout and trainings read 0.
 * `weekKey` lets Puff treat its rolling 7 days as one week.
 */
export function splitTrainings<T extends { date: string }>(
  rows: T[], minPerWeek: number, weekKey: (date: string) => string = mondayOf,
): { counted: T[]; overflow: T[] } {
  const byWeek = new Map<string, T[]>();
  for (const r of rows) {
    const k = weekKey(r.date);
    (byWeek.get(k) ?? byWeek.set(k, []).get(k)!).push(r);
  }
  const counted: T[] = [], overflow: T[] = [];
  for (const week of byWeek.values()) {
    week.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    week.forEach((r, i) => (i < minPerWeek ? counted : overflow).push(r));
  }
  return { counted, overflow };
}

/** splitTrainings for many people at once (rows carry member_id). */
export function splitByMember<T extends { member_id: number; date: string }>(
  rows: T[], minPerWeek: number, weekKey: (date: string) => string = mondayOf,
) {
  const byMember = new Map<number, T[]>();
  for (const r of rows) (byMember.get(r.member_id) ?? byMember.set(r.member_id, []).get(r.member_id)!).push(r);
  const counted: T[] = [], overflow: T[] = [];
  for (const list of byMember.values()) {
    const s = splitTrainings(list, minPerWeek, weekKey);
    counted.push(...s.counted); overflow.push(...s.overflow);
  }
  return { counted, overflow };
}

/**
 * Has someone met their targets over a period? Judged on the period's true weekly
 * averages, never week by week: trainings must reach the training target, and other
 * workouts the other-workout target, where any trainings ABOVE the training target can
 * make up a shortfall in other workouts. The numbers shown are never changed by this.
 */
export function meetsTargets(avgTrainings: number | null, avgWorkouts: number | null, t: Targets): boolean {
  if (avgTrainings === null || avgWorkouts === null) return false;
  const spare = Math.max(0, avgTrainings - t.trainingsPerWeekMin);
  return avgTrainings >= t.trainingsPerWeekMin && avgWorkouts + spare >= t.workoutsPerWeekMin;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
export const perWeek = (total: number, weeks: number | null) => (weeks ? round1(total / weeks) : null);

export interface Summary {
  weeks: number | null;
  team: { avgTrainingsPerWeek: number | null; avgWorkoutsPerWeek: number | null };
}

/** Team = true per person per week, averaged over the whole squad. */
export function summarise(rows: { trainings: number; workouts: number }[], weeks: number | null): Summary {
  const n = rows.length;
  const t = rows.reduce((a, r) => a + r.trainings, 0);
  const w = rows.reduce((a, r) => a + r.workouts, 0);
  return {
    weeks: weeks === null ? null : round1(weeks),
    team: {
      avgTrainingsPerWeek: n ? perWeek(t / n, weeks) : null,
      avgWorkoutsPerWeek: n ? perWeek(w / n, weeks) : null,
    },
  };
}

export const inRange = (date: string, r: Range) => (!r.from || date >= r.from) && date <= r.to;

export interface MemberLite { id: number; name: string; image: string | null; syncedAt: string | null; syncError: string | null }
export interface TrainingLite { member_id: number; date: string }
export interface WorkoutLite { member_id: number; date: string; type: string; duration_min: number; intensity: number | null }

export interface DashboardRow {
  member: { id: number; name: string; image: string | null };
  /** every training attended in the period (raw, what people see) */
  trainings: number;
  /** other workouts actually logged (raw) */
  workouts: number;
  workoutMinutes: number;
  avgIntensity: number | null;
  topTypes: { type: string; count: number }[];
  lastActive: string | null;
  syncedAt: string | null;
  syncError: string | null;
}

export function buildDashboard(
  members: MemberLite[],
  trainings: TrainingLite[],
  workouts: WorkoutLite[],
  range: Range,
  targets: Targets = DEFAULT_TARGETS,
): DashboardRow[] {
  const rows = new Map<number, DashboardRow & { _rpe: number[]; _types: Map<string, number> }>();
  for (const m of members) {
    rows.set(m.id, {
      member: { id: m.id, name: m.name, image: m.image },
      trainings: 0, workouts: 0, workoutMinutes: 0, avgIntensity: null, topTypes: [], lastActive: null,
      syncedAt: m.syncedAt, syncError: m.syncError, _rpe: [], _types: new Map(),
    });
  }
  const touch = (r: DashboardRow, date: string) => { if (!r.lastActive || date > r.lastActive) r.lastActive = date; };

  // Only trainings inside the period take part (see splitTrainings for why).
  const inPeriod = trainings.filter(t => inRange(t.date, range));
  for (const t of inPeriod) {
    const r = rows.get(t.member_id);
    if (!r) continue;
    r.trainings++;
    touch(r, t.date);
  }
  for (const w of workouts) {
    const r = rows.get(w.member_id);
    if (!r || !inRange(w.date, range)) continue;
    r.workouts++;
    r.workoutMinutes += w.duration_min;
    if (w.intensity != null) r._rpe.push(w.intensity);
    r._types.set(w.type, (r._types.get(w.type) || 0) + 1);
    touch(r, w.date);
  }

  return [...rows.values()]
    .map(({ _rpe, _types, ...r }) => ({
      ...r,
      avgIntensity: _rpe.length ? Math.round((_rpe.reduce((a, b) => a + b, 0) / _rpe.length) * 10) / 10 : null,
      topTypes: [..._types.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([type, count]) => ({ type, count })),
    }))
    // Best to worst for the selected period: most sessions overall, then more regular
    // trainings (the main target), then name so ties stay in a stable order.
    .sort((a, b) =>
      (b.trainings + b.workouts) - (a.trainings + a.workouts) ||
      b.trainings - a.trainings ||
      a.member.name.localeCompare(b.member.name));
}

// ── Puff ─────────────────────────────────────────────────────────────────────────
/**
 * Puff's mood = how the whole squad did over the LAST 7 DAYS (rolling, so Puff doesn't
 * fall asleep every Monday): sessions logged ÷ team goal, where the goal per person is
 * the competition's weekly targets (default 2 trainings + 1 other workout).
 */
export const PUFF = {
  windowDays: 7,
  // mood thresholds on sessions ÷ goal
  moods: [
    { key: "snoozing", label: "Snoozing", from: 0 },
    { key: "cruising", label: "Cruising", from: 0.4 },
    { key: "puffed", label: "Puffed up!", from: 0.8 },
    { key: "sparkly", label: "Sparkly!", from: 1 },
  ],
} as const;

export interface PuffFish {
  id: number; name: string; image: string | null;
  trainings: number; workouts: number; sessions: number;
  /** 0 nothing yet · 1 some sessions · 2 met both weekly targets */
  status: 0 | 1 | 2;
  /** 0 = least active … n-1 = most active; the tank places fish left → right by this */
  rank: number;
  /** other workouts since prep started: the tank's last tie-break */
  workoutsSincePrep: number;
  /** trainings + other workouts since prep started: the tank's left → right */
  sessionsSincePrep: number;
}

export function puffSummary(
  members: { id: number; name: string; image: string | null }[],
  trainings: TrainingLite[],
  workouts: { member_id: number; date: string }[],
  today: string,
  targets: Targets = DEFAULT_TARGETS,
  prepStart?: string,
) {
  // Last 7 days, but never before prep started: sessions from before the competition's
  // prep don't count (the tank used to glow for October training when prep began 1 Nov).
  const last7 = addDays(today, -(PUFF.windowDays - 1));
  const from = prepStart && prepStart > last7 ? prepStart : last7;
  const win = { from, to: today };
  const days = Math.max(1, dayNum(today) - dayNum(from) + 1);   // 1–7
  const prep = { from: prepStart ?? "", to: today };
  // Captions show the real counts. For "met both targets" (the glow), trainings beyond the
  // training target stand in for other workouts, as on the Dashboard's target boxes; the
  // rolling 7 days count as one week.
  const T = targets.trainingsPerWeekMin;
  const fish = members.map(m => {
    const t = trainings.filter(x => x.member_id === m.id && inRange(x.date, win)).length;
    const w = workouts.filter(x => x.member_id === m.id && inRange(x.date, win)).length;
    const extra = Math.max(0, t - T);
    const met = t >= T && w + extra >= targets.workoutsPerWeekMin;
    return { id: m.id, name: m.name, image: m.image, trainings: t, workouts: w, sessions: t + w,
             status: (met ? 2 : t + w > 0 ? 1 : 0) as 0 | 1 | 2, rank: 0,
             // Last tie-break: other workouts logged since prep started (callers pass rows
             // back to prep start).
             _prep: workouts.filter(x => x.member_id === m.id && inRange(x.date, prep)).length,
             _prepAll: trainings.filter(x => x.member_id === m.id && inRange(x.date, prep)).length };
  });
  // Least → most: status first (glowing fish end up furthest right), then sessions in the
  // 7 days, then trainings in the 7 days (trainings win ties), then other workouts since
  // prep start; name only for a full tie.
  [...fish]
    .sort((a, b) => a.status - b.status || a.sessions - b.sessions || a.trainings - b.trainings
      || a._prep - b._prep || b.name.localeCompare(a.name))
    .forEach((f, i) => { f.rank = i; });

  // A full week's goal, scaled down while prep is less than a week old (2 days in = 2/7).
  const goal = members.length * (targets.trainingsPerWeekMin + targets.workoutsPerWeekMin) * (days / PUFF.windowDays);
  const sessions = fish.reduce((a, f) => a + f.sessions, 0);
  const pct = goal ? sessions / goal : 0;
  const mood = [...PUFF.moods].reverse().find(m => pct >= m.from)!;
  return {
    window: win, days, sincePrepStart: from !== last7, goal: Math.round(goal * 10) / 10, sessions, pct: Math.round(pct * 100) / 100,
    perPerson: { trainings: targets.trainingsPerWeekMin, workouts: targets.workoutsPerWeekMin },
    mood: mood.key, moodLabel: mood.label,
    metCount: fish.filter(f => f.status === 2).length,
    thresholds: PUFF.moods.map(m => ({ key: m.key, label: m.label, from: m.from })),
    fish: fish.map(({ _prep, _prepAll, ...f }) => ({ ...f, workoutsSincePrep: _prep, sessionsSincePrep: _prepAll + _prep })),
  };
}
