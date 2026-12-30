/* Podcast player: picks a random episode that was not heard yet and stays on it until it
   reaches its end. Only then is it recorded as done and the next one picked. There is no
   skipping forward and no way to swap an episode that plays, so an episode on the done list
   was heard in full.
   The sound lives outside the pages, so it keeps playing while moving between them. */
(function (DL) {
  'use strict';

  const SHOW = 'Startup for Startup';
  /* The show's public feed, the same one podcast apps read. */
  const FEED = 'https://www.omnycontent.com/d/playlist/5065d512-1eb7-465b-8dd5-aab100df53d1/a4e98e7b-23d2-43d1-8c4a-aaf60091bfa0/ca90681b-3bb0-4e4c-a0e7-aaf60091bfae/podcast.rss';
  const FEED_KEY = 'daily-life:podcast-feed';
  const NOW_KEY = 'daily-life:podcast-now';
  const FEED_MAX_AGE = 12 * 60 * 60 * 1000;
  const BACK = 15;

  const audio = new Audio();
  audio.preload = 'none';

  /* status: idle | loading | ready | playing | failed
     problem (when failed): feed | audio */
  const state = {
    status: 'idle', episode: null, position: 0, problem: '',
    blocked: false, allHeard: false, justFinished: '',
  };
  let episodes = null;
  let loadedId = null;
  let seekTo = 0;
  let lastSave = 0;

  /* Redraw only when the player is on screen (the profile, or the car screen): another page may have something half typed. */
  function changed() {
    if (DL.app && ['profile', 'drive'].includes(document.body.dataset.page)) DL.app.render();
  }

  function remember() {
    try {
      if (state.episode) localStorage.setItem(NOW_KEY, JSON.stringify({ episode: state.episode, position: state.position }));
      else localStorage.removeItem(NOW_KEY);
    } catch (err) {
      /* No storage: the place in the episode is kept for this visit only. */
    }
  }

  /* ---------- The episode list ---------- */

  function childText(item, name) {
    for (const el of item.children) {
      if (el.nodeName === name) return el.textContent.trim();
    }
    return '';
  }

  function parse(xmlText) {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    if (doc.querySelector('parsererror')) throw new Error('feed');
    const list = [];
    doc.querySelectorAll('item').forEach((item) => {
      let url = '';
      for (const el of item.children) {
        if (el.nodeName === 'enclosure') url = el.getAttribute('url') || '';
      }
      const title = childText(item, 'title');
      if (!url || !title) return;
      const published = new Date(childText(item, 'pubDate'));
      list.push({
        /* The feed's own guid repeats once, the clip id never does. */
        id: childText(item, 'omny:clipId') || url,
        title, url,
        seconds: Number(childText(item, 'itunes:duration')) || 0,
        date: Number.isNaN(published.getTime()) ? '' : DL.dates.iso(published),
      });
    });
    if (!list.length) throw new Error('feed');
    return list;
  }

  async function loadEpisodes() {
    if (episodes) return episodes;
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(FEED_KEY) || 'null'); } catch (err) { /* no storage */ }
    const usable = cached && Array.isArray(cached.list) && cached.list.length;
    if (usable && Date.now() - cached.at < FEED_MAX_AGE) {
      episodes = cached.list;
      return episodes;
    }
    try {
      const response = await fetch(FEED);
      if (!response.ok) throw new Error('feed');
      episodes = parse(await response.text());
      try { localStorage.setItem(FEED_KEY, JSON.stringify({ at: Date.now(), list: episodes })); } catch (err) { /* no storage */ }
    } catch (err) {
      /* The list could not be refreshed: an older copy is better than nothing. */
      if (!usable) throw err;
      episodes = cached.list;
    }
    return episodes;
  }

  /* ---------- Playing ---------- */

  function describe(episode) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: episode.title, artist: SHOW, album: SHOW });
  }

  function load(episode) {
    seekTo = state.position;
    audio.src = episode.url;
    loadedId = episode.id;
    describe(episode);
  }

  function play() {
    state.blocked = false;
    const attempt = audio.play();
    if (!attempt || !attempt.catch) return;
    attempt.catch((err) => {
      /* The browser wants a tap first. Other failures arrive as the audio's own error. */
      if (!err || err.name !== 'NotAllowedError') return;
      state.blocked = true;
      state.status = 'ready';
      changed();
    });
  }

  /* Play, or pause. */
  function toggle() {
    if (!state.episode) return;
    if (loadedId === state.episode.id && !audio.paused) {
      audio.pause();
      return;
    }
    if (loadedId !== state.episode.id) load(state.episode);
    play();
  }

  function retry() {
    if (!state.episode) return;
    loadedId = null;
    state.status = 'ready';
    state.problem = '';
    toggle();
    changed();
  }

  function back() {
    if (!state.episode) return;
    if (loadedId === state.episode.id && audio.readyState > 0) {
      audio.currentTime = Math.max(0, audio.currentTime - BACK);
      state.position = audio.currentTime;
    } else {
      state.position = Math.max(0, state.position - BACK);
    }
    remember();
    changed();
  }

  /* A random episode that is not on the done list (and is not the one loaded now).
     Refused while an episode is waiting to be finished, unless that episode's file will not play. */
  async function playRandom() {
    if (state.episode && !(state.status === 'failed' && state.problem === 'audio')) return;
    audio.pause();
    state.status = 'loading';
    state.problem = '';
    state.justFinished = '';
    changed();
    try {
      const list = await loadEpisodes();
      const current = state.episode && state.episode.id;
      let pool = list.filter((e) => !DL.listened.has(e.id) && e.id !== current);
      state.allHeard = false;
      if (!pool.length) {
        pool = list.filter((e) => e.id !== current);
        state.allHeard = true;
      }
      if (!pool.length) pool = list;
      state.episode = pool[Math.floor(Math.random() * pool.length)];
      state.position = 0;
      state.status = 'ready';
      load(state.episode);
      remember();
      changed();
      play();
    } catch (err) {
      state.status = 'failed';
      state.problem = 'feed';
      changed();
    }
  }

  /* Carry on with the episode that was left in the middle, or start a new one. */
  function auto() {
    if (state.episode) toggle();
    else playRandom();
  }

  /* The same, for a screen that starts the sound by being opened: it never pauses what already plays. */
  function start() {
    if (state.status === 'playing' || state.status === 'loading' || !audio.paused) return;
    if (state.status === 'failed' && state.episode) retry();
    else auto();
  }

  const pad = (n) => String(n).padStart(2, '0');
  /* "12:40", or "1:02:40" */
  const clock = (seconds) => {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return DL.ltr(h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`);
  };

  function finish() {
    const episode = state.episode;
    if (!episode) return;
    /* The first thing finished today punches today's cell on the profile card. */
    const today = DL.profile.month().days.find((d) => d.isToday);
    DL.listened.add(episode, audio.duration);
    if (today && !today.total && document.body.dataset.page === 'profile') DL.app.punch(`pf-${today.iso}`);
    state.justFinished = episode.title;
    state.episode = null;
    state.position = 0;
    state.status = 'idle';
    loadedId = null;
    remember();
    /* Listening carries on: the next episode that was not heard yet starts by itself. */
    playRandom().then(() => { state.justFinished = episode.title; changed(); });
  }

  audio.addEventListener('loadedmetadata', () => {
    if (seekTo > 0 && seekTo < audio.duration - 5) audio.currentTime = seekTo;
    seekTo = 0;
  });
  audio.addEventListener('playing', () => {
    state.status = 'playing';
    state.blocked = false;
    changed();
  });
  audio.addEventListener('pause', () => {
    if (audio.ended || state.status !== 'playing') return;
    state.status = 'ready';
    remember();
    changed();
  });
  audio.addEventListener('timeupdate', () => {
    if (!state.episode || loadedId !== state.episode.id) return;
    state.position = audio.currentTime;
    if (Date.now() - lastSave > 5000) {
      lastSave = Date.now();
      remember();
    }
  });
  audio.addEventListener('ended', finish);
  audio.addEventListener('error', () => {
    if (!state.episode) return;
    state.status = 'failed';
    state.problem = 'audio';
    changed();
  });

  /* Buttons on the lock screen, a headset or a car: play, pause and back only. No "forward": see the top of the file. */
  if ('mediaSession' in navigator) {
    const handle = (name, fn) => {
      try { navigator.mediaSession.setActionHandler(name, fn); } catch (err) { /* this browser does not offer that button */ }
    };
    handle('play', () => { if (audio.paused) toggle(); });
    handle('pause', () => audio.pause());
    handle('seekbackward', back);
    /* No "next": one press on a steering wheel would throw away the place in an episode. */
  }

  /* An episode left in the middle waits where it stopped. */
  try {
    const saved = JSON.parse(localStorage.getItem(NOW_KEY) || 'null');
    if (saved && saved.episode && saved.episode.url) {
      state.episode = saved.episode;
      state.position = Number(saved.position) || 0;
      state.status = 'ready';
    }
  } catch (err) {
    /* Nothing saved. */
  }

  DL.podcast = {
    SHOW, BACK,
    state: () => state,
    /* Where the episode is, and how long it is, in seconds. */
    time() {
      const live = state.episode && loadedId === state.episode.id;
      const length = live && Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration : (state.episode && state.episode.seconds) || 0;
      return { position: state.position, length };
    },
    /* The same place as words and as a share of the episode: what both players show. */
    progress() {
      const t = DL.podcast.time();
      const share = t.length ? Math.min(1, t.position / t.length) : 0;
      return {
        ...t,
        share,
        pct: Math.floor(share * 100),
        text: t.length ? `${clock(t.position)} מתוך ${clock(t.length)}` : clock(t.position),
        label: `${Math.floor(share * 100)}% מהפרק נשמעו`,
      };
    },
    playRandom, toggle, retry, back, auto, start,
  };
})(window.DL = window.DL || {});
