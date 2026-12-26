import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  PlaneGeometry, SRGBColorSpace, TextureLoader, MeshBasicMaterial, PMREMGenerator, Scene, AmbientLight,
} from 'three';

const W = 2, H = 3, BOARD = 0.036, SQUARE = 0.05;
const loader = new TextureLoader();
const load = (url) => loader.loadAsync(url).then((t) => { t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t; });
const canvasTexture = (w, h, draw, srgb = true) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c); if (srgb) t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
};

// Thousands of page edges, drawn once as fine irregular lines.
const edgeTexture = (vertical) => canvasTexture(vertical ? 256 : 32, vertical ? 32 : 256, (g, w, h) => {
  g.fillStyle = '#efe6d2'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 256; i += 1) {
    const v = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    g.fillStyle = `rgba(92,68,30,${(v * v * 0.42).toFixed(3)})`;
    if (vertical) g.fillRect(i, 0, 1, h); else g.fillRect(0, i, w, 1);
  }
});

const paper = (g, w, h) => {
  g.fillStyle = '#f6efdf'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i += 1) { g.fillStyle = `rgba(110,84,40,${0.02 + (i % 7) * 0.006})`; g.fillRect((i * 7919) % w, (i * 104729) % h, 2, 1); }
  const s = g.createLinearGradient(0, 0, w * 0.22, 0); s.addColorStop(0, 'rgba(60,40,10,.38)'); s.addColorStop(1, 'rgba(60,40,10,0)');
  g.fillStyle = s; g.fillRect(0, 0, w, h);
};
const wrap = (g, text, x, y, max, lh, limit = 99, firm = false) => {
  // `firm` thickens hairlines that would vanish at an angle.
  const put = (t, at) => { g.fillText(t, x, at); if (firm) g.strokeText(t, x, at); };
  let line = '', n = 0;
  for (const word of text.split(' ')) {
    if (g.measureText(line + word).width > max && line) { put(line.trimEnd(), y + n * lh); line = ''; n += 1; if (n >= limit) return y + n * lh; }
    line += `${word} `;
  }
  put(line.trimEnd(), y + n * lh); return y + (n + 1) * lh;
};
const SERIF = '"Newsreader", Georgia, serif';
const titlePage = (b) => canvasTexture(640, 960, (g, w, h) => {
  paper(g, w, h); g.fillStyle = '#2a1d08'; g.textAlign = 'center';
  g.font = `500 62px ${SERIF}`; const y = wrap(g, b.title, w / 2, 300, 470, 66);
  g.font = `400 30px ${SERIF}`; g.fillText(b.author, w / 2, y + 26);
  g.font = `400 22px ${SERIF}`; g.fillText('Altitude Within', w / 2, h - 90);
});
const samplePage = (b) => canvasTexture(b.opening ? 1280 : 640, b.opening ? 1920 : 960, (g, cw, ch) => {
  const w = 640, h = 960; g.scale(cw / w, ch / h); paper(g, w, h); g.fillStyle = '#2a1d08';
  if (b.opening) { // The words chosen for this page, exactly; a line that starts with a dash goes to the right.
    const long = b.opening.length > 220, size = long ? 34 : 48, step = size * 1.28; let at = long ? 170 : 215; g.fillStyle = g.strokeStyle = '#1c1204'; g.lineWidth = 0.9; g.font = `600 ${size}px ${SERIF}`;
    for (const l of b.opening.split('\n')) { const right = /^[—–]/.test(l); if (!l) at += 34; else { g.textAlign = right ? 'right' : 'left'; if (right) at += 20; at = wrap(g, l, right ? 572 : 84, at, 488, step, 18, true); } }
    return;
  }
  g.font = `500 38px ${SERIF}`; g.fillText(b.sample?.heading || 'Chapter one', 92, 150);
  g.font = `400 25px ${SERIF}`; let y = 220;
  for (const p of b.sample?.paragraphs || [b.hook]) { if (y > h - 120) break; y = wrap(g, p, 92, y, 470, 36, Math.floor((h - 90 - y) / 36)) + 8; }
});

function spineGeometry(depth, bulge) {
  const N = 18, pos = [], uv = [], idx = [];
  const push = (scale, flip) => {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i += 1) {
      const a = i / N, z = (a - 0.5) * depth, x = -bulge * Math.cos((a - 0.5) * Math.PI) - (scale ? 0 : -BOARD);
      pos.push(x, -H / 2, z, x, H / 2, z); uv.push(a, 0, a, 1);
      if (i) { const k = base + i * 2; idx.push(...(flip ? [k - 2, k - 1, k, k, k - 1, k + 1] : [k - 2, k, k - 1, k, k + 1, k - 1])); }
    }
  };
  push(true, false); push(false, true);
  const o = 0, n = (N + 1) * 2;
  for (let i = 0; i < N; i += 1) { // top and bottom caps
    const a = o + i * 2, b2 = n + i * 2;
    idx.push(a + 1, a + 3, b2 + 1, a + 3, b2 + 3, b2 + 1, a, b2, a + 2, a + 2, b2, b2 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

// Warm room reflections, so foil and laminate have something to catch.
export function roomEnvironment(renderer) {
  const s = new Scene(), pm = new PMREMGenerator(renderer);
  const panel = (c, i, w, h, x, y, z) => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(i) })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.background = new Color('#4a4338'); s.add(new AmbientLight());
  panel('#fff8ee', 9, 4, 5, -6, 5, 6); panel('#ffe9c0', 6, 2, 7, 8, 2, 1); panel('#fff4e2', 1.9, 12, 12, 0, 0, 12); panel('#ddb332', 6, 6, 1.2, 0, 6, -6);
  const t = pm.fromScene(s, 0.03).texture; pm.dispose(); return t;
}

