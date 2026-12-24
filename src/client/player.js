// The site's own audio controls, over a plain <audio> element.
import { placeKeeper } from './save-place.js';

export function initPlayer(player) {
  const $ = (s) => player.querySelector(s), audio = $('audio'), listen = document.querySelector('[data-listen]'), play = $('[data-play]'), seek = $('[data-seek]'), time = $('[data-time]');
  const clock = (s) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(s >= 3600 ? 2 : 1, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const start = () => audio.play().catch((e) => { if (e.name !== 'AbortError') time.textContent = 'Could not play'; }), toggle = () => { if (audio.paused) start(); else audio.pause(); };
  listen?.addEventListener('click', () => {
    const open = player.classList.toggle('is-open'); listen.setAttribute('aria-expanded', open);
    if (open) toggle(); else audio.pause();
  });
  play.addEventListener('click', toggle);
  for (const type of ['play', 'pause', 'ended']) audio.addEventListener(type, () => {
    play.setAttribute('aria-label', `${audio.paused ? 'Play' : 'Pause'}${listen ? ' sample' : ''}`);
    $('[data-icon-play]').hidden = !audio.paused; $('[data-icon-pause]').hidden = audio.paused;
  });
  audio.addEventListener('timeupdate', () => { if (audio.duration) { seek.value = (audio.currentTime / audio.duration) * 100; seek.setAttribute('aria-valuetext', clock(audio.currentTime)); time.textContent = `${clock(audio.currentTime)} / ${clock(audio.duration)}`; } });
  seek.addEventListener('input', () => { if (audio.duration) audio.currentTime = (seek.value / 100) * audio.duration; });

  // Chapter lists: each button loads its own file into the same player.
  const chapters = [...document.querySelectorAll('[data-chapter]')]; if (!chapters.length) return;
  let now = 0; const keeper = player.dataset.book && placeKeeper({ book: player.dataset.book, kind: 'audiobook', token: player.dataset.token });
  const rate = $('[data-rate]'), sleep = $('[data-sleep]'), speed = () => { if (rate) audio.playbackRate = audio.defaultPlaybackRate = Number(rate.value); };
  const choose = (i, at = 0) => {
    now = i; const b = chapters[i]; chapters.forEach((x) => x.toggleAttribute('aria-current', x === b)); $('[data-now]').textContent = b.dataset.chapter; audio.src = b.dataset.src;
    audio.addEventListener('loadedmetadata', () => { speed(); if (at) audio.currentTime = Math.min(at, Math.max(0, audio.duration - 2)); }, { once: true }); if (at) { audio.preload = 'metadata'; time.textContent = `From ${clock(at)}`; }
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: b.dataset.chapter, album: player.dataset.title || document.title, artwork: player.dataset.cover ? [{ src: player.dataset.cover, type: 'image/webp' }] : [] });
  };
  const save = (leaving) => { if (keeper && chapters[now].dataset.file && audio.currentTime > 1) keeper.save({ spot: `${chapters[now].dataset.file}:${Math.floor(audio.currentTime)}`, percent: audio.ended && now === chapters.length - 1 ? 100 : ((now + audio.currentTime / (audio.duration || Infinity)) / chapters.length) * 100, label: `${chapters[now].dataset.chapter}, ${clock(audio.currentTime)} in` }, leaving); };
  chapters.forEach((b, i) => b.addEventListener('click', () => { save(); choose(i); start(); }));
  player.querySelectorAll('[data-skip]').forEach((b) => b.addEventListener('click', () => { if (audio.duration) audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + Number(b.dataset.skip))); }));
  if (rate) { try { rate.value = localStorage.getItem('listen-rate') || '1'; } catch { /* fine */ } if (!rate.value) rate.value = '1'; rate.addEventListener('change', () => { speed(); try { localStorage.setItem('listen-rate', rate.value); } catch { /* fine */ } }); speed(); }
  let bedtime; sleep?.addEventListener('change', () => { clearTimeout(bedtime); if (Number(sleep.value)) bedtime = setTimeout(() => { audio.pause(); sleep.value = '0'; }, Number(sleep.value) * 60_000); });
  audio.addEventListener('ended', () => { save(); if (sleep?.value === 'end') { sleep.value = '0'; return; } if (chapters[now + 1]) { choose(now + 1); start(); } });
  let last = 0; audio.addEventListener('timeupdate', () => { if (Math.abs(audio.currentTime - last) > 15) { last = audio.currentTime; save(); } });
  audio.addEventListener('pause', () => { if (!audio.ended) save(); }); addEventListener('pagehide', () => save(true));
  if ('mediaSession' in navigator) for (const [name, fn] of [['seekbackward', () => { audio.currentTime -= 15; }], ['seekforward', () => { audio.currentTime += 30; }], ['previoustrack', () => { if (chapters[now - 1]) { choose(now - 1); start(); } }], ['nexttrack', () => { if (chapters[now + 1]) { choose(now + 1); start(); } }]]) try { navigator.mediaSession.setActionHandler(name, fn); } catch { /* not on this browser */ }
  if (keeper) { const [, file, at] = /^(\d+):(\d+)$/.exec(player.dataset.spot || keeper.local()) || [], i = chapters.findIndex((c) => c.dataset.file === file); if (i >= 0) choose(i, Number(at)); }
}
