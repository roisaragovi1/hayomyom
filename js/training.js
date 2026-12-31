/* The training plan: what a strength workout and a run are made of, and how they get harder.
   Equipment is what the owner has: a resistance band, and a park with a pull-up bar and parallel bars.

   Two ladders work together.
   - Inside an exercise: three rounds, each a little longer than the one before ("4 · 6 · 8").
   - Across workouts: every family of exercises has levels. After the ladder the owner says how it
     felt, and that answer moves the level up, keeps it, or moves it down.
   Each level has two exercises that take turns, so two workouts in a row are never the same.

   A gradual plan can set the pace instead: until a date of the owner's choosing it adds one level
   at a time, at even gaps. The answers still move a level up or down around it. */
(function (DL) {
  'use strict';

  const { store, dates } = DL;

  /* unit: reps | side (reps for each side) | sec | sec-side */
  const ex = (id, name, steps, unit, how) => ({ id, name, steps, unit, how });

  const LIBRARY = {
    pull: {
      name: 'משיכה',
      levels: [
        [
          ex('band-row', 'חתירה עם גומיה', [8, 10, 12], 'reps', 'הגומיה כרוכה סביב עמוד בגובה החזה. מושכים את המרפקים לאחור עד שהידיים ליד הצלעות.'),
          ex('active-hang', 'תלייה פעילה על המתח', [10, 15, 20], 'sec', 'תלויים בידיים ישרות ומושכים רק את הכתפיים למטה, בלי לכופף את המרפקים.'),
        ],
        [
          ex('row-high', 'חתירה אוסטרלית גבוהה', [5, 7, 9], 'reps', 'אוחזים במוט נמוך או במקבילים, הגוף באלכסון והעקבים על הקרקע. מושכים את החזה אל המוט.'),
          ex('band-pulldown', 'משיכת גומיה מלמעלה', [8, 10, 12], 'reps', 'הגומיה קשורה למתח. בכריעה על הברכיים מושכים אותה אל החזה העליון.'),
        ],
        [
          ex('band-pullup', 'מתח עם גומיה', [2, 3, 5], 'reps', 'הגומיה קשורה למתח וכף הרגל בתוכה. עולים עד שהסנטר מעל המוט ויורדים בשליטה.'),
          ex('row-low', 'חתירה אוסטרלית נמוכה', [5, 7, 9], 'reps', 'כמו החתירה האוסטרלית, אבל הגוף כמעט מקביל לקרקע.'),
        ],
        [
          ex('negative-pullup', 'ירידה איטית מהמתח', [1, 2, 3], 'reps', 'קופצים למצב שבו הסנטר מעל המוט, ויורדים לאט במשך 5 שניות.'),
          ex('band-chinup', 'מתח באחיזה הפוכה עם גומיה', [3, 4, 6], 'reps', 'כפות הידיים פונות אל הפנים, כף הרגל בגומיה. עולים עד שהסנטר מעל המוט.'),
        ],
        [
          ex('chinup', 'מתח באחיזה הפוכה', [1, 2, 3], 'reps', 'כפות הידיים פונות אל הפנים. מתלייה מלאה עד שהסנטר מעל המוט.'),
          ex('pullup', 'מתח מלא', [1, 2, 3], 'reps', 'אחיזה מעט רחבה מהכתפיים. מתלייה מלאה עד שהסנטר מעל המוט, בלי תנופה.'),
        ],
      ],
    },
    push: {
      name: 'דחיפה',
      levels: [
        [
          ex('incline-pushup', 'שכיבות סמיכה בשיפוע', [6, 8, 10], 'reps', 'הידיים על ספסל או על מוט המקבילים, הגוף ישר כמו קרש. מורידים את החזה אל הידיים.'),
          ex('band-press', 'לחיצת חזה עם גומיה', [8, 10, 12], 'reps', 'הגומיה עוברת מאחורי הגב. דוחפים את הידיים קדימה עד יישור.'),
        ],
        [
          ex('knee-pushup', 'שכיבות סמיכה על הברכיים', [6, 8, 10], 'reps', 'הברכיים על הקרקע, קו ישר מהברכיים עד הכתפיים. יורדים עד שהחזה כמעט נוגע.'),
          ex('support-hold', 'תמיכה על המקבילים', [10, 15, 20], 'sec', 'ידיים ישרות על המקבילים, הכתפיים רחוקות מהאוזניים, הרגליים באוויר.'),
        ],
        [
          ex('pushup', 'שכיבות סמיכה', [4, 6, 8], 'reps', 'ידיים מתחת לכתפיים, הגוף ישר. יורדים עד שהחזה כמעט נוגע בקרקע.'),
          ex('band-overhead', 'לחיצת כתפיים עם גומיה', [8, 10, 12], 'reps', 'עומדים על הגומיה, הידיים בגובה הכתפיים. דוחפים למעלה עד יישור.'),
        ],
        [
          ex('negative-dip', 'ירידה איטית במקבילים', [2, 3, 4], 'reps', 'מתחילים בתמיכה בידיים ישרות, ויורדים לאט במשך 4 שניות עד זווית ישרה במרפק.'),
          ex('band-pushup', 'שכיבות סמיכה נגד גומיה', [4, 6, 8], 'reps', 'הגומיה עוברת על הגב ומוחזקת בכפות הידיים. שכיבת סמיכה רגילה נגד ההתנגדות.'),
        ],
        [
          ex('dip', 'מקבילים', [2, 3, 5], 'reps', 'יורדים עד זווית ישרה במרפק ועולים ליישור מלא, בלי להתנדנד.'),
          ex('decline-pushup', 'שכיבות סמיכה ברגליים מורמות', [4, 6, 8], 'reps', 'כפות הרגליים על ספסל, הידיים על הקרקע.'),
        ],
      ],
    },
    legs: {
      name: 'רגליים',
      levels: [
        [
          ex('squat', 'סקוואט', [8, 10, 12], 'reps', 'רגליים ברוחב הכתפיים. יורדים כמו לישיבה על כיסא, הברכיים בכיוון האצבעות.'),
          ex('glute-bridge', 'גשר ישבן', [8, 10, 12], 'reps', 'שוכבים על הגב, כפות הרגליים על הקרקע. מרימים את האגן עד קו ישר מהכתפיים לברכיים.'),
        ],
        [
          ex('band-squat', 'סקוואט עם גומיה', [8, 10, 12], 'reps', 'עומדים על הגומיה ומחזיקים אותה בגובה הכתפיים. סקוואט רגיל נגד ההתנגדות.'),
          ex('reverse-lunge', 'מכרע לאחור', [5, 6, 8], 'side', 'צעד גדול לאחור, שתי הברכיים מתכופפות, וחוזרים לעמידה.'),
        ],
        [
          ex('step-up', 'עליות על ספסל', [6, 8, 10], 'side', 'רגל אחת על הספסל. עולים לעמידה מלאה ויורדים לאט.'),
          ex('band-deadlift', 'דדליפט עם גומיה', [8, 10, 12], 'reps', 'עומדים על הגומיה ואוחזים בה. מתכופפים מהאגן בגב ישר, ומתיישרים.'),
        ],
        [
          ex('split-squat', 'סקוואט בולגרי', [4, 6, 8], 'side', 'כף הרגל האחורית על ספסל. יורדים על הרגל הקדמית עד שהירך מקבילה לקרקע.'),
          ex('walking-lunge', 'מכרעים בהליכה', [6, 8, 10], 'side', 'צעד קדימה, ירידה, והרגל האחורית ממשיכה ישר לצעד הבא.'),
        ],
        [
          ex('jump-squat', 'סקוואט בקפיצה', [5, 7, 9], 'reps', 'סקוואט רגיל שמסתיים בקפיצה. נוחתים רך, ישר לחזרה הבאה.'),
          ex('bench-pistol', 'סקוואט על רגל אחת לספסל', [3, 4, 5], 'side', 'יושבים לאט על הספסל על רגל אחת, וקמים עם אותה רגל.'),
        ],
      ],
    },
    core: {
      name: 'ליבה',
      levels: [
        [
          ex('plank', 'פלאנק', [15, 20, 25], 'sec', 'האמות על הקרקע, הגוף ישר מהראש עד העקבים, הבטן אסופה.'),
          ex('dead-bug', 'חיפושית', [4, 6, 8], 'side', 'שוכבים על הגב, ידיים ורגליים באוויר. מורידים לאט יד ורגל נגדית, והגב התחתון נשאר צמוד לקרקע.'),
        ],
        [
          ex('side-plank', 'פלאנק צד', [10, 15, 20], 'sec-side', 'אמה אחת על הקרקע, הגוף בקו ישר על הצד.'),
          ex('band-hold', 'לחיצה נגד סיבוב עם גומיה', [6, 8, 10], 'side', 'הגומיה קשורה לעמוד בצד הגוף. דוחפים את הידיים קדימה מהחזה, בלי לתת לגוף להסתובב.'),
        ],
        [
          ex('lying-leg-raise', 'הרמות רגליים בשכיבה', [6, 8, 10], 'reps', 'שוכבים על הגב. מרימים רגליים ישרות עד מעל האגן, ומורידים לאט בלי לגעת בקרקע.'),
          ex('mountain-climber', 'מטפסי הרים', [10, 15, 20], 'sec', 'ממצב שכיבת סמיכה מושכים ברך אל החזה לסירוגין, בקצב.'),
        ],
        [
          ex('support-knee-raise', 'הרמות ברכיים במקבילים', [4, 6, 8], 'reps', 'בתמיכה על המקבילים בידיים ישרות. מרימים את הברכיים עד גובה האגן.'),
          ex('shoulder-tap', 'פלאנק עם נגיעות כתף', [8, 12, 16], 'reps', 'ממצב שכיבת סמיכה נוגעים בכתף הנגדית לסירוגין, והאגן לא זז.'),
        ],
        [
          ex('hanging-knee-raise', 'הרמות ברכיים בתלייה', [4, 6, 8], 'reps', 'תלויים על המתח. מרימים את הברכיים עד גובה האגן, בלי להתנדנד.'),
          ex('tuck-hold', 'ישיבה באוויר במקבילים', [6, 8, 10], 'sec', 'בתמיכה על המקבילים, הברכיים מקופלות אל החזה ומוחזקות באוויר.'),
        ],
      ],
    },
    pulse: {
      name: 'דופק',
      levels: [
        [
          ex('jacks', 'קפיצות פיסוק', [15, 20, 25], 'sec', 'קופצים לפיסוק עם הידיים מעל הראש, וחוזרים.'),
          ex('bear-crawl', 'הליכת דוב', [10, 15, 20], 'sec', 'על כפות הידיים והרגליים, הברכיים קרוב לקרקע. מתקדמים קדימה ואחורה.'),
        ],
        [
          ex('high-knees', 'ריצה במקום בברכיים גבוהות', [15, 20, 25], 'sec', 'ריצה במקום, הברכיים עולות עד גובה האגן.'),
          ex('dead-hang', 'תלייה על המתח', [10, 15, 20], 'sec', 'תלויים בידיים ישרות, אחיזה חזקה וכתפיים פעילות.'),
        ],
        [
          ex('step-burpee', 'ברפי בלי קפיצה', [3, 5, 7], 'reps', 'מעמידה: ידיים לקרקע, צעד לאחור לפלאנק, צעד חזרה ועמידה.'),
          ex('bar-walk', 'הליכה על המקבילים', [10, 15, 20], 'sec', 'בתמיכה בידיים ישרות מתקדמים לאורך המקבילים, יד אחרי יד.'),
        ],
        [
          ex('burpee', 'ברפי', [4, 6, 8], 'reps', 'ידיים לקרקע, קפיצה לאחור לפלאנק, קפיצה חזרה וקפיצה למעלה.'),
          ex('band-run', 'ריצה במקום נגד גומיה', [15, 20, 25], 'sec', 'הגומיה סביב המותניים וקשורה לעמוד. רצים במקום נגד המשיכה.'),
        ],
        [
          ex('burpee-pushup', 'ברפי עם שכיבת סמיכה', [4, 6, 8], 'reps', 'ברפי, ובמצב הפלאנק מוסיפים שכיבת סמיכה אחת.'),
          ex('skater', 'קפיצות מחליק', [20, 25, 30], 'sec', 'קופצים הצידה מרגל לרגל, ונוחתים רך על רגל אחת.'),
        ],
      ],
    },
  };

  /* A run for someone starting out: running and walking take turns, and the running part grows. */
  const RUNS = [
    { text: '8 סבבים: דקה ריצה קלה, ואחריה 2 דקות הליכה', minutes: 24 },
    { text: '6 סבבים: 2 דקות ריצה, ואחריהן 2 דקות הליכה', minutes: 24 },
    { text: '5 סבבים: 3 דקות ריצה, ואחריהן 2 דקות הליכה', minutes: 25 },
    { text: '4 סבבים: 5 דקות ריצה, ואחריהן 2 דקות הליכה', minutes: 28 },
    { text: '3 סבבים: 8 דקות ריצה, ואחריהן 2 דקות הליכה', minutes: 30 },
    { text: '2 סבבים: 12 דקות ריצה, ואחריהן 2 דקות הליכה', minutes: 28 },
    { text: '20 דקות ריצה רצופה', minutes: 20 },
    { text: '25 דקות ריצה רצופה', minutes: 25 },
    { text: '30 דקות ריצה רצופה', minutes: 30 },
  ];

  const FAMILIES = ['pull', 'push', 'legs', 'core', 'pulse'];
  /* The three big movements change places from workout to workout; core and pulse close it. */
  const ORDERS = [['pull', 'push', 'legs'], ['legs', 'pull', 'push'], ['push', 'legs', 'pull']];
  const EFFORTS = [{ value: 'easy', label: 'קל מדי' }, { value: 'ok', label: 'מתאים' }, { value: 'hard', label: 'קשה מדי' }];
  /* "Right" this many times in a row also moves a level up. */
  const STEADY = 3;
  const STRENGTH_MINUTES = 40;
  const WARM_UP = 5;

  /* ---- A gradual plan: workouts.ramp = { until, steps: [{ from, strength, run }] } ----
     Each step is the Sunday a rise starts on, with the levels the plan has added by then, to every
     strength family and to the run. The first step is the week the plan was made in: 0 and 0.
     What the plan added is never written into `levels`. A family's level is its own level plus the
     plan's part, so the save does not change on the day a rise starts, and two devices cannot
     disagree about it. The key is there only while a plan is. */
  const RAMP_WEEKS = 104;
  /* The most levels one plan adds to strength, or to the run. */
  const RAMP_MOST = 10;
  const kindOf = (family) => (family === 'run' ? 'run' : 'strength');
  const weekNow = () => dates.iso(dates.startOfWeek(dates.today()));

  /* The levels the plan has added to this family by now. */
  function liftIn(w, family) {
    if (!w.ramp) return 0;
    const week = weekNow();
    let at = null;
    w.ramp.steps.forEach((step) => { if (step.from <= week) at = step; });
    return at ? at[kindOf(family)] : 0;
  }
  /* The family's own level, which the answers move. Under a plan it may stand below 1. */
  function ownIn(w, family) {
    const value = Math.round(Number(w.levels[family]));
    return Number.isFinite(value) && w.levels[family] != null ? value : 1;
  }
  const levelIn = (w, family) => Math.max(1, ownIn(w, family) + liftIn(w, family));
  const level = (family) => levelIn(store.get().workouts, family);
  /* A plan sets the pace until its date has passed. */
  const pacing = () => { const r = store.get().workouts.ramp; return Boolean(r) && dates.iso(dates.today()) <= r.until; };
  /* The Sunday the plan next raises this family, or null. */
  function nextRise(family) {
    const w = store.get().workouts;
    if (!w.ramp) return null;
    const week = weekNow();
    const now = liftIn(w, family);
    const step = w.ramp.steps.find((x) => x.from > week && x[kindOf(family)] > now);
    return step ? step.from : null;
  }
  const familyName = (family) => (family === 'run' ? 'ריצה' : LIBRARY[family] ? LIBRARY[family].name : family);

  /* The exercise for a family at a level. Past the last level the exercise stays and its ladder grows. */
  function exerciseAt(family, lv, turn) {
    const levels = LIBRARY[family].levels;
    const pair = levels[Math.min(lv, levels.length) - 1];
    const base = pair[(turn || 0) % pair.length];
    const extra = Math.max(0, lv - levels.length);
    if (!extra) return base;
    const grow = base.unit.startsWith('sec') ? 5 : base.steps[2] >= 8 ? 2 : 1;
    return { ...base, steps: base.steps.map((n) => n + extra * grow) };
  }

  /* The exercise a saved item points at: by its id when it has one, so history keeps its names. */
  function exerciseOf(item) {
    if (item.family === 'run' || !LIBRARY[item.family]) return null;
    const levels = LIBRARY[item.family].levels;
    const pair = levels[Math.min(item.level, levels.length) - 1];
    const at = Math.max(0, pair.findIndex((e) => e.id === item.ex));
    return exerciseAt(item.family, item.level, at);
  }

  function runAt(lv) {
    if (lv <= RUNS.length) return RUNS[lv - 1];
    const minutes = 30 + (lv - RUNS.length) * 3;
    return { text: `${minutes} דקות ריצה רצופה`, minutes };
  }

  const UNITS = { reps: 'חזרות', side: 'חזרות לכל צד', sec: 'שניות', 'sec-side': 'שניות לכל צד' };
  /* "4 · 6 · 8 חזרות" */
  const ladder = (e) => `${DL.ltr(e.steps.join(' · '))} ${UNITS[e.unit]}`;

  /* What an answer does to the level: { level, text } */
  function outcome(item) {
    const w = store.get().workouts;
    const lv = item.level;
    /* A rise of the plan that began while this workout was open: the next time stands that much higher. */
    const up = w.ramp ? Math.max(0, levelIn(w, item.family) - lv) : 0;
    const say = (to) => (to === lv ? `נשארים ברמה ${lv}` : `בפעם הבאה: רמה ${to}`);
    if (item.effort === 'easy') return { level: lv + 1, text: say(lv + 1 + up) };
    if (item.effort === 'hard') return { level: Math.max(1, lv - 1), text: say(Math.max(1, lv - 1) + up) };
    if (item.effort === 'ok') {
      /* While a plan sets the pace, "right" keeps the level: the plan raises it on its own days. */
      if (pacing()) {
        const rise = nextRise(item.family);
        return { level: lv, text: up || !rise ? say(lv + up) : `נשארים ברמה ${lv} עד העלייה הבאה בתוכנית, ב-${dates.dayMonth(dates.parse(rise))}` };
      }
      const run = (w.steady[item.family] || 0) + 1;
      if (run >= STEADY) return { level: lv + 1, text: `${STEADY} פעמים מתאים ברצף. בפעם הבאה: רמה ${lv + 1}` };
      return { level: lv, text: `נשארים ברמה ${lv}` };
    }
    return null;
  }

  const strengthCount = () => store.get().workouts.sessions.filter((x) => x.kind === 'strength').length;

  function plan(kind) {
    const w = store.get().workouts;
    if (kind === 'run') return [{ family: 'run', level: level('run'), ex: null, effort: null }];
    const order = ORDERS[strengthCount() % ORDERS.length].concat(['core', 'pulse']);
    return order.map((family) => {
      const lv = level(family);
      return { family, level: lv, ex: exerciseAt(family, lv, w.turns[family] || 0).id, effort: null };
    });
  }

  /* Write what the plan added into the levels themselves, and take the plan away. */
  function settle(w) {
    if (!w.ramp) return;
    FAMILIES.concat(['run']).forEach((family) => {
      if (liftIn(w, family) || w.levels[family] != null) w.levels[family] = levelIn(w, family);
    });
    delete w.ramp;
  }

  const training = {
    FAMILIES, EFFORTS, UNITS, STEADY, STRENGTH_MINUTES, WARM_UP,
    level, familyName, exerciseOf, runAt, ladder, outcome, plan,

    /* What the next workout of this kind holds, without starting it. */
    preview: (kind) => plan(kind),

    minutes(kind, items) {
      if (kind !== 'run') return STRENGTH_MINUTES;
      const item = (items || []).find((it) => it.family === 'run');
      return runAt(item ? item.level : level('run')).minutes + 2 * WARM_UP;
    },

    start(kind) {
      const items = plan(kind);
      store.change((s) => { s.workouts.active = { kind, date: dates.iso(dates.today()), items }; });
    },

    /* How one exercise felt: easy | ok | hard. */
    rate(index, effort) {
      if (!EFFORTS.some((e) => e.value === effort)) return;
      store.change((s) => {
        const item = s.workouts.active && s.workouts.active.items[index];
        if (item) item.effort = effort;
      });
    },

    cancel() {
      store.change((s) => { s.workouts.active = null; });
    },

    /* Record the workout: every exercise that got an answer counts, and moves its family's level.
       Returns the session, with the level changes it caused. */
    finish() {
      const a = store.get().workouts.active;
      if (!a) return null;
      const done = a.items.filter((it) => it.effort);
      const session = { id: store.id('ws'), date: a.date, kind: a.kind, items: done.map((it) => ({ ...it })) };
      const paced = pacing();
      store.change((s) => {
        const w = s.workouts;
        done.forEach((it) => {
          const next = outcome(it);
          w.turns[it.family] = (w.turns[it.family] || 0) + 1;
          if (it.effort === 'ok' && next.level === it.level && !paced) w.steady[it.family] = (w.steady[it.family] || 0) + 1;
          else w.steady[it.family] = 0;
          /* Under a plan the answer moves the family's own level, and the plan's part stays on top of it. */
          if (w.ramp) w.levels[it.family] = Math.max(1 - liftIn(w, it.family), ownIn(w, it.family) + next.level - it.level);
          else w.levels[it.family] = next.level;
        });
        w.sessions.push(session);
        w.active = null;
      });
      /* The level each family stands at now, where it is not the one just trained at. */
      const moves = done.map((it) => ({ family: it.family, from: it.level, to: level(it.family) })).filter((m) => m.to !== m.from);
      return { session, moves };
    },

    /* A workout that was done without going through its exercises here. Levels stay; the exercises still take turns. */
    log(kind, isoDate) {
      const newId = store.id('ws');
      store.change((s) => {
        const w = s.workouts;
        (kind === 'run' ? ['run'] : FAMILIES).forEach((family) => { w.turns[family] = (w.turns[family] || 0) + 1; });
        w.sessions.push({ id: newId, date: isoDate || dates.iso(dates.today()), kind: kind === 'run' ? 'run' : 'strength', items: [] });
      });
      return newId;
    },

    /* Taking a workout off the list leaves the levels where they are. */
    remove(idValue) {
      store.change((s) => { s.workouts.sessions = s.workouts.sessions.filter((x) => x.id !== idValue); });
    },

    restore(session) {
      store.change((s) => { s.workouts.sessions.push(session); });
    },

    /* ---- The gradual plan ---- */

    /* The plan as the page shows it, or null: what it has added so far, what is left, and the rises
       still to come, soonest first. `over`: its date has passed, and the answers set the pace again. */
    ramp() {
      const w = store.get().workouts;
      const r = w.ramp;
      if (!r) return null;
      const week = weekNow();
      const last = r.steps[r.steps.length - 1];
      const added = { strength: liftIn(w, 'pull'), run: liftIn(w, 'run') };
      const rises = [];
      r.steps.forEach((step, i) => {
        if (!i || step.from <= week) return;
        const before = r.steps[i - 1];
        rises.push({
          from: step.from, strength: step.strength - before.strength, run: step.run - before.run,
          weeksAway: Math.round(dates.diffDays(dates.parse(week), dates.parse(step.from)) / 7),
        });
      });
      return {
        until: r.until, over: dates.iso(dates.today()) > r.until, added,
        total: { strength: last.strength, run: last.run },
        left: { strength: last.strength - added.strength, run: last.run - added.run },
        rises,
      };
    },

    /* A plan that starts this week and by `until` has added `strength` levels to every strength
       family and `run` levels to the run. The weeks up to that date are cut into equal stretches:
       one at today's level and one for each rise, so the last stretch already stands at the top.
       One level rises at a time: strength and the run never rise in the same week.
       Returns { until, steps } or { problem: 'date' | 'past' | 'far' | 'same' | 'short', weeks, total }. */
    rampFor({ strength, run, until }) {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(until || '')) ? dates.parse(until) : null;
      if (!day || dates.iso(day) !== until) return { problem: 'date' };
      const today = dates.today();
      if (until <= dates.iso(today)) return { problem: 'past' };
      const first = dates.startOfWeek(today);
      const weeks = Math.round(dates.diffDays(first, dates.startOfWeek(day)) / 7) + 1;
      if (weeks > RAMP_WEEKS) return { problem: 'far' };
      const add = { strength, run };
      const total = strength + run;
      if (!total) return { problem: 'same' };
      /* Every rise needs a week of its own. */
      if (weeks < total + 1) return { problem: 'short', weeks, total };
      const got = { strength: 0, run: 0 };
      const steps = [{ from: dates.iso(first), ...got }];
      const share = (kind) => (add[kind] ? got[kind] / add[kind] : 1);
      for (let n = 1; n <= total; n++) {
        /* The kind that is furthest behind its own way rises next; level with each other, the run. */
        const kind = share('strength') < share('run') ? 'strength' : 'run';
        got[kind] += 1;
        steps.push({ from: dates.iso(dates.addDays(first, 7 * Math.round((n * weeks) / (total + 1)))), ...got });
      }
      return { until, steps };
    },

    /* A new plan starts this week from the levels of today: what an earlier plan added stays. */
    setRamp(plan) {
      store.change((s) => {
        settle(s.workouts);
        s.workouts.ramp = { until: plan.until, steps: plan.steps.map((x) => ({ from: x.from, strength: x.strength, run: x.run })) };
      });
    },

    /* The plan goes, and every level stays where it stands. Returns what was there, for putting it back. */
    clearRamp() {
      const w = store.get().workouts;
      if (!w.ramp) return null;
      const before = { ramp: w.ramp, levels: { ...w.levels } };
      store.change((s) => { settle(s.workouts); });
      return before;
    },

    restoreRamp(before) {
      if (!before || !before.ramp) return;
      store.change((s) => {
        s.workouts.levels = { ...before.levels };
        s.workouts.ramp = before.ramp;
      });
    },

    RAMP_WEEKS, RAMP_MOST,
    /* The last level of each ladder that brings something new: exercises, or a longer run. */
    TOP: { strength: LIBRARY.pull.levels.length, run: RUNS.length },
  };

  DL.training = training;
})(window.DL = window.DL || {});
