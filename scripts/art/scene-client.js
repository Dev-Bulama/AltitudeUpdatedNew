import * as T from 'three';
import { createBook } from '../../src/client/three/book.js';
import { createStage, REST } from '../../src/client/three/stage.js';

const stageFor = (w, h) => {
  const canvas = document.createElement('canvas'), s = createStage(canvas, { preserveDrawingBuffer: true });
  s.renderer.setSize(w, h, false); s.camera.aspect = w / h; s.camera.updateProjectionMatrix(); s.key.shadow.mapSize.set(2048, 2048); return s;
};
const finish = (s) => { s.renderer.render(s.scene, s.camera); const u = s.renderer.domElement.toDataURL('image/png'); s.renderer.dispose(); return u; };
const std = (o) => new T.MeshStandardMaterial({ roughness: 0.8, ...o });
const mesh = (g, m) => { const x = new T.Mesh(g, m); x.castShadow = x.receiveShadow = true; return x; };
const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
const img = async (u) => { const i = new Image(); i.src = u; await i.decode(); return i; };
const slab = (w, h, d, r) => {
  const s = new T.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 14 });
};
function device(w, h, screen) {
  const g = new T.Group(), body = mesh(slab(w, h, 0.07, 0.14), std({ color: '#1b1409', roughness: 0.35, metalness: 0.5 }));
  const face = new T.Mesh(new T.PlaneGeometry(w - 0.12, h - 0.12), new T.MeshBasicMaterial({ map: screen, toneMapped: false }));
  face.position.z = 0.0935; g.add(body, face); return g;
}
async function reader(b) {
  return device(1.75, 2.45, tex(815, 1165, (g, w, h) => {
    g.fillStyle = '#f7f1e3'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a1d08'; g.font = '500 58px "Newsreader"'; g.fillText(b.sample.heading, 90, 190);
    g.font = '400 37px "Newsreader"'; let y = 280;
    for (const p of b.sample.paragraphs) { let line = ''; for (const word of p.split(' ')) { if (g.measureText(line + word).width > w - 180) { if (y < h - 130) g.fillText(line, 90, y); y += 55; line = ''; } line += `${word} `; } if (y < h - 130) g.fillText(line, 90, y); y += 80; }
    g.fillStyle = '#d9cba5'; g.fillRect(90, h - 70, w - 180, 6); g.fillStyle = '#b9861c'; g.fillRect(90, h - 70, 150, 6);
  }));
}
async function player(b) {
  const cover = await img(b.front);
  return device(1.12, 2.3, tex(500, 1090, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, b.color); bg.addColorStop(1, '#171107'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.drawImage(cover, 115, 110, 270, 405); g.fillStyle = '#fff6df'; g.textAlign = 'center'; g.font = '500 40px "Newsreader"'; g.fillText(b.title, w / 2, 600); g.font = '400 27px "Newsreader"'; g.fillStyle = '#e2cd93'; g.fillText('Chapter 4', w / 2, 645);
    for (let i = 0; i < 44; i += 1) { const a = 12 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 66; g.fillStyle = i < 17 ? '#ddb332' : 'rgba(255,246,223,.35)'; g.fillRect(48 + i * 9.3, 755 - a / 2, 5, a); }
    g.fillStyle = '#ddb332'; g.beginPath(); g.arc(w / 2, 905, 58, 0, 7); g.fill(); g.fillStyle = '#171107'; g.fillRect(w / 2 - 19, 880, 13, 50); g.fillRect(w / 2 + 6, 880, 13, 50);
    g.strokeStyle = '#fff6df'; g.lineWidth = 6; g.lineCap = 'round'; for (const s of [-1, 1]) { g.beginPath(); g.arc(w / 2 + s * 140, 905, 24, s > 0 ? -2.4 : -5.2, s > 0 ? 2 : -0.8); g.stroke(); }
  }));
}
function headphones() {
  const g = new T.Group(), band = mesh(new T.TorusGeometry(0.95, 0.075, 16, 60, Math.PI), std({ color: '#2b1f0b', roughness: 0.5 }));
  g.add(band);
  for (const s of [-1, 1]) {
    const cup = mesh(new T.CylinderGeometry(0.46, 0.46, 0.2, 40), std({ color: '#c79a2a', metalness: 0.9, roughness: 0.32 })); cup.rotation.z = Math.PI / 2; cup.position.set(s * 1.02, -0.2, 0);
    const pad = mesh(new T.TorusGeometry(0.36, 0.13, 16, 40), std({ color: '#2b1f0b' })); pad.rotation.y = Math.PI / 2; pad.position.set(s * 0.86, -0.2, 0); g.add(cup, pad);
  }
  return g;
}
const warmShadow = (s, w, d, x, y, z, o = 1) => { const m = s.shadow.clone(); m.material = s.shadow.material.clone(); m.material.opacity = o; m.visible = true; m.scale.set(w / 3.7, d / 1.7, 1); m.position.set(x, y, z); s.scene.add(m); };

