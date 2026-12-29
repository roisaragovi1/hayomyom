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
        missions_today: DL.missions.on(iso).map((m) => ({ id: m.id, title: m.title, time: m.time || null, done: Boolean(m.done) })),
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
        const list = DL.missions.on(iso).map((m) => ({ id: m.id, title: m.title, time: m.time || null, done: Boolean(m.done) }));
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
        last_workouts: DL.workouts.history(8).map((s) => ({ id: s.id, date: s.date, kind: s.kind })),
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
        weighings: b.list.slice(-10),
        note: 'A null value has not been entered yet. Height is entered on the Workouts page; there is no tool for it.',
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
        regular_bills: DL.finance.upcomingBills(31).map((b) => ({ name: b.name, amount: b.amount, due: dates.iso(b.due) })),
        savings_goal: store.get().finance.goal,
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
      description: 'Read the owner\'s current data from the app. Call this before answering any question about their missions, calendar, workouts, food and calories, weight, time goals, money or smoke-free count, and before changing or removing an existing item, to get its id. The owner also changes things in the pages, so read again rather than rely on what an earlier turn showed.',
      input_schema: {
        type: 'object',
        properties: {
          section: {
            type: 'string',
            enum: ['today', 'missions', 'workouts', 'food', 'body', 'time', 'finance', 'smoke'],
            description: 'today: a short overview of the day and the standing goals. missions: open missions and calendar events for the next 30 days. workouts: the week, the next workout and the last ones. food: what was eaten today, steps and calorie estimates. body: weight, target and weighings. time: hours of work and time for oneself. finance: this month\'s budget, spending and entries. smoke: the smoke-free count.',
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
      description: 'Add a mission (a to-do with a date) to the owner\'s Missions page. Call this when the owner asks to add, schedule or remember something to do.',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'What to do, in the owner\'s own words and language, at most 80 characters.' },
          date: { type: 'string', description: `The day it is for. ${DATE}` },
          time: { type: 'string', description: 'Optional time of day as HH:MM (24-hour). Leave out when no time was given.' },
        },
        required: ['title', 'date'],
      },
      run(input) {
        const title = text(input.title, 'title', 80);
        const day = date(input.date, 'date', { required: true });
        let time = '';
        if (given(input.time)) {
          if (typeof input.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new Bad('time must be HH:MM in 24-hour form.');
          time = input.time;
        }
        const id = DL.missions.add({ date: day, title, time });
        return { result: { added: true, id }, did: `נוספה משימה ל${rel(day)}: ${title}${time ? `, ${time}` : ''}` };
      },
    },
    {
      name: 'update_mission',
      description: 'Change a mission that already exists: mark it done or not done, move it to another day, or change its title or time. Get the id from read_data first.',
      input_schema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'The mission\'s id, as read_data gave it.' },
          done: { type: 'boolean', description: 'true to mark it done, false to reopen it.' },
          date: { type: 'string', description: `Move it to this day. ${DATE}` },
          title: { type: 'string', description: 'A new title.' },
          time: { type: 'string', description: 'A new time as HH:MM, or an empty string to clear the time.' },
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
        else if (given(input.time)) {
          if (typeof input.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new Bad('time must be HH:MM in 24-hour form, or an empty string.');
          next.time = input.time;
        }
        if (!Object.keys(next).length) throw new Bad('Nothing to change: give done, date, title or time.');
        store.change((s) => {
          const found = s.missions.find((x) => x.id === id);
          if ('done' in next && found.done !== next.done) {
            found.done = next.done;
            found.doneAt = next.done ? todayIso() : null;
          }
          if ('date' in next) found.date = next.date;
          if ('title' in next) found.title = next.title;
          if ('time' in next) found.time = next.time;
        });
        const now = DL.missions.get(id);
        const what = [];
        if ('done' in next) what.push(next.done ? 'סומנה כבוצעה' : 'נפתחה מחדש');
        if ('date' in next) what.push(`עברה ל${rel(now.date)}`);
        if ('title' in next || 'time' in next) what.push('עודכנה');
        return { result: { updated: true, mission: { id, title: now.title, date: now.date, time: now.time || null, done: Boolean(now.done) } }, did: `המשימה "${now.title}" ${DL.join(what)}` };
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
      name: 'remove_item',
      description: 'Remove one item from the app: a mission, a food entry, a recorded workout, a time entry or a money entry. Call this only when the owner asks to remove or delete something, and get the id from read_data first. The app shows the owner a question before anything is removed; if they say no, nothing changes.',
      input_schema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['mission', 'food', 'workout', 'time', 'money'] },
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
    return `You are the assistant built into "היומיום", a personal app one person uses to run their day: missions and calendar, workouts, food and calories, weight, weekly and daily time goals, money, and a smoke-free count. The owner writes to you from the chat that is open on every page, often from their phone, to look things up and to change their data without going through the pages.

Use the tools to read and change the app's data. Read before you answer any question about the data, since the owner also changes things in the pages between messages. When the owner asks for a change, make it with the tools and then say what changed in one or two short sentences. When a request could mean more than one item or day, and guessing wrong would change the wrong thing, ask one short question first.

Today is ${dates.iso(today)}, ${dates.weekdayLong(today)}. The week runs Sunday to Saturday. Work out "tomorrow", "on Sunday" and the like yourself, and pass dates to the tools as YYYY-MM-DD.

Removals show the owner a question in the app before they run. If a tool result says the owner declined, leave the item as it is and say so.

You can do only what the tools offer. Changing how the app looks or works is not possible from this chat: say so plainly if asked. Calendar events come from the owner's Google Calendar and can only be read. Calorie numbers the app works out are estimates, so call them "about".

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
      const out = tool.run(input);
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
