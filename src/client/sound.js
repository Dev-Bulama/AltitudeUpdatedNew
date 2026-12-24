// Soft rain for reading at night. Made in the browser, so there is nothing to
// download, and never on until someone asks for it.
let ctx, volume;
const buttons = () => document.querySelectorAll('[data-sound]'), KEY = 'rain';
const show = (on) => { for (const b of buttons()) { b.setAttribute('aria-pressed', on); b.querySelector('[data-sound-now]').textContent = on ? 'on' : 'off'; } };
function make() {
  ctx = new AudioContext(); const seconds = 8, n = ctx.sampleRate * seconds, noise = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c += 1) { const d = noise.getChannelData(c); let low = 0; for (let i = 0; i < n; i += 1) { const w = Math.random() * 2 - 1; low = (low + 0.03 * w) / 1.03; d[i] = low * 2.6 + w * 0.05 + (Math.random() < 0.00025 ? w * 0.4 : 0); } for (let i = 0; i < 4000; i += 1) d[i] = d[i] * (i / 4000) + d[n - 4000 + i] * (1 - i / 4000); }
  const source = ctx.createBufferSource(), soft = ctx.createBiquadFilter(); source.buffer = noise; source.loop = true; source.loopEnd = seconds - 4000 / ctx.sampleRate; soft.type = 'lowpass'; soft.frequency.value = 2600;
  volume = ctx.createGain(); volume.gain.value = 0; source.connect(soft).connect(volume).connect(ctx.destination); source.start();
}
async function play(on) {
  if (on && !ctx) make(); if (!ctx) return; if (on) await ctx.resume();
  volume.gain.linearRampToValueAtTime(on ? 0.16 : 0, ctx.currentTime + 1.2); if (!on) setTimeout(() => { if (volume.gain.value < 0.01) ctx.suspend(); }, 1400);
}
const store = (v) => { try { if (v === undefined) return sessionStorage.getItem(KEY); sessionStorage.setItem(KEY, v); } catch { /* private window */ } return null; };
for (const b of buttons()) b.addEventListener('click', () => { const on = b.getAttribute('aria-pressed') !== 'true'; show(on); store(on ? '1' : ''); play(on); });
// Kept on from page to page in one visit. Browsers wait for a tap before sound.
if (store() === '1') { show(true); addEventListener('pointerdown', (e) => { if (!e.target.closest?.('[data-sound]') && store() === '1') play(true); }, { once: true }); }
