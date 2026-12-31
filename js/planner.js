/* The week's own calendar: where the standing goals go, hour by hour.
   The goals are the owner's (strength workouts, runs and hours of work in a week). This file
   lays what is still owed this week around what already stands on each day, and proposes it;
   nothing is written anywhere, and the proposal is worked out again each time it is shown.

   The rules, in the order they bind:
   1. Nothing before the waking hour or after the day's end; no workout on a day the owner keeps
      free of workouts, and no work on a day kept free of work.
   2. Nothing on top of a meeting or a mission that has an hour.
   3. One workout a day, and never strength on two days in a row.
   4. A workout starts a quarter of an hour after a meeting at the earliest and ends half an hour
      before the next one, and goes to the first dry stretch of the day (both workouts are
      outdoors). A day with no dry stretch is the last choice.
      The way to a workout and back (the owner's `travel`, in minutes each way) is kept free on top
      of that, at both ends, and inside the day: with a quarter of an hour's way a workout starts
      half an hour after a meeting and a quarter of an hour after the waking hour at the earliest.
   5. Work goes to hours of rain first; the rest is spread evenly, in stretches of two hours,
      and no day gets more than twice an even day's share (four hours at the least).
   A meeting or mission titled "אימון…", "ריצה" or "עבודה" counts toward its goal and holds its
   own hour, so the owner can fix any block by putting it in the calendar. */
