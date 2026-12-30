/* Shell: picks the page from the address, draws it, and passes clicks,
   changes and form submits to that page. */
(function (DL) {
  'use strict';

  /* A document that holds one screen only (the car screen, drive/index.html) names it on its body. */
  const ONLY = document.body.dataset.only || '';
  const ROUTES = ONLY ? [ONLY] : ['finance', 'smoke-free', 'missions', 'workouts', 'profile'];
  const main = document.getElementById('main');
  const title = document.getElementById('page-title');
  const todayLabel = document.getElementById('today-label');
  const tabs = Array.from(document.querySelectorAll('.tab'));
  /* The door (lock.js). The car screen has none. */
  const lock = DL.lock;

  /* Every file of the app has to have arrived. With one missing (a dropped connection) the app
     says so and stays shut: it never opens half drawn, and never without its door. */
  const whole = Boolean(DL.store && DL.dates && DL.pages && (ONLY || lock) && ROUTES.every((id) => DL.pages[id]));
  if (!whole) {
    document.body.classList.add('is-broken');
    document.title = 'היומיום';
    title.textContent = 'היומיום';
    main.innerHTML = `<div class="page"><div class="page__card">
        <p class="error" role="alert"><span>האפליקציה לא נטענה עד הסוף. כדאי לבדוק את החיבור לאינטרנט ולטעון מחדש.</span></p>
        <button type="button" class="btn btn--wide" id="load-again">טעינה מחדש</button>
      </div></div>`;
    document.getElementById('load-again').addEventListener('click', () => location.reload());
    return;
  }

  let current = null;
  let timer = null;
  let focusNext = null;
  let punchNext = [];

  const routeFromHash = () => {
    const id = location.hash.replace(/^#\/?/, '');
    return ROUTES.includes(id) ? id : ROUTES[0];
  };

  const byKey = (key) => main.querySelector(`[data-key="${CSS.escape(key)}"]`);

  function playPunches() {
    punchNext.forEach((key) => {
      const el = main.querySelector(`[data-punch="${CSS.escape(key)}"]`);
      if (!el) return;
      el.classList.add('is-punching');
      const chad = document.createElement('span');
      chad.className = 'chad';
      chad.setAttribute('aria-hidden', 'true');
      el.appendChild(chad);
      chad.addEventListener('animationend', () => chad.remove());
    });
    punchNext = [];
  }

  function render() {
    /* Nothing is drawn while the app is shut. */
    if (!current) return;
    const page = DL.pages[current];
    const active = document.activeElement;
    const keepKey = active && main.contains(active) ? active.getAttribute('data-key') : null;

    main.innerHTML = page.render();

    const target = focusNext || keepKey;
    focusNext = null;
    if (target) {
      const el = byKey(target);
      if (el) el.focus({ preventScroll: !el.matches('input, select, textarea') });
    }
    playPunches();
  }

  function show(id, moveFocus) {
    current = id;
    const page = DL.pages[id];
    document.body.dataset.page = id;
    document.title = `${page.title} · היומיום`;
    title.textContent = page.title;
    if (todayLabel) todayLabel.textContent = DL.dates.short(DL.dates.today());
    tabs.forEach((tab) => {
      if (tab.dataset.tab === id) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });

    if (page.enter) page.enter();
    render();
    window.scrollTo(0, 0);
    if (moveFocus) title.focus({ preventScroll: true });

    clearInterval(timer);
    timer = page.tick ? setInterval(() => page.tick(main), 1000) : null;
  }

  /* While the app is shut the pages are not drawn at all: the gate stands in their place. */
  function go(moveFocus) {
    const id = routeFromHash();
    if (lock && lock.covered()) {
      current = null;
      clearInterval(timer);
      timer = null;
      main.innerHTML = '';
      document.title = 'היומיום';
      return;
    }
    /* Already on that page (the address changed its spelling, not its page): only a fresh draw. */
    if (id === current) render();
    else show(id, moveFocus);
  }

  function context(el, event) {
    return { el, event, data: el.dataset };
  }

  main.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (!el || !main.contains(el) || el.disabled || !current) return;
    const handler = DL.pages[current].actions && DL.pages[current].actions[el.dataset.action];
    if (handler) handler(context(el, event));
  });

  main.addEventListener('change', (event) => {
    const el = event.target.closest('[data-change]');
    if (!el || !main.contains(el)) return;
    const handler = DL.pages[current].actions && DL.pages[current].actions[el.dataset.change];
    if (handler) handler(context(el, event));
  });

  /* While typing: for lines that have to stay true as a number changes. */
  main.addEventListener('input', (event) => {
    const el = event.target.closest('[data-input]');
    if (!el || !main.contains(el)) return;
    const handler = DL.pages[current].actions && DL.pages[current].actions[el.dataset.input];
    if (handler) handler(context(el, event));
  });

  main.addEventListener('submit', (event) => {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    const handler = DL.pages[current].forms && DL.pages[current].forms[form.dataset.form];
    if (handler) handler(new FormData(form), form);
  });

  DL.app = {
    render,
    /* Put the keyboard on this element after the next draw. */
    focus(key) { focusNext = key; },
    /* Play the punch on these elements after the next draw. */
    punch(...keys) { punchNext = punchNext.concat(keys); },
  };

  DL.store.subscribe(() => render());
  window.addEventListener('hashchange', () => go(true));
  /* The door opened or shut: draw the page that the address names, or clear it away. */
  if (lock) {
    lock.subscribe((opened) => {
      if (!opened && DL.chat) DL.chat.close(false);
      go(opened);
    });
  }
  go(false);
})(window.DL = window.DL || {});
