/* The agent behind the chat: Claude, given tools that read and change the app's data.
   The loop runs here in the browser: a request goes out, Claude answers with the tools it
   wants, they run on the data in this browser, and their results go back until Claude is done.
   Every tool checks what it was given before it touches anything, and a removal asks the
   owner first. */
(function (DL) {
  'use strict';

  const { dates, store } = DL;
  const MAX_ROUNDS = 8;

  /* Something wrong with what a tool was given. The text goes back to Claude, so it is in English. */
  class Bad extends Error {}

  const todayIso = () => dates.iso(dates.today());
  const rel = (iso) => dates.relative(dates.parse(iso));
  const given = (v) => v !== undefined && v !== null && v !== '';

  function text(v, name, max) {
    if (typeof v !== 'string' || !v.trim()) throw new Bad(`${name} must be a non-empty string.`);
    return v.trim().slice(0, max);
  }
  function number(v, name, min, max) {
    const n = typeof v === 'string' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw new Bad(`${name} must be a number between ${min} and ${max}.`);
    return n;
  }
  function whole(v, name, min, max) {
    const n = number(v, name, min, max);
    if (!Number.isInteger(n)) throw new Bad(`${name} must be a whole number.`);
    return n;
  }
  function oneOf(v, name, list) {
    if (!list.includes(v)) throw new Bad(`${name} must be one of: ${list.join(', ')}.`);
    return v;
  }
  /* An hour of the day as HH:MM, 24-hour. */
  function hour(v, name) {
    if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Bad(`${name} must be HH:MM in 24-hour form.`);
    return v;
  }
  /* Text as it is shown in the app, without the marks that keep numbers in order on a Hebrew page. */
  const plain = (s) => String(s).replace(/[\u2066-\u2069]/g, '');
  const levelsWord = (n) => `עוד ${plain(DL.plural(n, 'רמה אחת', 'רמות'))}`;
  /* A real calendar date as YYYY-MM-DD. `past` refuses dates after today. */
  function date(v, name, opts) {
    if (!given(v)) {
      if (opts && opts.required) throw new Bad(`${name} is required, as YYYY-MM-DD.`);
      return todayIso();
    }
    const ok = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && dates.iso(dates.parse(v)) === v;
    if (!ok) throw new Bad(`${name} must be a real date written as YYYY-MM-DD.`);
    if (opts && opts.past && v > todayIso()) throw new Bad(`${name} cannot be after today (${todayIso()}).`);
    return v;
  }

  /* ---------- Reading ---------- */

  const read = {
    today() {
      const iso = todayIso();
      const t = DL.time.summary();
      const w = DL.workouts.summary();
      const day = DL.energy.day(iso);
      const b = DL.body.summary();
      return {
        date: iso,
        missions_today: DL.missions.on(iso).map((m) => ({ id: m.id, title: m.title, time: m.time || null, until: m.until || null, done: Boolean(m.done) })),
        open_from_earlier_days: DL.missions.overdue().map((m) => ({ id: m.id, title: m.title, date: m.date })),
        calendar_today: read.events(iso),
        work_minutes_this_week: t.work.min, work_goal_minutes_per_week: t.work.goal,
        me_minutes_today: t.me.min, me_goal_minutes_per_day: t.me.goal,
        strength_workouts_this_week: w.strength, strength_goal_per_week: w.goals.strength,
        runs_this_week: w.run, run_goal_per_week: w.goals.run,
        calories_eaten_today: day.eaten, steps_today: day.steps,
        weight_kg: b.kg, target_kg: b.targetKg,
      };
    },
    events(iso) {
      if (!DL.calendar || !DL.calendar.info().connected) return [];
      return DL.calendar.on(iso).map((e) => ({ title: e.title, time: e.allDay ? 'all day' : e.time, until: e.until || null }));
    },
    missions() {
      const today = dates.today();
      const days = [];
      for (let i = 0; i <= 30; i++) {
        const iso = dates.iso(dates.addDays(today, i));
        const list = DL.missions.on(iso).map((m) => ({ id: m.id, title: m.title, time: m.time || null, until: m.until || null, done: Boolean(m.done) }));
        const events = read.events(iso);
        if (list.length || events.length) days.push({ date: iso, missions: list, calendar_events_read_only: events });
      }
      return {
        today: todayIso(),
        open_from_earlier_days: DL.missions.overdue().map((m) => ({ id: m.id, title: m.title, date: m.date })),
        next_30_days: days,
        calendar_connected: Boolean(DL.calendar && DL.calendar.info().connected),
      };
    },
    /* The week's calendar as the Profile page lays it out. */
    week() {
      const v = DL.planner.view();
      const w = DL.weather.info();
      const clock = DL.planner.toClock;
      const amounts = (n) => ({ strength_workouts: n.strength, runs: n.run, work_minutes: n.work });
      return {
        today: todayIso(),
        settings: {
          wake: v.settings.wake, day_end: v.settings.end,
          no_workout_weekdays: v.settings.noTrain, no_work_weekdays: v.settings.noWork,
          travel_minutes_each_way_to_a_workout: v.settings.travel,
          forecast_town: w.place ? w.place.name : null, forecast_available: w.has,
        },
        this_week: { from: v.week.from, to: v.week.to, still_owed: amounts(v.week.owed), did_not_fit_before_the_week_ends: amounts(v.week.left) },
        next_7_days: v.days.map((d) => ({
          date: d.iso, no_workouts: d.noTrain, no_work: d.noWork,
          rain_expected: d.rain ? d.rain.map((r) => `${String(r.from).padStart(2, '0')}:00-${String(r.to).padStart(2, '0')}:00`) : null,
          items: d.items.map((item) => ({
            kind: item.source === 'plan' ? 'proposed_by_the_app' : item.source === 'calendar' ? 'google_calendar_event' : 'mission',
            ...(item.source === 'mission' ? { id: item.id, ...(item.inCalendar ? { in_google_calendar: true } : {}) } : {}),
            title: item.title,
            ...(item.allDay ? { all_day: true } : { from: clock(item.from), to: clock(item.to) }),
            ...(item.wet ? { in_rain: true } : {}),
          })),
        })),
        next_week_work_minutes_proposed_after_these_days: v.later ? v.later.work : 0,
        note: 'Proposed items are worked out again each time from the weekly goals, the hours above, what already stands on each day and the rain forecast; they are not saved. Weekdays are numbers: 0 is Sunday, 6 is Saturday. The way to a workout and back is kept free around each workout. rain_expected is null when there is no forecast. To fix a proposed item at an hour, add a mission with time and until titled "אימון כוח", "ריצה" or "עבודה": it then counts toward the week\'s goal and holds its hour.',
      };
    },
    /* Today's menu as the Workouts page shows it. */
    menu() {
      const d = DL.menu.day(todayIso());
      if (d.missing.length) {
        return { available: false, missing: d.missing, note: 'The menu is built from weight and height. Weight can be recorded with log_weight, and height with set_body_details.' };
      }
      const t = d.target;
      return {
        available: true, date: d.iso,
        based_on: { weight_kg: t.kg, height_cm: t.heightCm, bmi: t.bmi, target_kg: t.targetKg, workouts_per_week: t.sessions },
        direction: t.aim, daily_kcal_target: t.kcal, daily_protein_g_target: t.protein,
        meals: d.meals.map((m) => ({ meal: m.slot, dish: m.title, amounts: m.parts.map(plain), kcal: m.kcal, protein_g: m.protein, recorded_as_eaten: m.logged })),
        note: 'A general suggestion from common formulas, not personal nutrition advice. Every number is an estimate. direction: lose, keep or gain.',
      };
    },
    workouts() {
      const w = DL.workouts.summary();
      const plan = (kind) => DL.training.preview(kind).map((item) => {
        if (item.family === 'run') return { level: item.level, plan: DL.training.runAt(item.level).text };
        const e = DL.training.exerciseOf(item);
        return { family: DL.training.familyName(item.family), level: item.level, exercise: e.name, three_rising_rounds: e.steps.join(', '), unit: DL.training.UNITS[e.unit] };
      });
      return {
        this_week: { strength_done: w.strength, strength_goal: w.goals.strength, runs_done: w.run, run_goal: w.goals.run },
        weeks_in_a_row_on_goal: w.streak,
        workout_in_progress: w.active ? w.active.kind : null,
        next_strength_workout: plan('strength'),
        next_run: plan('run')[0],
        /* The levels climbing one step at a time until a date, or null when only the answers move them. */
        gradual_plan: read.ramp(),
        last_workouts: DL.workouts.history(8).map((s) => ({ id: s.id, date: s.date, kind: s.kind })),
      };
    },
    ramp() {
      const r = DL.training.ramp();
      if (!r) return null;
      return {
        until: r.until,
        date_has_passed: r.over,
        levels_added_so_far: { strength: r.added.strength, run: r.added.run },
        levels_still_to_come: { strength: r.left.strength, run: r.left.run },
        coming_rises: r.rises.map((x) => ({ week_starting: x.from, raises: x.strength ? 'strength' : 'run' })),
      };
    },
    food() {
      const iso = todayIso();
      const day = DL.energy.day(iso);
      return {
        date: iso,
        eaten: DL.food.on(iso).map((e) => ({ id: e.id, name: e.name, kcal: e.kcal })),
        kcal_eaten: day.eaten, steps: day.steps,
        kcal_used_walking_estimate: day.walked, kcal_used_training_estimate: day.trained,
        kcal_used_at_rest_estimate: day.rest, balance_estimate: day.balance,
        note: 'Used calories are estimates from weight and height, and are 0 while either is missing. Rest and balance are null until weight, height, age and the formula basis are set on the Workouts page.',
      };
    },
    body() {
      const b = DL.body.summary();
      return {
        height_cm: b.heightCm, weight_kg: b.kg, target_kg: b.targetKg, kg_to_target: b.toGo,
        age: b.age, rest_calories_formula: b.basis === 'm' ? 'man' : b.basis === 'f' ? 'woman' : null,
        weighings: b.list.slice(-10),
        note: 'A null value has not been entered yet. Weight is recorded with log_weight; height, target weight, age and the formula with set_body_details.',
      };
    },
    time() {
      const t = DL.time.summary();
      const week = dates.weekOf(dates.today());
      const from = dates.iso(week[0]);
      const to = dates.iso(week[6]);
      return {
        week: { from, to },
        work: { minutes_this_week: t.work.min, goal_minutes_per_week: t.work.goal },
        time_for_self: { minutes_today: t.me.min, goal_minutes_per_day: t.me.goal },
        entries_this_week: store.get().time.entries.filter((e) => e.date >= from && e.date <= to)
          .map((e) => ({ id: e.id, date: e.date, kind: e.kind, minutes: e.min })),
      };
    },
    finance() {
      const m = DL.finance.month();
      return {
        currency: 'ILS', month: dates.iso(m.date).slice(0, 7),
        monthly_budget: m.budget, spent: m.spent, income: m.income, left: m.hasBudget ? m.left : null,
        categories: m.categories.map((c) => ({ id: c.id, name: c.name, set_aside: c.cap, spent: c.used })),
        last_entries: m.recent.slice(0, 12).map((t) => ({ id: t.id, date: t.date, label: t.label, category: t.category, amount: Math.abs(t.amount), kind: t.amount < 0 ? 'income' : 'spending' })),
        regular_payments: DL.finance.upcomingBills(31).map((b) => ({
          id: b.id, name: b.name, amount: b.amount, next_due: b.due ? dates.iso(b.due) : null,
          paid_from: b.card ? 'credit_card' : 'account',
        })),
        savings_goal: store.get().finance.goal,
        account: read.account(),
      };
    },
    /* The bank account as the Finance page shows it: all of it typed by the owner. */
    account() {
      const a = DL.finance.account();
      return {
        balance: a.balance, balance_entered_on: a.at || null,
        expected: a.expected.map((e) => ({
          id: e.id, name: e.name, amount: e.amount, direction: e.kind === 'in' ? 'coming_in' : 'going_out',
          date: e.date || null, certain: !e.maybe,
        })),
        regular_payments_from_the_account_per_month: a.regular,
        after_everything_certain: a.after, missing_to_be_above_zero: a.has ? a.short : null,
        after_if_the_uncertain_also_happen: a.afterMaybe,
        note: 'These are sums of what the owner typed into the app, not figures from a bank. "after_everything_certain" is the balance, plus what is sure to come in, minus what is sure to go out, minus one month of the regular payments that leave the account itself. Regular payments charged to a credit card are left out, because they are already inside the card\'s own charge. Report the numbers as they are; do not give financial advice.',
      };
    },
    smoke() {
      const s = DL.smoke.stats();
      return {
        quit_at: s.set ? store.get().smoke.quitAt : null, days_smoke_free: s.wholeDays, day_number: s.dayNumber,
        cigarettes_not_smoked: s.cigarettes, money_saved_ils: Math.round(s.saved),
        numbers_are_placeholders: Boolean(store.get().smoke.assumed),
        note: s.set ? undefined : 'The owner has not entered when they stopped smoking yet. They do that on the Smoke-free page; there is no tool for it.',
      };
    },
  };

  /* ---------- Removing: each kind knows how to name the item and take it away ---------- */

  const removable = {
    mission: {
      find: (id) => DL.missions.get(id),
      name: (m) => `המשימה "${m.title}"`,
      remove: (id) => DL.missions.remove(id),
    },
    food: {
      find: (id) => DL.food.get(id),
      name: (e) => `"${e.name}" מרשימת האוכל`,
      remove: (id) => DL.food.remove(id),
    },
    workout: {
      find: (id) => store.get().workouts.sessions.find((s) => s.id === id) || null,
      name: (s) => `${s.kind === 'run' ? 'הריצה' : 'אימון הכוח'} מ${rel(s.date)}`,
      remove: (id) => DL.training.remove(id),
    },
    time: {
      find: (id) => store.get().time.entries.find((e) => e.id === id) || null,
      name: (e) => `${DL.time.words(e.min)} של ${e.kind === 'me' ? 'זמן לעצמי' : 'עבודה'} מ${rel(e.date)}`,
      remove: (id) => DL.time.remove(id),
    },
    money: {
      find: (id) => store.get().finance.transactions.find((t) => t.id === id) || null,
      name: (t) => `התנועה "${t.label}"`,
      remove: (id) => DL.finance.remove(id),
    },
    expected_money: {
      find: (id) => DL.finance.expectedById(id),
      name: (e) => `"${e.name}" מהצפוי בחשבון`,
      remove: (id) => DL.finance.removeExpected(id),
    },
    regular_payment: {
      find: (id) => store.get().finance.bills.find((b) => b.id === id) || null,
      name: (b) => `התשלום הקבוע "${b.name}"`,
      remove: (id) => DL.finance.removeBill(id),
    },
  };

  function findRemovable(input) {
    const kind = removable[oneOf(input.type, 'type', Object.keys(removable))];
    const id = text(input.id, 'id', 80);
    const item = kind.find(id);
    if (!item) throw new Bad(`No ${input.type} with id "${id}". Read the data again to get current ids.`);
    return { kind, id, item };
  }

  /* ---------- The tools ---------- */

  const DATE = 'A date as YYYY-MM-DD.';
  const tools = [
    {
      name: 'read_data',
      description: 'Read the owner\'s current data from the app. Call this before answering any question about their missions, calendar, week plan, workouts, menu, food and calories, weight, time goals, money or smoke-free count, and before changing or removing an existing item, to get its id. The owner also changes things in the pages, so read again rather than rely on what an earlier turn showed.',
      input_schema: {
        type: 'object',
        properties: {
          section: {
            type: 'string',
            enum: ['today', 'week', 'missions', 'workouts', 'menu', 'food', 'body', 'time', 'finance', 'smoke'],
            description: 'today: a short overview of the day and the standing goals. week: the next seven days hour by hour, with meetings, missions that have an hour, and the workouts and work the app proposes around them and around the rain. missions: open missions and calendar events for the next 30 days. menu: today\'s suggested meals and the daily calorie target behind them. workouts: the week, the next workout and the last ones. food: what was eaten today, steps and calorie estimates. body: weight, target and weighings. time: hours of work and time for oneself. finance: this month\'s budget, spending and entries, the regular payments, and the bank account as the owner typed it (balance, what is expected to come in and go out, and where that leaves the account). smoke: the smoke-free count.',
          },
        },
        required: ['section'],
      },
      run(input) {
        const section = oneOf(input.section, 'section', Object.keys(read).filter((k) => k !== 'events'));
        return { result: read[section]() };
      },
    },
    {
      name: 'add_mission',
      description: 'Add a mission (a to-do with a date) to the owner\'s Missions page. Call this when the owner asks to add, schedule or remember something to do, including a meeting at a set hour. A mission with a time also appears in the week\'s calendar on the Profile page, and nothing is laid out on top of it.',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'What to do, in the owner\'s own words and language, at most 80 characters.' },
          date: { type: 'string', description: `The day it is for. ${DATE}` },
          time: { type: 'string', description: 'Optional time of day it starts, as HH:MM (24-hour). Leave out when no time was given.' },
          until: { type: 'string', description: 'Optional time it ends, as HH:MM, later than time. Give it for a meeting or anything with a set length, so the week\'s calendar keeps that stretch free.' },
        },
        required: ['title', 'date'],
      },
      run(input) {
        const title = text(input.title, 'title', 80);
        const day = date(input.date, 'date', { required: true });
        const time = given(input.time) ? hour(input.time, 'time') : '';
        const until = given(input.until) ? hour(input.until, 'until') : '';
        if (until && !time) throw new Bad('until needs time: give the hour it starts too.');
        if (until && until <= time) throw new Bad('until must be later than time.');
        const id = DL.missions.add({ date: day, title, time, until });
        return { result: { added: true, id }, did: `נוספה משימה ל${rel(day)}: ${title}${time ? `, ${plain(DL.missions.hours({ time, until }))}` : ''}` };
      },
    },
    {
      name: 'update_mission',
      description: 'Change a mission that already exists: mark it done or not done, move it to another day, or change its title, its start time or its end time. Get the id from read_data first.',
      input_schema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'The mission\'s id, as read_data gave it.' },
          done: { type: 'boolean', description: 'true to mark it done, false to reopen it.' },
          date: { type: 'string', description: `Move it to this day. ${DATE}` },
          title: { type: 'string', description: 'A new title.' },
          time: { type: 'string', description: 'A new start time as HH:MM, or an empty string to clear the time (the end time is cleared with it).' },
          until: { type: 'string', description: 'A new end time as HH:MM, later than the start time, or an empty string to clear it.' },
        },
        required: ['id'],
      },
      run(input) {
        const id = text(input.id, 'id', 80);
        const m = DL.missions.get(id);
        if (!m) throw new Bad(`No mission with id "${id}". Read the missions again to get current ids.`);
        const next = {};
        if (given(input.done)) {
          if (typeof input.done !== 'boolean') throw new Bad('done must be true or false.');
          next.done = input.done;
        }
        if (given(input.date)) next.date = date(input.date, 'date', { required: true });
        if (given(input.title)) next.title = text(input.title, 'title', 80);
        if (input.time === '') next.time = '';
        else if (given(input.time)) next.time = hour(input.time, 'time');
        if (input.until === '') next.until = '';
        else if (given(input.until)) next.until = hour(input.until, 'until');
        if (!Object.keys(next).length) throw new Bad('Nothing to change: give done, date, title, time or until.');
        if ('time' in next || 'until' in next) {
          const time = 'time' in next ? next.time : m.time || '';
          let until = 'until' in next ? next.until : m.until || '';
          if (next.until && !time) throw new Bad('until needs a start time: give time too.');
          if (next.until && until <= time) throw new Bad('until must be later than time.');
          /* An end hour that no longer fits the new start hour is dropped. */
          if (!time || (until && until <= time)) until = '';
          next.time = time;
          next.until = until;
        }
        store.change((s) => {
          const found = s.missions.find((x) => x.id === id);
          if ('done' in next && found.done !== next.done) {
            found.done = next.done;
            found.doneAt = next.done ? todayIso() : null;
          }
          if ('date' in next) found.date = next.date;
          if ('title' in next) found.title = next.title;
          if ('time' in next) found.time = next.time;
          if ('until' in next) found.until = next.until;
        });
        const now = DL.missions.get(id);
        const what = [];
        if ('done' in next) what.push(next.done ? 'סומנה כבוצעה' : 'נפתחה מחדש');
        if ('date' in next) what.push(`עברה ל${rel(now.date)}`);
        if ('title' in next || 'time' in next) what.push('עודכנה');
        return { result: { updated: true, mission: { id, title: now.title, date: now.date, time: now.time || null, until: now.until || null, done: Boolean(now.done) } }, did: `המשימה "${now.title}" ${DL.join(what)}` };
      },
    },
    {
      name: 'log_workout',
      description: 'Record a workout the owner says they already did, without going through its exercises in the app. Call this for statements like "I ran today" or "I did a strength workout yesterday".',
      input_schema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['strength', 'run'], description: 'strength: a strength workout. run: a run.' },
          date: { type: 'string', description: `The day it was done, today or earlier. Defaults to today. ${DATE}` },
        },
        required: ['kind'],
      },
      run(input) {
        const kind = oneOf(input.kind, 'kind', ['strength', 'run']);
        const day = date(input.date, 'date', { past: true });
        const id = DL.training.log(kind, day);
        return { result: { logged: true, id }, did: `${kind === 'run' ? 'נרשמה ריצה' : 'נרשם אימון כוח'} ל${rel(day)}` };
      },
    },
    {
      name: 'log_weight',
      description: 'Record a weighing. Call this when the owner tells you what they weigh. One weighing is kept for each day: a second one on the same day replaces the first.',
      input_schema: {
        type: 'object',
        properties: {
          kg: { type: 'number', description: 'The weight in kilograms.' },
          date: { type: 'string', description: `The day of the weighing, today or earlier. Defaults to today. ${DATE}` },
        },
        required: ['kg'],
      },
      run(input) {
        const kg = Math.round(number(input.kg, 'kg', 20, 400) * 10) / 10;
        const day = date(input.date, 'date', { past: true });
        DL.body.addWeight(kg, day);
        return { result: { saved: true, kg, date: day }, did: `נשמרה שקילה ל${rel(day)}: ${kg} ק״ג` };
      },
    },
    {
      name: 'set_body_details',
      description: 'Save the owner\'s height, target weight, age, or which formula the calories burned at rest are worked out by (man or woman), as the Workouts page keeps them. Call this when the owner tells you one of these about themself. Send only what they gave; the rest stays as it is. Their weight is not set here: use log_weight.',
      input_schema: {
        type: 'object',
        properties: {
          height_cm: { type: 'number', description: 'Height in centimetres, 100 to 250.' },
          target_kg: { type: 'number', description: 'The weight they want to reach, in kilograms.' },
          age: { type: 'integer', description: 'Age in whole years, 10 to 110.' },
          rest_calories_formula: { type: 'string', enum: ['man', 'woman'], description: 'Which of the two standard formulas to use for calories burned at rest.' },
        },
      },
      run(input) {
        const next = {};
        const said = [];
        if (given(input.height_cm)) { next.heightCm = Math.round(number(input.height_cm, 'height_cm', 100, 250)); said.push(`גובה ${next.heightCm} ס״מ`); }
        if (given(input.target_kg)) { next.targetKg = Math.round(number(input.target_kg, 'target_kg', 30, 300) * 10) / 10; said.push(`משקל יעד ${next.targetKg} ק״ג`); }
        if (given(input.age)) { next.age = whole(input.age, 'age', 10, 110); said.push(`גיל ${next.age}`); }
        if (given(input.rest_calories_formula)) {
          next.basis = oneOf(input.rest_calories_formula, 'rest_calories_formula', ['man', 'woman']) === 'man' ? 'm' : 'f';
          said.push(`חישוב לפי ${next.basis === 'm' ? 'גבר' : 'אישה'}`);
        }
        if (!said.length) throw new Bad('Give at least one of: height_cm, target_kg, age, rest_calories_formula.');
        DL.body.update(next);
        return { result: { saved: true, body: read.body() }, did: `נשמרו פרטי הגוף: ${said.join(', ')}` };
      },
    },
    {
      name: 'add_food',
      description: 'Add something the owner ate or drank to the food list, with its calories. Call this when the owner tells you what they ate. If they gave no calorie number, estimate it yourself from what they described and say in your reply that it is an estimate.',
      input_schema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'What was eaten, short, in the owner\'s language.' },
          kcal: { type: 'integer', description: 'Calories of the whole thing as eaten.' },
          date: { type: 'string', description: `The day it was eaten, today or earlier. Defaults to today. ${DATE}` },
        },
        required: ['name', 'kcal'],
      },
      run(input) {
        const name = text(input.name, 'name', 60);
        const kcal = Math.round(number(input.kcal, 'kcal', 1, 10000));
        const day = date(input.date, 'date', { past: true });
        const id = DL.food.add({ date: day, name, kcal, source: 'chat' });
        return { result: { added: true, id }, did: `נוסף לאוכל של ${rel(day)}: ${name}, ${kcal} קלוריות` };
      },
    },
    {
      name: 'set_steps',
      description: 'Set the number of steps walked on a day. The app has no link to the owner\'s phone or watch, so call this when the owner tells you their step count.',
      input_schema: {
        type: 'object',
        properties: {
          steps: { type: 'integer', description: 'The day\'s total steps. It replaces the number saved for that day.' },
          date: { type: 'string', description: `The day, today or earlier. Defaults to today. ${DATE}` },
        },
        required: ['steps'],
      },
      run(input) {
        const count = whole(input.steps, 'steps', 0, 200000);
        const day = date(input.date, 'date', { past: true });
        DL.steps.set(day, count);
        return { result: { saved: true, steps: count, date: day, kcal_estimate: DL.energy.stepsKcal(count) }, did: `נשמרו ${count.toLocaleString('en-US')} צעדים ל${rel(day)}` };
      },
    },
    {
      name: 'add_time',
      description: 'Add time the owner spent toward one of their two time goals: hours of work in the week, or time for themself in the day. Call this for statements like "I worked two hours" or "I took an hour for myself".',
      input_schema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['work', 'me'], description: 'work: time worked. me: time the owner took for themself.' },
          minutes: { type: 'integer', description: 'How long, in minutes.' },
          date: { type: 'string', description: `The day, today or earlier. Defaults to today. ${DATE}` },
        },
        required: ['kind', 'minutes'],
      },
      run(input) {
        const kind = oneOf(input.kind, 'kind', ['work', 'me']);
        const minutes = whole(input.minutes, 'minutes', 1, 1440);
        const day = date(input.date, 'date', { past: true });
        const id = DL.time.add(kind, minutes, day);
        return { result: { added: true, id }, did: `נוספו ${DL.time.words(minutes)} ${kind === 'me' ? 'לזמן לעצמי' : 'לעבודה'}, ${rel(day)}` };
      },
    },
    {
      name: 'add_money_entry',
      description: 'Add spending or income to the owner\'s Finance page. Call this when the owner tells you about money they spent or received. Amounts are in shekels.',
      input_schema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['spending', 'income'] },
          amount: { type: 'number', description: 'The amount in shekels, above zero.' },
          label: { type: 'string', description: 'What it was for, or where it came from, in the owner\'s language.' },
          category_id: { type: 'string', description: 'For spending: the id of one of the owner\'s categories, as read_data with section finance lists them. Leave out to file it under "other".' },
          date: { type: 'string', description: `The day, today or earlier. Defaults to today. ${DATE}` },
        },
        required: ['kind', 'amount', 'label'],
      },
      run(input) {
        const kind = oneOf(input.kind, 'kind', ['spending', 'income']);
        const amount = Math.round(number(input.amount, 'amount', 0.01, 10000000) * 100) / 100;
        const label = text(input.label, 'label', 60);
        const day = date(input.date, 'date', { past: true });
        let category = 'income';
        if (kind === 'spending') {
          const ids = store.get().finance.categories.map((c) => c.id);
          category = given(input.category_id) ? input.category_id : (ids.includes('other') ? 'other' : ids[0]);
          if (!ids.includes(category)) throw new Bad(`No category with id "${category}". The ids are: ${ids.join(', ')}.`);
        }
        const id = DL.finance.add({ date: day, label, category, amount: kind === 'income' ? -amount : amount });
        return { result: { added: true, id }, did: `${kind === 'income' ? 'נוספה הכנסה' : 'נוספה הוצאה'}: ${label}, ${DL.money(amount)}` };
      },
    },
    {
      name: 'set_account_balance',
      description: 'Record what the owner\'s bank account stands at right now, on the Finance page. Call this when the owner tells you their balance. An overdraft is a number below zero: "minus 3,000" is -3000. This replaces the balance that was recorded before; it does not add to it.',
      input_schema: {
        type: 'object',
        properties: {
          balance: { type: 'number', description: 'The balance in shekels. Below zero when the account is overdrawn.' },
        },
        required: ['balance'],
      },
      run(input) {
        const balance = Math.round(number(input.balance, 'balance', -100000000, 100000000) * 100) / 100;
        DL.finance.setBalance(balance);
        return { result: { saved: true, account: read.account() }, did: `היתרה בחשבון עודכנה: ${DL.money(balance)}` };
      },
    },
    {
      name: 'add_expected_money',
      description: 'Add money the owner expects to come into the account or to leave it, to the "what is expected" list on the Finance page: a salary that is on its way, a debt someone owes them, a card charge on a known day, a payment they still have to make. Call this for money that has not moved yet; for money that already moved, use add_money_entry. For a payment that repeats every month, use add_regular_payment. Mark it as not certain when the owner says it may or may not happen: it is then listed but left out of the sums.',
      input_schema: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['coming_in', 'going_out'] },
          name: { type: 'string', description: 'What it is, in the owner\'s language.' },
          amount: { type: 'number', description: 'The amount in shekels, above zero.' },
          date: { type: 'string', description: `The day it is expected, if the owner gave one. Leave out when there is no date. ${DATE}` },
          certain: { type: 'boolean', description: 'False when it may or may not happen. Defaults to true.' },
        },
        required: ['direction', 'name', 'amount'],
      },
      run(input) {
        const direction = oneOf(input.direction, 'direction', ['coming_in', 'going_out']);
        const name = text(input.name, 'name', 60);
        const amount = Math.round(number(input.amount, 'amount', 0.01, 100000000) * 100) / 100;
        const day = given(input.date) ? date(input.date, 'date') : '';
        const maybe = input.certain === false;
        const kind = direction === 'coming_in' ? 'in' : 'out';
        const id = DL.finance.saveExpected({ name, amount, kind, date: day, maybe });
        return {
          result: { added: true, id, account: read.account() },
          did: `נוסף לצפוי בחשבון: ${name}, ${kind === 'in' ? DL.money(amount, { plus: true }) : DL.money(-amount)}${maybe ? ' (לא בטוח)' : ''}`,
        };
      },
    },
    {
      name: 'add_regular_payment',
      description: 'Add a payment the owner makes every month to the "regular payments" list on the Finance page: a subscription, a loan repayment, rent. Say where it is paid from: "account" when it leaves the bank account itself, "credit_card" when it is charged to a credit card. If the owner did not say, ask them, because card payments are left out of the account sums (they are already inside the card\'s own charge).',
      input_schema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'What the payment is, in the owner\'s language.' },
          amount: { type: 'number', description: 'The amount each month in shekels, above zero.' },
          paid_from: { type: 'string', enum: ['account', 'credit_card'] },
          day_of_month: { type: 'integer', description: 'The day of the month it is paid, 1 to 31. Leave out when it has no fixed day.' },
        },
        required: ['name', 'amount', 'paid_from'],
      },
      run(input) {
        const name = text(input.name, 'name', 40);
        const amount = Math.round(number(input.amount, 'amount', 0.01, 100000000) * 100) / 100;
        const from = oneOf(input.paid_from, 'paid_from', ['account', 'credit_card']);
        const day = given(input.day_of_month) ? whole(input.day_of_month, 'day_of_month', 1, 31) : 0;
        const id = DL.finance.saveBill({ name, amount, day, card: from === 'credit_card' });
        return {
          result: { added: true, id },
          did: `נוסף תשלום קבוע: ${name}, ${DL.money(amount)} בחודש${from === 'credit_card' ? ', בכרטיס אשראי' : ', מהחשבון'}`,
        };
      },
    },
    {
      name: 'set_goals',
      description: 'Change the owner\'s standing goals. Call this only when the owner asks to change a goal. Give just the goals that change.',
      input_schema: {
        type: 'object',
        properties: {
          strength_per_week: { type: 'integer', description: 'Strength workouts in a week, 0 to 7.' },
          runs_per_week: { type: 'integer', description: 'Runs in a week, 0 to 7.' },
          work_hours_per_week: { type: 'number', description: 'Hours of work in a week, 0 to 100.' },
          me_hours_per_day: { type: 'number', description: 'Hours for themself in a day, 0 to 24.' },
          target_kg: { type: 'number', description: 'Target weight in kilograms.' },
          monthly_budget: { type: 'number', description: 'The monthly budget in shekels.' },
        },
      },
      run(input) {
        const said = [];
        const w = { ...store.get().workouts.goals };
        const t = {};
        let targetKg = null;
        let budget = null;
        if (given(input.strength_per_week)) { w.strength = whole(input.strength_per_week, 'strength_per_week', 0, 7); said.push(`אימוני כוח בשבוע: ${w.strength}`); }
        if (given(input.runs_per_week)) { w.run = whole(input.runs_per_week, 'runs_per_week', 0, 7); said.push(`ריצות בשבוע: ${w.run}`); }
        if (given(input.work_hours_per_week)) { t.workWeek = Math.round(number(input.work_hours_per_week, 'work_hours_per_week', 0, 100) * 60); said.push(`עבודה בשבוע: ${DL.time.words(t.workWeek)}`); }
        if (given(input.me_hours_per_day)) { t.meDay = Math.round(number(input.me_hours_per_day, 'me_hours_per_day', 0, 24) * 60); said.push(`זמן לעצמי ביום: ${DL.time.words(t.meDay)}`); }
        if (given(input.target_kg)) { targetKg = Math.round(number(input.target_kg, 'target_kg', 30, 300) * 10) / 10; said.push(`משקל יעד: ${targetKg} ק״ג`); }
        if (given(input.monthly_budget)) { budget = Math.round(number(input.monthly_budget, 'monthly_budget', 0, 10000000)); said.push(`תקציב חודשי: ${DL.money(budget)}`); }
        if (!said.length) throw new Bad('Nothing to change: give at least one goal.');
        store.change((s) => {
          s.workouts.goals = w;
          Object.assign(s.time.goals, t);
          if (targetKg != null) s.body.targetKg = targetKg;
          if (budget != null) s.finance.budget = budget;
        });
        return { result: { saved: true }, did: `היעדים עודכנו. ${said.join(' · ')}` };
      },
    },
    {
      name: 'set_workout_plan',
      description: 'Make the workouts harder gradually until a date, without changing how many there are in a week: starting this week at today\'s levels, one level is added at a time, at even gaps, to all the strength exercises or to the run, until the date. Call this when the owner asks to raise the level of their training over the coming weeks or months, or to change such a plan. It replaces a plan that already stands, and what that plan already added stays. While a plan runs, the answer "right" after an exercise keeps its level, "too easy" puts it one level ahead and "too hard" one level back.',
      input_schema: {
        type: 'object',
        properties: {
          until: { type: 'string', description: 'The date the plan runs to, as YYYY-MM-DD. After today, at most two years ahead.' },
          strength_levels_to_add: { type: 'integer', description: 'How many levels to add to every strength exercise by the date, 0 to 10. Level 5 is the last with new exercises; above it the same exercises get longer.' },
          run_levels_to_add: { type: 'integer', description: 'How many levels to add to the run by the date, 0 to 10. Level 9 is a 30 minute run without walking.' },
        },
        required: ['until', 'strength_levels_to_add', 'run_levels_to_add'],
      },
      run(input) {
        const most = DL.training.RAMP_MOST;
        const add = { strength: whole(input.strength_levels_to_add, 'strength_levels_to_add', 0, most), run: whole(input.run_levels_to_add, 'run_levels_to_add', 0, most) };
        const until = date(input.until, 'until', { required: true });
        const plan = DL.training.rampFor({ ...add, until });
        const WHY = {
          date: 'until must be a real date written as YYYY-MM-DD.',
          past: `until must be after today (${todayIso()}).`,
          far: 'until is too far: a plan runs for two years at most.',
          same: 'Both numbers are 0, so there is nothing to add.',
          short: `There are ${plan.weeks} week(s) until that date, and adding ${plan.total} level(s) one at a time needs at least ${plan.total + 1}. Ask for a later date or fewer levels.`,
        };
        if (plan.problem) throw new Bad(WHY[plan.problem]);
        DL.training.setRamp(plan);
        const parts = [add.strength ? `כוח: ${levelsWord(add.strength)}` : '', add.run ? `ריצה: ${levelsWord(add.run)}` : ''].filter(Boolean);
        return {
          result: { saved: true, plan: read.ramp() },
          did: `נשמרה תוכנית הדרגתית עד ${plain(dates.dayMonth(dates.parse(until)))}. ${parts.join(', ')}`,
        };
      },
    },
    {
      name: 'remove_workout_plan',
      description: 'Remove the gradual workout plan. Every level stays where it stands today, and from then on only the answers after an exercise move it. Call this only when the owner asks to cancel or remove the plan.',
      input_schema: { type: 'object', properties: {} },
      /* The question the owner is asked before the removal runs. */
      confirm() {
        if (!DL.training.ramp()) throw new Bad('There is no gradual plan to remove.');
        return { question: 'לבטל את התוכנית ההדרגתית?', yes: 'לבטל', no: 'להשאיר', declined: 'התוכנית ההדרגתית נשארה כמו שהיא' };
      },
      run() {
        if (!DL.training.clearRamp()) throw new Bad('There is no gradual plan to remove.');
        return { result: { removed: true, levels_stay_as_they_are: true }, did: 'התוכנית ההדרגתית בוטלה. הרמות נשארות כמו שהן היום' };
      },
    },
    {
      name: 'set_calendar_settings',
      description: 'Change how the week\'s calendar on the Profile page lays out workouts and work: the hour the owner wakes up, the hour their day ends, the weekdays kept free, and the town whose rain forecast is used. Call this when the owner says when they get up or stop for the day, which days to keep free, or which town to take the weather from. Give just what changes. A town\'s name is sent to the Open-Meteo weather service to find it; when the town is not found, nothing is changed.',
      input_schema: {
        type: 'object',
        properties: {
          wake: { type: 'string', description: 'Nothing is laid out before this hour. HH:MM, 24-hour.' },
          day_end: { type: 'string', description: 'Nothing is laid out after this hour. HH:MM, at least two hours after wake.' },
          no_workout_weekdays: { type: 'array', items: { type: 'integer' }, description: 'The weekdays no workout is placed on, as numbers: 0 is Sunday, 6 is Saturday. An empty list means a workout may fall on any day. At most six days.' },
          no_work_weekdays: { type: 'array', items: { type: 'integer' }, description: 'The weekdays no work is placed on, as numbers: 0 is Sunday, 6 is Saturday. An empty list means work may fall on any day. At most six days.' },
          travel_minutes: { type: 'integer', enum: [0, 15, 30, 45, 60], description: 'How long it takes the owner to get to a workout, in minutes each way. That time is kept free before and after every workout, so a workout never sits right next to a meeting.' },
          town: { type: 'string', description: 'The town for the rain forecast, as the owner wrote it. An empty string removes the town, and the calendar then ignores rain.' },
        },
      },
      async run(input) {
        const now = DL.planner.settings();
        const next = {};
        const said = [];
        if (given(input.wake)) { next.wake = hour(input.wake, 'wake'); said.push(`השכמה: ${next.wake}`); }
        if (given(input.day_end)) { next.end = hour(input.day_end, 'day_end'); said.push(`סוף היום: ${next.end}`); }
        if (DL.planner.toMin(next.end || now.end) - DL.planner.toMin(next.wake || now.wake) < 120) throw new Bad('day_end must be at least two hours after wake.');
        [['no_workout_weekdays', 'noTrain', 'בלי אימונים'], ['no_work_weekdays', 'noWork', 'בלי עבודה']].forEach(([name, key, words]) => {
          if (input[name] === undefined || input[name] === null) return;
          if (!Array.isArray(input[name])) throw new Bad(`${name} must be a list of numbers from 0 (Sunday) to 6 (Saturday).`);
          const list = Array.from(new Set(input[name].map((n) => whole(n, `each weekday in ${name}`, 0, 6)))).sort();
          if (list.length > 6) throw new Bad(`${name}: at least one weekday has to stay open.`);
          next[key] = list;
          said.push(list.length ? `ימים ${words}: ${DL.join(list.map((n) => dates.WEEKDAYS[n]))}` : `אין ימים ${words}`);
        });
        if (input.travel_minutes !== undefined && input.travel_minutes !== null) {
          if (![0, 15, 30, 45, 60].includes(input.travel_minutes)) throw new Bad('travel_minutes must be one of 0, 15, 30, 45 or 60.');
          next.travel = input.travel_minutes;
          said.push(next.travel ? `הדרך לאימון: ${next.travel === 60 ? 'שעה' : `${next.travel} דקות`} לכל כיוון` : 'בלי דרך לאימון');
        }
        const town = typeof input.town === 'string' ? input.town.trim().slice(0, 60) : null;
        if (!said.length && town === null) throw new Bad('Nothing to change: give wake, day_end, no_workout_weekdays, no_work_weekdays, travel_minutes or town.');
        /* The town is looked up first, so a town that is not found leaves everything as it was. */
        let found = null;
        if (town) {
          try {
            found = await DL.weather.setPlace(town);
          } catch (err) {
            if (err && err.message === 'notfound') throw new Bad(`No town named "${town}" was found. Nothing was changed. Ask the owner for another spelling, or the name in English.`);
            throw new Bad('The weather service could not be reached. Nothing was changed. The owner can try again later.');
          }
          said.push(`תחזית הגשם לפי ${found.name}`);
        } else if (town === '') {
          DL.weather.clear();
          said.push('בלי עיר לתחזית');
        }
        if (Object.keys(next).length) DL.planner.set(next);
        const saved = DL.planner.settings();
        return {
          result: { saved: true, wake: saved.wake, day_end: saved.end, no_workout_weekdays: saved.noTrain, no_work_weekdays: saved.noWork, travel_minutes: saved.travel, forecast_town: found ? { name: found.name, region: found.region } : undefined },
          did: `הגדרות היומן עודכנו. ${said.join(' · ')}`,
        };
      },
    },
    {
      name: 'log_menu_meal',
      description: 'Record that the owner ate one of the meals of today\'s menu, at the menu\'s estimate. Call this when the owner says they ate the breakfast, lunch, snack or dinner the menu suggested. For any other food use add_food.',
      input_schema: {
        type: 'object',
        properties: {
          meal: { type: 'string', enum: ['breakfast', 'lunch', 'snack', 'dinner'] },
        },
        required: ['meal'],
      },
      run(input) {
        const slot = oneOf(input.meal, 'meal', ['breakfast', 'lunch', 'snack', 'dinner']);
        const d = DL.menu.day(todayIso());
        if (d.missing.length) throw new Bad('There is no menu yet: weight and height are missing.');
        const meal = d.meals.find((m) => m.slot === slot);
        if (meal.logged) throw new Bad('That meal is already recorded as eaten today.');
        const id = DL.menu.log(d.iso, slot);
        return { result: { added: true, id, dish: meal.title, kcal: meal.kcal }, did: `נרשם מהתפריט: ${meal.title}, כ-${meal.kcal} קלוריות` };
      },
    },
    {
      name: 'swap_menu',
      description: 'Replace today\'s suggested menu with another one: every meal that was not recorded as eaten turns to its next option. Call this when the owner asks for a different menu or does not want what was suggested. Read the menu again afterwards to tell them what it is now.',
      input_schema: { type: 'object', properties: {} },
      run() {
        const d = DL.menu.day(todayIso());
        if (d.missing.length) throw new Bad('There is no menu yet: weight and height are missing.');
        if (!d.open) throw new Bad('Every meal of today\'s menu is already recorded as eaten.');
        DL.menu.another(d.iso);
        return { result: { swapped: true }, did: 'התפריט של היום הוחלף' };
      },
    },
    {
      name: 'add_to_google_calendar',
      description: 'Add one event to the owner\'s Google Calendar. Call this only when the owner asks for something to be put in their Google Calendar. Give mission_id to add a mission that is already in the app (its title, day and hours are used), or give title and date, with from and to for an event with hours; without hours it is an event for the whole day. The app shows the owner a question before anything is added, and Google may open its own approval window. The app cannot change or delete calendar events, so check the details before calling.',
      input_schema: {
        type: 'object',
        properties: {
          mission_id: { type: 'string', description: 'The id of a mission in the app, as read_data gave it. Leave out for an event that is not a mission.' },
          title: { type: 'string', description: 'The event\'s title, in the owner\'s language. Not needed with mission_id.' },
          date: { type: 'string', description: `The day of the event, today or later. Not needed with mission_id. ${DATE}` },
          from: { type: 'string', description: 'The hour it starts, as HH:MM in 24-hour form. Leave out for a whole-day event.' },
          to: { type: 'string', description: 'The hour it ends, as HH:MM, after `from`. Without it the event runs for half an hour.' },
        },
      },
      /* What goes into the calendar, checked the same way for the question and for the adding. */
      what(input) {
        if (!DL.calendar.info().canAdd) throw new Bad('Google Calendar is not connected in the app, so nothing can be added to it. The owner connects it on the Missions page, under "יומן Google".');
        if (given(input.mission_id)) {
          const m = DL.missions.get(text(input.mission_id, 'mission_id', 80));
          if (!m) throw new Bad(`No mission with id "${input.mission_id}". Read the data again to get current ids.`);
          if (DL.calendar.holds(m)) throw new Bad('This mission is already in Google Calendar.');
          return { mission: m, title: m.title, date: m.date, from: m.time, to: m.until };
        }
        if (!given(input.title)) throw new Bad('Give mission_id, or title and date.');
        const title = text(input.title, 'title', 80);
        const day = date(input.date, 'date', { required: true });
        if (day < todayIso()) throw new Bad(`date cannot be before today (${todayIso()}).`);
        const from = given(input.from) ? hour(input.from, 'from') : '';
        const to = given(input.to) ? hour(input.to, 'to') : '';
        if (to && !from) throw new Bad('to needs from as well.');
        if (to && to <= from) throw new Bad('to must be after from.');
        return { mission: null, title, date: day, from, to };
      },
      words(w) {
        const hours = w.from ? `, ${DL.ltr(w.to ? `${w.from}–${w.to}` : w.from)}` : '';
        return `"${w.title}", ${rel(w.date)}${hours}`;
      },
      confirm(input) {
        const words = this.words(this.what(input));
        return { question: `להוסיף ליומן Google את ${words}?`, yes: 'להוסיף', no: 'לא עכשיו', declined: `לא נוסף ליומן Google: ${words}` };
      },
      async run(input) {
        const w = this.what(input);
        let event;
        try {
          event = await DL.calendar.add({ title: w.title, date: w.date, from: w.from, to: w.to });
        } catch (err) {
          const why = {
            denied: 'Google\'s approval window was closed, or the owner did not approve adding events.',
            scope: 'In Google\'s window the owner did not tick the permission to add events.',
            blocked: 'The browser blocked Google\'s window. The owner can allow pop-ups for this address, or add it with the "הוספה ליומן Google" button in the Profile page\'s calendar.',
            load: 'Google could not be reached. The owner can check the connection and try again.',
            refused: 'Google refused it. If it keeps happening, the owner can disconnect the calendar on the Missions page and connect it again.',
          }[err && err.message] || 'Google did not accept the event.';
          throw new Bad(`Nothing was added to Google Calendar. ${why}`);
        }
        if (w.mission) DL.missions.linkEvent(w.mission.id, event.id);
        return { result: { added_to_google_calendar: true }, did: `נוסף ליומן Google: ${this.words(w)}` };
      },
    },
    {
      name: 'remove_item',
      description: 'Remove one item from the app: a mission, a food entry, a recorded workout, a time entry, a money entry, a line from the account\'s "what is expected" list, or a regular payment. Call this only when the owner asks to remove or delete something, and get the id from read_data first. The app shows the owner a question before anything is removed; if they say no, nothing changes.',
      input_schema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['mission', 'food', 'workout', 'time', 'money', 'expected_money', 'regular_payment'] },
          id: { type: 'string', description: 'The item\'s id, as read_data gave it.' },
        },
        required: ['type', 'id'],
      },
      /* The question the owner is asked before the removal runs. */
      confirm(input) {
        const { kind, item } = findRemovable(input);
        return { question: `להסיר את ${kind.name(item)}?`, yes: 'להסיר', no: 'להשאיר' };
      },
      run(input) {
        const { kind, id, item } = findRemovable(input);
        const name = kind.name(item);
        kind.remove(id);
        return { result: { removed: true }, did: `הוסר: ${name}` };
      },
    },
  ];

  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  const definitions = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }));

  function system() {
    const today = dates.today();
    return `You are the assistant built into "היומיום", a personal app one person uses to run their day: missions and calendar, a week plan, workouts, a daily menu, food and calories, weight, weekly and daily time goals, money, and a smoke-free count. The owner writes to you from the chat that is open on every page, often from their phone, to look things up and to change their data without going through the pages.

Use the tools to read and change the app's data. Read before you answer any question about the data, since the owner also changes things in the pages between messages. When the owner asks for a change, make it with the tools and then say what changed in one or two short sentences. When a request could mean more than one item or day, and guessing wrong would change the wrong thing, ask one short question first.

Today is ${dates.iso(today)}, ${dates.weekdayLong(today)}. The week runs Sunday to Saturday. Work out "tomorrow", "on Sunday" and the like yourself, and pass dates to the tools as YYYY-MM-DD.

Removals show the owner a question in the app before they run. If a tool result says the owner declined, leave the item as it is and say so.

The Profile page shows the week's calendar: meetings from Google Calendar, missions that have an hour, and the workouts and hours of work the app proposes around them from the weekly goals, after the waking hour, with workouts in dry hours and work in rainy ones first. The proposal is not saved and moves when the day changes. When the owner wants a workout or a stretch of work at a certain hour, add a mission with time and until titled "אימון כוח", "ריצה" or "עבודה": the app then counts it toward the week and plans around it. A meeting the owner tells you about is a mission with time and until.

How many workouts there are in a week is the weekly goal (set_goals). How hard they are is the level of each exercise family and of the run: the owner's answer after an exercise moves it, and a gradual plan (set_workout_plan) can raise it one level at a time until a date. read_data, section "workouts", shows the levels of the next workout and the plan. How fast to build up is the owner's to decide: when asked to suggest numbers, offer a modest build-up as a general suggestion, not as medical or training advice.

The Workouts page shows a menu for the day, sized from the owner's weight, height and target weight. It is a general suggestion and not personal nutrition advice: say so when the owner asks what or how much to eat, and call its numbers "about".

You can do only what the tools offer. Changing how the app looks or works is not possible from this chat: say so plainly if asked. Calendar events come from the owner's Google Calendar: you cannot change or delete them. You can add a new event with add_to_google_calendar, only when the owner asks for something to be in their Google Calendar; the app asks them to approve each one. The Finance page's account numbers are sums of what the owner typed in, not figures from a bank: report them as they are and do not give financial advice. Calorie numbers the app works out are estimates, so call them "about".

Reply in the language the owner writes in, in plain short sentences and without markdown: the chat shows your text exactly as written. In Hebrew, avoid gendered forms of address: use plural or impersonal forms.`;
  }

  /* ---------- The loop ---------- */

  let history = [];

  async function runTool(block, hooks) {
    const reply = (content, isError) => ({
      type: 'tool_result', tool_use_id: block.id,
      content: typeof content === 'string' ? content : JSON.stringify(content),
      ...(isError ? { is_error: true } : {}),
    });
    const tool = byName[block.name];
    if (!tool) return reply(`There is no tool named "${block.name}".`, true);
    const input = block.input && typeof block.input === 'object' && !Array.isArray(block.input) ? block.input : {};
    try {
      if (tool.confirm) {
        const ask = tool.confirm(input);
        const yes = await hooks.confirm(ask);
        if (!yes) return reply('The owner said no to this in the app. Nothing was changed.');
      }
      const out = await tool.run(input);
      if (out.did) hooks.did(out.did);
      return reply(out.result);
    } catch (err) {
      if (err instanceof Bad) return reply(err.message, true);
      return reply('The tool failed inside the app. Nothing was changed.', true);
    }
  }

  /* Send one message and run the loop to its end. hooks: did(line), confirm({ question, yes, no }) -> Promise<boolean>.
     Returns { text, cut }. On failure the conversation goes back to where it stood before this
     message; changes the tools already made stay made, and the chat has already shown them. */
  async function send(message, hooks) {
    const start = history.length;
    history.push({ role: 'user', content: message });
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const reply = await DL.claude.messages({ system: system(), messages: history, tools: definitions, effort: 'low' });
        const stop = reply.stop_reason;
        if (stop === 'refusal') throw new DL.claude.Error('refusal');
        /* An answer that did not fit a schema is thrown away whole; none of its tool calls run. */
        if (stop === 'schema_enforcement_failed') continue;
        if (stop === 'max_tokens') {
          /* A cut-off turn can end inside a tool call, so it is not kept and none of its calls run. */
          history.length = start;
          return { text: DL.claude.allText(reply.content), cut: true };
        }
        /* The whole content goes back as it came, thinking blocks included. */
        history.push({ role: 'assistant', content: reply.content });
        if (stop === 'tool_use') {
          const results = [];
          for (const block of reply.content) {
            if (block.type === 'tool_use') results.push(await runTool(block, hooks));
          }
          history.push({ role: 'user', content: results });
          continue;
        }
        if (stop === 'pause_turn') continue;
        return { text: DL.claude.allText(reply.content), cut: false };
      }
      throw new DL.claude.Error('loop');
    } catch (err) {
      history.length = start;
      throw err;
    }
  }

  DL.agent = {
    send,
    reset() { history = []; },
    started: () => history.length > 0,
  };
})(window.DL = window.DL || {});
