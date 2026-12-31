/* App data, kept in this browser (localStorage). Everything here is the owner's own: there is
   no sample data. This file is served to anyone who has the app's address, so it holds no
   fact about the owner: a new start has empty lists, no smoke-free date and no body numbers.
   Those are typed into the pages and live only in the browser they were typed in. */
(function (DL) {
  'use strict';

  const KEY = 'daily-life:v3';
  /* Earlier versions started from sample data. Their saves are read once, then removed. */
  const OLD_KEYS = ['daily-life:v2', 'daily-life:v1'];
  const { dates } = DL;
  const listeners = new Set();
  let uid = 0;
  const id = (prefix) => `${prefix}-${Date.now().toString(36)}-${(uid++).toString(36)}`;

  const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const str = (v) => typeof v === 'string';
  const num = (v) => Number.isFinite(v);
  const all = (list, ok) => Array.isArray(list) && list.every(ok);

  /* Category names to start from. The amounts are the owner's to set. */
  const CATEGORIES = [
    { id: 'subscriptions', name: 'מנויים', cap: 0, fixed: true },
    { id: 'loans', name: 'הלוואות', cap: 0, fixed: true },
    { id: 'groceries', name: 'מצרכים', cap: 0 },
    { id: 'eating-out', name: 'אוכל בחוץ', cap: 0 },
    { id: 'car', name: 'רכב ודלק', cap: 0 },
    { id: 'health', name: 'בריאות', cap: 0 },
    { id: 'other', name: 'אחר', cap: 0 },
  ];
  /* The list an earlier version started from. A copy that still holds it exactly, with no budget and
     no amounts set, was never arranged by its owner and moves to the list above; any other keeps its own. */
  const FIRST_CATEGORIES = [
    ['rent', 'שכר דירה'], ['bills', 'חשבונות'], ['groceries', 'מצרכים'], ['eating-out', 'אוכל בחוץ'],
    ['transport', 'תחבורה'], ['health', 'בריאות'], ['other', 'אחר'],
  ];
  const MOVED = { transport: 'car' };

  function fresh() {
    return {
      finance: {
        budget: 0,
        categories: CATEGORIES.map((c) => ({ ...c })),
        /* A regular payment: { id, name, amount, day, card }. `day` is the day of the month, or 0 when it has
           no fixed day; `card` marks one that is charged to a credit card and not straight to the account. */
        bills: [],
        goal: null,
        transactions: [],
        /* The bank account as the owner typed it; nothing here comes from a bank. `balance` is null until it
           is entered (below zero is an overdraft) and `at` is the day it was typed. `expected` is money that
           should still come in or go out: { id, name, amount, kind: 'in' | 'out', date: '' | 'YYYY-MM-DD', maybe }. */
        account: { balance: null, at: '', expected: [] },
      },
      /* quitAt is '' until the owner sets it; the page asks for it. The three numbers are placeholders to start the form from. */
      smoke: { quitAt: '', perDay: 20, packPrice: 40, packSize: 20, assumed: true },
      missions: [],
      /* Episodes heard to the end, newest first. */
      podcast: { done: [] },
      /* All null until the owner fills them in. `basis` picks the resting-energy formula: 'm' | 'f'. */
      body: { heightCm: null, targetKg: null, age: null, basis: null, weights: [] },
      workouts: {
        goals: { strength: 3, run: 1 },
        /* Per exercise family: the level reached, "right" answers in a row, and times trained.
           A gradual plan for the levels, while there is one, sits beside these as `ramp` (see complete() below). */
        levels: {}, steady: {}, turns: {},
        /* The workout in progress: { kind, date, items: [{ family, level, ex, effort }] } */
        active: null,
        sessions: [],
      },
      food: { entries: [] },
      /* Steps per day: { 'YYYY-MM-DD': 8200 } */
      steps: {},
      /* Minutes: 10 hours of work a week, 2 hours a day for oneself. */
      time: { goals: { workWeek: 600, meDay: 120 }, entries: [] },
      /* The week's own calendar: nothing is placed before `wake` or after `end`. No workout is placed on a
         day listed in `noTrain`, and no work on a day listed in `noWork` (0 is Sunday). `travel`: how many
         minutes it takes to get to a workout, and the same to get back. `place` is the town the rain
         forecast is read for: { name, region, lat, lon }, or null until the owner names one. */
      plan: { wake: '08:00', end: '20:00', noTrain: [6], noWork: [6], travel: 0, place: null },
      /* How many times the day's menu was swapped for another: { 'YYYY-MM-DD': 2 } */
      menu: { shift: {} },
    };
  }

  /* ---------- Checking a save or a backup file ---------- */

  const kinds = ['strength', 'run'];
  const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
  const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

  /* A file can come from anywhere, so every part the pages read is checked before it is let in. */
  function usable(s) {
    if (!isObj(s) || !isObj(s.finance) || !isObj(s.smoke) || !isObj(s.workouts)) return false;
    const f = s.finance;
    const w = s.workouts;
    const goalOk = f.goal == null || (isObj(f.goal) && str(f.goal.name) && num(f.goal.target) && num(f.goal.saved));
    return num(f.budget) && goalOk
      && all(f.categories, (c) => isObj(c) && str(c.id) && str(c.name) && num(c.cap)) && f.categories.length > 0
      && all(f.transactions, (t) => isObj(t) && str(t.id) && str(t.date) && str(t.label) && str(t.category) && num(t.amount))
      && all(f.bills, (b) => isObj(b) && str(b.id) && str(b.name) && num(b.amount) && num(b.day))
      && str(s.smoke.quitAt) && num(s.smoke.perDay) && num(s.smoke.packPrice) && num(s.smoke.packSize)
      && all(s.missions, (m) => isObj(m) && str(m.id) && str(m.date) && str(m.title))
      && isObj(w.goals) && num(w.goals.strength) && num(w.goals.run)
      && all(w.sessions, (x) => isObj(x) && str(x.date) && kinds.includes(x.kind))
      && (s.podcast == null || (isObj(s.podcast) && all(s.podcast.done, (e) => isObj(e) && str(e.id) && str(e.title))))
      && (s.body == null || (isObj(s.body) && all(s.body.weights, (x) => isObj(x) && str(x.date) && num(x.kg))))
      && (s.food == null || (isObj(s.food) && all(s.food.entries, (e) => isObj(e) && str(e.id) && str(e.date) && str(e.name) && num(e.kcal))))
      && (s.steps == null || (isObj(s.steps) && Object.values(s.steps).every(num)))
      && (s.time == null || (isObj(s.time)
        && all(s.time.entries, (e) => isObj(e) && str(e.id) && str(e.date) && ['work', 'me'].includes(e.kind) && num(e.min))));
  }

  /* Fill in whatever a checked save does not have yet, so the pages can rely on every part. */
  function complete(s) {
    const base = fresh();
    ['podcast', 'body', 'food', 'steps', 'time', 'plan', 'menu'].forEach((part) => { if (!isObj(s[part])) s[part] = base[part]; });
    const hour = (v) => str(v) && HOUR.test(v);
    const p = s.plan;
    if (!hour(p.wake)) p.wake = base.plan.wake;
    if (!hour(p.end) || p.end <= p.wake) p.end = p.wake < base.plan.end ? base.plan.end : '23:45';
    const weekdays = (v) => (Array.isArray(v) ? [...new Set(v.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : null);
    /* A save from before there were two lists has one list of rest days, which stood for both. */
    const rest = weekdays(p.rest);
    p.noTrain = weekdays(p.noTrain) || rest || base.plan.noTrain;
    p.noWork = weekdays(p.noWork) || rest || base.plan.noWork;
    delete p.rest;
    p.travel = Number.isInteger(p.travel) && p.travel >= 0 && p.travel <= 120 ? p.travel : 0;
    const at = p.place;
    if (!(isObj(at) && str(at.name) && at.name && num(at.lat) && num(at.lon) && Math.abs(at.lat) <= 90 && Math.abs(at.lon) <= 180)) p.place = null;
    else p.place = { name: at.name.slice(0, 60), region: str(at.region) ? at.region.slice(0, 80) : '', lat: at.lat, lon: at.lon };
    if (!isObj(s.menu.shift)) s.menu.shift = {};
    /* A mission can carry the hours it runs between: both are '' or HH:MM, and an end needs a start.
       `eventId` is the Google Calendar event the app added for it, or ''. */
    s.missions.forEach((m) => {
      m.time = hour(m.time) ? m.time : '';
      m.until = m.time && hour(m.until) && m.until > m.time ? m.until : '';
      m.eventId = str(m.eventId) ? m.eventId.slice(0, 200) : '';
    });
    /* A gradual plan for the workout levels: { until, steps: [{ from, strength, run }] }. Each step is the
       Sunday a rise starts on, with the levels the plan has added by then (training.js): at most 10 of
       each, never fewer than the step before, and none in the first step.
       The key is there only while a plan is; one that does not hold up is dropped. */
    const ramp = s.workouts.ramp;
    if (ramp !== undefined) {
      const added = (v) => Number.isInteger(v) && v >= 0 && v <= 10;
      const stepOk = (x) => isObj(x) && str(x.from) && DAY.test(x.from) && added(x.strength) && added(x.run);
      const after = (x, before) => x.from > before.from && x.strength >= before.strength && x.run >= before.run;
      const ok = isObj(ramp) && str(ramp.until) && DAY.test(ramp.until) && all(ramp.steps, stepOk)
        && ramp.steps.length > 1 && ramp.steps.length <= 21 && !ramp.steps[0].strength && !ramp.steps[0].run
        && ramp.steps.every((x, i) => !i || after(x, ramp.steps[i - 1]));
      if (ok) s.workouts.ramp = { until: ramp.until, steps: ramp.steps.map((x) => ({ from: x.from, strength: x.strength, run: x.run })) };
      else delete s.workouts.ramp;
    }
    if (s.finance.goal === undefined) s.finance.goal = null;
    const f = s.finance;
    const untouched = f.budget === 0 && f.categories.length === FIRST_CATEGORIES.length
      && f.categories.every((c, i) => c.id === FIRST_CATEGORIES[i][0] && c.name === FIRST_CATEGORIES[i][1] && c.cap === 0);
    if (untouched) {
      const kept = CATEGORIES.map((c) => c.id);
      /* Spending keeps its place where the new list has one for it, and goes to Other where it does not. */
      f.transactions.forEach((t) => {
        if (!(t.amount > 0)) return;
        if (MOVED[t.category]) t.category = MOVED[t.category];
        else if (!kept.includes(t.category)) t.category = 'other';
      });
      f.categories = CATEGORIES.map((c) => ({ ...c }));
    }
    s.finance.bills.forEach((b) => {
      b.day = Number.isInteger(b.day) && b.day >= 1 && b.day <= 31 ? b.day : 0;
      b.card = b.card === true;
    });
    const account = isObj(s.finance.account) ? s.finance.account : {};
    s.finance.account = {
      balance: num(account.balance) ? account.balance : null,
      at: str(account.at) && DAY.test(account.at) ? account.at : '',
      expected: (Array.isArray(account.expected) ? account.expected : [])
        .filter((e) => isObj(e) && str(e.id) && str(e.name) && e.name && num(e.amount) && e.amount > 0 && ['in', 'out'].includes(e.kind))
        .map((e) => ({
          id: e.id, name: e.name.slice(0, 60), amount: e.amount, kind: e.kind,
          date: str(e.date) && DAY.test(e.date) ? e.date : '', maybe: e.maybe === true,
        })),
    };
    if (!num(s.body.heightCm)) s.body.heightCm = null;
    if (!num(s.body.targetKg)) s.body.targetKg = null;
    if (!Array.isArray(s.body.weights)) s.body.weights = [];
    const g = s.time.goals;
    if (!isObj(g) || !num(g.workWeek) || !num(g.meDay)) s.time.goals = base.time.goals;
    const w = s.workouts;
    ['levels', 'steady', 'turns'].forEach((part) => { if (!isObj(w[part])) w[part] = {}; });
    const a = w.active;
    const itemOk = (it) => isObj(it) && str(it.family) && num(it.level);
    if (!(isObj(a) && kinds.includes(a.kind) && str(a.date) && all(a.items, itemOk))) w.active = null;
    w.sessions.forEach((x) => {
      if (!str(x.id)) x.id = id('ws');
      x.items = Array.isArray(x.items) ? x.items.filter(itemOk) : [];
    });
    return s;
  }

  /* A save from before version 3. Only what the owner entered themself is carried over:
     `sample: false` marked that, and anything else was the sample. */
  function fromOld(old) {
    const s = fresh();
    if (!isObj(old)) return s;
    if (isObj(old.smoke) && str(old.smoke.quitAt) && num(old.smoke.perDay) && num(old.smoke.packPrice) && num(old.smoke.packSize)) {
      s.smoke = { ...s.smoke, ...old.smoke };
    }
    if (isObj(old.podcast) && all(old.podcast.done, (e) => isObj(e) && str(e.id) && str(e.title))) s.podcast.done = old.podcast.done;
    if (old.sample === false) {
      if (isObj(old.finance)) s.finance = { ...s.finance, ...old.finance };
      if (Array.isArray(old.missions)) s.missions = old.missions;
      const done = isObj(old.workouts) && Array.isArray(old.workouts.sessions) ? old.workouts.sessions : [];
      s.workouts.sessions = done.filter((x) => isObj(x) && str(x.date)).map((x) => ({
        id: str(x.id) ? x.id : id('ws'), date: x.date, kind: x.routine === 'run' ? 'run' : 'strength', items: [],
      }));
    }
    return usable(s) ? complete(s) : fresh();
  }

  /* ---------- Load, save, change ---------- */

  let state;
  let firstRun = false;

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (usable(saved)) return complete(saved);
        /* A save that cannot be read is left where it is; this visit starts clean without writing over it. */
        return fresh();
      }
      firstRun = true;
      for (const key of OLD_KEYS) {
        const old = JSON.parse(localStorage.getItem(key) || 'null');
        if (old) return fromOld(old);
      }
    } catch (err) {
      /* Private mode or a broken save: start clean for this visit. */
    }
    return fresh();
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (err) {
      /* Storage unavailable: the app still works for this visit. */
    }
  }

  state = load();
  if (firstRun) {
    save();
    try { OLD_KEYS.forEach((key) => localStorage.removeItem(key)); } catch (err) { /* no storage */ }
  }

  /* Another window of the app saved (the car screen, a second tab): take its copy, so the next
     save here does not undo it. Nothing is redrawn: something may be half typed. */
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY || !event.newValue) return;
    try {
      const saved = JSON.parse(event.newValue);
      if (usable(saved)) state = complete(saved);
    } catch (err) {
      /* Not a save this version can read: this window keeps its own. */
    }
  });

  /* `quiet` saves without redrawing: for changes that happen on their own
     (an episode ending) while something may be half typed on another page. */
  function change(mutator, opts) {
    mutator(state);
    save();
    if (!(opts && opts.quiet)) listeners.forEach((fn) => fn(state));
  }

  /* ---------- The whole of it as one copy: what the profile in the Google account holds (sync.js) ---------- */

  const APP = 'daily-life';

  DL.store = {
    get: () => state,
    /* Everything the app keeps, as one object. Keys for outside services are not part of it. */
    backup: () => ({ app: APP, format: 2, savedAt: new Date().toISOString(), state }),
    /* The state inside a copy's text, or a reason it cannot be used: 'not-ours' | 'broken'. */
    readBackup(text) {
      let file;
      try { file = JSON.parse(text); } catch (err) { return { problem: 'not-ours' }; }
      if (!isObj(file) || file.app !== APP || !('state' in file)) return { problem: 'not-ours' };
      let next = file.state;
      if (file.format === 1) {
        if (!isObj(next) || !isObj(next.finance) || !isObj(next.smoke)) return { problem: 'broken' };
        next = fromOld(next);
      } else if (!usable(next)) {
        return { problem: 'broken' };
      }
      const savedAt = new Date(file.savedAt);
      return { state: next, savedAt: Number.isNaN(savedAt.getTime()) ? null : savedAt };
    },
    /* True while nothing was ever entered here: the data is as a new copy starts. */
    untouched: () => JSON.stringify(state) === JSON.stringify(complete(fresh())),
    /* Put a checked copy in place of everything here. */
    replace(next) {
      const copy = JSON.parse(JSON.stringify(next));
      if (!usable(copy)) return false;
      state = complete(copy);
      save();
      listeners.forEach((fn) => fn(state));
      return true;
    },
    id,
    change,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
})(window.DL = window.DL || {});
