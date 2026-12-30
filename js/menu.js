/* The day's menu: four meals sized to a daily target that is worked out from the owner's own
   weight and height (and so their BMI), their target weight and how much they train.
   Everything here is an estimate from common formulas and food tables, and the page says so.

   The target. Energy at rest is Mifflin-St Jeor; until age and formula basis are entered it is
   the middle of the two formulas at 35, which can be off by about a tenth either way. That is
   multiplied by the usual activity factor for the number of workouts a week. On the way down to
   a target weight a fifth is taken off (500 kcal at most, never under 1.1 of rest); on the way
   up 300 are added. Protein is 1.8 g for each kg of the target weight while losing, else 1.6 g
   for each kg of body weight.

   The meals. No meal mixes meat with milk, and after a meat meal the rest of the day has no
   milk, so the menu suits a kitchen that keeps them apart without anything having to be set.
   No two meals of a day are built on the same thing, and a day holds four eggs at most.
   The same day always gets the same menu; "another menu" turns every meal to its next option. */
(function (DL) {
  'use strict';

  const { dates, store } = DL;

  /* kcal and protein (g) for one unit: 100 g or 100 ml, or one piece or spoon. Cooked weights. */
  const g = (name, kcal, p, step) => ({ unit: 'g', name, kcal, p, step: step || 10 });
  const each = (one, many, kcal, p, more) => ({ unit: 'each', one, many, kcal, p, step: 1, ...(more || {}) });
  /* The side of the plate that grows or shrinks first when a meal is sized: bread, grains, potatoes. */
  const side = (food) => ({ ...food, side: true });
  const FOODS = {
    egg: each('ביצה אחת', 'ביצים', 75, 6.5),
    bread: side(each('פרוסת לחם מלא', 'פרוסות לחם מלא', 75, 3.5)),
    pita: side(each('פיתה מלאה', 'פיתות מלאות', 230, 9, { step: 0.5, half: 'חצי פיתה מלאה', andHalf: 'פיתה מלאה וחצי' })),
    riceCake: side(each('פריכית אורז אחת', 'פריכיות אורז', 35, 0.7)),
    banana: each('בננה אחת', 'בננות', 105, 1.3),
    apple: each('תפוח אחד', 'תפוחים', 95, 0.5),
    date: each('תמר אחד', 'תמרים', 66, 0.4),
    avocado: each('אבוקדו אחד', 'אבוקדו', 230, 2.8, { step: 0.5, half: 'חצי אבוקדו', andHalf: 'אבוקדו וחצי' }),
    peanut: each('כף חמאת בוטנים', 'כפות חמאת בוטנים', 95, 4, { step: 0.5, half: 'חצי כף חמאת בוטנים', andHalf: 'כף וחצי חמאת בוטנים' }),
    tahini: each('כף טחינה גולמית', 'כפות טחינה גולמית', 90, 3, { step: 0.5, half: 'חצי כף טחינה גולמית', andHalf: 'כף וחצי טחינה גולמית' }),
    oil: each('כפית שמן זית', 'כפיות שמן זית', 40, 0),
    cottage: g('קוטג׳ 5%', 98, 11, 50),
    white: g('גבינה לבנה 5%', 95, 9, 50),
    feta: g('גבינה בולגרית 5%', 115, 14),
    proYogurt: g('יוגורט עשיר בחלבון', 65, 10, 50),
    milk: { unit: 'ml', name: 'חלב', kcal: 60, p: 3.3, step: 50 },
    oats: side(g('שיבולת שועל', 380, 13)),
    almonds: g('שקדים', 580, 21),
    walnuts: g('אגוזי מלך', 654, 15),
    tuna: g('טונה במים', 110, 24),
    chicken: g('חזה עוף', 165, 31),
    turkey: g('חזה הודו', 135, 29),
    beef: g('בקר רזה', 220, 26),
    salmon: g('סלמון', 205, 22),
    fish: g('דג לבן אפוי', 120, 24),
    tofu: g('טופו', 130, 14),
    lentils: side(g('עדשים מבושלות', 115, 9)),
    rice: side(g('אורז מלא מבושל', 120, 2.6)),
    bulgur: side(g('בורגול מבושל', 83, 3)),
    quinoa: side(g('קינואה מבושלת', 120, 4.4)),
    pasta: side(g('פסטה מלאה מבושלת', 140, 5.5)),
    potato: side(g('תפוח אדמה אפוי', 90, 2)),
    sweetPotato: side(g('בטטה אפויה', 90, 2)),
    /* Served as they are, whatever the size of the meal. */
    salad: { unit: 'set', name: 'סלט ירקות גדול', kcal: 60, p: 2.5 },
    veg: { unit: 'set', name: 'ירקות בתנור', kcal: 70, p: 3 },
    cut: { unit: 'set', name: 'ירקות חתוכים', kcal: 30, p: 1.2 },
    sauce: { unit: 'set', name: 'רוטב עגבניות', kcal: 60, p: 2 },
  };

  /* kind: meat | dairy | plain.  main: what the meal is built on, so lunch and dinner differ. */
  const meal = (title, kind, main, parts) => ({ title, kind, main, parts });
  const MEALS = {
    breakfast: [
      meal('חביתה, קוטג׳ ולחם', 'dairy', 'egg', { egg: 2, cottage: 150, bread: 2, oil: 1, cut: 1 }),
      meal('דייסת שיבולת שועל עם בננה', 'dairy', 'oats', { oats: 50, milk: 200, banana: 1, proYogurt: 150, peanut: 0.5 }),
      meal('יוגורט, פרי ואגוזים', 'dairy', 'yogurt', { proYogurt: 300, oats: 40, apple: 1, walnuts: 20 }),
      meal('ביצים, אבוקדו ולחם', 'plain', 'egg', { egg: 3, bread: 2, avocado: 0.5, cut: 1 }),
      meal('שקשוקה עם טחינה', 'plain', 'egg', { egg: 3, sauce: 1, bread: 2, tahini: 1 }),
      meal('גבינה לבנה, ביצה ולחם', 'dairy', 'cheese', { white: 200, egg: 1, bread: 2, oil: 1, cut: 1 }),
    ],
    lunch: [
      meal('חזה עוף, אורז וסלט', 'meat', 'chicken', { chicken: 180, rice: 250, tahini: 1, salad: 1 }),
      meal('סלמון, בטטה וירקות', 'plain', 'fish', { salmon: 170, sweetPotato: 250, oil: 1, veg: 1 }),
      meal('קציצות בקר, בורגול וסלט', 'meat', 'beef', { beef: 150, bulgur: 250, tahini: 1.5, salad: 1 }),
      meal('מג׳דרה עם ביצים קשות', 'plain', 'lentils', { lentils: 250, rice: 150, egg: 2, oil: 2, salad: 1 }),
      meal('חזה הודו, תפוח אדמה וירקות', 'meat', 'turkey', { turkey: 200, potato: 300, oil: 2, veg: 1 }),
      meal('דג אפוי, קינואה וסלט', 'plain', 'fish', { fish: 220, quinoa: 250, tahini: 1.5, salad: 1 }),
      meal('טופו מוקפץ עם אורז', 'plain', 'tofu', { tofu: 250, rice: 250, oil: 2, veg: 1 }),
      meal('פסטה עם טונה', 'plain', 'tuna', { pasta: 250, tuna: 150, oil: 1, sauce: 1, salad: 1 }),
    ],
    snack: [
      meal('יוגורט ובננה', 'dairy', 'yogurt', { proYogurt: 200, banana: 1 }),
      meal('תפוח עם חמאת בוטנים', 'plain', 'fruit', { apple: 1, peanut: 1.5 }),
      meal('שקדים ותמרים', 'plain', 'nuts', { almonds: 20, date: 2 }),
      meal('פריכיות עם קוטג׳', 'dairy', 'cheese', { riceCake: 3, cottage: 150 }),
      meal('ביצים קשות וירקות', 'plain', 'egg', { egg: 2, riceCake: 2, cut: 1 }),
      meal('פריכיות עם טונה', 'plain', 'tuna', { riceCake: 2, tuna: 100, cut: 1 }),
    ],
    dinner: [
      meal('סלט טונה עם ביצים ופיתה', 'plain', 'tuna', { tuna: 150, egg: 2, pita: 1, oil: 2, salad: 1 }),
      meal('חביתת ירק, גבינה ולחם', 'dairy', 'egg', { egg: 3, white: 150, bread: 2, oil: 1, salad: 1 }),
      meal('מרק עדשים עם לחם', 'plain', 'lentils', { lentils: 350, bread: 2, tahini: 1, cut: 1 }),
      meal('חזה עוף בפיתה עם סלט', 'meat', 'chicken', { chicken: 150, pita: 1, tahini: 1.5, salad: 1 }),
      meal('סלט יווני עם ביצים', 'dairy', 'cheese', { feta: 100, egg: 3, bread: 2, oil: 2, salad: 1 }),
      meal('דג אפוי, תפוח אדמה וסלט', 'plain', 'fish', { fish: 200, potato: 250, oil: 2, salad: 1 }),
      meal('טופו, קינואה וירקות', 'plain', 'tofu', { tofu: 200, quinoa: 200, tahini: 1, veg: 1 }),
      meal('קוטג׳, ביצים ופיתה', 'dairy', 'cheese', { cottage: 250, egg: 2, pita: 1, cut: 1 }),
    ],
  };

  const SLOTS = [
    { id: 'breakfast', name: 'בוקר', share: 0.25, turn: (n) => n },
    { id: 'lunch', name: 'צהריים', share: 0.35, turn: (n) => n },
    { id: 'snack', name: 'ביניים', share: 0.10, turn: (n) => n * 5 + 1 },
    { id: 'dinner', name: 'ערב', share: 0.30, turn: (n) => n * 3 + 2 },
  ];

  const FACTORS = [[6, 1.725], [4, 1.55], [1, 1.375], [0, 1.2]];
  const MAX_EGGS = 4;
  const BMI_LOW = 18.5;
  const BMI_HIGH = 25;

  /* ---------- The daily target ---------- */

  /* { kcal, protein, bmi, aim: 'lose' | 'keep' | 'gain', held, … }, or { missing: ['weight', 'height'] }.
     held: the target weight is lower, but the menu does not aim down at this BMI. */
  function target() {
    const b = DL.body.summary();
    const missing = [b.kg == null ? 'weight' : '', b.heightCm ? '' : 'height'].filter(Boolean);
    if (missing.length) return { missing };
    const metres = b.heightCm / 100;
    const bmi = b.kg / (metres * metres);
    const exact = DL.body.resting();
    const rest = exact != null ? exact : Math.round(10 * b.kg + 6.25 * b.heightCm - 5 * 35 - 78);
    const goals = store.get().workouts.goals;
    const sessions = goals.strength + goals.run;
    const factor = FACTORS.find(([from]) => sessions >= from)[1];
    const keep = rest * factor;
    let aim = 'keep';
    if (b.targetKg != null) aim = b.kg - b.targetKg > 0.5 ? 'lose' : b.targetKg - b.kg > 0.5 ? 'gain' : 'keep';
    else if (bmi >= BMI_HIGH) aim = 'lose';
    else if (bmi < BMI_LOW) aim = 'gain';
    /* Under the healthy range the menu never aims down, whatever the target says. */
    const held = aim === 'lose' && bmi < BMI_LOW;
    if (held) aim = 'keep';
    let kcal = keep;
    if (aim === 'lose') kcal = Math.max(keep - Math.min(500, keep * 0.2), rest * 1.1);
    if (aim === 'gain') kcal = keep + 300;
    const protein = aim === 'lose' ? 1.8 * (b.targetKg != null ? b.targetKg : b.kg) : 1.6 * b.kg;
    return {
      missing: [],
      kg: b.kg, heightCm: b.heightCm, targetKg: b.targetKg, bmi: Math.round(bmi * 10) / 10,
      aim, held, exact: exact != null, sessions,
      kcal: Math.round(kcal / 50) * 50,
      protein: Math.round(protein / 5) * 5,
    };
  }

  /* ---------- One meal at a size ---------- */

  const number = (n) => DL.ltr(String(Math.round(n * 10) / 10));

  function words(food, amount) {
    if (food.unit === 'set') return food.name;
    if (food.unit === 'g') return `${number(amount)} גרם ${food.name}`;
    if (food.unit === 'ml') return `${number(amount)} מ״ל ${food.name}`;
    if (amount === 0.5) return food.half;
    if (amount === 1) return food.one;
    if (amount === 1.5) return food.andHalf;
    return `${number(amount)} ${food.many}`;
  }

  const kcalOf = (parts) => Object.entries(parts).reduce((sum, [key, n]) => sum + FOODS[key].kcal * (FOODS[key].unit === 'g' || FOODS[key].unit === 'ml' ? n / 100 : n), 0);
  const proteinOf = (parts) => Object.entries(parts).reduce((sum, [key, n]) => sum + FOODS[key].p * (FOODS[key].unit === 'g' || FOODS[key].unit === 'ml' ? n / 100 : n), 0);

  /* The recipe with every amount stretched to the meal's share of the day, in amounts one can measure. */
  function sized(recipe, kcal) {
    const set = Object.keys(recipe.parts).filter((key) => FOODS[key].unit === 'set');
    const free = Object.keys(recipe.parts).filter((key) => FOODS[key].unit !== 'set');
    const fixed = kcalOf(Object.fromEntries(set.map((key) => [key, 1])));
    const base = kcalOf(Object.fromEntries(free.map((key) => [key, recipe.parts[key]])));
    const scale = Math.max(0.6, Math.min(1.8, (kcal - fixed) / base));
    const parts = {};
    Object.keys(recipe.parts).forEach((key) => {
      const food = FOODS[key];
      if (food.unit === 'set') { parts[key] = 1; return; }
      parts[key] = Math.max(food.step, Math.round((recipe.parts[key] * scale) / food.step) * food.step);
    });
    /* Rounding to whole eggs and slices leaves a gap. The side of the plate closes it first, then
       whatever else is weighed; the part the meal is built on moves the least. */
    const amount = (key, n) => FOODS[key].kcal * (FOODS[key].unit === 'each' ? n : n / 100);
    const order = free.slice().sort((a, b) => Number(Boolean(FOODS[b].side)) - Number(Boolean(FOODS[a].side))
      || Number(FOODS[a].unit === 'each') - Number(FOODS[b].unit === 'each'));
    order.forEach((key) => {
      const gap = kcal - kcalOf(parts);
      const food = FOODS[key];
      const one = amount(key, food.step);
      if (Math.abs(gap) < one / 2 || Math.abs(gap) < 40) return;
      const reach = food.side ? [0.5, 2] : [0.7, 1.4];
      const low = Math.max(food.step, Math.round((recipe.parts[key] * reach[0]) / food.step) * food.step);
      const high = Math.max(low, Math.round((recipe.parts[key] * reach[1]) / food.step) * food.step);
      parts[key] = Math.max(low, Math.min(high, parts[key] + Math.round(gap / one) * food.step));
    });
    return {
      title: recipe.title,
      kind: recipe.kind,
      parts: Object.keys(parts).map((key) => words(FOODS[key], parts[key])),
      kcal: Math.round(kcalOf(parts) / 10) * 10,
      protein: Math.round(proteinOf(parts)),
    };
  }

  /* ---------- The day ---------- */

  const dayNumber = (iso) => {
    const d = dates.parse(iso);
    return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  };
  const shiftOf = (iso) => Math.max(0, Math.round(store.get().menu.shift[iso] || 0));

  /* { target, meals: [{ slot, slotName, title, parts, kcal, protein, logged }], kcal, protein, open }, or { missing }.
     open: how many of the meals are not recorded as eaten yet. */
  function day(isoDate) {
    const iso = isoDate || dates.iso(dates.today());
    const t = target();
    if (t.missing.length) return { iso, missing: t.missing };
    const n = dayNumber(iso);
    const shift = shiftOf(iso);
    const eaten = DL.food.on(iso);
    let meat = false;
    let eggs = 0;
    const mains = [];
    const meals = SLOTS.map((slot) => {
      const options = MEALS[slot.id];
      let at = (slot.turn(n) + shift) % options.length;
      /* No milk after meat, no two meals of a day built on the same thing, and eggs within reason. */
      for (let tries = 0; tries < options.length; tries++) {
        const option = options[at];
        if (!(meat && option.kind === 'dairy') && !mains.includes(option.main) && eggs + (option.parts.egg || 0) <= MAX_EGGS) break;
        at = (at + 1) % options.length;
      }
      const recipe = options[at];
      if (recipe.kind === 'meat') meat = true;
      mains.push(recipe.main);
      eggs += recipe.parts.egg || 0;
      const row = { slot: slot.id, slotName: slot.name, ...sized(recipe, t.kcal * slot.share), logged: false };
      /* A meal that was recorded as eaten stays as it was recorded, even after the menu was turned. */
      const entry = eaten.find((e) => e.meal === slot.id);
      if (entry) {
        row.logged = true;
        if (entry.name !== row.title) Object.assign(row, { title: entry.name, kcal: entry.kcal, protein: null, parts: [] });
      }
      return row;
    });
    return {
      iso, missing: [], target: t, meals,
      kcal: meals.reduce((sum, m) => sum + m.kcal, 0),
      protein: meals.reduce((sum, m) => sum + (m.protein || 0), 0),
      open: meals.filter((m) => !m.logged).length,
    };
  }

  /* Turn every meal of the day to its next option. Counters of days gone by are dropped. */
  function another(isoDate) {
    const iso = isoDate || dates.iso(dates.today());
    const today = dates.iso(dates.today());
    store.change((s) => {
      Object.keys(s.menu.shift).forEach((key) => { if (key < today) delete s.menu.shift[key]; });
      s.menu.shift[iso] = shiftOf(iso) + 1;
    });
  }

  /* The meal was eaten: it joins the day's food list at the menu's estimate. Returns the entry's id. */
  function log(isoDate, slotId, keepId) {
    const d = day(isoDate);
    const found = d.meals && d.meals.find((m) => m.slot === slotId);
    if (!found || found.logged) return null;
    return DL.food.add({ id: keepId, date: d.iso, name: found.title, kcal: found.kcal, source: 'menu', meal: slotId });
  }

  DL.menu = { BMI_LOW, BMI_HIGH, target, day, another, log };
})(window.DL = window.DL || {});