(function (DL) {
  'use strict';

  const { dates, store } = DL;

  const SLOT = 15;
  const SLOTS = (24 * 60) / SLOT;
  const SIZES = { strength: 60, run: 45 };
  const GAP = 30;
  /* A workout starts a quarter of an hour after a meeting ends, at the earliest. */
  const LEAD = 15;
  const BLOCK = 120;
  const BLOCK_MIN = 60;
  const STEP = 30;
  /* The most work one day is given: twice an even day's share of the weekly goal, within these two. */
  const DAY_CAP = 240;
  const DAY_MAX = 600;
  /* How long something with a start and no end is taken to last. */
  const EVENT_MIN = 60;
  const MISSION_MIN = 30;
  const AHEAD = 7;
  const NAMES = { strength: 'אימון כוח', run: 'ריצה', work: 'עבודה' };

  const pad = (n) => String(n).padStart(2, '0');
  const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const toClock = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  const up = (min, step) => Math.ceil(min / step) * step;

  /* What a title stands for: 'strength' | 'run' | 'work' | ''. */
  function kindOf(title) {
    const t = String(title || '').trim();
    if (/ריצה/.test(t)) return 'run';
    if (/אימון/.test(t)) return 'strength';
    if (/^עבודה/.test(t)) return 'work';
    return '';
  }

  /* ---------- Laying out one week ---------- */

  /* days: consecutive days, each { open: { from, to }, noTrain, noWork, taken, strength, busy: [{ from, to }], wet(hour) }.
       noTrain / noWork: no workout / no work is placed on the day (`rest` stands for both).
       taken: a workout already stands on the day. strength: that workout is a strength one.
     need: { strength, run, work } still owed (work in minutes).
     before / after: a strength workout stands on the day before the first / after the last.
     cap: the most minutes of work one day is given.
     travel: minutes to get to a workout, and the same to get back (kept in quarters of an hour).
     Returns { blocks: [{ day, kind, from, to, wet }], left: { strength, run, work } }. */
  function build({ days, need, before, after, cap, travel }) {
    const way = Math.ceil(Math.max(0, travel || 0) / SLOT);
    const grid = days.map((d) => {
      const busy = new Array(SLOTS).fill(false);
      d.busy.forEach((b) => {
        for (let s = Math.max(0, Math.floor(b.from / SLOT)); s < Math.ceil(b.to / SLOT) && s < SLOTS; s++) busy[s] = true;
      });
      /* held: busy, plus what this plan has put down itself. */
      return { busy, held: busy.slice() };
    });
    const rainy = (d, slot) => d.wet(Math.floor((slot * SLOT) / 60)) === true;
    const blocks = [];

    /* The first stretch of a day a workout fits in: dry if there is one, else the least rainy. */
    function spot(i, kind) {
      const d = days[i];
      if (d.rest || d.noTrain || d.taken) return null;
      const n = SIZES[kind] / SLOT;
      let best = null;
      /* Leaving for it and coming back from it both fall inside the day. */
      for (let s = Math.ceil(d.open.from / SLOT) + way; (s + n + way) * SLOT <= d.open.to; s++) {
        let ok = true;
        let drops = 0;
        for (let k = Math.max(0, s - way - LEAD / SLOT); k < s + n + way + GAP / SLOT && k < SLOTS; k++) {
          if (grid[i].busy[k]) { ok = false; break; }
          if (k < s + n && rainy(d, k)) drops += 1;
        }
        if (!ok) continue;
        if (!best || drops < best.drops) best = { from: s * SLOT, to: (s + n) * SLOT, drops };
        if (!best.drops) break;
      }
      return best;
    }

    const spots = days.map((_, i) => ({ strength: spot(i, 'strength'), run: spot(i, 'run') }));
    const stands = (i) => (i < 0 ? Boolean(before) : i >= days.length ? Boolean(after) : days[i].strength);

    /* Every way to hand out the workouts is tried (a week is small). The best one places the most
       workouts, then has the fewest in the rain, then falls on the earliest days. */
    let chosen = { score: [0, 0, 0], pick: days.map(() => '') };
    const pick = days.map(() => '');
    const beats = (a, b) => {
      for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] > b[k];
      return false;
    };
    (function walk(i, strength, run, drops, sum) {
      if (i === days.length) {
        const score = [strength + run, -drops, -sum];
        if (beats(score, chosen.score)) chosen = { score, pick: pick.slice() };
        return;
      }
      const at = spots[i];
      const rested = !stands(i - 1) && !stands(i + 1) && pick[i - 1] !== 'strength';
      if (at.strength && strength < need.strength && rested) {
        pick[i] = 'strength';
        walk(i + 1, strength + 1, run, drops + (at.strength.drops ? 1 : 0), sum + i);
      }
      if (at.run && run < need.run) {
        pick[i] = 'run';
        walk(i + 1, strength, run + 1, drops + (at.run.drops ? 1 : 0), sum + i);
      }
      pick[i] = '';
      walk(i + 1, strength, run, drops, sum);
    })(0, 0, 0, 0, 0);

    const left = { strength: need.strength, run: need.run, work: 0 };
    chosen.pick.forEach((kind, i) => {
      if (!kind) return;
      const at = spots[i][kind];
      left[kind] -= 1;
      blocks.push({ day: i, kind, from: at.from, to: at.to, wet: at.drops > 0 });
      for (let s = Math.max(0, at.from / SLOT - way); s < (at.to + GAP) / SLOT + way && s < SLOTS; s++) grid[i].held[s] = true;
    });

    /* Work: the stretch with the most rain in it goes first; without rain, the day that has the
       least work so far, the earliest day, the earliest hour. */
    let owed = up(Math.max(0, need.work), SLOT);
    const open = days.map((d, i) => i).filter((i) => !days[i].rest && !days[i].noWork && days[i].open.to - days[i].open.from >= BLOCK_MIN);
    const worked = days.map(() => 0);
    while (owed > 0) {
      const least = Math.min(BLOCK_MIN, owed);
      /* The week's last stretch may run half an hour longer, and no stretch leaves less than an
         hour for the one after it: half an hour of work on its own is not worth sitting down for. */
      const longest = owed <= BLOCK + STEP ? owed : BLOCK;
      let best = null;
      open.forEach((i) => {
        const d = days[i];
        const most = Math.min(longest, cap - worked[i]);
        for (let len = most; len >= least; len -= STEP) {
          if (owed - len > 0 && owed - len < BLOCK_MIN) continue;
          const n = len / SLOT;
          for (let s = up(d.open.from, STEP) / SLOT; (s + n) * SLOT <= d.open.to; s += STEP / SLOT) {
            let ok = true;
            let drops = 0;
            for (let k = s; k < s + n; k++) {
              if (grid[i].held[k]) { ok = false; break; }
              if (rainy(d, k)) drops += 1;
            }
            if (!ok) continue;
            const score = drops * SLOT * 10 + (len / STEP) * 10 - (worked[i] / STEP) * 20 - i * 3 - (s * SLOT - d.open.from) / 60;
            if (!best || score > best.score) best = { i, from: s * SLOT, to: (s + n) * SLOT, score, drops };
          }
        }
      });
      if (!best) break;
      const len = best.to - best.from;
      blocks.push({ day: best.i, kind: 'work', from: best.from, to: best.to, wet: best.drops * SLOT * 2 >= len });
      /* The next stretch of work on that day keeps half an hour away from this one. */
      for (let s = Math.max(0, (best.from - GAP) / SLOT); s < (best.to + GAP) / SLOT && s < SLOTS; s++) grid[best.i].held[s] = true;
      worked[best.i] += len;
      owed -= len;
    }
    left.work = Math.max(0, owed);
    return { blocks, left };
  }

  /* ---------- What the owner's data says ---------- */

  function settings() {
    const p = store.get().plan;
    return { wake: p.wake, end: p.end, noTrain: p.noTrain.slice(), noWork: p.noWork.slice(), travel: p.travel, from: toMin(p.wake), to: toMin(p.end) };
  }

  /* Everything that already stands on a day: calendar events, and missions that have an hour. */
  function standing(iso) {
    const out = [];
    if (DL.calendar) {
      DL.calendar.on(iso).forEach((e) => {
        if (e.allDay) {
          out.push({ source: 'calendar', id: e.id, title: e.title, allDay: true, from: -1, to: -1 });
          return;
        }
        const from = toMin(e.time);
        out.push({ source: 'calendar', id: e.id, title: e.title, from, to: e.until ? toMin(e.until) : Math.min(1440, from + EVENT_MIN), ends: Boolean(e.until) });
      });
    }
    DL.missions.on(iso).filter((m) => m.time).forEach((m) => {
      const from = toMin(m.time);
      out.push({
        source: 'mission', id: m.id, title: m.title, done: Boolean(m.done),
        /* The app added it to Google Calendar, and it still stands there at this hour. */
        inCalendar: Boolean(DL.calendar && DL.calendar.holds(m)),
        from, to: m.until ? toMin(m.until) : Math.min(1440, from + MISSION_MIN), ends: Boolean(m.until),
      });
    });
    return out;
  }

  /* One Sunday-to-Saturday week, from `first` (today, or the week's Sunday) to its Saturday.
     `before`: a strength workout stands on the day before `first`. */
  function week(first, before) {
    const s = store.get();
    const cfg = settings();
    const today = dates.today();
    const todayIso = dates.iso(today);
    const now = dates.now();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const start = dates.startOfWeek(first);
    const from = dates.iso(start);
    const to = dates.iso(dates.addDays(start, 6));
    const sessions = s.workouts.sessions.filter((x) => x.date >= from && x.date <= to);
    const done = {
      strength: sessions.filter((x) => x.kind === 'strength').length,
      run: sessions.filter((x) => x.kind === 'run').length,
      work: DL.time.minutes('work', from, to),
    };
    const goals = { strength: s.workouts.goals.strength, run: s.workouts.goals.run, work: s.time.goals.workWeek };
    const need = {
      strength: Math.max(0, goals.strength - done.strength),
      run: Math.max(0, goals.run - done.run),
      work: Math.max(0, goals.work - done.work),
    };
    /* What was owed before anything standing in the calendar was counted. */
    const owed = { ...need };

    const days = [];
    for (let day = first; dates.iso(day) <= to; day = dates.addDays(day, 1)) {
      const iso = dates.iso(day);
      const isToday = iso === todayIso;
      const items = standing(iso);
      let taken = sessions.some((x) => x.date === iso);
      let strength = sessions.some((x) => x.date === iso && x.kind === 'strength');
      const busy = [];
      items.forEach((item) => {
        if (item.allDay || item.done) return;
        const kind = kindOf(item.title);
        /* A workout that stands in the calendar keeps its way there and back clear of work too. */
        const way = kind === 'strength' || kind === 'run' ? cfg.travel : 0;
        busy.push({ from: Math.max(0, item.from - way), to: Math.min(1440, item.to + way) });
        /* Something whose hour has passed is not counted: if it was done, it was recorded. */
        if (!kind || (isToday && item.to <= nowMin)) return;
        item.kind = kind;
        if (kind === 'work') {
          need.work = Math.max(0, need.work - (item.to - item.from));
          return;
        }
        if (!taken) need[kind] = Math.max(0, need[kind] - 1);
        taken = true;
        if (kind === 'strength') strength = true;
      });
      days.push({
        iso, date: day, isToday, items, busy, taken, strength,
        noTrain: cfg.noTrain.includes(day.getDay()),
        noWork: cfg.noWork.includes(day.getDay()),
        /* Nothing at all is placed on it. */
        rest: cfg.noTrain.includes(day.getDay()) && cfg.noWork.includes(day.getDay()),
        open: { from: isToday ? Math.max(cfg.from, up(nowMin, SLOT)) : cfg.from, to: cfg.to },
        wet: (hour) => (DL.weather ? DL.weather.wet(iso, hour) : null),
      });
    }

    const after = standing(dates.iso(dates.addDays(start, 7))).some((item) => !item.allDay && !item.done && kindOf(item.title) === 'strength');
    /* A week that is nearly over does not get all its hours pushed into its last day. */
    const cap = Math.min(DAY_MAX, Math.max(DAY_CAP, up((2 * goals.work) / Math.max(1, 7 - cfg.noWork.length), STEP)));
    const built = build({ days, need, before, after, cap, travel: cfg.travel });
    built.blocks.forEach((b) => { days[b.day].items.push({ source: 'plan', kind: b.kind, title: NAMES[b.kind], from: b.from, to: b.to, ends: true, wet: b.wet }); });
    days.forEach((d) => {
      d.items.sort((a, b) => a.from - b.from || a.to - b.to);
      d.rain = DL.weather ? DL.weather.rain(d.iso, Math.floor(cfg.from / 60), Math.ceil(cfg.to / 60)) : null;
      /* A strength workout on the day, of any origin: the next week must not start with one right after it. */
      d.hasStrength = d.strength || d.items.some((item) => item.source === 'plan' && item.kind === 'strength');
    });
    return { from, to, days, goals, done, owed, need, left: built.left };
  }

  /* The seven days from today. The first week's numbers are the ones the page reports;
     days that fall in the next week are laid out from that week's full goals. */
  function view() {
    const today = dates.today();
    const yesterday = dates.iso(dates.addDays(today, -1));
    const ranYesterday = store.get().workouts.sessions.some((x) => x.date === yesterday && x.kind === 'strength');
    const first = week(today, ranYesterday);
    let days = first.days;
    /* Work of the next week that sits past the days shown. With rain late in a week its hours gather
       there, and the days in view show workouts only: the page says so instead of leaving a riddle. */
    let later = null;
    if (days.length < AHEAD) {
      const last = days[days.length - 1];
      const next = week(dates.addDays(last.date, 1), Boolean(last.hasStrength));
      const shown = AHEAD - days.length;
      const work = (list) => list.reduce((sum, d) => sum + d.items
        .filter((item) => item.source === 'plan' && item.kind === 'work')
        .reduce((minutes, item) => minutes + (item.to - item.from), 0), 0);
      const beyond = next.days.slice(shown);
      later = {
        shown: work(next.days.slice(0, shown)),
        work: work(beyond),
        wet: beyond.some((d) => d.items.some((item) => item.source === 'plan' && item.kind === 'work' && item.wet)),
      };
      days = days.concat(next.days).slice(0, AHEAD);
    }
    return { days, week: first, later, settings: settings() };
  }

  function set(values) {
    store.change((s) => { Object.assign(s.plan, values); });
  }

  DL.planner = { NAMES, SIZES, kindOf, toMin, toClock, build, settings, view, set };
})(window.DL = window.DL || {});
