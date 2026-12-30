/* Numbers and actions behind each page, kept apart from how they are drawn. */
(function (DL) {
  'use strict';

  const { dates, store } = DL;
  const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);

  /* ---------------- Finance ---------------- */

  const finance = {
    /* Everything the page needs for one month (defaults to the current one). */
    month(ref) {
      const { finance: f } = store.get();
      const today = dates.today();
      const view = ref || today;
      const y = view.getFullYear();
      const m = view.getMonth();
      const days = dates.daysInMonth(y, m);
      const isCurrent = today.getFullYear() === y && today.getMonth() === m;
      const prefix = dates.iso(new Date(y, m, 1)).slice(0, 7);

      const inMonth = f.transactions.filter((t) => t.date.startsWith(prefix));
      const spending = inMonth.filter((t) => t.amount > 0);
      const spent = sum(spending, (t) => t.amount);
      const income = -sum(inMonth.filter((t) => t.amount < 0), (t) => t.amount);
      const left = f.budget - spent;
      const daysLeft = isCurrent ? days - today.getDate() + 1 : 0;

      const categories = f.categories.map((c) => {
        const used = sum(spending.filter((t) => t.category === c.id), (t) => t.amount);
        /* A category with no amount set has nothing to run over. */
        return { ...c, used, left: c.cap - used, over: c.cap > 0 && used > c.cap, share: c.cap ? used / c.cap : 0 };
      });

      const byDay = {};
      spending.forEach((t) => { byDay[t.date] = (byDay[t.date] || 0) + t.amount; });

      const recent = inMonth.slice().reverse().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

      /* Pace: bills are planned, so only everyday spending is measured against
         an even daily share of what is left after them. */
      const fixed = f.categories.filter((c) => c.fixed);
      const fixedIds = fixed.map((c) => c.id);
      const allowance = (f.budget - sum(fixed, (c) => c.cap)) / days;
      const lastDay = isCurrent ? today.getDate() : today > new Date(y, m, days) ? days : 0;
      /* Days before the first entry ever made are not judged: there is nothing to judge them by. */
      const firstEntry = f.transactions.reduce((min, t) => (!min || t.date < min ? t.date : min), '');
      let running = 0;
      const pace = [];
      for (let d = 1; d <= days; d++) {
        const iso = dates.iso(new Date(y, m, d));
        const everyday = sum(spending.filter((t) => t.date === iso && !fixedIds.includes(t.category)), (t) => t.amount);
        const judged = !!firstEntry && iso >= firstEntry;
        running += everyday;
        pace.push({
          day: d, iso, date: new Date(y, m, d),
          spent: byDay[iso] || 0,
          onPace: running <= allowance * d + 0.5,
          isToday: isCurrent && d === today.getDate(),
          /* Without a budget there is no pace to judge a day by. */
          isPast: f.budget > 0 && judged && (d < lastDay || (!isCurrent && d <= lastDay)),
          isFuture: d > lastDay,
          unjudged: (!judged || !(f.budget > 0)) && d <= lastDay,
        });
      }
      const closed = pace.filter((p) => p.isPast);

      return {
        date: new Date(y, m, 1), days, isCurrent, dayOfMonth: isCurrent ? today.getDate() : days,
        budget: f.budget, hasBudget: f.budget > 0, spent, income, left, over: f.budget > 0 && left < 0,
        capsTotal: sum(f.categories, (c) => c.cap),
        daysLeft, perDay: daysLeft > 0 ? Math.max(0, left) / daysLeft : 0,
        usedShare: f.budget ? Math.min(1, spent / f.budget) : 0,
        categories, byDay, recent, pace,
        daysOnPace: closed.filter((p) => p.onPace).length, daysClosed: closed.length,
      };
    },

    /* Bills still to come, nearest first, looking up to `horizon` days ahead. */
    upcomingBills(horizon) {
      const { finance: f } = store.get();
      const today = dates.today();
      const span = horizon || 31;
      /* A bill set for the 31st falls on the last day of a shorter month. */
      const dueIn = (y, m) => (day) => new Date(y, m, Math.min(day, dates.daysInMonth(y, m)));
      const thisMonth = dueIn(today.getFullYear(), today.getMonth());
      const after = new Date(today.getFullYear(), today.getMonth() + 1, 1);
      const nextMonth = dueIn(after.getFullYear(), after.getMonth());
      return f.bills.map((bill) => {
        /* No fixed day: it is paid every month, and listed after the dated ones. */
        if (!bill.day) return { ...bill, due: null, inDays: null };
        let due = thisMonth(bill.day);
        if (due < today) due = nextMonth(bill.day);
        return { ...bill, due, inDays: dates.diffDays(today, due) };
      }).filter((b) => b.inDays === null || b.inDays <= span)
        .sort((a, b) => (a.inDays === null ? 1 : b.inDays === null ? -1 : a.inDays - b.inDays));
    },

    /* The bank account, from what the owner typed: the balance, what is expected, and where that leads.
       "After" counts everything that is sure, and one month of the regular payments that leave the account
       itself. A payment charged to a credit card is left out: it is already inside the card's own charge. */
    account() {
      const { finance: f } = store.get();
      const a = f.account;
      const signed = (e) => (e.kind === 'in' ? e.amount : -e.amount);
      const sure = a.expected.filter((e) => !e.maybe);
      const maybe = a.expected.filter((e) => e.maybe);
      const direct = f.bills.filter((b) => !b.card);
      const regular = sum(direct, (b) => b.amount);
      const has = a.balance !== null;
      const after = has ? a.balance + sum(sure, signed) - regular : null;
      const today = dates.iso(dates.today());
      /* Dated first, nearest first; then the ones with no date, in the order they were typed. */
      const expected = a.expected.map((e, i) => ({ ...e, order: i, late: Boolean(e.date) && e.date < today }))
        .sort((x, y) => (x.date && y.date ? (x.date < y.date ? -1 : x.date > y.date ? 1 : x.order - y.order) : x.date ? -1 : y.date ? 1 : x.order - y.order));
      return {
        has, balance: a.balance, at: a.at, expected,
        coming: sum(sure.filter((e) => e.kind === 'in'), (e) => e.amount),
        going: sum(sure.filter((e) => e.kind === 'out'), (e) => e.amount),
        regular, regularCount: direct.length,
        after,
        /* How far below zero the account ends up: what is missing to be in plus. */
        short: has && after < 0 ? -after : 0,
        maybe: sum(maybe, signed), maybeCount: maybe.length,
        afterMaybe: has && maybe.length ? after + sum(maybe, signed) : null,
      };
    },

    setBalance(amount) {
      store.change((s) => {
        s.finance.account.balance = amount;
        s.finance.account.at = dates.iso(dates.today());
      });
    },

    expectedById: (idValue) => store.get().finance.account.expected.find((e) => e.id === idValue) || null,

    /* Add something expected, or replace the one with the same id. `at` puts it back where it was. Returns the id. */
    saveExpected({ id: given, name, amount, kind, date, maybe }, at) {
      const idValue = given || store.id('exp');
      store.change((s) => {
        const list = s.finance.account.expected;
        const next = { id: idValue, name, amount, kind: kind === 'in' ? 'in' : 'out', date: date || '', maybe: maybe === true };
        const found = list.findIndex((e) => e.id === idValue);
        if (found >= 0) list[found] = next;
        else if (Number.isInteger(at) && at >= 0 && at <= list.length) list.splice(at, 0, next);
        else list.push(next);
      });
      return idValue;
    },

    removeExpected(idValue) {
      store.change((s) => {
        s.finance.account.expected = s.finance.account.expected.filter((e) => e.id !== idValue);
      });
    },

    /* It happened: the balance moves by it, and it leaves the list. Needs a balance to move. */
    settleExpected(idValue) {
      const item = finance.expectedById(idValue);
      if (!item || store.get().finance.account.balance === null) return false;
      store.change((s) => {
        const a = s.finance.account;
        a.balance += item.kind === 'in' ? item.amount : -item.amount;
        a.at = dates.iso(dates.today());
        a.expected = a.expected.filter((e) => e.id !== idValue);
      });
      return true;
    },

    /* Put the account back as it was before a change that is being taken back. */
    restoreAccount(before) {
      store.change((s) => {
        s.finance.account = { balance: before.balance, at: before.at, expected: before.expected.map((e) => ({ ...e })) };
      });
    },

    categoryName(idValue) {
      if (idValue === 'income') return 'הכנסה';
      const found = store.get().finance.categories.find((c) => c.id === idValue);
      return found ? found.name : 'אחר';
    },

    add({ date, label, category, amount }) {
      const newId = store.id('tx');
      store.change((s) => {
        s.finance.transactions.push({ id: newId, date, label, category, amount });
      });
      return newId;
    },

    remove(idValue) {
      store.change((s) => {
        s.finance.transactions = s.finance.transactions.filter((t) => t.id !== idValue);
      });
    },

    /* Replace the budget and its categories. Spending in a removed category moves to Other. */
    saveBudget({ budget, categories }) {
      store.change((s) => {
        const kept = categories.map((c) => c.id);
        s.finance.transactions.forEach((t) => {
          if (t.amount > 0 && !kept.includes(t.category)) t.category = 'other';
        });
        s.finance.budget = budget;
        s.finance.categories = categories;
      });
    },

    /* The one savings goal: { name, target, saved }, or null for none. */
    setGoal(goal) {
      store.change((s) => { s.finance.goal = goal; });
    },

    addToGoal(amount) {
      store.change((s) => {
        if (s.finance.goal) s.finance.goal.saved = Math.max(0, s.finance.goal.saved + amount);
      });
    },

    /* Add a bill, or replace the one with the same id. Returns the id. */
    saveBill({ id: given, name, amount, day, card }) {
      const idValue = given || store.id('bill');
      store.change((s) => {
        const next = { id: idValue, name, amount, day: day || 0, card: card === true };
        const at = s.finance.bills.findIndex((b) => b.id === idValue);
        if (at >= 0) s.finance.bills[at] = next;
        else s.finance.bills.push(next);
      });
      return idValue;
    },

    removeBill(idValue) {
      store.change((s) => {
        s.finance.bills = s.finance.bills.filter((b) => b.id !== idValue);
      });
    },
  };

  /* ---------------- Smoke-free ---------------- */

  const MIN = 60000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  /* What changes in the body after stopping, following the NHS quit timeline. */
  const MILESTONES = [
    { after: 20 * MIN, when: '20 דקות', title: 'הדופק נרגע', text: 'קצב הלב מתחיל לחזור לרמה הרגילה.' },
    { after: 8 * HOUR, when: '8 שעות', title: 'החמצן מתאושש', text: 'רמת הפחמן החד-חמצני בדם ירדה בחצי.' },
    { after: 48 * HOUR, when: '48 שעות', title: 'הטעם והריח חוזרים', text: 'הפחמן החד-חמצני התפנה מהגוף, והריאות מתחילות להתנקות.' },
    { after: 72 * HOUR, when: '72 שעות', title: 'קל יותר לנשום', text: 'דרכי הנשימה נרגעות והאנרגיה מתחילה לעלות.' },
    { after: 14 * DAY, when: 'שבועיים', title: 'זרימת הדם משתפרת', text: 'הדם זורם ביתר קלות אל הלב והשרירים.' },
    { after: 90 * DAY, when: '3 חודשים', title: 'הריאות מתפקדות טוב יותר', text: 'השיעול והצפצופים פוחתים ככל שתפקוד הריאות משתפר.' },
    { after: 365 * DAY, when: 'שנה', title: 'הסיכון ללב יורד בחצי', text: 'הסיכון להתקף לב הוא חצי מזה של מי שמעשן.' },
    { after: 3650 * DAY, when: '10 שנים', title: 'הסיכון לסרטן ריאות יורד בחצי', text: 'הסיכון למות מסרטן ריאות הוא חצי מזה של מי שמעשן.' },
  ];

  const smoke = {
    stats(nowValue) {
      const s = store.get().smoke;
      const now = nowValue || dates.now();
      /* Until the owner says when they stopped there is nothing to count: `set` is false and `quit` is null. */
      const given = s.quitAt ? new Date(s.quitAt) : null;
      const set = Boolean(given) && !Number.isNaN(given.getTime());
      const quit = set ? given : null;
      const elapsed = set ? Math.max(0, now - quit) : 0;
      const started = set && now >= quit;
      const wholeDays = Math.floor(elapsed / DAY);
      const dayNumber = started ? dates.diffDays(quit, now) + 1 : 0;
      const cigarettes = Math.floor((elapsed / DAY) * s.perDay);
      const saved = s.packSize ? (elapsed / DAY) * (s.perDay / s.packSize) * s.packPrice : 0;

      const milestones = MILESTONES.map((ms) => ({
        ...ms,
        reached: set && elapsed >= ms.after,
        at: set ? new Date(quit.getTime() + ms.after) : null,
        progress: Math.min(1, elapsed / ms.after),
      }));
      const next = milestones.find((ms) => !ms.reached) || null;

      return {
        set, quit, started, elapsed, dayNumber, wholeDays,
        hours: Math.floor((elapsed % DAY) / HOUR),
        minutes: Math.floor((elapsed % HOUR) / MIN),
        seconds: Math.floor((elapsed % MIN) / 1000),
        cigarettes, saved,
        perDay: s.perDay, packPrice: s.packPrice, packSize: s.packSize,
        dailySaving: s.packSize ? (s.perDay / s.packSize) * s.packPrice : 0,
        milestones, next,
        nextIn: next ? next.after - elapsed : 0,
      };
    },

    /* "3 ימים ו-4 שעות", "5 שעות ו-12 דקות", "40 דקות". */
    duration(ms) {
      const d = Math.floor(ms / DAY);
      const h = Math.floor((ms % DAY) / HOUR);
      const m = Math.max(1, Math.ceil((ms % HOUR) / MIN));
      if (d >= 60) return Math.round(d / 30) === 2 ? 'חודשיים' : DL.plural(Math.round(d / 30), 'חודש', 'חודשים');
      if (d >= 14) return Math.round(d / 7) === 2 ? 'שבועיים' : DL.plural(Math.round(d / 7), 'שבוע', 'שבועות');
      if (d > 0) return h ? smoke.join([smoke.days(d), smoke.hours(h)]) : smoke.days(d);
      if (h > 0) return smoke.join([smoke.hours(h), smoke.minutes(m)]);
      return smoke.minutes(m);
    },

    days: (n) => (n === 2 ? 'יומיים' : DL.plural(n, 'יום אחד', 'ימים')),
    hours: (n) => (n === 2 ? 'שעתיים' : DL.plural(n, 'שעה אחת', 'שעות')),
    minutes: (n) => DL.plural(n, 'דקה אחת', 'דקות'),

    /* "יום אחד, 12 שעות ו-38 דקות" */
    join: (parts) => DL.join(parts),

    update(values) {
      store.change((s) => { Object.assign(s.smoke, values); });
    },
  };

  /* ---------------- Missions ---------------- */

  const byTime = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99');

  const missions = {
    on(isoDate) {
      return store.get().missions.filter((m) => m.date === isoDate).sort(byTime);
    },

    overdue() {
      const today = dates.iso(dates.today());
      return store.get().missions
        .filter((m) => !m.done && m.date < today)
        .sort((a, b) => a.date.localeCompare(b.date));
    },

    /* Open missions after today, grouped by date, nearest first. */
    upcoming(limitDays) {
      const today = dates.today();
      const from = dates.iso(today);
      const to = dates.iso(dates.addDays(today, limitDays || 14));
      const groups = {};
      store.get().missions
        .filter((m) => m.date > from && m.date <= to)
        .forEach((m) => { (groups[m.date] = groups[m.date] || []).push(m); });
      return Object.keys(groups).sort().map((date) => ({ date, items: groups[date].sort(byTime) }));
    },

    /* { 'YYYY-MM-DD': { total: 3, done: 1 } } for one month. */
    countsFor(year, month) {
      const prefix = dates.iso(new Date(year, month, 1)).slice(0, 7);
      const counts = {};
      store.get().missions.filter((m) => m.date.startsWith(prefix)).forEach((m) => {
        const c = counts[m.date] || (counts[m.date] = { total: 0, done: 0 });
        c.total += 1;
        if (m.done) c.done += 1;
      });
      return counts;
    },

    get(idValue) {
      return store.get().missions.find((m) => m.id === idValue) || null;
    },

    /* True when the day has missions and every one of them is done. */
    allDone(isoDate) {
      const list = store.get().missions.filter((m) => m.date === isoDate);
      return list.length > 0 && list.every((m) => m.done);
    },

    /* `until` is the hour it ends, for something that takes a stretch of the day (a meeting). */
    add({ date, title, time, until, done, eventId, id: keepId }) {
      const newId = keepId || store.id('ms');
      store.change((s) => {
        s.missions.push({ id: newId, date, title, time: time || '', until: time && until ? until : '', done: Boolean(done), eventId: eventId || '' });
      });
      return newId;
    },

    /* "09:00–10:30", "09:00", or '' for a mission with no hour. */
    hours: (m) => (m.time ? DL.ltr(m.until ? `${m.time}–${m.until}` : m.time) : ''),

    /* Remember the Google Calendar event the app added for a mission, so the two show as one. */
    linkEvent(idValue, eventId) {
      store.change((s) => {
        const m = s.missions.find((x) => x.id === idValue);
        if (m) m.eventId = String(eventId || '');
      });
    },

    toggle(idValue) {
      store.change((s) => {
        const found = s.missions.find((m) => m.id === idValue);
        if (!found) return;
        found.done = !found.done;
        /* The day it was punched, for the profile's done list. */
        found.doneAt = found.done ? dates.iso(dates.today()) : null;
      });
    },

    moveToToday(idValue) {
      store.change((s) => {
        const found = s.missions.find((m) => m.id === idValue);
        if (found) found.date = dates.iso(dates.today());
      });
    },

    remove(idValue) {
      store.change((s) => { s.missions = s.missions.filter((m) => m.id !== idValue); });
    },
  };

  /* ---------------- Workouts ---------------- */

  const KIND_NAMES = { strength: 'אימון כוח', run: 'ריצה' };

  const workouts = {
    kindName: (kind) => KIND_NAMES[kind] || 'אימון',

    /* Seven days (Sunday first) with the workouts done on each. */
    week(ref) {
      const w = store.get().workouts;
      const today = dates.today();
      return dates.weekOf(ref || today).map((day) => {
        const iso = dates.iso(day);
        const sessions = w.sessions.filter((s) => s.date === iso);
        const diff = dates.diffDays(today, day);
        return { day, iso, sessions, done: sessions.length > 0, isToday: diff === 0, isPast: diff < 0, isFuture: diff > 0 };
      });
    },

    /* How many of each kind a week holds, and how many of them count toward the goals. */
    counts(ref) {
      const g = store.get().workouts.goals;
      const all = workouts.week(ref).flatMap((d) => d.sessions);
      const strength = all.filter((s) => s.kind === 'strength').length;
      const run = all.filter((s) => s.kind === 'run').length;
      return {
        strength, run,
        counted: Math.min(strength, g.strength) + Math.min(run, g.run),
        met: strength >= g.strength && run >= g.run,
      };
    },

    summary() {
      const w = store.get().workouts;
      const now = workouts.counts();
      /* Weeks in a row that met both goals, this one included once it does. */
      let streak = 0;
      for (let back = 1; back <= 52; back++) {
        if (workouts.counts(dates.addDays(dates.today(), -7 * back)).met) streak += 1; else break;
      }
      if (now.met) streak += 1;
      const today = dates.iso(dates.today());
      return {
        ...now,
        goals: w.goals, goal: w.goals.strength + w.goals.run,
        left: { strength: Math.max(0, w.goals.strength - now.strength), run: Math.max(0, w.goals.run - now.run) },
        today: w.sessions.filter((s) => s.date === today),
        active: w.active, streak, total: w.sessions.length,
      };
    },

    history(limit) {
      return store.get().workouts.sessions
        .slice().sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, limit || 6);
    },

    setGoals({ strength, run }) {
      store.change((s) => { s.workouts.goals = { strength, run }; });
    },
  };

  /* ---------------- Body: weight on the way to the target ---------------- */

  const body = {
    weights() {
      return store.get().body.weights.slice().sort((a, b) => a.date.localeCompare(b.date));
    },

    summary() {
      const b = store.get().body;
      const list = body.weights();
      const first = list[0] || null;
      const last = list[list.length - 1] || null;
      const kg = last ? last.kg : null;
      /* Height and target are null until the owner enters them; nothing is worked out from a missing one. */
      const hasTarget = Number.isFinite(b.targetKg);
      const span = first && hasTarget ? first.kg - b.targetKg : 0;
      const moved = first ? first.kg - kg : 0;
      return {
        heightCm: b.heightCm, targetKg: hasTarget ? b.targetKg : null, age: b.age, basis: b.basis,
        kg, first, last, list,
        toGo: kg == null || !hasTarget ? null : kg - b.targetKg,
        /* How much of the way from the first weighing to the target is behind. */
        share: span ? Math.max(0, Math.min(1, moved / span)) : (hasTarget && kg === b.targetKg ? 1 : 0),
      };
    },

    /* One weighing a day: a second one on the same date replaces the first. Returns what was there. */
    addWeight(kg, isoDate) {
      const date = isoDate || dates.iso(dates.today());
      const before = store.get().body.weights.find((x) => x.date === date) || null;
      store.change((s) => {
        s.body.weights = s.body.weights.filter((x) => x.date !== date);
        s.body.weights.push({ date, kg });
      });
      return before;
    },

    /* Take a weighing back: remove it, or put back the one it replaced. */
    undoWeight(isoDate, before) {
      store.change((s) => {
        s.body.weights = s.body.weights.filter((x) => x.date !== isoDate);
        if (before) s.body.weights.push(before);
      });
    },

    update(values) {
      store.change((s) => { Object.assign(s.body, values); });
    },

    /* Energy the body uses at rest in a day (Mifflin-St Jeor), or null until weight, height, age and basis are set. */
    resting() {
      const b = body.summary();
      if (b.kg == null || !b.heightCm || !b.age || !b.basis) return null;
      return Math.round(10 * b.kg + 6.25 * b.heightCm - 5 * b.age + (b.basis === 'm' ? 5 : -161));
    },
  };

  /* ---------------- Food, steps and the day's calories ---------------- */

  const food = {
    on: (isoDate) => store.get().food.entries.filter((e) => e.date === isoDate),
    total: (isoDate) => sum(food.on(isoDate), (e) => e.kcal),
    get: (idValue) => store.get().food.entries.find((e) => e.id === idValue) || null,

    /* `meal` marks an entry that came from the day's menu: 'breakfast' | 'lunch' | 'snack' | 'dinner'. */
    add({ date, name, kcal, source, meal, id: keepId }) {
      const newId = keepId || store.id('fd');
      store.change((s) => {
        const entry = { id: newId, date: date || dates.iso(dates.today()), name, kcal: Math.round(kcal), source: source || 'manual' };
        if (meal) entry.meal = meal;
        s.food.entries.push(entry);
      });
      return newId;
    },

    remove(idValue) {
      store.change((s) => { s.food.entries = s.food.entries.filter((e) => e.id !== idValue); });
    },
  };

  const steps = {
    on: (isoDate) => store.get().steps[isoDate] || 0,
    set(isoDate, count) {
      store.change((s) => {
        if (count > 0) s.steps[isoDate] = Math.round(count);
        else delete s.steps[isoDate];
      });
    },
  };

  /* All of these are estimates from weight and height, not measurements.
     Walking: about 0.5 kcal for each kg and km on top of resting (the ACSM walking equation);
     a step is about 0.414 of the height. Workouts: Compendium of Physical Activities values
     (bodyweight strength work at moderate effort 3.8 MET, run and walk in turns 6 MET),
     counted on top of resting, so the two can be added to the resting number. */
  const WALK_KCAL = 0.5;
  const STRIDE = 0.414;
  const MET = { strength: 3.8, run: 6 };

  const energy = {
    stepsKcal(count) {
      const b = body.summary();
      if (b.kg == null || !b.heightCm || !count) return 0;
      const km = (count * b.heightCm * STRIDE) / 100000;
      return Math.round(km * b.kg * WALK_KCAL);
    },

    workoutKcal(session) {
      const b = body.summary();
      if (b.kg == null) return 0;
      const minutes = DL.training.minutes(session.kind, session.items);
      return Math.round((MET[session.kind] - 1) * b.kg * (minutes / 60));
    },

    /* One day: what was eaten, and what was used, as far as it can be told. */
    day(isoDate) {
      const iso = isoDate || dates.iso(dates.today());
      const count = steps.on(iso);
      const walked = energy.stepsKcal(count);
      const trained = sum(store.get().workouts.sessions.filter((s) => s.date === iso), (s) => energy.workoutKcal(s));
      const rest = body.resting();
      const eaten = food.total(iso);
      const used = rest == null ? null : rest + walked + trained;
      const b = body.summary();
      /* What an estimate of calories used still needs from the owner: 'weight' | 'height', in that order. */
      const missing = [b.kg == null ? 'weight' : '', b.heightCm ? '' : 'height'].filter(Boolean);
      return { iso, eaten, steps: count, walked, trained, moved: walked + trained, rest, used, balance: used == null ? null : eaten - used, missing };
    },
  };

  /* ---------------- Time: hours of work in a week, time for oneself in a day ---------------- */

  const time = {
    goals: () => store.get().time.goals,

    /* Minutes of one kind between two dates, both included. */
    minutes(kind, fromIso, toIso) {
      return sum(store.get().time.entries.filter((e) => e.kind === kind && e.date >= fromIso && e.date <= toIso), (e) => e.min);
    },

    summary() {
      const g = time.goals();
      const week = dates.weekOf(dates.today());
      const today = dates.iso(dates.today());
      const work = time.minutes('work', dates.iso(week[0]), dates.iso(week[6]));
      const me = time.minutes('me', today, today);
      return {
        work: { min: work, goal: g.workWeek, left: Math.max(0, g.workWeek - work), share: g.workWeek ? Math.min(1, work / g.workWeek) : 0 },
        me: { min: me, goal: g.meDay, left: Math.max(0, g.meDay - me), share: g.meDay ? Math.min(1, me / g.meDay) : 0 },
      };
    },

    add(kind, min, isoDate) {
      const newId = store.id('tm');
      store.change((s) => {
        s.time.entries.push({ id: newId, date: isoDate || dates.iso(dates.today()), kind, min: Math.round(min) });
      });
      return newId;
    },

    remove(idValue) {
      store.change((s) => { s.time.entries = s.time.entries.filter((e) => e.id !== idValue); });
    },

    setGoals(values) {
      store.change((s) => { Object.assign(s.time.goals, values); });
    },

    /* "4:30" */
    clock(min) {
      const m = Math.max(0, Math.round(min));
      return DL.ltr(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
    },

    /* "שעתיים", "10 שעות", "שעה וחצי", "45 דקות" */
    words(min) {
      const m = Math.max(0, Math.round(min));
      const h = Math.floor(m / 60);
      const rest = m % 60;
      const hours = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
      if (!h) return DL.plural(rest, 'דקה אחת', 'דקות');
      if (!rest) return hours;
      if (rest === 30) return `${hours} וחצי`;
      return `${hours} ו-${rest} דקות`;
    },
  };

  /* ---------------- Profile: everything finished ---------------- */

  const profile = {
    /* Done missions, newest first. `on` is the day each one was punched. */
    doneMissions() {
      const today = dates.iso(dates.today());
      return store.get().missions.filter((m) => m.done)
        .map((m) => ({ ...m, on: m.doneAt || (m.date > today ? today : m.date) }))
        .sort((a, b) => b.on.localeCompare(a.on));
    },

    doneWorkouts() {
      return store.get().workouts.sessions.slice()
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((s) => ({ ...s, on: s.date, name: workouts.kindName(s.kind), minutes: DL.training.minutes(s.kind, s.items) }));
    },

    /* Episodes heard to the end, newest first. */
    doneEpisodes() {
      return store.get().podcast.done.map((e) => ({ ...e, on: dates.iso(new Date(e.finishedAt)) }));
    },

    /* One line per day of this month with how much was finished on it. */
    month() {
      const today = dates.today();
      const y = today.getFullYear();
      const m = today.getMonth();
      const prefix = dates.iso(new Date(y, m, 1)).slice(0, 7);
      const tally = {};
      const count = (list, kind) => list.forEach((item) => {
        if (!item.on.startsWith(prefix)) return;
        const day = tally[item.on] || (tally[item.on] = { missions: 0, workouts: 0, episodes: 0 });
        day[kind] += 1;
      });
      count(profile.doneMissions(), 'missions');
      count(profile.doneWorkouts(), 'workouts');
      count(profile.doneEpisodes(), 'episodes');

      const totals = { missions: 0, workouts: 0, episodes: 0, all: 0 };
      const days = [];
      for (let d = 1; d <= dates.daysInMonth(y, m); d++) {
        const date = new Date(y, m, d);
        const iso = dates.iso(date);
        const c = tally[iso] || { missions: 0, workouts: 0, episodes: 0 };
        const total = c.missions + c.workouts + c.episodes;
        totals.missions += c.missions;
        totals.workouts += c.workouts;
        totals.episodes += c.episodes;
        totals.all += total;
        days.push({ day: d, iso, date, ...c, total, isToday: d === today.getDate(), isFuture: d > today.getDate() });
      }
      return { date: new Date(y, m, 1), days, totals };
    },
  };

  /* The listening list itself. The player that fills it is in podcast.js. */
  const listened = {
    has: (idValue) => store.get().podcast.done.some((e) => e.id === idValue),
    /* Saved without a redraw: an episode can end while another page is in use. */
    add(episode, seconds) {
      store.change((s) => {
        s.podcast.done = s.podcast.done.filter((e) => e.id !== episode.id);
        s.podcast.done.unshift({
          id: episode.id, title: episode.title, seconds: Math.round(seconds || episode.seconds || 0),
          finishedAt: new Date().toISOString(),
        });
      }, { quiet: true });
    },
  };

  DL.profile = profile;
  DL.listened = listened;
  DL.finance = finance;
  DL.smoke = smoke;
  DL.missions = missions;
  DL.workouts = workouts;
  DL.body = body;
  DL.food = food;
  DL.steps = steps;
  DL.energy = energy;
  DL.time = time;
})(window.DL = window.DL || {});
