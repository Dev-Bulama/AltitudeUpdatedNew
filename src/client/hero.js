import { createBook } from './three/book.js';
import { createStage, REST } from './three/stage.js';

const ease = (from, to, dt, speed) => from + (to - from) * (1 - Math.exp(-dt * speed));

/** Runs the live book inside [data-stage]. Resolves to null if WebGL is missing. */
export async function startHero({ hero, book, force, calm = false, scrollOpens = true, shade = 0.8, tour = false, onFail }) {
  const stageEl = hero.querySelector('[data-stage]'), openBtn = hero.querySelector('[data-book-open]'), hint = hero.querySelector('[data-turn-hint]');
  const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
  let stage;
  try { stage = createStage(canvas, force ? {} : { failIfMajorPerformanceCaveat: true }); } catch { return null; }
  const { renderer, scene, camera, shadow, rim } = stage, glow = rim.intensity;
  await document.fonts.load('500 40px Newsreader').catch(() => {});

  const cache = new Map();
  const get = (b) => { if (!cache.has(b.id)) { const p = createBook(b); p.catch(() => cache.delete(b.id)); cache.set(b.id, p); } return cache.get(b.id); };
  let current = book, model = await get(book), wanted = book;
  scene.add(model.group);

  const resize = () => {
    const w = stageEl.clientWidth; if (!w) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, w, false);
  };
  const ro = new ResizeObserver(resize); ro.observe(stageEl); resize();

  const pose = { yaw: 0, pitch: 0, spin: 0, open: 0, x: 0 }, target = { yaw: 0, pitch: 0, x: 0 };
  let opened = false, drag = null, dragYaw = 0, velocity = 0, lastDrag = 0, scroll = 0, time = 0;
  // A slow full turn, so nobody misses that the book is real: soon after the
  // page opens, then twice more. The first touch or scroll ends it for good.
  const TURN = 5.5, REST_BETWEEN = 7; let turns = tour ? 3 : 0, clock = TURN + REST_BETWEEN - 0.7, turn = 0;
  const endTour = () => { turns = 0; dragYaw += turn; turn = 0; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function frame(dt) {
    time += dt;
    scroll = scrollOpens ? clamp(scrollY / Math.max(1, hero.offsetHeight * 0.8), 0, 1) : 0;
    if (tour && (turns || turn)) {
      clock += dt; if (clock >= TURN + REST_BETWEEN && turns && !scroll && !opened) { clock = 0; turns -= 1; }
      const u = clamp(clock / TURN, 0, 1); turn = u < 1 ? (u * u * u * (u * (u * 6 - 15) + 10)) * Math.PI * 2 : 0;
    }
    if (!drag) {
      dragYaw += velocity * dt; velocity *= Math.exp(-dt * 3);
      if (time - lastDrag > 2.5) dragYaw = ease(dragYaw, Math.round(dragYaw / (Math.PI * 2)) * Math.PI * 2, dt, 1.6);
    }
    const open = opened ? 1 : turn ? 0 : scroll * 0.42;
    pose.open = ease(pose.open, open, dt, 3.6); pose.yaw = ease(pose.yaw, target.yaw, dt, 4); pose.pitch = ease(pose.pitch, target.pitch, dt, 4);
    pose.x = ease(pose.x, target.x, dt, 6);
    // Turn toward the reader as the cover opens, and make room for the board.
    const lift = (calm ? 0 : Math.sin(time * 0.9)) * 0.035 * Math.min(1, time), g = model.group, scale = 1 - pose.open * 0.2;
    g.rotation.set(REST.x + pose.pitch, REST.y - pose.open * 0.82 + pose.yaw + dragYaw + turn + pose.x * 0.5, REST.z);
    rim.intensity = glow * (1 - 0.75 * Math.min(1, Math.max(0, 0.5 - Math.cos(g.rotation.y)))); // the back cover faces this light
    g.position.set(pose.open * 0.5 + pose.x, lift, 0); g.scale.setScalar(scale);
    shadow.material.opacity = shade - lift * 3; shadow.position.x = 0.05 + pose.x + pose.open * 0.1;
    model.setOpen(pose.open);
    renderer.render(scene, camera);
  }

  let raf = 0, last = 0, onScreen = true, frames = 0, slow = 0, heavy = 0, dead = false;
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (force && now - last < 300) return; // software rendering in the screenshot script
    const dt = (now - last) / 1000; last = now;
    // Phones that cannot keep up go back to the still image: after 22 slow
    // frames, or sooner when a few very slow ones add up to two seconds.
    if (!force && frames < 60) { frames += 1; if (frames > 3 && dt < 2) heavy += Math.max(0, dt - 0.15); if (frames > 15 && dt > 0.075) slow += 1; if (slow > 22 || heavy > 2 || (frames > 3 && dt >= 2)) { fail(); return; } }
    frame(Math.min(dt, force ? 0.4 : 0.05));
  };
  const play = () => { const run = !dead && onScreen && !document.hidden; if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } else if (!run && raf) { cancelAnimationFrame(raf); raf = 0; } };
  function fail() {
    dead = true; play(); io.disconnect(); ro.disconnect(); stageEl.classList.remove('is-live'); canvas.remove(); openBtn.hidden = true; if (hint) hint.hidden = true;
    cache.forEach((p) => p.then((m) => m.dispose()).catch(() => {})); renderer.dispose(); onFail();
  }
  const io = new IntersectionObserver((e) => { onScreen = e[0].isIntersecting; play(); }); io.observe(stageEl);
  document.addEventListener('visibilitychange', play);
  canvas.addEventListener('webglcontextlost', () => { if (!dead) fail(); });

  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || drag || calm) return;
    const r = stageEl.getBoundingClientRect();
    target.yaw = clamp((e.clientX - r.left - r.width / 2) / innerWidth, -0.6, 0.6) * 0.5; target.pitch = clamp((e.clientY - r.top - r.height / 2) / innerHeight, -0.6, 0.6) * 0.22;
  });
  hero.addEventListener('pointerleave', () => { target.yaw = target.pitch = 0; });
  // touch-action: pan-y leaves vertical swipes to the page; only sideways drags arrive here.
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: 0, t: performance.now() }; velocity = 0; endTour(); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const d = e.clientX - drag.x, now = performance.now(), k = 6 / stageEl.clientWidth; drag.x = e.clientX; drag.moved += Math.abs(d); dragYaw += d * k;
    velocity = clamp((d * k * 1000) / Math.max(8, now - drag.t), -7, 7); drag.t = now;
  });
  const setOpen = (v) => { opened = v; if (v) { endTour(); lastDrag = -9; } openBtn.setAttribute('aria-pressed', v); openBtn.lastElementChild.textContent = v ? 'Close the book' : 'Open the book'; };
  canvas.addEventListener('pointerup', (e) => { if (drag && drag.moved < 6 && Math.abs(e.clientY - drag.y) < 6) setOpen(!opened); drag = null; lastDrag = time; });
  canvas.addEventListener('pointercancel', () => { drag = null; velocity = 0; lastDrag = time; });
  openBtn.addEventListener('click', () => setOpen(!opened)); openBtn.hidden = false; if (hint) hint.hidden = false;

  stageEl.append(canvas); frame(0); stageEl.classList.add('is-live'); play();

  return {
    book: () => current,
    stop: () => { if (!dead) fail(); },
    async show(b) {
      wanted = b; setOpen(false);
      const next = get(b); target.x = -4.4; // slide out while the next one loads
      const [m] = await Promise.all([next.catch(() => null), new Promise((r) => { setTimeout(r, 330); })]);
      if (dead || wanted !== b) return;
      if (!m) { fail(); return; }
      scene.remove(model.group); model = m; current = b; scene.add(m.group); dragYaw = 0; velocity = 0; turn = 0; if (tour) { turns = 1; clock = TURN + REST_BETWEEN - 1; } pose.x = 4.4; target.x = 0;
    },
  };
}
