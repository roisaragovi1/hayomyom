/* The training plan: what a strength workout and a run are made of, and how they get harder.
   Equipment is what the owner has: a resistance band, and a park with a pull-up bar and parallel bars.

   Two ladders work together.
   - Inside an exercise: three rounds, each a little longer than the one before ("4 · 6 · 8").
   - Across workouts: every family of exercises has levels. After the ladder the owner says how it
     felt, and that answer moves the level up, keeps it, or moves it down.
   Each level has two exercises that take turns, so two workouts in a row are never the same. */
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

  const level = (family) => Math.max(1, Math.round(store.get().workouts.levels[family] || 1));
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
    if (item.effort === 'easy') return { level: lv + 1, text: `בפעם הבאה: רמה ${lv + 1}` };
    if (item.effort === 'hard') return lv > 1 ? { level: lv - 1, text: `בפעם הבאה: רמה ${lv - 1}` } : { level: 1, text: 'נשארים ברמה 1' };
    if (item.effort === 'ok') {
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
      const moves = [];
      const session = { id: store.id('ws'), date: a.date, kind: a.kind, items: done.map((it) => ({ ...it })) };
      store.change((s) => {
        const w = s.workouts;
        done.forEach((it) => {
          const next = outcome(it);
          w.turns[it.family] = (w.turns[it.family] || 0) + 1;
          if (it.effort === 'ok' && next.level === it.level) w.steady[it.family] = (w.steady[it.family] || 0) + 1;
          else w.steady[it.family] = 0;
          if (next.level !== it.level) moves.push({ family: it.family, from: it.level, to: next.level });
          w.levels[it.family] = next.level;
        });
        w.sessions.push(session);
        w.active = null;
      });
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
  };

  DL.training = training;
})(window.DL = window.DL || {});
