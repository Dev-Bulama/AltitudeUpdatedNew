// The site's own audio controls, over a plain <audio> element.
export function initPlayer(player) {
  const audio = player.querySelector('audio'), listen = document.querySelector('[data-listen]'), play = player.querySelector('[data-play]'), seek = player.querySelector('[data-seek]'), time = player.querySelector('[data-time]');
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const toggle = () => { if (audio.paused) audio.play().catch(() => { time.textContent = 'Could not play'; }); else audio.pause(); };
  listen?.addEventListener('click', () => {
    const open = player.classList.toggle('is-open'); listen.setAttribute('aria-expanded', open);
    if (open) toggle(); else audio.pause();
  });
  play.addEventListener('click', toggle);
  for (const type of ['play', 'pause', 'ended']) audio.addEventListener(type, () => {
    play.setAttribute('aria-label', `${audio.paused ? 'Play' : 'Pause'}${listen ? ' sample' : ''}`);
    player.querySelector('[data-icon-play]').hidden = !audio.paused; player.querySelector('[data-icon-pause]').hidden = audio.paused;
  });
  audio.addEventListener('timeupdate', () => { if (audio.duration) { seek.value = (audio.currentTime / audio.duration) * 100; seek.setAttribute('aria-valuetext', clock(audio.currentTime)); time.textContent = `${clock(audio.currentTime)} / ${clock(audio.duration)}`; } });
  seek.addEventListener('input', () => { if (audio.duration) audio.currentTime = (seek.value / 100) * audio.duration; });
  // Chapter lists: each button loads its own file into the same player.
  for (const b of document.querySelectorAll('[data-chapter]')) b.addEventListener('click', () => {
    document.querySelectorAll('[data-chapter]').forEach((x) => x.toggleAttribute('aria-current', x === b));
    player.querySelector('[data-now]').textContent = b.dataset.chapter; audio.src = b.dataset.src; toggle();
  });
}