window.scenes = {
  async poster(data, w, h, id) {
    const s = stageFor(w, h), b = await createBook(data.find((x) => x.id === id)); b.group.rotation.set(REST.x, REST.y, REST.z); s.scene.add(b.group); return finish(s);
  },
  async complete(data, w, h, id) {
    const s = stageFor(w, h), d = data.find((x) => x.id === id), b = await createBook(d), r = await reader(d), p = await player(d); s.shadow.visible = false;
    s.camera.position.set(0, 1.1, 10.4); s.camera.lookAt(0.1, 0, 0);
    b.group.rotation.y = 0.5; b.group.position.set(-1.45, 0.1, -0.2); r.rotation.set(-0.06, -0.12, 0); r.position.set(0.75, -0.17, 0.2); p.rotation.set(-0.06, -0.34, 0); p.position.set(2.2, -0.25, 0.85);
    s.scene.add(b.group, r, p); warmShadow(s, 3.8, 1.7, -1.4, -1.42, -0.1, 0.8); warmShadow(s, 2.7, 1, 0.8, -1.42, 0.3, 0.7); warmShadow(s, 1.8, 0.8, 2.2, -1.42, 0.9, 0.7); return finish(s);
  },
  async format(data, w, h, kind) {
    const s = stageFor(w, h); s.shadow.visible = false; s.camera.position.set(0, 0.9, 9.2); s.camera.lookAt(0, -0.05, 0);
    if (kind === 'physical') { const [a, c] = await Promise.all([13, 7].map((i) => createBook(data.find((x) => x.id === i)))); a.group.rotation.y = 0.62; a.group.position.set(-0.75, 0.05, 0.3); c.group.rotation.y = 0.5; c.group.position.set(1.05, 0.05, -0.7); s.scene.add(a.group, c.group); warmShadow(s, 5.6, 2, 0.1, -1.47, 0, 0.8); }
    if (kind === 'ebook') { const r = await reader(data.find((x) => x.id === 3)); r.rotation.set(-0.1, -0.42, 0.03); r.scale.setScalar(1.2); s.scene.add(r); warmShadow(s, 3.6, 1.2, 0, -1.55, 0.1, 0.8); }
    if (kind === 'audiobook') { const p = await player(data.find((x) => x.id === 12)), hp = headphones(); p.rotation.set(-0.08, 0.32, 0.04); p.scale.setScalar(1.25); p.position.set(0.75, 0, 0); hp.rotation.set(0.1, 0.6, 0.12); hp.scale.setScalar(1.12); hp.position.set(-1.2, -0.62, 0.3); s.scene.add(p, hp); warmShadow(s, 5, 1.6, 0, -1.5, 0.1, 0.75); }
    return finish(s);
  },
  async still(data, w, h, n) {
    const s = stageFor(w, h), get = (id) => createBook(data.find((x) => x.id === id)); s.shadow.visible = false;
    const wood = tex(1024, 1024, (g, W, H) => { g.fillStyle = ['', '#7a5327', '#5d3a18', '#33210f', '#a77f49', '#8a6a3c', '#4b3a24'][n]; g.fillRect(0, 0, W, H); for (let i = 0; i < 420; i += 1) { g.strokeStyle = `rgba(${i % 3 ? '30,16,4' : '255,214,140'},${0.03 + (i % 5) * 0.012})`; g.lineWidth = 1 + (i % 4); g.beginPath(); const y = (i * 137.5) % H; g.moveTo(0, y); g.bezierCurveTo(W * 0.3, y + (i % 9) - 4, W * 0.6, y - (i % 7), W, y + 3); g.stroke(); } for (let i = 1; i < 4; i += 1) { g.fillStyle = 'rgba(20,10,2,.5)'; g.fillRect(0, i * 256, W, 3); } });
    wood.wrapS = wood.wrapT = T.RepeatWrapping; wood.repeat.set(2, 2);
    const table = mesh(new T.PlaneGeometry(24, 24), std({ map: wood, roughness: 0.7 })); table.rotation.x = -Math.PI / 2; s.scene.add(table);
    const wall = mesh(new T.PlaneGeometry(40, 20), std({ color: ['', '#c9a55a', '#8a4a26', '#16262a', '#fff', '#5a4570', '#2c5a47'][n], roughness: 1 })); wall.position.set(0, 8, -5); s.scene.add(wall);
    s.scene.environmentIntensity = n === 3 ? 0.16 : 0.3; s.key.intensity = n === 3 ? 0.5 : 4.2; s.key.position.set(-6, 6.5, 5); Object.assign(s.key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, far: 26 }); s.key.shadow.camera.updateProjectionMatrix(); s.key.shadow.mapSize.set(3072, 3072);
    const pane = (x, y, z, a, c) => { const m = new T.Mesh(new T.PlaneGeometry(a, c), new T.MeshBasicMaterial({ side: 2, colorWrite: false, depthWrite: false })); m.castShadow = true; m.position.set(x, y, z); m.lookAt(0, 1, 0); s.scene.add(m); return m; };
    const dir = s.key.position.clone().normalize();
    if (n < 3 || n > 4) { const o = dir.clone().multiplyScalar(6.6); const f = new T.Group(); f.position.copy(o); f.lookAt(0, 0, 0); for (const [x, y, a, c] of [[0, 0, 0.16, 9], [0, 0.7, 9, 0.16], [-3.4, 0, 3, 9], [3.4, 0, 3, 9], [0, 4.2, 9, 3.4], [0, -4.4, 9, 3.4]]) { const m = new T.Mesh(new T.PlaneGeometry(a, c), new T.MeshBasicMaterial({ side: 2, colorWrite: false, depthWrite: false })); m.castShadow = true; m.position.set(x, y, 0); f.add(m); } s.scene.add(f); }
    const flat = (b, x, y, z, ry) => { const g = new T.Group(); b.group.rotation.x = -Math.PI / 2; g.add(b.group); g.rotation.y = ry; g.position.set(x, y + b.depth / 2, z); s.scene.add(g); return y + b.depth; };
    if (n === 1) { const [a, c] = await Promise.all([get(1), get(10)]); let y = flat(c, 0.5, 0, 0.2, 0.42); a.setOpen(0.62); flat(a, 0.62, y, 0.1, 0.12); s.camera.position.set(1.2, 7, 8.8); s.camera.lookAt(0.1, 0.9, 0); }
    if (n === 2) { const [a, c, d, e] = await Promise.all([get(12), get(9), get(8), get(2)]); let y = flat(a, 0, 0, 0, 1.42); y = flat(c, 0.05, y, 0.03, 1.66); y = flat(d, 0, y, 0, 1.5); flat(e, 0.1, y, 0.05, 1.86); s.camera.position.set(-3.2, 4.4, 8); s.camera.lookAt(0, 0.7, 0); }
    if (n === 3) { const [a, c] = await Promise.all([get(3), get(7)]); a.group.rotation.y = 0.35; a.group.position.set(-0.5, 1.52, 0); flat(c, 1.9, 0, 1.4, 0.5); const lamp = new T.PointLight('#ffd592', 34, 16, 2); lamp.position.set(1.75, 1.75, 0.9); lamp.castShadow = true; lamp.shadow.radius = 6; lamp.shadow.mapSize.set(1024, 1024); const globe = new T.Mesh(new T.SphereGeometry(0.42, 32, 24), new T.MeshBasicMaterial({ color: '#ffe3a6' })); globe.position.set(2.1, 1.15, 0.35); const base = mesh(new T.CylinderGeometry(0.2, 0.34, 0.7, 32), std({ color: '#c79a2a', metalness: 0.9, roughness: 0.35 })); base.position.set(2.1, 0.72, 0.35); s.scene.add(a.group, lamp, globe, base); s.camera.position.set(0.9, 2.6, 10.6); s.camera.lookAt(0.75, 1.3, 0); }
    if (n === 4) { const [a, c] = await Promise.all([get(4), get(9)]); flat(c, 1.5, 0, -0.9, -0.5); flat(a, -0.4, 0, 0.3, 0.2); for (let i = 0; i < 16; i += 1) { const m = pane(-4.2 + (i % 5) * 0.75, 4.2 + (i % 4) * 0.6, 3.2 - (i % 3) * 0.8, 0.32, 2.6); m.rotation.z = i * 0.7; } s.camera.position.set(0.3, 9, 2.6); s.camera.lookAt(0.3, 0, -0.1); }
    if (n === 5) { const [a, c] = await Promise.all([get(11), get(5)]); const y = flat(a, -0.7, 0, 0.2, 1.75); flat(c, -0.75, y, 0.15, 1.5); const pts = [[0, 0], [0.42, 0], [0.5, 0.1], [0.52, 0.95], [0.47, 0.95], [0.45, 0.14], [0, 0.12]].map((v) => new T.Vector2(...v)); const mug = mesh(new T.LatheGeometry(pts, 48), std({ color: '#f0e4c8', roughness: 0.35, side: 2 })); mug.position.set(1.9, 0, 0.7); const tea = mesh(new T.CircleGeometry(0.46, 40), std({ color: '#6b330c', roughness: 0.12 })); tea.rotation.x = -Math.PI / 2; tea.position.set(1.9, 0.78, 0.7); const grip = mesh(new T.TorusGeometry(0.27, 0.06, 14, 40), std({ color: '#f0e4c8', roughness: 0.35 })); grip.position.set(2.45, 0.5, 0.7); s.scene.add(mug, tea, grip); s.camera.position.set(0.8, 4.6, 7.6); s.camera.lookAt(0.3, 0.35, 0); }
    if (n === 6) { const [a, c, d] = await Promise.all([get(7), get(2), get(4)]); flat(c, 0.3, 0, 0.1, 1.5); a.group.rotation.set(-0.16, 0.42, 0); a.group.position.set(-0.7, 1.95, -0.5); a.group.position.y = 1.52 + c.depth; flat(d, 2.4, 0, 1.2, 0.7); s.scene.add(a.group); s.camera.position.set(0.9, 3.3, 13); s.camera.lookAt(0.4, 1.55, 0); }
    return finish(s);
  },
  // A bookshop wall, out of focus, with one lamp.
  async room(data, w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); let k = 7; const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647; };
    g.fillStyle = '#120c04'; g.fillRect(0, 0, w, h); const cols = ['#4a3110', '#6b430c', '#3a2a14', '#7d5006', '#54391a', '#2e2110', '#8a6420', '#a9822f', '#5a2c14', '#22332f', '#c9a04a'];
    const o = document.createElement('canvas'); o.width = w; o.height = h; const q = o.getContext('2d'); q.fillStyle = '#1a1105'; q.fillRect(0, 0, w, h);
    for (let y = -60; y < h - 170; y += 236) { let x = -10; while (x < w) { const bw = 20 + rnd() * 40, bh = 130 + rnd() * 66; if (rnd() < 0.07) { x += bw * 1.6; continue; } q.fillStyle = cols[Math.floor(rnd() ** 1.4 * cols.length)]; q.fillRect(x, y + 206 - bh, bw, bh); q.fillStyle = 'rgba(255,220,140,.16)'; q.fillRect(x + 3, y + 206 - bh, 5, bh); if (rnd() < 0.5) { q.fillStyle = 'rgba(235,196,96,.5)'; q.fillRect(x + 5, y + 206 - bh * 0.8, bw - 10, 9); } x += bw + 1.5; } q.fillStyle = '#3b260b'; q.fillRect(0, y + 206, w, 22); q.fillStyle = 'rgba(255,214,130,.25)'; q.fillRect(0, y + 206, w, 3); }
    g.filter = 'blur(9px)'; g.drawImage(o, 0, 0); g.filter = 'none';
    const shade = g.createRadialGradient(w * 0.71, h * 0.36, 60, w * 0.71, h * 0.4, w * 0.6); shade.addColorStop(0, 'rgba(23,17,7,.12)'); shade.addColorStop(0.42, 'rgba(23,17,7,.6)'); shade.addColorStop(1, 'rgba(23,17,7,.985)'); g.fillStyle = shade; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'screen'; const glow = g.createRadialGradient(w * 0.71, h * 0.2, 0, w * 0.71, h * 0.3, w * 0.34); glow.addColorStop(0, 'rgba(255,212,130,.62)'); glow.addColorStop(0.4, 'rgba(221,150,50,.2)'); glow.addColorStop(1, 'rgba(125,80,6,0)'); g.fillStyle = glow; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over';
    const tb = g.createLinearGradient(0, h - 210, 0, h); tb.addColorStop(0, '#4b2f0d'); tb.addColorStop(0.04, '#33200a'); tb.addColorStop(1, '#171107'); g.fillStyle = tb; g.fillRect(0, h - 200, w, 200);
    const sheen = g.createRadialGradient(w * 0.71, h - 190, 0, w * 0.71, h - 190, w * 0.3); sheen.addColorStop(0, 'rgba(255,200,100,.34)'); sheen.addColorStop(1, 'rgba(255,200,100,0)'); g.fillStyle = sheen; g.fillRect(0, h - 200, w, 200);
    const left = g.createLinearGradient(0, 0, w * 0.5, 0); left.addColorStop(0, 'rgba(23,17,7,.96)'); left.addColorStop(1, 'rgba(23,17,7,0)'); g.fillStyle = left; g.fillRect(0, 0, w, h);
    return c.toDataURL('image/png');
  },
};
