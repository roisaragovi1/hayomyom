/* The car screen: the podcast player alone, large enough to use at arm's length.
   It lives in a document of its own (drive/index.html) so it can be installed to the home
   screen as an app of its own, which a phone routine can then open. The door (lock.js) does
   not stand in front of it, the way a phone's lock screen still shows its player: it shows
   the episode and nothing of the owner's data.
   Opening it starts the episode that was left in the middle, or a random one. Whether sound
   may start without a tap is the browser's decision: Chrome on Android allows it for a page
   that was installed to the home screen. When it refuses, one tap starts it. */
(function (DL) {
  'use strict';

  const { esc, ui, podcast } = DL;

  /* The browser's own offer to install this screen, kept until it is asked for. */
  let offer = null;
  const installed = () => window.matchMedia('(display-mode: standalone)').matches;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offer = event;
    if (DL.app) DL.app.render();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    if (DL.app) DL.app.render();
  });

  const big = (action, label) => `<button type="button" class="btn btn--wide btn--huge" data-action="${action}" data-key="act-drive">${label}</button>`;

  function render() {
    const p = podcast.state();
    let lead = 'פודקאסט';
    let sub = 'נבחר פרק אקראי שעוד לא נשמע, והוא נשאר עד שהוא נשמע עד הסוף.';
    let progress = '';
    let hint = '';
    let buttons = big('pod-random', 'ניגון פרק');

    if (p.status === 'loading') {
      lead = 'נטען';
      sub = 'רשימת הפרקים נטענת…';
      buttons = '';
    } else if (p.status === 'failed' && p.problem === 'feed') {
      lead = 'אין חיבור';
      sub = 'רשימת הפרקים לא נטענה. הניגון דורש חיבור לאינטרנט.';
      buttons = big('pod-random', 'ניסיון נוסף');
    } else if (p.episode) {
      const t = podcast.progress();
      const playing = p.status === 'playing';
      sub = p.episode.title;
      progress = `<div class="ticket__perf" aria-hidden="true"></div>
        <div data-live="pod-meter" data-pct="${t.pct}">${ui.meter(t.share, t.label)}</div>
        <p class="player__time drive__time" data-live="pod-time">${t.text}</p>`;
      if (p.status === 'failed') {
        lead = 'לא מתנגן';
        hint = 'הפרק לא מתנגן. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.';
        buttons = big('pod-retry', 'ניסיון נוסף');
      } else {
        let main = 'ניגון';
        if (playing) main = 'השהיה';
        else if (t.position > 1) main = 'המשך ניגון';
        lead = playing ? 'מתנגן' : 'מושהה';
        if (p.blocked) hint = `הדפדפן לא מתחיל ניגון בלי הקשה. הקשה על ״${main}״ מתחילה את הפרק.`;
        buttons = `${big('pod-toggle', main)}
          <button type="button" class="btn btn--wide btn--quiet btn--large" data-action="pod-back" data-key="act-drive-back">${podcast.BACK} שניות אחורה</button>`;
      }
    }

    return `<div class="page page--drive">
      <div class="page__card">
        <section class="ticket" aria-labelledby="dr-lead">
          <p class="ticket__lead" id="dr-lead" role="status"><span class="ticket__num ticket__num--words">${lead}</span></p>
          <p class="ticket__sub drive__title">${esc(sub)}</p>
          ${progress}
        </section>
        ${p.justFinished ? `<p class="notice" role="status"><span>״${esc(p.justFinished)}״ נשמע עד הסוף ונוסף לרשימה.</span></p>` : ''}
        ${hint ? `<p class="drive__hint" role="status">${esc(hint)}</p>` : ''}
        ${buttons}
        <p class="drive__out">
          <a class="link-btn" href="../index.html">לאפליקציה</a>
          ${offer && !installed() ? '<button type="button" class="link-btn" data-action="install" data-key="act-install">התקנה במסך הבית</button>' : ''}
        </p>
      </div>
    </div>`;
  }

  const actions = {
    'pod-random'() {
      DL.app.focus('act-drive');
      podcast.playRandom();
    },
    'pod-toggle'() { podcast.toggle(); },
    'pod-retry'() {
      DL.app.focus('act-drive');
      podcast.retry();
    },
    'pod-back'() { podcast.back(); },
    install() {
      if (!offer) return;
      const asked = offer;
      offer = null;
      asked.prompt();
      DL.app.render();
    },
  };

  /* Once a second: move the time and the bar without redrawing the screen. */
  function tick(root) {
    if (!podcast.state().episode) return;
    const t = podcast.progress();
    const time = root.querySelector('[data-live="pod-time"]');
    if (time && time.textContent !== t.text) time.textContent = t.text;
    const bar = root.querySelector('[data-live="pod-meter"]');
    if (bar && bar.dataset.pct !== String(t.pct)) {
      bar.dataset.pct = String(t.pct);
      bar.innerHTML = ui.meter(t.share, t.label);
    }
  }

  DL.pages = DL.pages || {};
  DL.pages.drive = {
    title: 'ברכב',
    render,
    actions,
    tick,
    enter() { podcast.start(); },
  };
})(window.DL = window.DL || {});