/**
 * Builds a hardback from real parts: two boards, a rounded spine, a page block
 * with a hollowed fore-edge, and one loose leaf.
 * @param b {title, author, hook, color, pages, opening, sample, front, back, spine, foil}
 */
export async function createBook(b) {
  const [front, back, spine, foil] = await Promise.all([load(b.front), b.back ? load(b.back) : null, b.spine ? load(b.spine) : null, b.foil ? load(b.foil) : null]);
  const depth = 0.13 + b.pages * 0.0008, group = new Group(), owned = [front, back, spine].filter(Boolean);
  const keep = (x) => { owned.push(x); return x; };
  const mat = (o) => keep(new MeshStandardMaterial({ roughness: 0.62, ...o }));
  const edge = mat({ color: new Color(b.color).multiplyScalar(0.62) });
  const end = mat({ color: new Color(b.color).lerp(new Color('#ddb332'), 0.28), roughness: 0.9 });

  let metal = null;
  if (foil) {
    metal = keep(canvasTexture(512, 768, (g, w, h) => {
      g.drawImage(foil.image, 0, 0, w, h); const d = g.getImageData(0, 0, w, h);
      for (let i = 0; i < d.data.length; i += 4) { const f = d.data[i] / 255; d.data[i + 1] = 158 - f * 78; d.data[i + 2] = f * 235; }
      g.putImageData(d, 0, 0);
    }, false)); foil.dispose();
  }
  const face = mat({ map: front, roughness: metal ? 1 : 0.62, metalness: metal ? 1 : 0, metalnessMap: metal, roughnessMap: metal });
  const board = keep(new BoxGeometry(W, H, BOARD));
  const add = (parent, geo, m) => { const x = new Mesh(geo, m); x.castShadow = true; x.receiveShadow = true; parent.add(x); return x; };

  const hinge = new Group(); hinge.position.set(-W / 2, 0, depth / 2);
  add(hinge, board, [edge, edge, edge, edge, face, end]).position.set(W / 2, 0, BOARD / 2);
  group.add(hinge);
  add(group, board, [edge, edge, edge, edge, end, back ? mat({ map: back }) : mat({ color: b.color })]).position.z = -(depth / 2 + BOARD / 2);

  const bulge = depth * 0.2, total = depth + BOARD * 2;
  add(group, keep(spineGeometry(total, bulge)), spine ? mat({ map: spine }) : mat({ color: b.color })).position.x = -W / 2;

  const bw = W - SQUARE, block = keep(new BoxGeometry(bw, H - SQUARE * 2, depth, 1, 1, 14)), p = block.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const c = Math.cos((p.getZ(i) / depth) * Math.PI);
    p.setX(i, p.getX(i) - (p.getX(i) > 0 ? c * depth * 0.13 : c * bulge * 0.6));
  }
  block.computeVertexNormals();
  const fore = mat({ map: keep(edgeTexture(true)), roughness: 0.95 }), top = mat({ map: keep(edgeTexture(false)), roughness: 0.95 });
  add(group, block, [fore, fore, top, top, mat({ map: keep(samplePage(b)), roughness: 0.95 }), end]).position.x = -SQUARE / 2;

  const LS = 14, leafGeo = keep(new PlaneGeometry(bw - 0.01, H - SQUARE * 2 - 0.01, LS, 1)), rest = leafGeo.attributes.position.array.slice();
  const leafFront = mat({ map: keep(titlePage(b)), roughness: 0.95 });
  const leafBack = mat({ color: '#efe6d2', roughness: 0.95, side: 1 });
  const leaf = new Group(); leaf.position.set(-W / 2, 0, depth / 2 + 0.002); add(leaf, leafGeo, leafFront); add(leaf, leafGeo, leafBack);
  group.add(leaf);

  let last = -1;
  /** open: 0 closed, 1 fully open. */
  const setOpen = (open) => {
    if (Math.abs(open - last) < 0.0005) return; last = open;
    hinge.rotation.y = -open * 2.15; leaf.visible = open > 0.015;
    const lift = Math.max(0, open - 0.12) * 2.45, a = leafGeo.attributes.position, seg = (bw - 0.01) / LS;
    for (let row = 0; row < 2; row += 1) {
      let x = 0, z = 0;
      for (let i = 0; i <= LS; i += 1) {
        const k = row * (LS + 1) + i; a.setXYZ(k, x, rest[k * 3 + 1], z);
        const ang = lift * (1 - 0.55 * (i / LS)); x += Math.cos(ang) * seg; z += Math.sin(ang) * seg;
      }
    }
    a.needsUpdate = true; leafGeo.computeVertexNormals();
  };
  setOpen(0);
  return { group, depth: total, setOpen, dispose: () => owned.forEach((x) => x.dispose()) };
}
