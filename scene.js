/* =====================================================================
   scene.js：好厝邊島的 3D 世界（Three.js r128）
   第一階段：天空、海、六座島、五國特色橋、矮柵欄與開口、地標、Q版角色移動
   ===================================================================== */
'use strict';

const World = (() => {
  // ---------- 小工具 ----------
  const V3 = THREE.Vector3;
  let seed = 20261210;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const R = (a, b) => a + (b - a) * rand();
  const TAU = Math.PI * 2;

  // 材質快取：同一個顏色只做一個材質
  const mats = new Map();
  function mat(color, glow = 0) {
    const key = color + '_' + glow;
    if (!mats.has(key)) {
      const m = new THREE.MeshPhongMaterial({ color, flatShading: true, shininess: 6 });
      if (glow) { m.emissive = new THREE.Color(color); m.emissiveIntensity = glow; m.userData.glow = glow; }
      mats.set(key, m);
    }
    return mats.get(key);
  }

  // 合併幾何：把很多小零件合成「同顏色一個網格」，大幅減少繪製次數
  class Batch {
    constructor() { this.parts = new Map(); }
    add(geo, color, x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0, glow = 0) {
      const m = new THREE.Matrix4().compose(new V3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(sx, sy, sz));
      let g = geo.index ? geo.toNonIndexed() : geo.clone();
      g.applyMatrix4(m);
      const key = color + '_' + glow;
      if (!this.parts.has(key)) this.parts.set(key, { color, glow, list: [] });
      this.parts.get(key).list.push(g);
    }
    build(parent, shadow = true) {
      this.parts.forEach(({ color, glow, list }) => {
        let n = 0; list.forEach(g => n += g.attributes.position.count);
        const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
        let o = 0;
        list.forEach(g => { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        const mesh = new THREE.Mesh(geo, mat(color, glow));
        mesh.castShadow = shadow && !glow; mesh.receiveShadow = true;
        parent.add(mesh);
      });
      this.parts.clear();
    }
  }
  // 常用形狀（尺寸 1，靠縮放改大小）
  const G = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
    cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
    cone: new THREE.ConeGeometry(1, 1, 6),
    cone4: new THREE.ConeGeometry(1, 1, 4),
    roof4: new THREE.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4),   // 四邊對齊軸線的屋頂（可以不等比縮放）
    ball: new THREE.IcosahedronGeometry(1, 0),
    sph: new THREE.SphereGeometry(1, 10, 8),
    ring: new THREE.TorusGeometry(1, 0.28, 6, 12),
  };

  // ---------- 島嶼資料 ----------
  // 位置依照世界地圖：台灣在中心，北方是 -z
  const ISLANDS = [
    { id: 'tw', name: '台灣・中心島', short: '台灣', x: 0, z: 0, r: 15, land: 0x86b863, side: 0x6b5a48, color: '#e8483b', chip: '#fbe1dc' },
    { id: 'jp', name: '日本・櫻花島', short: '日本', x: 25.6, z: -25.2, r: 12, land: 0xe6a9b8, side: 0x8a5a62, color: '#f4a7b9', chip: '#fde4ea' },
    { id: 'kr', name: '韓國・青瓷島', short: '韓國', x: -9.0, z: -34.9, r: 12, land: 0x9fcdbf, side: 0x5c7d78, color: '#5fa8a0', chip: '#dcefec' },
    { id: 'ph', name: '菲律賓・椰林島', short: '菲律賓', x: 15.8, z: 32.4, r: 12, land: 0x9bd07e, side: 0x3e6b5a, color: '#3fa66b', chip: '#dcf0e3' },
    { id: 'vn', name: '越南・稻田島', short: '越南', x: -24.5, z: 26.3, r: 12, land: 0xd8c055, side: 0x6e6a3a, color: '#e6b422', chip: '#faefc8' },
    { id: 'th', name: '泰國・金頂島', short: '泰國', x: -35.6, z: -6.1, r: 12, land: 0xe2b35e, side: 0x8a5a2a, color: '#e2622b', chip: '#fbe3d4' },
  ];
  const byId = Object.fromEntries(ISLANDS.map(I => [I.id, I]));
  const TW = byId.tw;
  const WATER_Y = -0.35;   // 海面高度：島只比海面高一點點，像漂在水上
  const BRIDGE_W = 2.4;    // 橋的寬度

  // 每座外島的「背面方向」（離開台灣的方向）與「側面方向」
  ISLANDS.forEach(I => {
    if (I.id === 'tw') return;
    const d = Math.hypot(I.x, I.z);
    I.back = new THREE.Vector2(I.x / d, I.z / d);
    I.sideV = new THREE.Vector2(-I.back.y, I.back.x);
  });
  // 島上的區域座標 → 世界座標（a：往背面，b：往側面）
  const L = (I, a, b) => ({ x: I.x + I.back.x * a + I.sideV.x * b, z: I.z + I.back.y * a + I.sideV.y * b });

  // ---------- 橋 ----------
  const BRIDGES = ISLANDS.filter(I => I.id !== 'tw').map(I => {
    const d = Math.hypot(I.x, I.z), ux = I.x / d, uz = I.z / d;
    const a = { x: ux * (TW.r - 1.6), z: uz * (TW.r - 1.6) };
    const b = { x: I.x - ux * (I.r - 1.6), z: I.z - uz * (I.r - 1.6) };
    const style = { jp: { name: '往日本的朱紅太鼓橋', h: t => Math.sin(Math.PI * t) * 1.3 },
      kr: { name: '往韓國的石造虹橋', h: () => 0 }, ph: { name: '往菲律賓的竹子吊橋', h: t => -Math.sin(Math.PI * t) * 0.18 },
      vn: { name: '往越南的燈籠木棧橋', h: () => 0 }, th: { name: '往泰國的那伽金橋', h: () => 0 } }[I.id];
    return { to: I.id, a, b, ux, uz, len: Math.hypot(b.x - a.x, b.z - a.z), name: style.name, h: style.h };
  });
  // 一個點在橋上的位置（t：0 在台灣端，1 在外島端；off：離中線多遠）
  function onBridge(B, x, z) {
    const vx = B.b.x - B.a.x, vz = B.b.z - B.a.z;
    const t = ((x - B.a.x) * vx + (z - B.a.z) * vz) / (B.len * B.len);
    const px = B.a.x + vx * t, pz = B.a.z + vz * t;
    return { t, off: Math.hypot(x - px, z - pz) };
  }

  // ---------- 可以走的地方 ----------
  const colliders = [];   // 樹、房子等障礙物：{x, z, r}
  const interactables = [];   // 可以按 E 互動的地方：{id, label, x, z, r}
  function groundAt(x, z) {
    let y = null;
    for (const I of ISLANDS) { const d = Math.hypot(x - I.x, z - I.z); if (d < I.r - 1.05 || (d < I.r - 0.3 && GAPS.length && gapAt(I, x, z, 'dive'))) y = 0; }
    for (const B of BRIDGES) {
      const p = onBridge(B, x, z);
      if (p.t >= 0 && p.t <= 1 && p.off < BRIDGE_W / 2 - 0.25) y = Math.max(y === null ? -9 : y, B.h(p.t));
    }
    return y;
  }
  function blocked(x, z) {
    for (const c of colliders) if (Math.hypot(x - c.x, z - c.z) < c.r) return true;
    return false;
  }
  function regionOf(x, z) {
    for (const I of ISLANDS) if (Math.hypot(x - I.x, z - I.z) < I.r) return { kind: 'island', I };
    for (const B of BRIDGES) { const p = onBridge(B, x, z); if (p.t > -0.1 && p.t < 1.1 && p.off < BRIDGE_W) return { kind: 'bridge', B }; }
    return { kind: 'sea' };
  }

  // ---------- 場景基本設定 ----------
  let renderer, scene, camera, sky, skyU, stars, sunMesh, moonMesh, water, waterBase, hemi, sun, clouds = [];
  const lanternLights = [];
  const T0 = performance.now();

  // 三種時段：白天繪本粉彩、黃昏低多邊形、夜晚燈籠 lo-fi
  const TIMES = [
    { name: '白天', top: 0x7fbdf5, mid: 0xcfe9ff, bot: 0xffe3ec, fog: 0xd8ecf7, hs: 0xf3f7ff, hg: 0x9cbf86, hi: 0.62, sc: 0xfff1d6, si: 0.78, water: 0x8fd3e3, lamp: 0, star: 0, sunUp: 1 },
    { name: '黃昏', top: 0x4a3b7a, mid: 0xd9779a, bot: 0xffb37a, fog: 0xb9788a, hs: 0xffb8a0, hg: 0x5b3a5a, hi: 0.5, sc: 0xff9a5a, si: 0.95, water: 0x56638f, lamp: 0.6, star: 0.25, sunUp: 0.25 },
    { name: '夜晚', top: 0x0b0a2e, mid: 0x1b1a46, bot: 0x3b2a5c, fog: 0x15153a, hs: 0x5a5fa5, hg: 0x1a1430, hi: 0.32, sc: 0x9fb0ff, si: 0.22, water: 0x1d3a5c, lamp: 1, star: 1, sunUp: 0 },
  ];
  let timeIdx = 0, tod = { ...TIMES[0] }, todFrom = null, todT = 1, todStart = 0;

  function init(host) {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xd8ecf7, 60, 170);
    camera = new THREE.PerspectiveCamera(48, host.clientWidth / host.clientHeight, 0.1, 900);

    buildSky();
    buildWater();
    hemi = new THREE.HemisphereLight(0xffffff, 0xbfd9a8, 0.85); scene.add(hemi);
    sun = new THREE.DirectionalLight(0xfff4dc, 0.95);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 160 });
    sun.shadow.bias = -0.0006;
    scene.add(sun, sun.target);

    ISLANDS.forEach(buildIsland);
    BRIDGES.forEach(buildBridge);
    ISLANDS.forEach(buildFence);
    buildLandmarks();
    buildMovers();
    buildNPCs();
    buildGround();
    GLOW = glowTex('rgba(255,255,255,1)'); STAR = starTex();
    buildSnacks(); buildCritters();
    buildBuoys(); buildWeather();
    // 每座島一盞暖色點光源（夜晚才亮）
    ISLANDS.forEach(I => {
      const pl = new THREE.PointLight(0xffa64d, 0, 30, 1.6);
      pl.position.set(I.x, 4, I.z); scene.add(pl); lanternLights.push(pl);
    });

    buildPlayer();
    bindInput(renderer.domElement);
    applyTime(TIMES[0]);
    window.addEventListener('resize', () => resize(host));
  }

  function resize(host) {
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
  }

  // ---------- 天空 ----------
  function buildSky() {
    skyU = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() } };
    sky = new THREE.Group(); scene.add(sky);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), new THREE.ShaderMaterial({
      uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.12 ? mix(mid, top, smoothstep(0.12, 0.7, h)) : mix(bot, mid, smoothstep(-0.05, 0.12, h)); gl_FragColor = vec4(c, 1.0); }'
    }));
    dome.renderOrder = -1; sky.add(dome);
    // 星星
    const p = [];
    for (let i = 0; i < 700; i++) {
      const th = rand() * TAU, ph = Math.acos(R(0.1, 1)), r = 470;
      p.push(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th));
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xfff6dd, size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    sky.add(stars);
    // 太陽與月亮
    sunMesh = new THREE.Mesh(new THREE.SphereGeometry(16, 20, 14), new THREE.MeshBasicMaterial({ color: 0xfff6c9, fog: false, transparent: true }));
    moonMesh = new THREE.Mesh(new THREE.SphereGeometry(12, 20, 14), new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false, transparent: true }));
    sky.add(sunMesh, moonMesh);
    // 雲朵（白天才看得清楚）
    for (let i = 0; i < 9; i++) {
      const c = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const b = new THREE.Mesh(G.ball, new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false }));
        b.position.set(k * 5 - 7, R(-1, 2), R(-2, 2)); b.scale.setScalar(R(4, 6.5)); c.add(b);
      }
      const a = rand() * TAU, d = R(170, 260);
      c.position.set(Math.cos(a) * d, R(60, 110), Math.sin(a) * d);
      c.userData.speed = R(0.6, 1.4); sky.add(c); clouds.push(c);
    }
  }

  // ---------- 海 ----------
  function buildWater() {
    const g = new THREE.PlaneGeometry(600, 600, 90, 90); g.rotateX(-Math.PI / 2);
    water = new THREE.Mesh(g, new THREE.MeshPhongMaterial({ color: 0x8fd3e3, flatShading: true, shininess: 80, specular: 0x99aacc, transparent: true, opacity: 0.94 }));
    water.position.y = WATER_Y; water.receiveShadow = true; scene.add(water);
    waterBase = Float32Array.from(g.attributes.position.array);
  }

  // ---------- 島 ----------
  function buildIsland(I) {
    const B = new Batch();
    // 草地頂面（低多邊形圓盤）與島的側面
    B.add(new THREE.CylinderGeometry(I.r, I.r * 0.97, 0.5, 30), I.land, I.x, -0.25, I.z);
    B.add(new THREE.CylinderGeometry(I.r * 0.97, I.r * 0.8, 1.4, 16), I.side, I.x, -1.2, I.z);
    // 草叢、小花點綴
    for (let i = 0; i < 26; i++) {
      const a = rand() * TAU, d = R(2, I.r - 2.2);
      const x = I.x + Math.cos(a) * d, z = I.z + Math.sin(a) * d;
      if (nearPath(x, z)) continue;
      if (rand() < 0.5) B.add(G.ball, shade(I.land, -0.12), x, 0.05, z, rand(), 0.25, 0.15, 0.25);
      else B.add(G.sph, [0xff9fb2, 0xfff4e0, 0xffd166, 0xb8a1ff][i % 4], x, 0.12, z, 0, 0.09, 0.09, 0.09);
    }
    B.build(scene);
  }
  // 顏色變亮或變暗
  function shade(hex, k) { const c = new THREE.Color(hex); return k < 0 ? c.lerp(new THREE.Color(0x000000), -k).getHex() : c.lerp(new THREE.Color(0xffffff), k).getHex(); }
  // 避免裝飾擋到「橋頭 → 島中心」的步道
  function nearPath(x, z) {
    for (const Br of BRIDGES) {
      const I = byId[Br.to];
      if (distSeg(x, z, Br.b.x, Br.b.z, I.x, I.z) < 2) return true;
      if (distSeg(x, z, Br.a.x, Br.a.z, 0, 0) < 2) return true;
    }
    return false;
  }
  function distSeg(px, pz, ax, az, bx, bz) {
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2));
    return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
  }

  // ---------- 五國特色橋 ----------
  function buildBridge(Br) {
    const B = new Batch();
    const ry = Math.atan2(Br.ux, Br.uz);
    const n = Math.ceil(Br.len / 0.55);
    const px = (t, side) => ({ x: Br.a.x + (Br.b.x - Br.a.x) * t + Br.uz * side, z: Br.a.z + (Br.b.z - Br.a.z) * t - Br.ux * side });
    const deck = { jp: 0xb5651d, kr: 0xb8b8c0, ph: 0xd9c27a, vn: 0x9a6b45, th: 0xf3ead8 }[Br.to];
    const rail = { jp: 0xd1483f, kr: 0x9a9aa4, ph: 0x8a6a3a, vn: 0x7a5235, th: 0xe0b13a }[Br.to];
    for (let i = 0; i <= n; i++) {
      const t = i / n, p = px(t, 0), y = Br.h(t) - 0.1;
      const slope = Math.atan2(Br.h(Math.min(1, t + 0.02)) - Br.h(Math.max(0, t - 0.02)), Br.len * 0.04);
      B.add(G.box, i % 2 ? deck : shade(deck, -0.08), p.x, y, p.z, ry, BRIDGE_W, 0.18, 0.5, -slope);
    }
    // 柱子、欄杆
    const postEvery = Br.to === 'kr' ? 4 : 3;
    for (let i = 0; i <= n; i += postEvery) {
      const t = i / n, y = Br.h(t);
      for (const s of [-1, 1]) {
        const p = px(t, s * (BRIDGE_W / 2 - 0.08));
        if (Br.to === 'kr') B.add(G.box, rail, p.x, y + 0.3, p.z, ry, 0.22, 0.6, 0.22);
        else B.add(G.cyl, rail, p.x, y + 0.45, p.z, 0, 0.06, 0.9, 0.06);
        if (Br.to === 'th') B.add(G.cone, 0xe0b13a, p.x, y + 1.0, p.z, 0, 0.12, 0.25, 0.12);
        if (Br.to === 'ph' && i % (postEvery * 2) === 0) B.add(new THREE.OctahedronGeometry(1, 0), [0xe8483b, 0xf2c14e, 0x2f7fc1][(i / postEvery / 2) % 3 | 0], p.x, y + 1.15, p.z, 0, 0.22, 0.22, 0.08, 0, 0, 0.8);
        if (Br.to === 'kr' && i % (postEvery * 2) === 0) B.add(G.sph, [0xff8fab, 0xffd94d][(i / postEvery / 2) % 2 | 0], p.x, y + 0.85, p.z, 0, 0.18, 0.24, 0.18, 0, 0, 0.7);
      }
    }
    // 扶手：一段一段的細長方塊
    const seg = 10;
    for (let k = 0; k < seg; k++) {
      const t1 = k / seg, t2 = (k + 1) / seg;
      for (const s of [-1, 1]) {
        const p1 = px(t1, s * (BRIDGE_W / 2 - 0.08)), p2 = px(t2, s * (BRIDGE_W / 2 - 0.08));
        const hh = Br.to === 'kr' ? 0.62 : 0.88;
        const y1 = Br.h(t1) + hh, y2 = Br.h(t2) + hh;
        const L2 = Math.hypot(p2.x - p1.x, y2 - y1, p2.z - p1.z);
        B.add(G.box, rail, (p1.x + p2.x) / 2, (y1 + y2) / 2, (p1.z + p2.z) / 2, ry, Br.to === 'kr' ? 0.26 : 0.08, Br.to === 'kr' ? 0.08 : 0.08, L2, -Math.atan2(y2 - y1, Br.len / seg));
      }
    }
    // 越南：頭頂一串串彩色絲綢燈籠
    if (Br.to === 'vn') {
      for (let i = 2; i < n - 1; i += 6) {
        const t = i / n, c = px(t, 0);
        for (const s of [-1, 1]) { const p = px(t, s * (BRIDGE_W / 2 - 0.08)); B.add(G.cyl, 0x7a5235, p.x, 1.4, p.z, 0, 0.05, 2.8, 0.05); }
        // 橫繩橫跨橋面、接在兩根柱子頂端，燈籠用短繩吊在下面
        B.add(G.box, 0x3a2e2a, c.x, 2.72, c.z, ry, BRIDGE_W - 0.1, 0.04, 0.04);
        [-0.7, 0, 0.7].forEach((o, k) => {
          const q = px(t, o), col = [0xe8483b, 0xf2c14e, 0x9b59b6, 0x2f7fc1, 0xe86a8c][(i + k) % 5];
          B.add(G.box, 0x3a2e2a, q.x, 2.58, q.z, ry, 0.02, 0.26, 0.02);
          B.add(G.box, col, q.x, 2.28, q.z, ry, 0.32, 0.36, 0.32, 0, 0, 0.8);
          B.add(G.box, 0xe0b13a, q.x, 2.48, q.z, ry, 0.22, 0.06, 0.22);
          B.add(G.box, 0xe0b13a, q.x, 2.08, q.z, ry, 0.22, 0.06, 0.22);
        });
      }
    }
    // 泰國：兩端的金色那伽蛇頭
    if (Br.to === 'th') {
      for (const t of [0, 1]) for (const s of [-1, 1]) {
        const p = px(t, s * (BRIDGE_W / 2 - 0.08));
        B.add(G.cone, 0xe0b13a, p.x, 1.25, p.z, ry + (t ? Math.PI : 0), 0.22, 0.9, 0.22, -0.5);
        B.add(G.sph, 0xe0b13a, p.x, 1.65, p.z, 0, 0.22, 0.22, 0.22);
      }
    }
    // 日本：兩端石燈籠
    if (Br.to === 'jp') {
      for (const t of [0, 1]) for (const s of [-1, 1]) {
        const p = px(t + (t ? 0.04 : -0.04), s * (BRIDGE_W / 2 + 0.6));
        B.add(G.box, 0xb8b0a4, p.x, 0.4, p.z, 0, 0.3, 0.8, 0.3);
        B.add(G.box, 0xffd27a, p.x, 0.95, p.z, 0, 0.36, 0.3, 0.36, 0, 0, 0.6);
        B.add(G.cone4, 0x9a9288, p.x, 1.25, p.z, Math.PI / 4, 0.45, 0.3, 0.45);
      }
    }
    buildGate(Br, B, px, ry);
    B.build(scene);
  }


  // ---------- 橋頭門樓：目的地國家的特色樣式＋國旗 ----------
  const flags = [];
  function flagTexture(id) {
    const c = document.createElement('canvas'); c.width = 240; c.height = 160;
    const g = c.getContext('2d'), W = 240, H = 160;
    const star = (cx, cy, r, col) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.4 : r, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.fill(); };
    if (id === 'jp') { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#bc002d'; g.beginPath(); g.arc(W / 2, H / 2, H * 0.3, 0, TAU); g.fill(); }
    if (id === 'vn') { g.fillStyle = '#da251d'; g.fillRect(0, 0, W, H); star(W / 2, H / 2 + 4, 48, '#ffff00'); }
    if (id === 'th') { [['#a51931', 0, 1], ['#f4f5f8', 1, 1], ['#2d2a4a', 2, 2], ['#f4f5f8', 4, 1], ['#a51931', 5, 1]].forEach(([c2, y, h]) => { g.fillStyle = c2; g.fillRect(0, y * H / 6, W, h * H / 6 + 1); }); }
    if (id === 'ph') {
      g.fillStyle = '#0038a8'; g.fillRect(0, 0, W, H / 2); g.fillStyle = '#ce1126'; g.fillRect(0, H / 2, W, H / 2);
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, 0); g.lineTo(H * 0.866, H / 2); g.lineTo(0, H); g.fill();
      g.fillStyle = '#fcd116'; g.beginPath(); g.arc(46, H / 2, 15, 0, TAU); g.fill();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.save(); g.translate(46, H / 2); g.rotate(a); g.beginPath(); g.moveTo(17, -3); g.lineTo(30, 0); g.lineTo(17, 3); g.fill(); g.restore(); }
      star(14, 16, 8, '#fcd116'); star(14, H - 16, 8, '#fcd116'); star(112, H / 2, 8, '#fcd116');
    }
    if (id === 'kr') {
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      const cx = W / 2, cy = H / 2, r = 32;
      g.save(); g.translate(cx, cy); g.rotate(Math.atan2(2, 3));
      g.fillStyle = '#cd2e3a'; g.beginPath(); g.arc(0, 0, r, Math.PI, 0); g.fill();
      g.fillStyle = '#0047a0'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI); g.fill();
      g.fillStyle = '#cd2e3a'; g.beginPath(); g.arc(-r / 2, 0, r / 2, 0, Math.PI); g.fill();
      g.fillStyle = '#0047a0'; g.beginPath(); g.arc(r / 2, 0, r / 2, Math.PI, TAU); g.fill();
      g.restore();
      // 四卦：乾（左上）、坎（右上）、離（左下）、坤（右下）
      const tri = (ang, pattern) => {
        g.save(); g.translate(cx + Math.cos(ang) * 68, cy + Math.sin(ang) * 46); g.rotate(ang + Math.PI / 2); g.fillStyle = '#000';
        pattern.forEach((broken, k) => { const y = (k - 1) * 10; if (broken) { g.fillRect(-16, y - 3, 13, 6); g.fillRect(3, y - 3, 13, 6); } else g.fillRect(-16, y - 3, 32, 6); });
        g.restore();
      };
      tri(Math.atan2(-2, -3), [0, 0, 0]); tri(Math.atan2(-2, 3), [1, 0, 1]); tri(Math.atan2(2, -3), [0, 1, 0]); tri(Math.atan2(2, 3), [1, 1, 1]);
    }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  }
  function buildGate(Br, B, px, ry) {
    const id = Br.to, w = BRIDGE_W / 2 + 0.3;
    const L1 = px(-0.03, -w), L2 = px(-0.03, w), M = px(-0.03, 0);
    const pillars = (col, r = 0.18, h = 3.2, geo = G.cyl) => [L1, L2].forEach(p => { B.add(geo, col, p.x, h / 2, p.z, 0, r, h, r); colliders.push({ x: p.x, z: p.z, r: 0.35 }); });
    const beam = (col, y, wd, hh, d, rz = 0) => B.add(G.box, col, M.x, y, M.z, ry, wd, hh, d, 0, rz);
    if (id === 'jp') {           // 鳥居
      pillars(0xd1483f, 0.2, 3.3);
      beam(0xd1483f, 2.65, BRIDGE_W + 1.2, 0.22, 0.3); beam(0x2b2b33, 3.35, BRIDGE_W + 2.2, 0.22, 0.42); beam(0xd1483f, 3.15, BRIDGE_W + 1.8, 0.2, 0.36);
      B.add(G.box, 0x2b2b33, M.x, 2.9, M.z, ry, 0.5, 0.5, 0.1);
    } else if (id === 'kr') {    // 瓦頂門，屋簷下有丹青彩繪
      pillars(0x8a3a2a, 0.2, 3.0);
      beam(0x3f8a6a, 2.85, BRIDGE_W + 1.0, 0.28, 0.4); beam(0xd1483f, 2.62, BRIDGE_W + 0.9, 0.14, 0.36);
      beam(0x3a3a44, 3.2, BRIDGE_W + 2.4, 0.3, 1.4);
      for (const sgn of [-1, 1]) { const e = px(-0.03, sgn * (BRIDGE_W / 2 + 1.3)); B.add(G.box, 0x3a3a44, e.x, 3.38, e.z, ry, 0.5, 0.18, 1.45, 0, sgn * 0.45); }
      beam(0x3a3a44, 3.5, BRIDGE_W + 0.8, 0.26, 0.5);
      [L1, L2].forEach(p => B.add(G.sph, 0xff8fab, p.x, 2.2, p.z, 0, 0.22, 0.3, 0.22, 0, 0, 0.8));
    } else if (id === 'ph') {    // 竹子茅草門＋聖誕星燈
      pillars(0xd9c27a, 0.17, 3.0);
      [L1, L2].forEach(p => [0.8, 1.6, 2.4].forEach(h => B.add(G.cyl, 0xb8a05a, p.x, h, p.z, 0, 0.19, 0.05, 0.19)));
      beam(0xd9c27a, 2.8, BRIDGE_W + 1.0, 0.16, 0.16);
      B.add(G.roof4, 0xa8754a, M.x, 3.45, M.z, ry, (BRIDGE_W + 1.8) * 0.72, 1.2, 1.0);
      B.add(new THREE.OctahedronGeometry(1, 0), 0xf2c14e, M.x, 2.25, M.z, ry, 0.35, 0.35, 0.1, 0, 0, 0.9);
    } else if (id === 'vn') {    // 黃牆翹角門＋絲綢燈籠
      pillars(0xe6b422, 0.32, 3.0, G.box);
      beam(0xe6b422, 2.85, BRIDGE_W + 1.0, 0.4, 0.5); beam(0xd1483f, 2.6, 1.4, 0.4, 0.55);
      beam(0x2f6b4f, 3.25, BRIDGE_W + 2.0, 0.25, 1.1);
      for (const sgn of [-1, 1]) { const e = px(-0.03, sgn * (BRIDGE_W / 2 + 1.15)); B.add(G.box, 0x2f6b4f, e.x, 3.45, e.z, ry, 0.45, 0.16, 1.1, 0, sgn * 0.6); }
      [L1, L2].forEach(p => B.add(G.sph, 0xe8483b, p.x + 0, 2.1, p.z, 0, 0.26, 0.34, 0.26, 0, 0, 0.9));
    } else if (id === 'th') {    // 白柱金色尖頂門
      pillars(0xfffaf0, 0.28, 3.0, G.box);
      [L1, L2].forEach(p => B.add(G.cone4, 0xe0b13a, p.x, 3.4, p.z, Math.PI / 4, 0.32, 0.8, 0.32));
      beam(0xe0b13a, 2.85, BRIDGE_W + 1.0, 0.3, 0.4); beam(0xe2622b, 3.15, BRIDGE_W + 0.4, 0.3, 0.5);
      B.add(G.cone4, 0xe0b13a, M.x, 3.9, M.z, ry + Math.PI / 4, 1.3, 1.2, 1.3); B.add(G.cone, 0xe0b13a, M.x, 4.8, M.z, 0, 0.12, 0.9, 0.12);
    }
    // 國旗：立在門的右邊，會隨風飄
    const fp = px(-0.12, w + 1.45), out = new V3(fp.x - M.x, 0, fp.z - M.z).normalize();
    B.add(G.cyl, 0xd9d4cc, fp.x, 2.2, fp.z, 0, 0.05, 4.4, 0.05); B.add(G.sph, 0xe0b13a, fp.x, 4.45, fp.z, 0, 0.09, 0.09, 0.09);
    const geo = new THREE.PlaneGeometry(2.1, 1.4, 12, 6);
    geo.translate(1.05, 0, 0);
    const flag = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: flagTexture(id), side: THREE.DoubleSide }));
    flag.position.set(fp.x, 3.7, fp.z); flag.rotation.y = Math.atan2(-out.z, out.x);   // 旗面朝外飄，不會被門擋住
    colliders.push({ x: fp.x, z: fp.z, r: 0.25 }); flag.castShadow = true;
    flag.userData.base = Float32Array.from(geo.attributes.position.array);
    scene.add(flag); flags.push(flag);
  }

  // ---------- 矮柵欄（各島特色）與開口 ----------
  // 每座島：橋的位置留開口；另外一個跳水口、兩個上岸口
  const GAPS = [];   // {I, a, w, kind:'bridge'|'dive'|'land'}
  function fenceGaps(I) {
    const gaps = [];
    if (I.id === 'tw') {
      BRIDGES.forEach(Br => gaps.push({ a: Math.atan2(Br.uz, Br.ux), w: BRIDGE_W + 0.8, kind: 'bridge' }));
      // 在最大的三段空隙中間放跳水口與上岸口
      const as = gaps.map(g => g.a).sort((a, b) => a - b);
      const spans = as.map((a, i) => { const b = i + 1 < as.length ? as[i + 1] : as[0] + TAU; return { mid: (a + b) / 2, len: b - a }; }).sort((p, q) => q.len - p.len);
      gaps.push({ a: spans[0].mid, w: 2.4, kind: 'dive' }, { a: spans[1].mid, w: 2.4, kind: 'land' }, { a: spans[2].mid, w: 2.4, kind: 'land' });
    } else {
      const a0 = Math.atan2(-I.back.y, -I.back.x);   // 朝向台灣（橋）
      gaps.push({ a: a0, w: BRIDGE_W + 0.8, kind: 'bridge' }, { a: a0 + Math.PI, w: 2.4, kind: 'dive' },
        { a: a0 + 2.0, w: 2.4, kind: 'land' }, { a: a0 - 2.0, w: 2.4, kind: 'land' });
    }
    gaps.forEach(g => GAPS.push({ I, ...g }));
    return gaps;
  }
  function buildFence(I) {
    const B = new Batch();
    const rf = I.r - 0.55;
    const gaps = fenceGaps(I);
    const inGap = a => gaps.some(g => Math.abs(Math.atan2(Math.sin(a - g.a), Math.cos(a - g.a))) < g.w / 2 / rf);
    const step = 1.1 / rf;
    const posts = [];
    for (let a = 0; a < TAU - 1e-6; a += step) posts.push({ a, gap: inGap(a) });
    const P = a => ({ x: I.x + Math.cos(a) * rf, z: I.z + Math.sin(a) * rf });
    posts.forEach((p, i) => {
      const q = posts[(i + 1) % posts.length];
      if (p.gap || q.gap) return;
      const p1 = P(p.a), p2 = P(q.a);
      const mx = (p1.x + p2.x) / 2, mz = (p1.z + p2.z) / 2, len = Math.hypot(p2.x - p1.x, p2.z - p1.z) + 0.02;
      const ry = Math.atan2(p2.x - p1.x, p2.z - p1.z);
      switch (I.id) {
        case 'tw':   // 紅磚矮牆嵌綠釉花磚
          B.add(G.box, 0xb5473a, mx, 0.32, mz, ry, 0.24, 0.64, len);
          if (i % 2) B.add(G.box, 0x5fae8e, mx, 0.34, mz, ry, 0.27, 0.32, 0.42);
          break;
        case 'jp':   // 竹垣：兩條橫竹加細直竹
          [0.3, 0.62].forEach(h => B.add(G.box, 0xc9a24a, mx, h, mz, ry, 0.07, 0.07, len));
          B.add(G.box, 0xc9a24a, mx, 0.4, mz, ry, 0.05, 0.8, 0.05);
          break;
        case 'kr':   // 圓石矮牆加黑瓦頂
          B.add(G.box, i % 2 ? 0xd6cfc2 : 0xc2b9aa, mx, 0.22, mz, ry, 0.3, 0.44, len);
          B.add(G.box, 0x4a4a55, mx, 0.49, mz, ry, 0.4, 0.09, len);
          break;
        case 'ph':   // 椰木樁之間掛麻繩
          [0.35, 0.65].forEach(h => B.add(G.box, 0xd9c27a, mx, h, mz, ry, 0.06, 0.06, len));
          break;
        case 'vn':   // 竹子交叉 X
          B.add(G.box, 0x7fae5a, mx, 0.4, mz, ry, 0.06, 0.06, len * 1.25, 0.62);
          B.add(G.box, 0x7fae5a, mx, 0.4, mz, ry, 0.06, 0.06, len * 1.25, -0.62);
          B.add(G.box, 0x4f8a3c, mx, 0.72, mz, ry, 0.07, 0.07, len);
          break;
        case 'th':   // 白色欄杆，中間葫蘆小柱
          [0.15, 0.68].forEach(h => B.add(G.box, 0xfffaf0, mx, h, mz, ry, 0.16, 0.1, len));
          B.add(G.sph, 0xfffaf0, mx, 0.42, mz, 0, 0.1, 0.2, 0.1);
          break;
      }
    });
    // 柱子（每隔一根放，開口兩端一定放）
    posts.forEach((p, i) => {
      if (p.gap) return;
      const prev = posts[(i - 1 + posts.length) % posts.length], next = posts[(i + 1) % posts.length];
      const edge = prev.gap || next.gap;
      if (!edge && i % 3) return;
      const { x, z } = P(p.a);
      const st = {
        tw: () => { B.add(G.box, 0xc0392b, x, 0.45, z, -p.a, 0.32, 0.9, 0.32); B.add(G.sph, 0xf2c14e, x, 0.98, z, 0, 0.14, 0.14, 0.14); },
        jp: () => { if (edge || i % 6 === 0) { B.add(G.box, 0xd1483f, x, 0.5, z, -p.a, 0.18, 1.0, 0.18); B.add(G.box, 0x3a2e2a, x, 1.02, z, -p.a, 0.26, 0.06, 0.26); } },
        kr: () => B.add(G.sph, 0x5c5c66, x, 0.75, z, 0, 0.14, 0.1, 0.14),
        ph: () => { B.add(G.cyl, 0x8a6440, x, 0.42, z, 0, 0.1, 0.84, 0.1); B.add(G.sph, 0xa8754a, x, 0.86, z, 0, 0.11, 0.08, 0.11); },
        vn: () => { B.add(G.cyl, 0x4f8a3c, x, 0.45, z, 0, 0.07, 0.9, 0.07); if (i % 6 === 0) B.add(G.sph, [0xe8483b, 0xf2c14e, 0x9b59b6][i % 3], x, 1.05, z, 0, 0.13, 0.17, 0.13, 0, 0, 0.8); },
        th: () => { B.add(G.box, 0xfffaf0, x, 0.42, z, -p.a, 0.24, 0.84, 0.24); B.add(G.cone, 0xe0b13a, x, 1.0, z, 0, 0.13, 0.32, 0.13); },
      }[I.id];
      st();
      // 開口標記
      const g = gaps.find(gg => Math.abs(Math.atan2(Math.sin(p.a - gg.a), Math.cos(p.a - gg.a))) < gg.w / 2 / rf + step * 1.2);
      if (edge && g && g.kind === 'dive') {   // 跳水口：紅白救生圈
        B.add(G.ring, 0xe8483b, x, 0.62, z, -p.a + Math.PI / 2, 0.26, 0.26, 0.26);
        B.add(G.ring, 0xffffff, x, 0.62, z, -p.a + Math.PI / 2 + 0.01, 0.262, 0.262, 0.1);
      }
    });
    // 上岸口：幾階淺石階通進水裡
    gaps.filter(g => g.kind === 'land').forEach(g => {
      for (let k = 0; k < 4; k++) {
        const d = I.r - 0.6 + k * 0.45;
        B.add(G.box, k % 2 ? 0xb8b0a4 : 0xa8a094, I.x + Math.cos(g.a) * d, -0.12 - k * 0.12, I.z + Math.sin(g.a) * d, -g.a + Math.PI / 2, 2.0, 0.22, 0.5);
      }
    });
    B.build(scene);
  }

  // ---------- 地標 ----------
  function tree(B, x, z, kind, s = 1) {
    if (groundAt(x, z) === null || nearPath(x, z) || blocked(x, z)) return;
    colliders.push({ x, z, r: 0.55 * s });
    const trunk = kind === 'palm' ? 0x8a6440 : 0x7a5a48;
    if (kind === 'palm') {
      for (let k = 0; k < 5; k++) B.add(G.cyl, trunk, x + k * 0.08 * s, 0.45 * s + k * 0.7 * s, z, 0, 0.16 * s, 0.75 * s, 0.16 * s, 0, -0.08);
      const tx = x + 0.32 * s, ty = 3.45 * s;
      for (let k = 0; k < 7; k++) { const an = k * TAU / 7; B.add(G.sph, k % 2 ? 0x3fa66b : 0x2f8f58, tx + Math.cos(an) * 0.85 * s, ty - 0.2 * s, z + Math.sin(an) * 0.85 * s, -an, 1.0 * s, 0.07 * s, 0.3 * s, 0, -0.4); }
      B.add(G.sph, 0x6b4a2b, tx, ty - 0.25 * s, z, 0, 0.2 * s, 0.2 * s, 0.2 * s);
      return;
    }
    B.add(G.cyl, trunk, x, 0.6 * s, z, 0, 0.16 * s, 1.2 * s, 0.16 * s);
    if (kind === 'pine') { [1.5, 2.2, 2.9].forEach((h, k) => B.add(G.cone, 0x2f6b4f, x, h * s, z, k, (1.1 - k * 0.25) * s, 1.1 * s, (1.1 - k * 0.25) * s)); return; }
    const col = { sakura: [0xf4a7b9, 0xffc4d6], green: [0x5f9e57, 0x7bbf6a], rice: [0x7fae5a, 0x9cc25a], gold: [0x6fa85a, 0x8cbf6a] }[kind];
    B.add(G.ball, col[0], x, 1.9 * s, z, rand(), 1.15 * s, 1.0 * s, 1.15 * s);
    B.add(G.ball, col[1], x + 0.4 * s, 2.4 * s, z - 0.2 * s, rand(), 0.75 * s, 0.7 * s, 0.75 * s);
  }
  function house(B, x, z, ry, w, d, h, wall, roof, roofKind = 'gable') {
    colliders.push({ x, z, r: Math.max(w, d) / 2 + 0.3 });
    B.add(G.box, wall, x, h / 2, z, ry, w, h, d);
    if (roofKind === 'hanok') {
      B.add(G.box, roof, x, h + 0.2, z, ry, w + 1.0, 0.35, d + 1.0);
      B.add(G.box, roof, x, h + 0.55, z, ry, w * 0.7, 0.4, d * 0.5);
      for (const s of [-1, 1]) B.add(G.box, roof, x + Math.cos(ry) * s * (w / 2 + 0.5), h + 0.45, z - Math.sin(ry) * s * (w / 2 + 0.5), ry, 0.3, 0.2, d + 1.1, 0, s * 0.4);
    } else {
      B.add(G.cone4, roof, x, h + d * 0.32, z, ry + Math.PI / 4, Math.max(w, d) * 0.78, d * 0.65, Math.max(w, d) * 0.78);
    }
  }
  function buildLandmarks() {
    const B = new Batch();
    // ===== 台灣：天燈台、小吃攤、更衣室、小月熊提示亭 =====
    B.add(G.cyl6, 0xd9c8a8, 0, 0.12, 0, 0, 3.2, 0.24, 3.2); colliders.push({ x: 0, z: 0, r: 2.2 });
    B.add(G.cyl6, 0xc9b48e, 0, 0.3, 0, 0, 2.2, 0.2, 2.2);
    [[0, 0, 2.6], [-0.9, 0.6, 2.0], [0.9, -0.5, 1.8]].forEach(([x, z, h]) => {
      B.add(G.cyl, 0x6b4a2b, x, h / 2, z, 0, 0.08, h, 0.08);
      B.add(G.sph, 0xe8483b, x, h + 0.25, z, 0, 0.36, 0.42, 0.36, 0, 0, 0.9);
      B.add(G.cyl, 0xf2c14e, x, h + 0.7, z, 0, 0.18, 0.08, 0.18); B.add(G.cyl, 0xf2c14e, x, h - 0.2, z, 0, 0.18, 0.08, 0.18);
      B.add(G.cyl, 0xf2c14e, x, h - 0.4, z, 0, 0.03, 0.35, 0.03);
    });
    const at = (deg, d) => ({ x: Math.cos(deg * Math.PI / 180) * d, z: Math.sin(deg * Math.PI / 180) * d });
    [-30, -14, 2].forEach((deg, k) => {   // 小吃攤
      const p = at(deg, 8.2), ry = -deg * Math.PI / 180 - Math.PI / 2;
      colliders.push({ x: p.x, z: p.z, r: 1.1 });
      B.add(G.box, 0xfffaf0, p.x, 0.5, p.z, ry, 1.8, 1.0, 1.0);
      B.add(G.box, [0xd1483f, 0xe8483b, 0xc0392b][k], p.x, 1.7, p.z, ry, 2.1, 0.12, 1.4, 0.18);
      [-0.8, 0.8].forEach(s => B.add(G.cyl, 0x6b4a2b, p.x + Math.cos(ry) * s, 1.2, p.z - Math.sin(ry) * s, 0, 0.05, 1.3, 0.05));
      B.add(G.sph, 0xe8483b, p.x, 1.95, p.z, 0, 0.18, 0.22, 0.18, 0, 0, 0.8);
    });
    { const p = at(105, 8.5); house(B, p.x, p.z, 0.3, 2.2, 2.0, 1.9, 0xc58a4a, 0xd1483f); B.add(G.box, 0xe86a8c, p.x + 0.4, 0.75, p.z + 1.0, 0.3, 0.8, 1.3, 0.05);
      interactables.push({ id: 'dress', label: '換裝', x: p.x * 0.8, z: p.z * 0.8, r: 2.0 }); }   // 更衣室
    { const p = at(225, 8.5); house(B, p.x, p.z, 0.8, 1.8, 1.6, 1.7, 0xfff3d6, 0x2b2b33); }   // 小月熊提示亭
    // 珍珠奶茶：第一個攤位屋頂上放一杯大珍奶
    { const p = at(-30, 8.2);
      B.add(new THREE.CylinderGeometry(0.42, 0.32, 1.0, 10), 0xe6c9a8, p.x, 2.45, p.z);
      B.add(new THREE.CylinderGeometry(0.44, 0.44, 0.08, 10), 0xfffaf0, p.x, 2.97, p.z);
      for (let k = 0; k < 6; k++) B.add(G.sph, 0x2b211d, p.x + Math.cos(k) * 0.2, 2.06, p.z + Math.sin(k) * 0.2, 0, 0.08, 0.08, 0.08);
      B.add(G.cyl, 0xe84a5f, p.x + 0.1, 3.3, p.z, 0, 0.05, 0.8, 0.05, 0, -0.2); }
    // 機車：停在小吃攤旁邊
    [0, 1, 2].forEach(k => { const p = at(16 + k * 5, 6.4), ry = -(16 + k * 5) * Math.PI / 180;
      B.add(G.box, [0xe8483b, 0x6ec6ff, 0xfffaf0][k], p.x, 0.42, p.z, ry, 0.34, 0.3, 0.95);
      B.add(G.box, 0x2b2b33, p.x, 0.64, p.z, ry, 0.3, 0.1, 0.45);
      B.add(G.box, [0xe8483b, 0x6ec6ff, 0xfffaf0][k], p.x + Math.cos(-ry) * 0 + Math.sin(-ry) * 0, 0.75, p.z, ry, 0.3, 0.5, 0.12, 0.25);
      for (const e of [-0.42, 0.42]) B.add(G.cyl, 0x2b2b33, p.x - Math.sin(ry) * e, 0.18, p.z - Math.cos(ry) * e, ry, 0.18, 0.1, 0.18, 0, Math.PI / 2);
      colliders.push({ x: p.x, z: p.z, r: 0.5 }); });
    // 台北 101
    { const p = at(286, 9.6); colliders.push({ x: p.x, z: p.z, r: 1.3 });
      B.add(G.box, 0x8fb5b8, p.x, 0.6, p.z, 0.2, 1.8, 1.2, 1.8);
      for (let k = 0; k < 8; k++) B.add(new THREE.CylinderGeometry(0.82, 0.62, 0.62, 4), k % 2 ? 0x6fa3ad : 0x5f96a2, p.x, 1.5 + k * 0.62, p.z, Math.PI / 4 + 0.2);
      B.add(G.box, 0x8fb5b8, p.x, 6.55, p.z, 0.2, 0.7, 0.5, 0.7); B.add(G.cyl, 0xd9d4cc, p.x, 7.6, p.z, 0, 0.06, 1.8, 0.06); }
    // 紅瓦燕尾廟
    { const p = at(160, 9.0), ry = -160 * Math.PI / 180 - Math.PI / 2; colliders.push({ x: p.x, z: p.z, r: 2.0 });
      B.add(G.box, 0xd9c8a8, p.x, 0.15, p.z, ry, 3.8, 0.3, 3.0);
      B.add(G.box, 0xc0392b, p.x, 1.1, p.z, ry, 3.0, 1.6, 2.2);
      B.add(G.box, 0x6b2a20, p.x + Math.sin(ry) * 1.12, 0.85, p.z + Math.cos(ry) * 1.12, ry, 0.9, 1.2, 0.06);
      B.add(G.roof4, 0xd9653b, p.x, 2.35, p.z, ry, 2.4, 0.9, 1.8);
      B.add(G.box, 0xd9653b, p.x, 2.78, p.z, ry, 3.0, 0.16, 0.2);
      for (const sgn of [-1, 1]) B.add(G.box, 0xd9653b, p.x + Math.cos(ry) * sgn * 1.6, 2.95, p.z - Math.sin(ry) * sgn * 1.6, ry, 0.6, 0.12, 0.2, 0, sgn * 0.7);
      B.add(G.sph, 0x3fa66b, p.x, 2.95, p.z, 0, 0.22, 0.22, 0.22);
      for (const sgn of [-1, 1]) B.add(G.sph, 0xe8483b, p.x + Math.cos(ry) * sgn * 1.0 + Math.sin(ry) * 1.3, 1.7, p.z - Math.sin(ry) * sgn * 1.0 + Math.cos(ry) * 1.3, 0, 0.26, 0.34, 0.26, 0, 0, 0.9); }
    // 阿里山小火車：繞圈跑的迷你火車園地
    { const p = at(36, 8.4); colliders.push({ x: p.x, z: p.z, r: 2.4 });
      B.add(new THREE.TorusGeometry(1.7, 0.12, 4, 28), 0x7a5a48, p.x, 0.06, p.z, 0, 1, 1, 1, Math.PI / 2);
      B.add(G.cyl, 0x2f6b4f, p.x, 0.5, p.z, 0, 0.9, 1.0, 0.9); B.add(G.cone, 0x2f6b4f, p.x, 1.4, p.z, 0, 0.8, 1.2, 0.8);
      train.center = p; }
    for (let i = 0; i < 14; i++) { const a = rand() * TAU, d = R(5, 12.5); tree(B, Math.cos(a) * d, Math.sin(a) * d, rand() < 0.5 ? 'green' : 'gold', R(0.8, 1.05)); }

    // ===== 日本：鳥居參道、神社、小富士山、櫻花 =====
    { const I = byId.jp;
      [-6, -3, 0].forEach(a => { const p = L(I, a, 0), ry = Math.atan2(I.back.x, I.back.y);
        for (const s of [-1, 1]) { const q = L(I, a, s * 1.3); B.add(G.cyl, 0xd1483f, q.x, 1.3, q.z, 0, 0.14, 2.6, 0.14); colliders.push({ x: q.x, z: q.z, r: 0.3 }); }
        B.add(G.box, 0xd1483f, p.x, 2.62, p.z, ry, 3.5, 0.2, 0.3); B.add(G.box, 0x2b2b33, p.x, 2.82, p.z, ry, 3.9, 0.16, 0.36);
        for (const s of [-1, 1]) { const e = L(I, a, s * 1.95); B.add(G.box, 0x2b2b33, e.x, 2.88, e.z, ry, 0.35, 0.14, 0.36, 0, s * 0.35); }
        B.add(G.box, 0xd1483f, p.x, 2.15, p.z, ry, 2.9, 0.14, 0.2); B.add(G.box, 0x2b2b33, p.x, 2.4, p.z, ry, 0.3, 0.36, 0.08); });
      const s = L(I, 4.2, 0); house(B, s.x, s.z, Math.atan2(I.back.x, I.back.y), 3.2, 2.4, 1.8, 0xfffaf0, 0x7a4f5e);
      const f = L(I, 6.5, 5.2); colliders.push({ x: f.x, z: f.z, r: 2.4 });
      B.add(G.cone, 0x8fa0c8, f.x, 2.2, f.z, 0, 2.8, 4.4, 2.8); B.add(G.cone, 0xffffff, f.x, 3.7, f.z, 0, 0.95, 1.5, 0.95);
      for (let i = 0; i < 9; i++) { const q = L(I, R(-7, 7), R(-8, 8)); tree(B, q.x, q.z, 'sakura', R(0.85, 1.15)); }
      const c = L(I, 1, -6); house(B, c.x, c.z, 0.4, 1.4, 1.0, 1.0, 0xc58a4a, 0xd1483f); }

    // ===== 韓國：韓屋院子、南山塔 =====
    { const I = byId.kr, ry = Math.atan2(I.back.x, I.back.y);
      [[2, 4.2], [2, -4.2], [5.2, 0]].forEach(([a, b], k) => { const p = L(I, a, b); house(B, p.x, p.z, ry + (k < 2 ? 0 : Math.PI / 2), k < 2 ? 3.2 : 4, 2.2, 1.6, 0xefe6d4, 0x3a3a44, 'hanok'); });
      const h = L(I, 6.4, -5.6); colliders.push({ x: h.x, z: h.z, r: 2.6 });
      B.add(G.sph, 0x7fae8a, h.x, -0.2, h.z, 0, 3, 1.8, 3);
      B.add(G.cyl, 0xe9eef0, h.x, 3.4, h.z, 0, 0.2, 4.2, 0.2); B.add(G.cyl, 0x5fa8a0, h.x, 5.4, h.z, 0, 0.55, 0.5, 0.55); B.add(G.cyl, 0xe9eef0, h.x, 6.2, h.z, 0, 0.05, 1.2, 0.05);
      for (let i = 0; i < 7; i++) { const q = L(I, R(-7, 7), R(-8, 8)); tree(B, q.x, q.z, 'green', R(0.8, 1.1)); } }

    // ===== 菲律賓：椰林、吉普尼、巧克力山、海灘小屋 =====
    { const I = byId.ph, ry = Math.atan2(I.back.x, I.back.y);
      for (let i = 0; i < 9; i++) { const q = L(I, R(-7, 6), R(-8, 8)); tree(B, q.x, q.z, 'palm', R(0.9, 1.1)); }
      [[6, -3], [7, 0.5], [5.5, 3.5], [7.5, 4.5]].forEach(([a, b]) => { const p = L(I, a, b); colliders.push({ x: p.x, z: p.z, r: 1.4 }); B.add(G.sph, 0xa8754a, p.x, 0, p.z, 0, 1.5, 1.5, 1.5); });
      const j = L(I, 0.5, 4.5); colliders.push({ x: j.x, z: j.z, r: 1.5 });
      B.add(G.box, 0x2f7fc1, j.x, 0.75, j.z, ry, 1.3, 1.0, 2.8); B.add(G.box, 0xe6f2fb, j.x, 1.4, j.z, ry, 1.35, 0.3, 2.5); B.add(G.box, 0xf2c14e, j.x, 1.62, j.z, ry, 1.2, 0.12, 2.6);
      for (const s of [-1, 1]) for (const e of [-1, 1]) { const w = L(I, 0.5 + e * 0.9, 4.5 + s * 0.7); B.add(G.cyl, 0x3a2e2a, w.x, 0.3, w.z, 0, 0.3, 0.2, 0.3, 0, Math.PI / 2); }
      const hu = L(I, 3, -6); house(B, hu.x, hu.z, ry, 1.8, 1.6, 1.3, 0xd9b98a, 0x8a6440); }

    // ===== 越南：梯田、水上市場的河道與小船、燈籠街 =====
    { const I = byId.vn, ry = Math.atan2(I.back.x, I.back.y);
      for (let k = 0; k < 4; k++) { const p = L(I, 4 + k * 1.1, 3.5); B.add(G.box, k % 2 ? 0x9cc25a : 0x7fae5a, p.x, 0.05 + k * 0.18, p.z, ry, 6, 0.3 + k * 0.36, 1.0); colliders.push({ x: p.x, z: p.z, r: 1.0 }); }
      const rv = L(I, 2, -4); B.add(G.box, 0x7fc6dd, rv.x, 0.03, rv.z, ry + Math.PI / 2, 9, 0.06, 1.8);
      [[0, -4], [4, -4]].forEach(([a, b]) => { const p = L(I, a, b); B.add(G.box, 0x8a5a3a, p.x, 0.15, p.z, ry + Math.PI / 2, 1.6, 0.3, 0.6); B.add(G.cone, 0xe8d39a, p.x, 0.55, p.z, 0, 0.35, 0.3, 0.35); });
      for (let k = 0; k < 6; k++) { const p = L(I, -4 + k * 1.6, 6.2), q = L(I, -4 + k * 1.6, 6.2);
        B.add(G.cyl, 0x7a5235, p.x, 1.2, p.z, 0, 0.06, 2.4, 0.06);
        B.add(G.sph, [0xe8483b, 0xf2c14e, 0x9b59b6, 0x2f7fc1, 0xe86a8c, 0x3fa66b][k], q.x, 2.1, q.z, 0, 0.25, 0.32, 0.25, 0, 0, 0.8); }
      for (let i = 0; i < 6; i++) { const q = L(I, R(-7, 7), R(-8, 1)); tree(B, q.x, q.z, 'rice', R(0.8, 1.0)); } }

    // ===== 泰國：尖頂寺廟、階梯、蓮花池、嘟嘟車 =====
    { const I = byId.th, ry = Math.atan2(I.back.x, I.back.y);
      const t = L(I, 5, 0); colliders.push({ x: t.x, z: t.z, r: 3.0 });
      B.add(G.box, 0xe9d9b5, t.x, 0.3, t.z, ry, 5.5, 0.6, 5);
      B.add(G.box, 0xfffaf0, t.x, 1.6, t.z, ry, 3.6, 2.0, 3.4);
      B.add(G.cone4, 0xe2622b, t.x, 3.2, t.z, ry + Math.PI / 4, 3.4, 1.4, 3.4);
      B.add(G.cone4, 0xe0b13a, t.x, 4.2, t.z, ry + Math.PI / 4, 2.2, 1.2, 2.2);
      B.add(G.cone, 0xe0b13a, t.x, 5.6, t.z, 0, 0.35, 2.2, 0.35);
      for (let k = 0; k < 3; k++) { const p = L(I, 2.4 - k * 0.4, 0); B.add(G.box, 0xe9d9b5, p.x, 0.1 + (2 - k) * 0.1, p.z, ry, 2.6, 0.2 + (2 - k) * 0.2, 0.4); }
      const lp = L(I, 0, 5.5); B.add(G.cyl, 0x7fc6dd, lp.x, 0.02, lp.z, 0, 2.4, 0.06, 1.8);
      for (let k = 0; k < 5; k++) { B.add(G.cyl, 0x7bd389, lp.x + R(-1.6, 1.6), 0.06, lp.z + R(-1, 1), 0, 0.35, 0.04, 0.35); B.add(G.sph, 0xffc4d6, lp.x + R(-1.4, 1.4), 0.2, lp.z + R(-0.9, 0.9), 0, 0.16, 0.16, 0.16); }
      colliders.push({ x: lp.x, z: lp.z, r: 2.2 });
      const tk = L(I, 0.5, -5); colliders.push({ x: tk.x, z: tk.z, r: 1.1 });
      B.add(G.box, 0x2f7fc1, tk.x, 0.6, tk.z, ry, 1.1, 0.8, 1.6); B.add(G.box, 0xe0b13a, tk.x, 1.3, tk.z, ry, 1.2, 0.1, 1.8);
      for (let i = 0; i < 6; i++) { const q = L(I, R(-7, 3), R(-8, 8)); tree(B, q.x, q.z, 'gold', R(0.8, 1.0)); } }

    B.build(scene);
  }

  // ---------- 會動的小東西：阿里山小火車、慢慢升起的天燈 ----------
  const train = { center: null, cars: [] };
  const skyLanterns = [];
  function buildMovers() {
    const M = (c, glow) => glow ? mat(c, glow) : new THREE.MeshPhongMaterial({ color: c, flatShading: true });
    ['engine', 'car', 'car'].forEach((k, i) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.8), M(i ? 0xc0392b : 0x2b2b33)); body.position.y = 0.35; g.add(body);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.86), M(i ? 0xfffaf0 : 0xc0392b)); roof.position.y = 0.6; g.add(roof);
      if (!i) { const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.3, 6), M(0x2b2b33)); ch.position.set(0, 0.78, 0.22); g.add(ch); }
      g.traverse(o => o.castShadow = true); scene.add(g); train.cars.push(g);
    });
    for (let i = 0; i < 5; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.26, 0.6, 8), mat(0xffb347, 0.9));
      l.userData = { a: rand() * TAU, r: R(0.5, 2.2), y: R(2, 14), sp: R(0.35, 0.6) };
      scene.add(l); skyLanterns.push(l);
    }
  }

  // ---------- Q版角色（外型可自訂） ----------
  // 外型資料 app：{ skin, hairColor, style, len, bangs, eyes, glasses, freckles, outfit, color, pet, petColor }
  const SKINS = [0xfde7d6, 0xf9d9bf, 0xf1c6a0, 0xe3b086, 0xcf9670, 0xb47a52, 0x8f5a3a, 0x6b4128];
  const HAIRS = [0x2b211d, 0x5a3a28, 0xa0714a, 0xd9b26f, 0xe98aa6, 0x5a7ec9];
  const CLOTH = [0xffd166, 0x7bd389, 0x6ec6ff, 0xff9fb2, 0xb8a1ff, 0xff8a65];
  const OUTFITS = ['tee', 'hoodie', 'overall', 'jacket', 'tw', 'jp', 'kr', 'ph', 'vn', 'th'];
  const HAIR_STYLES = ['side', 'bob', 'spiky', 'curly', 'bun', 'buns', 'ponytail', 'twin', 'braid'];
  const DEFAULT_APP = { skin: 2, hairColor: 0, style: 'side', len: 1, bangs: true, eyes: 'round', glasses: false, freckles: false, outfit: 'tee', color: 0, pet: 'corgi', petColor: 0 };
  // 檢查外型資料（別人傳來的資料也要先檢查範圍）
  function cleanApp(a) {
    const o = { ...DEFAULT_APP }; if (!a || typeof a !== 'object') return o;
    const int = (v, max) => Number.isInteger(v) && v >= 0 && v < max ? v : null;
    if (int(a.skin, 8) !== null) o.skin = a.skin;
    if (int(a.hairColor, 6) !== null) o.hairColor = a.hairColor;
    if (HAIR_STYLES.includes(a.style)) o.style = a.style;
    if (int(a.len, 3) !== null) o.len = a.len;
    o.bangs = a.bangs !== false; o.glasses = a.glasses === true; o.freckles = a.freckles === true;
    if (['round', 'big', 'smile', 'sleepy'].includes(a.eyes)) o.eyes = a.eyes;
    if (OUTFITS.includes(a.outfit)) o.outfit = a.outfit;
    if (int(a.color, 6) !== null) o.color = a.color;
    if (a.pet === 'none' || PETS[a.pet]) o.pet = a.pet;
    if (int(a.petColor, 3) !== null) o.petColor = a.petColor;
    return o;
  }
  const phong = (c, o = {}) => new THREE.MeshPhongMaterial(Object.assign({ color: c, shininess: 12 }, o));
  function part(geo, c, x, y, z, sx = 1, sy = 1, sz = 1) {
    const m = new THREE.Mesh(geo, typeof c === 'number' ? phong(c) : c); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; return m;
  }
  const SPH = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
  // ---------- 方塊風人物（概念圖 21：大頭Ｑ版＋眉毛） ----------
  // 每個部位都是方塊：衣服就是身體的顏色，頭髮是包在頭外面的一層方塊殼，所以不會穿模
  const lam = {};
  const BM = (c, o) => { if (typeof c !== 'number') return c; const k = c + (o ? JSON.stringify(o) : ''); return lam[k] || (lam[k] = new THREE.MeshLambertMaterial(Object.assign({ color: c }, o || {}))); };
  function bx(p, c, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), BM(c)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; p.add(m); return m;
  }
  const DARK = 0x2a2230;
  // 方塊臉：眼睛、眉毛、嘴巴、腮紅（eyes：round 圓眼、big 閃亮大眼、smile 瞇瞇眼、sleepy 睏睏眼）
  function blockFace(h, y, z, o = {}) {
    for (const s of [-1, 1]) {
      const ex = s * 0.2;
      if (o.eyes === 'smile') { bx(h, DARK, 0.13, 0.04, 0.02, ex, y + 0.02, z); bx(h, DARK, 0.04, 0.05, 0.02, ex - 0.065, y - 0.01, z); bx(h, DARK, 0.04, 0.05, 0.02, ex + 0.065, y - 0.01, z); }
      else if (o.eyes === 'sleepy') { bx(h, DARK, 0.14, 0.04, 0.02, ex, y - 0.02, z); bx(h, DARK, 0.04, 0.04, 0.02, ex - 0.07, y + 0.01, z); bx(h, DARK, 0.04, 0.04, 0.02, ex + 0.07, y + 0.01, z); }
      else if (o.eyes === 'big') { bx(h, DARK, 0.17, 0.21, 0.02, ex, y, z); bx(h, 0xffffff, 0.06, 0.06, 0.025, ex + 0.035, y + 0.045, z + 0.003); bx(h, 0xffffff, 0.03, 0.03, 0.025, ex - 0.04, y - 0.05, z + 0.003); }
      else { bx(h, DARK, 0.1, 0.15, 0.02, ex, y, z); bx(h, 0xffffff, 0.04, 0.04, 0.025, ex + 0.025, y + 0.035, z + 0.003); }
      if (o.brow) { const by = y + (o.eyes === 'big' ? 0.17 : 0.14); bx(h, o.brow, 0.15, 0.04, 0.02, ex, by, z, 0, 0, o.eyes === 'sleepy' ? 0 : -s * 0.12); }
      if (o.blush !== false) bx(h, 0xff9aa8, 0.12, 0.06, 0.015, s * 0.33, y - 0.13, z);
      if (o.freckles) for (let k = 0; k < 3; k++) bx(h, 0xb8744a, 0.03, 0.03, 0.016, s * (0.24 + (k % 2) * 0.06), y - 0.1 - k * 0.025, z + 0.002);
      if (o.glasses) { const gz = z + 0.03, gc = 0x3a2e2a; bx(h, gc, 0.24, 0.025, 0.02, ex, y + 0.11, gz); bx(h, gc, 0.24, 0.025, 0.02, ex, y - 0.11, gz); bx(h, gc, 0.025, 0.24, 0.02, ex - 0.11, y, gz); bx(h, gc, 0.025, 0.24, 0.02, ex + 0.11, y, gz); bx(h, gc, 0.06, 0.02, 0.4, s * 0.5, y + 0.1, gz - 0.2); }
    }
    if (o.glasses) bx(h, 0x3a2e2a, 0.18, 0.025, 0.02, 0, y + 0.04, z + 0.03);
    if (o.mouth !== false) { bx(h, 0x8a3b3b, 0.1, 0.03, 0.02, 0, y - 0.17, z); bx(h, 0x8a3b3b, 0.03, 0.03, 0.02, -0.05, y - 0.15, z); bx(h, 0x8a3b3b, 0.03, 0.03, 0.02, 0.05, y - 0.15, z); }
  }
  const LOCAL_TOP = { tw: 0xd6303a, jp: 0x2f4a7a, kr: 0xf6d36b, ph: 0xf3ead2, vn: 0x6fb3d9, th: 0xfff3df };
  function makeChibi(appIn) {
    const a = cleanApp(appIn);
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const skin = SKINS[a.skin], hc = HAIRS[a.hairColor], main = CLOTH[a.color];
    const skinM = new THREE.MeshLambertMaterial({ color: skin, emissive: skin, emissiveIntensity: 0.12 });
    const top = LOCAL_TOP[a.outfit] || (a.outfit === 'overall' ? 0xfff4e0 : main);
    const pants = { tee: 0x4f8fd1, hoodie: 0x3f5f8a, overall: main, jacket: 0x6b5a4a, tw: 0x3f5f8a, jp: 0x2f4a7a, kr: 0xe86a8c, ph: 0x3a3a44, vn: 0xfffaf3, th: 0x6a2c70 }[a.outfit];
    const shoe = { jacket: 0x3a2e2a, jp: 0x8a5a3a, kr: 0xf4a7c0, vn: 0x8a5a3a, th: 0xe0b13a }[a.outfit] || 0x6b4a3a;
    const H = 1.0, legH = 0.42, by = legH + 0.06, bodyH = 0.62, bodyW = 0.72, armW = 0.22;
    // 腳：從屁股轉動，走路時前後擺
    const leg = s => {
      const lg = new THREE.Group(); lg.position.set(s * 0.17, by, 0); g.add(lg);
      if (a.outfit === 'tee') { bx(lg, pants, 0.28, 0.2, 0.3, 0, -0.1, 0); bx(lg, skinM, 0.26, 0.24, 0.28, 0, -0.31, 0); }
      else bx(lg, a.outfit === 'kr' ? 0xfffaf0 : pants, 0.28, legH, 0.3, 0, -legH / 2, 0);
      bx(lg, shoe, 0.3, 0.12, 0.36, 0, -by + 0.06, 0.03);
      return lg;
    };
    const footL = leg(-1), footR = leg(1);
    // 身體（就是上衣）
    const ty = by + bodyH / 2;
    bx(body, top, bodyW, bodyH, 0.42, 0, ty, 0);
    const front = 0.215;
    switch (a.outfit) {
      case 'tee': bx(body, 0xfffaf0, 0.26, 0.14, 0.02, 0, ty + 0.06, front); bx(body, shade(main, -0.25), 0.1, 0.1, 0.02, 0, ty + 0.06, front + 0.005); break;
      case 'hoodie':
        bx(body, shade(main, -0.12), 0.6, 0.22, 0.16, 0, by + bodyH - 0.02, -0.26);       // 帽子
        bx(body, shade(main, -0.12), 0.42, 0.14, 0.02, 0, ty - 0.14, front);                // 口袋
        for (const s of [-1, 1]) bx(body, 0xfffaf0, 0.03, 0.2, 0.02, s * 0.08, by + bodyH - 0.12, front); break;
      case 'overall':
        bx(body, main, 0.46, 0.32, 0.02, 0, ty - 0.1, front); for (const s of [-1, 1]) { bx(body, main, 0.08, 0.36, 0.02, s * 0.18, ty + 0.12, front); bx(body, main, 0.08, 0.02, 0.44, s * 0.18, by + bodyH + 0.005, 0); bx(body, 0xf2c14e, 0.05, 0.05, 0.02, s * 0.18, ty + 0.04, front + 0.01); }
        bx(body, main, bodyW + 0.01, 0.14, 0.43, 0, by + 0.07, 0); break;
      case 'jacket':
        bx(body, 0xfffaf0, 0.18, bodyH, 0.02, 0, ty, front); for (const s of [-1, 1]) bx(body, shade(main, -0.15), 0.14, 0.18, 0.03, s * 0.14, by + bodyH - 0.08, front, 0, 0, s * 0.3);
        bx(body, shade(main, -0.35), 0.02, bodyH, 0.025, 0.1, ty, front); break;
      case 'tw':   // 花布外套
        for (const [x, y, c] of [[-0.22, 0.12, 0xfffaf0], [0.2, -0.1, 0xf4a7c0], [-0.05, -0.18, 0xffd166], [0.22, 0.16, 0xffd166], [-0.24, -0.15, 0xf4a7c0], [0.02, 0.14, 0x3fa66b]]) { bx(body, c, 0.1, 0.1, 0.02, x, ty + y, front); bx(body, 0xffd166, 0.035, 0.035, 0.025, x, ty + y, front + 0.004); }
        for (let k = 0; k < 3; k++) bx(body, 0xf2c14e, 0.1, 0.03, 0.02, 0, ty + 0.18 - k * 0.15, front + 0.006); break;
      case 'jp':   // 浴衣：白色交領、紅腰帶、下襬蓋住腳
        for (const s of [-1, 1]) bx(body, 0xfffaf0, 0.06, 0.34, 0.02, s * 0.06, by + bodyH - 0.14, front, 0, 0, -s * 0.5);
        bx(body, 0xd1483f, bodyW + 0.04, 0.16, 0.46, 0, ty - 0.12, 0); bx(body, 0xf2c14e, 0.2, 0.04, 0.02, 0, ty - 0.12, 0.235);
        bx(body, top, bodyW + 0.02, by - 0.08, 0.46, 0, (by - 0.08) / 2 + 0.08, 0);
        for (const [x, y] of [[-0.2, 0.3], [0.18, 0.18], [-0.05, 0.1], [0.24, 0.38]]) bx(body, 0xfffaf0, 0.06, 0.06, 0.02, x, y, 0.235); break;
      case 'kr':   // 韓服：短上衣＋紅色衣帶＋高腰蓬蓬長裙
        bx(body, 0xd1483f, 0.06, 0.24, 0.02, 0.06, ty + 0.02, front + 0.01, 0, 0, 0.15); bx(body, 0xd1483f, 0.06, 0.2, 0.02, 0.12, ty - 0.02, front + 0.01, 0, 0, -0.2);
        bx(body, 0xfffaf0, 0.26, 0.05, 0.02, 0, by + bodyH - 0.06, front, 0, 0, 0);
        bx(body, pants, 0.8, 0.5, 0.5, 0, by + 0.12, 0); bx(body, pants, 0.92, by - 0.06, 0.6, 0, (by - 0.06) / 2 + 0.1, 0); bx(body, shade(pants, -0.12), 0.93, 0.05, 0.61, 0, 0.12, 0); break;
      case 'ph':   // 巴隆衫：米白、刺繡、衣襬比較長
        bx(body, top, bodyW + 0.01, 0.14, 0.43, 0, by - 0.04, 0);
        for (const x of [-0.2, -0.1, 0.1, 0.2]) bx(body, 0xd9c8a0, 0.025, bodyH * 0.7, 0.02, x, ty + 0.02, front);
        for (const y of [0.1, -0.06]) bx(body, 0xd9c8a0, 0.5, 0.025, 0.02, 0, ty + y, front); break;
      case 'vn':   // 奧黛：前後兩片長衣擺、立領
        bx(body, top, bodyW - 0.06, by * 0.78, 0.03, 0, by - by * 0.36, 0.2); bx(body, top, bodyW - 0.06, by * 0.78, 0.03, 0, by - by * 0.36, -0.2);
        bx(body, shade(top, -0.2), 0.32, 0.08, 0.44, 0, by + bodyH, 0); bx(body, shade(top, -0.2), 0.04, 0.3, 0.02, 0.14, by + bodyH - 0.15, front, 0, 0, 0.3); break;
      case 'th':   // 泰國：金色斜肩帶＋紫色筒裙
        bx(body, 0xe0b13a, 0.14, 0.82, 0.44, 0, ty, 0, 0, 0, 0.75);
        bx(body, pants, bodyW + 0.02, by - 0.06, 0.44, 0, (by - 0.06) / 2 + 0.07, 0); bx(body, 0xe0b13a, bodyW + 0.03, 0.06, 0.45, 0, by - 0.02, 0); break;
    }
    // 手：袖子＋手掌，從肩膀轉動
    const arm = s => {
      const am = new THREE.Group(); am.position.set(s * (bodyW / 2 + armW / 2 + 0.01), by + bodyH - 0.06, 0); body.add(am);
      const sl = a.outfit === 'tee' ? 0.22 : 0.4;
      bx(am, top, armW, sl, 0.24, 0, 0.06 - sl / 2, 0);
      if (sl < 0.4) bx(am, skinM, armW - 0.03, 0.4 - sl, 0.21, 0, 0.06 - sl - (0.4 - sl) / 2, 0);
      bx(am, skinM, armW - 0.02, 0.14, 0.22, 0, -0.41, 0);
      if (a.outfit === 'jp') bx(am, top, armW + 0.08, 0.3, 0.36, s * 0.02, -0.2, -0.03);
      if (a.outfit === 'kr') [0xd1483f, 0xffd166, 0x3fa66b, 0x6ec6ff].forEach((c, i) => bx(am, c, armW + 0.012, 0.05, 0.25, 0, -0.08 - i * 0.055, 0));
      if (a.outfit === 'hoodie' || a.outfit === 'jacket') bx(am, shade(main, -0.15), armW + 0.01, 0.05, 0.25, 0, -0.31, 0);
      return am;
    };
    // 頭
    const head = new THREE.Group(); head.position.y = by + bodyH + H / 2 + 0.01; body.add(head);
    bx(head, skinM, H, H, H * 0.92, 0, 0, 0);
    for (const s of [-1, 1]) bx(head, skinM, 0.06, 0.14, 0.1, s * (H / 2 + 0.03), -0.12, 0);
    blockFace(head, -0.08, 0.47, { eyes: a.eyes, brow: shade(hc, -0.05), glasses: a.glasses, freckles: a.freckles });
    // 頭髮殼：頂、後、兩側、瀏海
    const e = 0.05, st = a.style, HD = H * 0.92 + e * 2;
    bx(head, hc, H + e * 2, 0.16, HD, 0, H / 2 + 0.04, 0);
    if (st === 'bob') {
      bx(head, hc, H + e * 2, 0.97, 0.1, 0, 0.07, -0.51);
      for (const s of [-1, 1]) bx(head, hc, 0.1, 0.92, 0.82, s * (H / 2 + e), 0.1, -0.1);
    } else {
      bx(head, hc, H + e * 2, 0.72, 0.1, 0, 0.2, -0.51);
      for (const s of [-1, 1]) bx(head, hc, 0.1, 0.5, HD, s * (H / 2 + e), 0.27, 0);
    }
    if (a.bangs) {
      const hs = st === 'side' ? [0.3, 0.24, 0.17, 0.1] : st === 'spiky' ? [0.12, 0.18, 0.12, 0.18] : [0.14, 0.22, 0.14, 0.22];
      hs.forEach((hh, i) => bx(head, hc, H / 4 + 0.012, hh, 0.1, -H / 2 + H / 4 * (i + 0.5), H / 2 - hh / 2 + 0.02, 0.47 + e));
    } else bx(head, hc, H + e * 2, 0.08, 0.1, 0, H / 2 - 0.02, 0.47 + e);
    if (st === 'spiky') for (let i = 0; i < 5; i++) bx(head, hc, 0.22, 0.24, 0.22, -0.4 + i * 0.2, H / 2 + 0.2, -0.12 + (i % 2) * 0.18, 0, 0.3, (i - 2) * 0.22);
    if (st === 'curly') for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) bx(head, hc, 0.24, 0.16 + ((i + j) % 2) * 0.06, 0.24, -0.39 + i * 0.26, H / 2 + 0.17, -0.39 + j * 0.26);
    if (st === 'curly') for (const s of [-1, 1]) for (let k = 0; k < 3; k++) bx(head, hc, 0.16, 0.2, 0.24, s * (H / 2 + 0.1), 0.36 - k * 0.2, -0.3 + (k % 2) * 0.2);
    if (st === 'bun') { bx(head, hc, 0.36, 0.3, 0.36, 0, H / 2 + 0.22, -0.22); bx(head, 0xe84a5f, 0.38, 0.06, 0.38, 0, H / 2 + 0.12, -0.22); }
    if (st === 'buns') for (const s of [-1, 1]) { bx(head, hc, 0.3, 0.3, 0.3, s * 0.36, H / 2 + 0.2, -0.1); bx(head, 0xe84a5f, 0.32, 0.05, 0.32, s * 0.36, H / 2 + 0.1, -0.1); }
    const n = [3, 5, 7][a.len];
    if (st === 'ponytail') { bx(head, 0xe84a5f, 0.16, 0.12, 0.08, 0, 0.26, -0.58); for (let k = 0; k < n; k++) bx(head, hc, 0.24 - k * 0.012, 0.18, 0.22 - k * 0.012, 0, 0.16 - k * 0.17, -0.66 - Math.min(k, 2) * 0.03); }
    if (st === 'twin') for (const s of [-1, 1]) { bx(head, 0xe84a5f, 0.1, 0.12, 0.14, s * (H / 2 + 0.11), 0.18, -0.22); for (let k = 0; k < n; k++) bx(head, hc, 0.2 - k * 0.01, 0.18, 0.2 - k * 0.01, s * (H / 2 + 0.18 + Math.min(k, 2) * 0.02), 0.04 - k * 0.17, -0.25); }
    if (st === 'braid') {   // 辮子：從右耳下方沿肩膀前面垂下，一格一格左右交錯（放在身體上，不跟頭晃）
      const tp = by + bodyH;
      for (let k = 0; k < n; k++) { const t = Math.min(1, k / 2); bx(body, hc, 0.2 - k * 0.01, 0.17, 0.2 - k * 0.01, 0.46 - t * 0.14 + (k % 2 ? 0.03 : -0.03), tp + 0.1 - k * 0.155, 0.1 + t * 0.23); }
      bx(body, 0xe84a5f, 0.16, 0.06, 0.16, 0.32, tp + 0.1 - n * 0.155 + 0.07, 0.33); bx(body, hc, 0.12, 0.12, 0.12, 0.32, tp + 0.1 - n * 0.155 - 0.02, 0.33);
    }
    // 頭上的配件
    if (a.outfit === 'vn') { for (let k = 0; k < 4; k++) bx(head, 0xe8d39a, 1.5 - k * 0.36, 0.08, 1.5 - k * 0.36, 0, H / 2 + 0.16 + k * 0.08, 0); bx(head, 0xd1483f, 0.04, 0.5, 0.04, H / 2 + 0.02, -0.05, 0.2); }
    if (a.outfit === 'jp') { bx(head, 0xf4a7b9, 0.12, 0.12, 0.12, 0.4, H / 2 + 0.14, 0.3); bx(head, 0xfffaf0, 0.06, 0.06, 0.06, 0.4, H / 2 + 0.14, 0.37); bx(head, 0xf4a7b9, 0.08, 0.08, 0.08, 0.5, H / 2 + 0.06, 0.24); }
    if (a.outfit === 'th') { const cy = H / 2 + (['curly', 'spiky', 'bun', 'buns'].includes(st) ? 0.42 : 0.16); bx(head, 0xe0b13a, 0.34, 0.08, 0.34, 0, cy, 0); bx(head, 0xe0b13a, 0.2, 0.1, 0.2, 0, cy + 0.09, 0); bx(head, 0xe0b13a, 0.08, 0.16, 0.08, 0, cy + 0.22, 0); }
    // 雨傘：八角形傘面，在頭頂（含斗笠）上方
    const umb = new THREE.Group(); umb.visible = false;
    bx(umb, 0x3a2e2a, 0.04, 2.1, 0.04, 0, 1.05, 0);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.42, 8), BM([0xe8483b, 0x6ec6ff, 0xffd166, 0xb8a1ff][a.color % 4])); canopy.position.y = 2.15; canopy.castShadow = true; umb.add(canopy);
    bx(umb, 0x3a2e2a, 0.06, 0.12, 0.06, 0, 2.4, 0);
    umb.position.set(0.72, 0.62, 0.08); umb.rotation.z = 0.08; body.add(umb);
    const sh = new THREE.Mesh(new THREE.CircleGeometry(0.58, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02; g.add(sh);
    const armL = arm(-1), armR = arm(1);
    // 會動的部分都放進 rig；影子留在外面，跳起來或跳水時影子才會留在地上
    const rig = new THREE.Group(); [...g.children].forEach(c => { if (c !== sh) rig.add(c); }); g.add(rig);
    g.userData = { body, head, armL, armR, footL, footR, sh, umb, rig, phase: 0, app: a, emote: null, emoteT: 0, swimK: 0, lift: 0, diveTilt: 0 };
    return g;
  }
  function animateChibi(ch, speed, dt, t) {
    const u = ch.userData, moving = speed > 0.05;
    u.phase += dt * (moving ? 6 + speed * 1.2 : 0);
    const s = Math.sin(u.phase), k = moving ? 1 : 0;
    const R = u.rig || ch;
    u.footL.rotation.x = s * 0.6 * k; u.footR.rotation.x = -s * 0.6 * k;
    u.body.position.y = moving ? Math.abs(Math.sin(u.phase)) * 0.07 : Math.sin(t * 2) * 0.015;
    u.armL.rotation.set(s * 0.6 * k, 0, 0); u.armR.rotation.set(-s * 0.6 * k, 0, 0);
    u.head.rotation.z = moving ? s * 0.04 : Math.sin(t * 1.3) * 0.03;
    // 表情動作：揮手、愛心（雙手比心）、加油（跳一下）、哈哈（左右搖）
    R.position.set(0, 0, 0); R.rotation.set(0, 0, 0);
    if (u.umb) u.umb.visible = !!u.rain;
    if (u.rain) u.armR.rotation.set(-0.3, 0, 0.9);              // 撐傘的手
    // 游泳：往前游時身體趴平、自由式划手、腳上下打水；停下來時直立踩水
    u.swimK += ((u.swim && moving ? 1 : 0) - u.swimK) * Math.min(1, dt * 6);
    if (u.swim) {
      const sk = u.swimK, a = t * 6;
      u.armL.rotation.set(-a % TAU * sk + (1 - sk) * (-0.4 + Math.sin(t * 3) * 0.3), 0, -0.15 - (1 - sk) * 0.6);
      u.armR.rotation.set((-a - Math.PI) % TAU * sk + (1 - sk) * (-0.4 - Math.sin(t * 3) * 0.3), 0, 0.15 + (1 - sk) * 0.6);
      const kick = Math.sin(t * (sk > 0.5 ? 12 : 4)) * (sk > 0.5 ? 0.4 : 0.25);
      u.footL.rotation.x = kick; u.footR.rotation.x = -kick;
      u.body.position.y = 0; u.head.rotation.z = 0;
    }
    if (u.swimK > 0.01 || u.diveTilt) { R.rotation.x = Math.max(u.swimK * 1.0, u.diveTilt); R.position.z = -0.8 * u.swimK; }
    if (u.emoteT > 0) {
      u.emoteT -= dt;
      const w = Math.sin(t * 12);
      if (u.emote === 'wave') u.armR.rotation.set(0, 0, 2.5 + w * 0.35);
      if (u.emote === 'heart') { u.armL.rotation.set(-0.4, 0, -2.5); u.armR.rotation.set(-0.4, 0, 2.5); u.head.rotation.z = Math.sin(t * 4) * 0.12; }
      if (u.emote === 'cheer') {               // 整個人一起跳，落地時腳微微彎
        const j = Math.abs(Math.sin(t * 7));
        R.position.y = j * 0.45; u.armL.rotation.set(0, 0, -2.8 + w * 0.2); u.armR.rotation.set(0, 0, 2.8 - w * 0.2);
        u.footL.rotation.x = u.footR.rotation.x = 0;
      }
      if (u.emote === 'laugh') {               // 整個人左右搖、手扶肚子
        R.rotation.z = Math.sin(t * 14) * 0.1; R.position.y = Math.abs(Math.sin(t * 14)) * 0.05;
        u.armL.rotation.set(-0.9, 0, -0.5); u.armR.rotation.set(-0.9, 0, 0.5);
      }
    }
    // 影子永遠貼在地面：人越高影子越小越淡，在水裡就不顯示
    const lift = Math.max(0, (u.lift || 0) + R.position.y);
    u.sh.visible = !u.swim && !u.noShadow;
    u.sh.position.y = 0.02 - (u.lift || 0); u.sh.scale.setScalar(Math.max(0.35, 1 - lift * 0.3));
    u.sh.material.opacity = 0.18 * Math.max(0.3, 1 - lift * 0.25);
  }

  // ---------- 寵物（16 種常見寵物＋小月熊寶寶） ----------
  const PETS = {
    corgi: { name: '柯基', cols: [0xf0a04b, 0x3a2e2a, 0xe8b86a], kind: 'dog', ear: 'big', tail: 'stub', belly: 0xfffaf0, short: true },
    golden: { name: '黃金獵犬', cols: [0xe8b86a, 0xf3e0b5, 0xc98a3a], kind: 'dog', ear: 'down', tail: 'long', belly: 0xf3e0b5 },
    orange: { name: '橘貓', cols: [0xf2a65a, 0xf6efe1, 0x9aa0a8], kind: 'cat', belly: 0xfff6ea },
    calico: { name: '三花', cols: [0xfffaf3, 0xf6efe1, 0xfffaf3], kind: 'cat', belly: 0xfffaf3, patches: true },
    black: { name: '黑貓', cols: [0x2b2b33, 0x7d8794, 0x4a4a52], kind: 'cat', belly: 0x3a3a44 },
    rabbit: { name: '兔子', cols: [0xfffaf3, 0xc9a27a, 0x9a908a], kind: 'rabbit' },
    hamster: { name: '倉鼠', cols: [0xf2c48a, 0xe8e2d8, 0x9a8a80], kind: 'hamster' },
    guinea: { name: '天竺鼠', cols: [0xc9742e, 0x3a2e2a, 0xe8d8c0], kind: 'guinea' },
    parrot: { name: '鸚鵡', cols: [0x3fa66b, 0x6ec6ff, 0xf2c14e], kind: 'parrot' },
    turtle: { name: '烏龜', cols: [0x5e8a4a, 0xa87b4a, 0x4a7a6a], kind: 'turtle' },
    duck: { name: '小鴨', cols: [0xffd94d, 0xfffaf3, 0xd9c27a], kind: 'duck' },
    capybara: { name: '水豚', cols: [0xa8754a, 0x8a6040, 0xc09060], kind: 'capybara' },
    fishbowl: { name: '金魚缸', cols: [0xf2784a, 0xfffaf3, 0x2b2b33], kind: 'fishbowl' },
    bearbaby: { name: '小月熊寶寶', cols: [0x2b2b33, 0x2b2b33, 0x2b2b33], kind: 'bear' },
    m_jp: { name: '迷你福福貓', cols: [0], kind: 'mascot', mascot: 'jp' }, m_kr: { name: '迷你小虎虎', cols: [0], kind: 'mascot', mascot: 'kr' },
    m_ph: { name: '迷你大眼眼', cols: [0], kind: 'mascot', mascot: 'ph' }, m_vn: { name: '迷你牛牛', cols: [0], kind: 'mascot', mascot: 'vn' },
    m_th: { name: '迷你象象', cols: [0], kind: 'mascot', mascot: 'th' },
  };
  function makePet(type, ci = 0) {
    const P = PETS[type]; if (!P) return null;
    if (P.kind === 'mascot') { const m = makeMascot(P.mascot); m.scale.setScalar(0.42); const w = new THREE.Group(); w.add(m); w.userData = { body: m.userData.body, hop: 0.9, fly: 0, shoulder: false, type }; return w; }
    const c = P.cols[ci] || P.cols[0], g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const eyes = (y, z, dx = 0.08, s = 1) => { for (const k of [-1, 1]) { bx(body, DARK, 0.05 * s, 0.07 * s, 0.02, k * dx, y, z); bx(body, 0xffffff, 0.02, 0.02, 0.025, k * dx + 0.012, y + 0.02, z + 0.002); } };
    const legs4 = (h, dx, dz, col = c, w = 0.1) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) bx(body, col, w, h, w, sx * dx, h / 2, sz * dz); };
    let hop = 1, fly = 0;
    if (P.kind === 'dog' || P.kind === 'cat' || P.kind === 'bear') {
      const h = P.short ? 0.1 : 0.16, cat = P.kind === 'cat', bear = P.kind === 'bear';
      legs4(h, 0.11, 0.16);
      bx(body, c, 0.34, 0.26, cat ? 0.5 : 0.56, 0, h + 0.13, 0);
      bx(body, P.belly || c, 0.24, 0.16, 0.02, 0, h + 0.12, (cat ? 0.25 : 0.28) + 0.005);
      const hy = h + 0.36, hz = cat ? 0.26 : 0.3;
      bx(body, c, 0.36, 0.32, 0.3, 0, hy, hz);
      if (P.kind === 'dog') bx(body, P.belly, 0.2, 0.12, 0.12, 0, hy - 0.08, hz + 0.18);
      if (bear) { bx(body, 0xd8b48a, 0.18, 0.12, 0.08, 0, hy - 0.08, hz + 0.18); bx(body, 0xfff3d6, 0.16, 0.04, 0.02, 0, h + 0.2, 0.29); }
      bx(body, DARK, 0.06, 0.05, 0.04, 0, hy - 0.04, hz + (P.kind === 'cat' ? 0.15 : 0.24));
      eyes(hy + 0.04, hz + 0.155);
      for (const s of [-1, 1]) bx(body, 0xff9aa8, 0.06, 0.03, 0.01, s * 0.13, hy - 0.05, hz + 0.155);
      if (bear) for (const s of [-1, 1]) bx(body, c, 0.1, 0.1, 0.08, s * 0.15, hy + 0.2, hz - 0.04);
      else if (P.ear === 'down') for (const s of [-1, 1]) bx(body, shade(c, -0.15), 0.06, 0.2, 0.14, s * 0.2, hy - 0.02, hz - 0.02);
      else for (const s of [-1, 1]) { bx(body, c, 0.1, P.ear === 'big' ? 0.16 : 0.12, 0.06, s * 0.12, hy + 0.22, hz - 0.04, 0, 0, -s * 0.15); bx(body, 0xffb3c1, 0.05, 0.08, 0.01, s * 0.12, hy + 0.2, hz - 0.005, 0, 0, -s * 0.15); }
      if (P.patches) { bx(body, 0xf2a65a, 0.16, 0.12, 0.02, -0.08, hy + 0.08, hz + 0.155); bx(body, 0x2b2b33, 0.16, 0.12, 0.2, 0.08, h + 0.27, -0.1); }
      if (cat) bx(body, c, 0.06, 0.36, 0.06, 0, h + 0.36, -0.3, -0.4, 0, 0);
      else if (P.tail === 'long') bx(body, c, 0.08, 0.3, 0.08, 0, h + 0.26, -0.36, -0.9, 0, 0);
      else bx(body, c, 0.1, 0.1, 0.1, 0, h + 0.22, -0.32);
    } else if (P.kind === 'rabbit') {
      bx(body, c, 0.34, 0.3, 0.38, 0, 0.17, 0); bx(body, c, 0.3, 0.28, 0.28, 0, 0.42, 0.14);
      for (const s of [-1, 1]) { bx(body, c, 0.08, 0.28, 0.05, s * 0.07, 0.68, 0.1); bx(body, 0xffc4d6, 0.04, 0.2, 0.01, s * 0.07, 0.68, 0.128); }
      bx(body, 0xfffaf3, 0.12, 0.12, 0.1, 0, 0.2, -0.22); eyes(0.45, 0.285); bx(body, 0xff9aa8, 0.04, 0.03, 0.02, 0, 0.39, 0.29); hop = 1.8;
    } else if (P.kind === 'hamster' || P.kind === 'guinea') {
      const b = P.kind === 'guinea' ? 1.25 : 1;
      bx(body, c, 0.36 * b, 0.28 * b, (P.kind === 'guinea' ? 0.48 : 0.36) * b, 0, 0.15 * b, 0);
      bx(body, 0xfffaf0, 0.24 * b, 0.14 * b, 0.02, 0, 0.11 * b, (P.kind === 'guinea' ? 0.24 : 0.18) * b + 0.005);
      for (const s of [-1, 1]) { bx(body, shade(c, -0.15), 0.08, 0.06, 0.04, s * 0.12 * b, 0.32 * b, 0.02); bx(body, 0xff9aa8, 0.06, 0.04, 0.02, s * 0.12 * b, 0.15 * b, (P.kind === 'guinea' ? 0.24 : 0.18) * b + 0.01); }
      eyes(0.22 * b, (P.kind === 'guinea' ? 0.24 : 0.18) * b + 0.01, 0.07 * b); hop = 0.6;
    } else if (P.kind === 'parrot') {
      bx(body, c, 0.22, 0.28, 0.2, 0, 0.14, 0); bx(body, 0xf2c14e === c ? 0xe8483b : 0xf2c14e, 0.14, 0.14, 0.02, 0, 0.12, 0.105);
      bx(body, c === 0xe8483b ? 0x3fa66b : 0xe8483b, 0.2, 0.18, 0.18, 0, 0.36, 0.02); bx(body, 0x3a2e2a, 0.07, 0.07, 0.08, 0, 0.33, 0.14);
      eyes(0.39, 0.115, 0.06, 0.8);
      const wings = [-1, 1].map(s => { const wg = new THREE.Group(); wg.position.set(s * 0.11, 0.2, 0); body.add(wg); bx(wg, shade(c, -0.2), 0.22, 0.04, 0.16, s * 0.11, 0, 0); return wg; });
      bx(body, c, 0.08, 0.03, 0.24, 0, 0.04, -0.16, 0.6, 0, 0);
      fly = 1.5; hop = 0; g.userData.wings = wings;
    } else if (P.kind === 'turtle') {
      bx(body, c, 0.44, 0.12, 0.52, 0, 0.14, 0); bx(body, shade(c, 0.1), 0.32, 0.1, 0.38, 0, 0.24, 0); bx(body, shade(c, -0.1), 0.16, 0.06, 0.2, 0, 0.31, 0);
      bx(body, 0x8a7a4a, 0.46, 0.04, 0.54, 0, 0.07, 0);
      bx(body, 0xa9b98a, 0.16, 0.14, 0.16, 0, 0.14, 0.32); eyes(0.17, 0.405, 0.045, 0.7);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bx(body, 0xa9b98a, 0.12, 0.08, 0.12, sx * 0.22, 0.04, sz * 0.2); hop = 0.25;
    } else if (P.kind === 'duck') {
      bx(body, c, 0.3, 0.26, 0.4, 0, 0.17, 0); bx(body, c, 0.22, 0.22, 0.22, 0, 0.4, 0.1);
      bx(body, 0xf2924a, 0.14, 0.05, 0.1, 0, 0.37, 0.25); eyes(0.44, 0.215, 0.06, 0.8);
      for (const s of [-1, 1]) { bx(body, 0xf2924a, 0.1, 0.03, 0.14, s * 0.08, 0.015, 0.05); bx(body, shade(c, -0.1), 0.04, 0.14, 0.24, s * 0.16, 0.2, -0.02); } hop = 0.8;
    } else if (P.kind === 'capybara') {
      legs4(0.14, 0.13, 0.16, c, 0.1); bx(body, c, 0.42, 0.3, 0.6, 0, 0.3, 0); bx(body, shade(c, 0.05), 0.3, 0.26, 0.3, 0, 0.42, 0.36);
      for (const s of [-1, 1]) bx(body, shade(c, -0.25), 0.06, 0.06, 0.04, s * 0.11, 0.58, 0.28); eyes(0.48, 0.515, 0.1); bx(body, shade(c, -0.3), 0.08, 0.05, 0.02, 0, 0.38, 0.515);
      bx(body, 0xffb347, 0.14, 0.12, 0.14, 0, 0.61, 0.32); bx(body, 0x3fa66b, 0.04, 0.06, 0.04, 0, 0.69, 0.32); hop = 0.4;
    } else if (P.kind === 'fishbowl') {   // 方形小魚缸
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.42, 0.42), new THREE.MeshPhongMaterial({ color: 0xcfeef7, transparent: true, opacity: 0.4, shininess: 90, depthWrite: false }));
      glass.position.y = 0.27; body.add(glass);
      bx(body, 0xfffaf0, 0.5, 0.05, 0.44, 0, 0.04, 0); bx(body, 0xe8d39a, 0.44, 0.05, 0.38, 0, 0.09, 0); bx(body, 0x3fa66b, 0.04, 0.2, 0.04, -0.14, 0.2, -0.1);
      const fish = new THREE.Group(); bx(fish, c, 0.14, 0.1, 0.08, 0, 0, 0); bx(fish, c, 0.06, 0.1, 0.02, -0.1, 0, 0); bx(fish, DARK, 0.02, 0.02, 0.085, 0.04, 0.02, 0);
      fish.position.y = 0.3; body.add(fish); g.userData.fish = fish; fly = 0.9;
    }
    g.scale.setScalar(P.kind === 'fishbowl' ? 1.1 : 1.15);
    g.userData = { ...g.userData, body, hop, fly, shoulder: false, type };
    return g;
  }

  // ---------- 六隻吉祥物（原創）：島上的導遊，也能縮小當寵物 ----------
  const MASCOTS = {
    tw: { name: '小月熊', island: 'tw' }, jp: { name: '福福貓', island: 'jp' }, kr: { name: '小虎虎', island: 'kr' },
    ph: { name: '大眼眼', island: 'ph' }, vn: { name: '牛牛', island: 'vn' }, th: { name: '象象', island: 'th' },
  };
  function makeMascot(id) {
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    // 圓滾滾的方塊身體：身體、兩隻手、兩隻腳
    const chubby = (c, belly, w = 0.86, h = 0.66, y = 0.08) => { bx(body, c, w, h, 0.62, 0, y + h / 2, 0); if (belly) bx(body, belly, w * 0.6, h * 0.7, 0.02, 0, y + h * 0.45, 0.32); for (const s of [-1, 1]) { bx(body, c, 0.22, 0.34, 0.24, s * (w / 2 + 0.1), y + h * 0.62, 0.05); bx(body, c, 0.28, 0.2, 0.32, s * 0.22, 0.1, 0.05); } };
    const head = (y, c, H = 1.0) => { const h = new THREE.Group(); h.position.y = y; body.add(h); bx(h, c, H, H * 0.9, H * 0.86, 0, 0, 0); return h; };
    if (id === 'tw') {        // 小月熊：台灣黑熊，胸前白色 V、頭上提燈、小月亮髮夾
      chubby(0x2b2830);
      bx(body, 0xfffaf0, 0.12, 0.08, 0.02, -0.14, 0.6, 0.32, 0, 0, -0.6); bx(body, 0xfffaf0, 0.12, 0.08, 0.02, 0.14, 0.6, 0.32, 0, 0, 0.6); bx(body, 0xfffaf0, 0.08, 0.08, 0.02, 0, 0.53, 0.32);
      const h = head(1.2, 0x2b2830);
      bx(h, 0xc9a27a, 0.42, 0.26, 0.1, 0, -0.18, 0.44); bx(h, DARK, 0.14, 0.08, 0.04, 0, -0.1, 0.5);
      for (const s of [-1, 1]) { bx(h, 0x2b2830, 0.26, 0.24, 0.18, s * 0.38, 0.5, 0); bx(h, 0xc9a27a, 0.12, 0.12, 0.02, s * 0.38, 0.5, 0.1); }
      blockFace(h, 0.06, 0.44, { mouth: false }); bx(h, 0xf2c14e, 0.18, 0.1, 0.02, 0.28, 0.34, 0.44, 0, 0, 0.3);
      bx(h, 0x3a2e2a, 0.04, 0.3, 0.04, 0, 0.6, 0); bx(h, mat(0xe8483b, 0.9), 0.3, 0.32, 0.3, 0, 0.9, 0); bx(h, 0xf2c14e, 0.34, 0.05, 0.34, 0, 1.07, 0); bx(h, 0xf2c14e, 0.34, 0.05, 0.34, 0, 0.73, 0);
    } else if (id === 'jp') { // 福福貓：白色招福貓，紅項圈金鈴，舉一隻手
      chubby(0xfffaf3);
      bx(body, 0xd1483f, 0.9, 0.1, 0.66, 0, 0.72, 0); bx(body, 0xf2c14e, 0.14, 0.14, 0.14, 0, 0.64, 0.36);
      g.userData.paw = bx(body, 0xfffaf3, 0.22, 0.4, 0.24, 0.56, 1.05, 0.05);
      const h = head(1.22, 0xfffaf3);
      bx(h, 0xf2a35e, 0.3, 0.22, 0.04, -0.28, 0.32, 0.43); bx(h, 0x3a3238, 0.22, 0.16, 0.04, 0.3, 0.36, 0.43);
      for (const s of [-1, 1]) { bx(h, 0xfffaf3, 0.24, 0.26, 0.16, s * 0.34, 0.55, 0, 0, 0, s * -0.25); bx(h, 0xf4a7b9, 0.1, 0.12, 0.02, s * 0.34, 0.53, 0.09, 0, 0, s * -0.25); }
      blockFace(h, 0.02, 0.44, { eyes: 'smile' }); for (const s of [-1, 1]) for (const k of [-1, 1]) bx(h, 0xc8bfb4, 0.2, 0.02, 0.02, s * 0.5, -0.12 + k * 0.05, 0.4);
      bx(body, 0xfffaf3, 0.1, 0.4, 0.1, 0, 0.5, -0.42, -0.6, 0, 0);
    } else if (id === 'kr') { // 小虎虎：白臉橘身，額頭有「王」紋
      chubby(0xf2924a, 0xfff3df);
      for (const k of [0, 1, 2]) for (const s of [-1, 1]) bx(body, 0x3a2e2a, 0.16, 0.06, 0.02, s * 0.36, 0.3 + k * 0.17, 0.32);
      const h = head(1.2, 0xf2924a);
      bx(h, 0xfff3df, 0.6, 0.34, 0.06, 0, -0.18, 0.42);
      for (const k of [0, 1, 2]) bx(h, 0x3a2e2a, 0.2, 0.04, 0.02, 0, 0.36 - k * 0.07, 0.445); bx(h, 0x3a2e2a, 0.04, 0.18, 0.02, 0, 0.29, 0.445);
      for (const s of [-1, 1]) { bx(h, 0xf2924a, 0.22, 0.2, 0.14, s * 0.36, 0.5, 0); bx(h, 0xfff3df, 0.1, 0.1, 0.02, s * 0.36, 0.5, 0.08); bx(h, 0x3a2e2a, 0.04, 0.22, 0.02, s * 0.46, 0.18, 0.44); }
      blockFace(h, 0.06, 0.44, { mouth: false }); bx(h, 0x3a2e2a, 0.1, 0.06, 0.03, 0, -0.08, 0.46);
      for (let k = 0; k < 4; k++) bx(body, k % 2 ? 0x3a2e2a : 0xf2924a, 0.12, 0.12, 0.14, 0, 0.4 + k * 0.1, -0.36 - k * 0.12);
    } else if (id === 'ph') { // 大眼眼：菲律賓眼鏡猴，超大眼睛、大耳朵
      chubby(0xb99470, 0xe6d2b5, 0.7, 0.6);
      const h = head(1.12, 0xb99470, 1.06);
      for (const s of [-1, 1]) { bx(h, 0xffe08a, 0.36, 0.36, 0.04, s * 0.24, 0.04, 0.46); bx(h, DARK, 0.2, 0.2, 0.05, s * 0.24, 0.04, 0.47); bx(h, 0xffffff, 0.07, 0.07, 0.055, s * 0.24 + 0.05, 0.1, 0.475);
        bx(h, 0xb99470, 0.36, 0.4, 0.1, s * 0.62, 0.34, -0.05, 0, 0, s * -0.3); bx(h, 0xf4b6a8, 0.22, 0.26, 0.02, s * 0.62, 0.34, 0.01, 0, 0, s * -0.3); bx(h, 0xff9aa8, 0.1, 0.05, 0.02, s * 0.38, -0.2, 0.46); }
      bx(h, 0x8a5a3a, 0.08, 0.06, 0.03, 0, -0.18, 0.47);
      for (let k = 0; k < 6; k++) bx(body, 0x8a6a4a, 0.08, 0.08, 0.1, 0, 0.2 + k * 0.05, -0.32 - k * 0.09);
    } else if (id === 'vn') { // 牛牛：越南水牛，彎彎大角，戴斗笠
      chubby(0x6e6a76, 0x8a8694);
      const h = head(1.18, 0x6e6a76);
      bx(h, 0x9a96a4, 0.62, 0.32, 0.12, 0, -0.22, 0.46); for (const s of [-1, 1]) bx(h, 0x3a3640, 0.08, 0.06, 0.03, s * 0.14, -0.2, 0.53);
      for (const s of [-1, 1]) { bx(h, 0xf2e8d6, 0.3, 0.12, 0.12, s * 0.6, 0.32, 0); bx(h, 0xf2e8d6, 0.12, 0.24, 0.12, s * 0.74, 0.48, 0); bx(h, 0x6e6a76, 0.2, 0.12, 0.14, s * 0.56, 0.12, 0); }
      blockFace(h, 0.12, 0.44, { mouth: false });
      for (let k = 0; k < 4; k++) bx(h, 0xe8d39a, 1.2 - k * 0.3, 0.08, 1.2 - k * 0.3, 0, 0.5 + k * 0.08, 0);
      bx(body, 0x6e6a76, 0.06, 0.4, 0.06, 0, 0.5, -0.4, -0.6, 0, 0); bx(body, 0xf4a7c0, 0.14, 0.12, 0.14, 0, 0.66, -0.56);
    } else if (id === 'th') { // 象象：泰國小象，長鼻子捲著茉莉花、背上小毯子、金色小冠
      chubby(0xa8b0c4);
      bx(body, 0xd1483f, 0.7, 0.04, 0.5, 0, 0.75, -0.02); bx(body, 0xf2c14e, 0.74, 0.05, 0.08, 0, 0.75, 0.22);
      const h = head(1.18, 0xa8b0c4);
      for (const s of [-1, 1]) { bx(h, 0xa8b0c4, 0.4, 0.62, 0.08, s * 0.66, 0.02, -0.06, 0, s * 0.3, 0); bx(h, 0xf4b6c4, 0.26, 0.44, 0.02, s * 0.64, 0.02, 0, 0, s * 0.3, 0); }
      for (let k = 0; k < 4; k++) bx(h, 0xa8b0c4, 0.22 - k * 0.025, 0.16, 0.18, 0, -0.12 - k * 0.13, 0.5 + k * 0.04 + (k === 3 ? 0.06 : 0));
      bx(h, 0xffffff, 0.12, 0.12, 0.12, 0, -0.62, 0.72); bx(h, 0xf2c14e, 0.05, 0.05, 0.05, 0, -0.56, 0.78);
      blockFace(h, 0.12, 0.44, { mouth: false }); bx(h, 0xe0b13a, 0.3, 0.1, 0.1, 0, 0.5, 0); bx(h, 0xe0b13a, 0.1, 0.18, 0.1, 0, 0.62, 0);
    }
    const sh = new THREE.Mesh(new THREE.CircleGeometry(0.62, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02; g.add(sh);
    g.userData.body = body;
    return g;
  }
  // 驚嘆號／打勾的標記
  function markerTexture(done) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.fillStyle = done ? '#3fa66b' : '#ffb347'; x.beginPath(); x.arc(64, 64, 56, 0, TAU); x.fill();
    x.lineWidth = 8; x.strokeStyle = '#fffaf0'; x.stroke();
    x.fillStyle = '#fffaf0'; x.strokeStyle = '#fffaf0'; x.lineCap = 'round'; x.lineJoin = 'round';
    if (done) { x.lineWidth = 14; x.beginPath(); x.moveTo(38, 66); x.lineTo(56, 84); x.lineTo(90, 46); x.stroke(); }
    else { x.fillRect(56, 26, 16, 48); x.beginPath(); x.arc(64, 94, 9, 0, TAU); x.fill(); }
    return new THREE.CanvasTexture(c);
  }
  const npcs = {};
  function buildNPCs() {
    const spots = { tw: null, jp: [2.3, 0], kr: [2.0, 0], ph: [1.2, -2.8], vn: [2.4, 1.5], th: [0.6, 3.2] };
    Object.keys(MASCOTS).forEach(id => {
      let x, z, face;
      if (id === 'tw') { const a = 225 * Math.PI / 180; x = Math.cos(a) * 6.6; z = Math.sin(a) * 6.6; face = Math.atan2(-x, -z); }
      else { const I = byId[id], p = L(I, ...spots[id]); x = p.x; z = p.z; face = Math.atan2(-I.back.x, -I.back.y); }
      const m = makeMascot(id); m.scale.setScalar(1.35); m.position.set(x, 0, z); m.rotation.y = face; scene.add(m);
      const mk = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTexture(false), depthWrite: false }));
      mk.scale.set(0.7, 0.7, 1); mk.position.set(x, 3.5, z); scene.add(mk);
      colliders.push({ x, z, r: 0.7 });
      npcs[id] = { id, mesh: m, marker: mk, x, z, face, done: false };
      interactables.push({ id: 'npc_' + id, npc: id, label: '和' + MASCOTS[id].name + '說話', x, z, r: 2.6 });
    });
  }
  function setNpcDone(id, done) { const n = npcs[id]; if (!n || n.done === done) return; n.done = done; n.marker.material.map = markerTexture(done); n.marker.material.needsUpdate = true; }
  function animateNPCs(t) {
    Object.values(npcs).forEach((n, i) => {
      n.mesh.userData.body.position.y = Math.abs(Math.sin(t * 2 + i)) * 0.05;
      n.marker.position.y = 3.5 + Math.sin(t * 3 + i) * 0.1;
      const d = Math.hypot(player.position.x - n.x, player.position.z - n.z);
      const want = d < 5 ? Math.atan2(player.position.x - n.x, player.position.z - n.z) : n.face;
      let diff = want - n.mesh.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); n.mesh.rotation.y += diff * 0.08;
      if (n.mesh.userData.paw) n.mesh.userData.paw.position.y = 1.05 + Math.sin(t * 6) * 0.06;
    });
  }
  // 拍立得：從吉祥物前面拍下牠和玩家的合照
  function photo(id) {
    const n = npcs[id]; if (!n) return '';
    const mid = new V3((n.x + player.position.x) / 2, 1.1, (n.z + player.position.z) / 2);
    const dir = new V3(player.position.x - n.x, 0, player.position.z - n.z); if (dir.length() < 0.1) dir.set(0, 0, 1); dir.normalize();
    const side = new V3(-dir.z, 0, dir.x);
    const pc = new THREE.PerspectiveCamera(42, camera.aspect, 0.1, camera.far);
    // 找一個沒有被建築擋住的拍攝位置（側面優先，接著繞一圈找）
    const skip = new Set(); [player, n.group || n.obj || n.mesh].forEach(o => o && o.traverse(c => skip.add(c)));
    const targets = []; scene.traverse(o => { if (o.isMesh && !skip.has(o) && o.visible && o.geometry && o !== water && !(o.material && o.material.transparent)) targets.push(o); });
    const ray = new THREE.Raycaster(); let best = null;
    const tries = [0, Math.PI, 0.6, -0.6, Math.PI - 0.6, Math.PI + 0.6, 1.2, -1.2, Math.PI / 2, -Math.PI / 2];
    const sep = Math.hypot(n.x - player.position.x, n.z - player.position.z), far = Math.max(4.6, sep * 1.25 + 2.4);
    for (const dist of [far, far * 0.75]) { for (const off of tries) {
      const d = side.clone().applyAxisAngle(new V3(0, 1, 0), off), cp = mid.clone().addScaledVector(d, dist).add(new V3(0, 0.8, 0));
      const look = mid.clone().sub(cp), len = look.length(); ray.set(cp, look.normalize()); ray.far = len - 0.6;
      if (!ray.intersectObjects(targets, false).length) { best = cp; break; }
    } if (best) break; }
    pc.position.copy(best || mid.clone().add(new V3(0, 3.5, 0)).addScaledVector(side, 2)); pc.lookAt(mid);
    const markers = Object.values(npcs).map(o => o.marker); markers.forEach(m => m.visible = false);
    renderer.render(scene, pc);
    const src = renderer.domElement, s = Math.min(src.width, src.height), c = document.createElement('canvas'); c.width = c.height = 360;
    c.getContext('2d').drawImage(src, (src.width - s) / 2, (src.height - s) / 2, s, s, 0, 0, 360, 360);
    markers.forEach(m => m.visible = true);
    try { return c.toDataURL('image/jpeg', 0.85); } catch (e) { return ''; }
  }

  // ---------- 地面細節：步道、草地深淺、草叢花圃、各國小擺設 ----------
  const pathPts = [];   // 步道經過的點，擺設會避開
  function onPath(x, z, r = 1) { for (const p of pathPts) if (Math.hypot(p.x - x, p.z - z) < r) return true; return false; }
  function freeSpot(I, rMin, rMax, rad) {
    for (let k = 0; k < 40; k++) {
      const a = rand() * TAU, d = R(rMin, rMax), x = I.x + Math.cos(a) * d, z = I.z + Math.sin(a) * d;
      if (Math.hypot(x - I.x, z - I.z) > I.r - 1.3 - rad) continue;
      if (groundAt(x, z) === null || blocked(x, z) || onPath(x, z, 1 + rad)) continue;
      if (colliders.some(c => Math.hypot(c.x - x, c.z - z) < c.r + rad + 0.2)) continue;
      return { x, z };
    }
    return null;
  }
  const PATH_STYLE = { tw: 'brick', jp: 'stone', kr: 'slab', ph: 'board', vn: 'dirt', th: 'terra' };
  function pathLine(B, x1, z1, x2, z2, style) {
    const len = Math.hypot(x2 - x1, z2 - z1), ry = Math.atan2(x2 - x1, z2 - z1), n = Math.floor(len / 0.62);
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n), x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      pathPts.push({ x, z });
      // 不鋪地磚，只記下走道位置，讓擺設避開、保持寬敞
    }
  }
  function buildGround() {
    const B = new Batch();
    // 1) 步道：橋頭 → 島中心 → 吉祥物、跳水口、上岸口
    ISLANDS.forEach(I => {
      const st = PATH_STYLE[I.id];
      if (I.id === 'tw') BRIDGES.forEach(Br => pathLine(B, Br.a.x * 0.98, Br.a.z * 0.98, Br.a.x * 0.32, Br.a.z * 0.32, st));
      else { const Br = BRIDGES.find(b => b.to === I.id); pathLine(B, Br.b.x, Br.b.z, I.x, I.z, st); }
      const n = npcs[I.id]; if (n && I.id !== 'tw') pathLine(B, I.x, I.z, n.x * 0.85 + I.x * 0.15, n.z * 0.85 + I.z * 0.15, st);
      GAPS.filter(g => g.I === I && g.kind !== 'bridge').forEach(g => {
        const ex = I.x + Math.cos(g.a) * (I.r - 1.4), ez = I.z + Math.sin(g.a) * (I.r - 1.4);
        const sx = I.x + Math.cos(g.a) * (I.id === 'tw' ? 4.5 : 1.5), sz = I.z + Math.sin(g.a) * (I.id === 'tw' ? 4.5 : 1.5);
        pathLine(B, sx, sz, ex, ez, st);
      });
    });
    // 2) 草地深淺色塊、3) 草叢、4) 花圃
    ISLANDS.forEach(I => {
      for (let k = 0; k < 14; k++) { const p = freeSpot(I, 1, I.r - 1.5, 0); if (!p) continue; const r = R(0.8, 2.2); B.add(new THREE.CylinderGeometry(1, 1, 0.02, 10), shade(I.land, rand() < 0.5 ? -0.07 : 0.07), p.x, 0.012, p.z, rand(), r, 1, r * R(0.6, 1)); }
      for (let k = 0; k < 50; k++) {
        const p = freeSpot(I, 0.8, I.r - 1.2, 0); if (!p) continue;
        for (let j = 0; j < 3; j++) B.add(G.cone, [0x5f9e57, 0x7bbf6a, 0x4f8a4a][j], p.x + R(-0.12, 0.12), 0.12, p.z + R(-0.12, 0.12), rand(), 0.06, R(0.22, 0.34), 0.06, R(-0.3, 0.3), R(-0.3, 0.3));
      }
      for (let k = 0; k < 3; k++) {
        const p = freeSpot(I, 3, I.r - 2, 1.0); if (!p) continue; colliders.push({ x: p.x, z: p.z, r: 0.9 });
        B.add(G.cyl6, 0x8a6a4a, p.x, 0.1, p.z, 0, 0.95, 0.2, 0.95); B.add(G.cyl6, 0x6b4a3a, p.x, 0.15, p.z, 0, 0.82, 0.12, 0.82);
        const cols = { tw: [0xe8483b, 0xffd166], jp: [0xf4a7b9, 0xffffff], kr: [0xb8a1ff, 0xffd166], ph: [0xe84a5f, 0xffb347], vn: [0xf4a7c0, 0xffd166], th: [0xff9a3a, 0xffd166] }[I.id];
        for (let j = 0; j < 9; j++) { const an = j / 9 * TAU, rr = j % 2 ? 0.55 : 0.25; B.add(G.ball, 0x5f9e57, p.x + Math.cos(an) * rr, 0.3, p.z + Math.sin(an) * rr, 0, 0.18, 0.14, 0.18); B.add(G.sph, cols[j % 2], p.x + Math.cos(an) * rr, 0.45, p.z + Math.sin(an) * rr, 0, 0.09, 0.09, 0.09); }
      }
    });
    // 5) 各國小擺設
    const place = (I, rad, fn, n = 1, rMin = 2, rMax = I.r - 2) => { for (let k = 0; k < n; k++) { const p = freeSpot(I, rMin, rMax, rad); if (!p) continue; colliders.push({ x: p.x, z: p.z, r: rad }); fn(p.x, p.z, rand() * TAU); } };
    const TWI = byId.tw, JPI = byId.jp, KRI = byId.kr, PHI = byId.ph, VNI = byId.vn, THI = byId.th;
    place(TWI, 0.9, (x, z, r) => { B.add(G.box, 0x9a6b45, x, 0.45, z, r, 1.5, 0.08, 0.45); B.add(G.box, 0x9a6b45, x - Math.sin(r) * 0.2, 0.75, z - Math.cos(r) * 0.2, r, 1.5, 0.45, 0.06); for (const s of [-0.6, 0.6]) B.add(G.box, 0x3a2e2a, x + Math.cos(r) * s, 0.22, z - Math.sin(r) * s, r, 0.08, 0.44, 0.4); }, 4, 3);   // 長椅
    place(TWI, 0.4, (x, z) => { B.add(G.cyl, 0x3a3a44, x, 1.3, z, 0, 0.06, 2.6, 0.06); B.add(G.sph, 0xfff3c4, x, 2.7, z, 0, 0.2, 0.2, 0.2, 0, 0, 0.9); B.add(G.cone4, 0x3a3a44, x, 2.95, z, Math.PI / 4, 0.26, 0.2, 0.26); }, 4, 3);   // 路燈
    place(TWI, 0.5, (x, z) => { B.add(new THREE.CylinderGeometry(0.3, 0.22, 0.45, 8), 0xb5563d, x, 0.22, z); B.add(G.ball, 0x5f9e57, x, 0.7, z, rand(), 0.4, 0.45, 0.4); }, 5, 3);   // 盆栽
    // 日本：枯山水、錦鯉池
    place(JPI, 2.0, (x, z, r) => { B.add(G.box, 0xe9e4da, x, 0.03, z, r, 3.2, 0.05, 2.2); for (let k = -3; k <= 3; k++) B.add(G.box, 0xd6cfc2, x + Math.sin(r) * k * 0.28, 0.065, z + Math.cos(r) * k * 0.28, r, 3.0, 0.02, 0.05); [[-0.8, 0.3, 0.4], [0.6, -0.4, 0.3], [0.9, 0.5, 0.22]].forEach(([dx, dz, s]) => B.add(G.ball, 0x8a8478, x + Math.cos(r) * dx + Math.sin(r) * dz, s * 0.5, z - Math.sin(r) * dx + Math.cos(r) * dz, rand(), s, s * 0.8, s)); }, 1, 2, 8);
    place(JPI, 1.4, (x, z) => { B.add(G.cyl, 0x8a8478, x, 0.06, z, 0, 1.4, 0.12, 1.4); B.add(G.cyl, 0x3f6f8a, x, 0.105, z, 0, 1.2, 0.07, 1.2); [[0.4, 0.2, 0xf2784a], [-0.3, -0.3, 0xfffaf3], [0.1, -0.5, 0xf2784a]].forEach(([dx, dz, c]) => B.add(G.sph, c, x + dx, 0.16, z + dz, 0, 0.18, 0.05, 0.08)); B.add(G.cyl, 0x7bd389, x - 0.5, 0.165, z + 0.4, 0, 0.25, 0.025, 0.25); }, 1, 2, 8);
    // 韓國：醬缸台、石塔
    place(KRI, 1.6, (x, z, r) => { B.add(G.box, 0xc8c2b6, x, 0.12, z, r, 2.6, 0.24, 1.8); for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const px = x + Math.cos(r) * (i - 1) * 0.8 + Math.sin(r) * (j - 0.5) * 0.8, pz = z - Math.sin(r) * (i - 1) * 0.8 + Math.cos(r) * (j - 0.5) * 0.8, s = 0.3 + ((i + j) % 2) * 0.08; B.add(G.sph, 0x6b3a22, px, 0.24 + s, pz, 0, s, s * 1.1, s); B.add(G.cyl, 0x5a2e1a, px, 0.28 + s * 2.05, pz, 0, s * 0.55, 0.06, s * 0.55); } }, 1, 2, 8);
    place(KRI, 0.6, (x, z) => { for (let k = 0; k < 4; k++) { B.add(G.box, 0xb8b0a4, x, 0.25 + k * 0.42, z, 0, 0.9 - k * 0.15, 0.22, 0.9 - k * 0.15); B.add(G.box, 0x9a9288, x, 0.42 + k * 0.42, z, 0, 1.1 - k * 0.15, 0.1, 1.1 - k * 0.15); } }, 1, 3, 8);
    // 菲律賓：海星貝殼、扶桑花叢、椰子堆
    for (let k = 0; k < 10; k++) { const p = freeSpot(PHI, 6, PHI.r - 1.4, 0); if (!p) continue; if (k % 2) for (let j = 0; j < 5; j++) B.add(G.box, 0xf2784a, p.x + Math.cos(j * 1.256) * 0.12, 0.03, p.z + Math.sin(j * 1.256) * 0.12, -j * 1.256, 0.26, 0.04, 0.08); else B.add(G.sph, 0xfff0e0, p.x, 0.05, p.z, rand(), 0.13, 0.07, 0.1); }
    place(PHI, 0.7, (x, z) => { B.add(G.ball, 0x3f8a4a, x, 0.5, z, rand(), 0.6, 0.55, 0.6); for (let j = 0; j < 6; j++) B.add(G.sph, 0xe84a5f, x + Math.cos(j) * 0.45, 0.6 + Math.sin(j * 2) * 0.2, z + Math.sin(j) * 0.45, 0, 0.1, 0.1, 0.1); }, 4, 2);
    place(PHI, 0.5, (x, z) => { for (let j = 0; j < 5; j++) B.add(G.sph, 0x6b4a2b, x + (j % 3) * 0.25 - 0.25, 0.15 + (j > 2 ? 0.22 : 0), z + (j % 2) * 0.2, 0, 0.16, 0.16, 0.16); }, 2, 2);
    // 越南：荷花缸、竹叢、米袋
    place(VNI, 0.6, (x, z) => { B.add(new THREE.CylinderGeometry(0.5, 0.35, 0.6, 10), 0x8a5a3a, x, 0.3, z); B.add(G.cyl, 0x3f6f8a, x, 0.58, z, 0, 0.45, 0.02, 0.45); B.add(G.cyl, 0x7bd389, x + 0.15, 0.6, z, 0, 0.18, 0.02, 0.18); B.add(G.sph, 0xf4a7c0, x - 0.1, 0.72, z - 0.1, 0, 0.1, 0.13, 0.1); }, 3, 2);
    place(VNI, 0.7, (x, z) => { for (let j = 0; j < 7; j++) { const h = R(2.2, 3.4), dx = R(-0.4, 0.4), dz = R(-0.4, 0.4); B.add(G.cyl, 0x7fae5a, x + dx, h / 2, z + dz, 0, 0.06, h, 0.06); B.add(G.box, 0x4f8a3c, x + dx + 0.15, h - 0.2, z + dz, rand() * TAU, 0.08, 0.04, 0.5, 0.4); } }, 3, 2);
    place(VNI, 0.5, (x, z) => { for (let j = 0; j < 3; j++) B.add(G.box, 0xe9dcc0, x + j * 0.32 - 0.32, 0.2, z, rand() * 0.4, 0.3, 0.4, 0.25); }, 2, 2);
    // 泰國：萬壽菊花叢、盆栽、芒果攤
    place(THI, 0.6, (x, z) => { B.add(G.ball, 0x4f8a3c, x, 0.35, z, 0, 0.5, 0.4, 0.5); for (let j = 0; j < 8; j++) B.add(G.sph, j % 2 ? 0xff9a3a : 0xffc14e, x + Math.cos(j * 0.8) * 0.38, 0.5 + Math.sin(j * 1.7) * 0.12, z + Math.sin(j * 0.8) * 0.38, 0, 0.12, 0.12, 0.12); }, 4, 2);
    place(THI, 0.5, (x, z) => { B.add(new THREE.CylinderGeometry(0.32, 0.24, 0.5, 8), 0xe0b13a, x, 0.25, z); B.add(G.ball, 0x5f9e57, x, 0.75, z, rand(), 0.42, 0.5, 0.42); }, 3, 2);
    place(THI, 0.9, (x, z, r) => { B.add(G.box, 0x9a6b45, x, 0.45, z, r, 1.4, 0.9, 0.8); B.add(G.box, 0xe2622b, x, 1.6, z, r, 1.7, 0.08, 1.1); for (const s of [-0.65, 0.65]) B.add(G.cyl, 0x7a5235, x + Math.cos(r) * s, 1.1, z - Math.sin(r) * s, 0, 0.04, 1.1, 0.04); for (let j = 0; j < 6; j++) B.add(G.sph, 0xf2b84b, x + Math.cos(r) * (j % 3 - 1) * 0.35, 0.98, z - Math.sin(r) * (j % 3 - 1) * 0.35 + (j > 2 ? 0.15 : -0.1), 0, 0.14, 0.11, 0.11); }, 1, 2);
    B.build(scene);
  }

  // ======================= 第四階段：跳水、游泳、天氣、特效 =======================
  // 開口判斷：某個點是不是在某座島的跳水口／上岸口方向
  function gapAt(I, x, z, kind) {
    const a = Math.atan2(z - I.z, x - I.x);
    return GAPS.find(g => g.I === I && g.kind === kind && Math.abs(Math.atan2(Math.sin(a - g.a), Math.cos(a - g.a))) < (g.w / 2 - 0.2) / I.r);
  }
  let mode = 'walk', modeT = 0, diveFrom = null, diveTo = null, rippleT = 0;
  const SWIM_Y = WATER_Y - 1.02, SEA_R = 62;
  function nearDive() {
    if (mode !== 'walk') return null;
    for (const I of ISLANDS) { const d = Math.hypot(player.position.x - I.x, player.position.z - I.z); if (d > I.r - 1.7 && d < I.r && gapAt(I, player.position.x, player.position.z, 'dive')) return I; }
    return null;
  }
  function dive() {
    const I = nearDive(); if (!I) return false;
    const a = Math.atan2(player.position.z - I.z, player.position.x - I.x);
    diveFrom = player.position.clone(); diveTo = new V3(I.x + Math.cos(a) * (I.r + 2.4), SWIM_Y, I.z + Math.sin(a) * (I.r + 2.4));
    player.rotation.y = Math.atan2(Math.cos(a), Math.sin(a));
    mode = 'dive'; modeT = 0; path = []; sfx('jump'); return true;
  }
  // 游泳時：不能游進島裡，碰到上岸口就自動爬上去
  function swimStep(vx, vz) {
    const nx = player.position.x + vx, nz = player.position.z + vz;
    for (const I of ISLANDS) {
      const d = Math.hypot(nx - I.x, nz - I.z);
      if (d < I.r + 0.25) {
        if (gapAt(I, nx, nz, 'land')) { startClimb(I); return; }
        return;   // 擋住
      }
    }
    if (Math.hypot(nx, nz) > SEA_R) return;   // 浮球外面：海流推回來
    player.position.x = nx; player.position.z = nz;
  }
  function startClimb(I) {
    const a = Math.atan2(player.position.z - I.z, player.position.x - I.x);
    diveFrom = player.position.clone(); diveTo = new V3(I.x + Math.cos(a) * (I.r - 1.4), 0, I.z + Math.sin(a) * (I.r - 1.4));
    player.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a));
    mode = 'climb'; modeT = 0; sfx('splash');
  }
  // 外圈浮球
  const buoys = [];
  function buildBuoys() {
    for (let i = 0; i < 48; i++) {
      const a = i / 48 * TAU, b = new THREE.Group();
      b.add(part(SPH(0.35), i % 2 ? 0xe8483b : 0xfffaf0, 0, 0, 0));
      b.add(part(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), 0x3a2e2a, 0, 0.4, 0));
      b.position.set(Math.cos(a) * (SEA_R + 1.5), WATER_Y, Math.sin(a) * (SEA_R + 1.5)); scene.add(b); buoys.push(b);
    }
    // 浮球之間的繩子
    const pts = []; for (let i = 0; i <= 96; i++) { const a = i / 96 * TAU; pts.push(new V3(Math.cos(a) * (SEA_R + 1.5), WATER_Y + 0.05, Math.sin(a) * (SEA_R + 1.5))); }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xfffaf0, transparent: true, opacity: 0.7 })));
  }

  // ---------- 特效用的貼圖 ----------
  function glowTex(inner) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, inner); g.addColorStop(0.3, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  }
  function starTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.beginPath(); x.moveTo(32, 2); x.quadraticCurveTo(32, 32, 62, 32); x.quadraticCurveTo(32, 32, 32, 62); x.quadraticCurveTo(32, 32, 2, 32); x.quadraticCurveTo(32, 32, 32, 2); x.fill();
    return new THREE.CanvasTexture(c);
  }
  let GLOW, STAR;
  const fx = [];   // 會動的特效粒子 { obj, v, life, max, kind }
  function sprite(tex, color, size, additive = true) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    s.scale.set(size, size, 1); return s;
  }
  const CONFETTI_GEO = new THREE.PlaneGeometry(0.14, 0.08);
  // 答對：國家主色光圈擴散＋彩紙＋星星閃光
  function celebrate(hex, pos = player.position) {
    const c = new THREE.Color(hex), base = pos.clone();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.07, 6, 40), new THREE.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false }));
    ring.rotation.x = Math.PI / 2; ring.position.copy(base).add(new V3(0, 0.1, 0)); scene.add(ring); fx.push({ obj: ring, life: 0, max: 1.1, kind: 'ring' });
    const cols = [hex, 0xffd166, 0xfffaf0, 0xe8483b, 0x6ec6ff, 0x7bd389];
    for (let i = 0; i < 70; i++) {
      const m = new THREE.Mesh(CONFETTI_GEO, new THREE.MeshBasicMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide, transparent: true }));
      m.position.copy(base).add(new V3(0, 1.6, 0));
      const a = rand() * TAU, sp = R(2, 5);
      fx.push({ obj: m, v: new V3(Math.cos(a) * sp * 0.6, R(4, 8), Math.sin(a) * sp * 0.6), spin: new V3(R(-9, 9), R(-9, 9), R(-9, 9)), life: 0, max: R(1.6, 2.4), kind: 'confetti' });
      scene.add(m);
    }
    for (let i = 0; i < 10; i++) {
      const s = sprite(STAR, i % 2 ? 0xfff6c9 : hex, 0.5); const a = i / 10 * TAU;
      s.position.copy(base).add(new V3(Math.cos(a) * 1.2, R(0.8, 2.4), Math.sin(a) * 1.2)); scene.add(s);
      fx.push({ obj: s, life: -i * 0.06, max: 0.9, kind: 'twinkle' });
    }
  }
  // 水花
  function splash(pos) {
    for (let i = 0; i < 26; i++) {
      const s = sprite(GLOW, 0xffffff, 0.35, false); s.position.set(pos.x, WATER_Y + 0.1, pos.z); scene.add(s);
      const a = rand() * TAU; fx.push({ obj: s, v: new V3(Math.cos(a) * R(1, 2.5), R(3, 6), Math.sin(a) * R(1, 2.5)), life: 0, max: 0.9, kind: 'drop' });
    }
    ripple(pos, 1.6);
  }
  function ripple(pos, size = 1) {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }));
    r.rotation.x = -Math.PI / 2; r.position.set(pos.x, WATER_Y + 0.08, pos.z); scene.add(r);
    fx.push({ obj: r, life: 0, max: 1.2, kind: 'ripple', size });
  }
  // 天燈：拖著光尾慢慢升空
  function releaseLanterns(n, around = player.position, spread = 6) {
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.26, 0.6, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb347, side: THREE.DoubleSide, transparent: true }));
      g.add(body); g.add(sprite(GLOW, 0xffb347, 2.4));
      const tail = sprite(GLOW, 0xffd27a, 1.2); tail.scale.set(0.5, 2.2, 1); tail.position.y = -1.2; g.add(tail);
      g.position.set(around.x + R(-spread, spread), R(0.5, 2), around.z + R(-spread, spread)); scene.add(g);
      fx.push({ obj: g, v: new V3(0, R(1.1, 1.8), 0), sway: rand() * 6, life: -i * 0.25, max: 22, kind: 'lantern' });
    }
  }
  // 煙火
  function fireworks(n = 3, around = player.position) {
    for (let k = 0; k < n; k++) {
      const c = [0xf4a7b9, 0xf2c14e, 0x6ec6ff, 0x7bd389, 0xe8483b][k % 5], center = new V3(around.x + R(-8, 8), R(14, 20), around.z + R(-8, 8));
      for (let i = 0; i < 40; i++) {
        const s = sprite(GLOW, c, 0.6); s.position.copy(center); scene.add(s);
        const d = new V3(R(-1, 1), R(-1, 1), R(-1, 1)).normalize().multiplyScalar(R(5, 7));
        fx.push({ obj: s, v: d, life: -k * 0.5, max: 1.8, kind: 'spark' });
      }
    }
    sfx('boom');
  }
  // 夜晚發光腳印
  let stepT = 0, stepSide = 1;
  function footprint() {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.11, 12), new THREE.MeshBasicMaterial({ color: 0xe6ff7a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.scale.set(1, 1.6, 1);
    const side = new V3(Math.cos(player.rotation.y), 0, -Math.sin(player.rotation.y)).multiplyScalar(0.16 * stepSide); stepSide *= -1;
    m.position.copy(player.position).add(side).add(new V3(0, 0.03, 0)); m.rotation.z = -player.rotation.y; scene.add(m);
    const g = sprite(GLOW, 0xe6ff7a, 0.55); g.position.copy(m.position).add(new V3(0, 0.05, 0)); scene.add(g);
    fx.push({ obj: m, life: 0, max: 3, kind: 'fade' }); fx.push({ obj: g, life: 0, max: 3, kind: 'fade' });
  }
  function updateFx(dt, t) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i]; f.life += dt; if (f.life < 0) { f.obj.visible = false; continue; } f.obj.visible = true;
      const k = f.life / f.max, o = f.obj;
      if (f.kind === 'ring') { o.scale.setScalar(1 + k * 5); o.material.opacity = 1 - k; }
      if (f.kind === 'confetti') { f.v.y -= 9 * dt; f.v.multiplyScalar(0.985); o.position.addScaledVector(f.v, dt); o.rotation.x += f.spin.x * dt; o.rotation.y += f.spin.y * dt; o.material.opacity = k > 0.7 ? (1 - k) / 0.3 : 1; if (o.position.y < 0.05) o.position.y = 0.05; }
      if (f.kind === 'twinkle') { const s = Math.sin(k * Math.PI) * 0.7; o.scale.set(s, s, 1); o.material.rotation = k * 3; }
      if (f.kind === 'drop') { f.v.y -= 14 * dt; o.position.addScaledVector(f.v, dt); o.material.opacity = 1 - k; }
      if (f.kind === 'ripple') { o.scale.setScalar((1 + k * 3) * f.size); o.material.opacity = 0.7 * (1 - k); }
      if (f.kind === 'lantern') { o.position.y += f.v.y * dt; o.position.x += Math.sin(t * 0.8 + f.sway) * 0.3 * dt; const fade = k > 0.8 ? (1 - k) / 0.2 : 1; o.children.forEach(ch => ch.material.opacity = fade); }
      if (f.kind === 'spark') { f.v.y -= 3 * dt; f.v.multiplyScalar(0.97); o.position.addScaledVector(f.v, dt); o.material.opacity = 1 - k; }
      if (f.kind === 'fade') o.material.opacity = (1 - k) * (o.isSprite ? 0.8 : 0.9);
      if (k >= 1) { scene.remove(o); o.traverse(c => { if (c.material) c.material.dispose(); }); fx.splice(i, 1); }
    }
  }

  // ---------- 天氣：隨機下雨、雨後彩虹 ----------
  let weatherAuto = true, weather = 'clear', wTimer = 70, rainK = 0, bowK = 0, rain, rainbow;
  const onWeather = [];
  function buildWeather() {
    const n = 1600, p = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = R(-35, 35), y = R(0, 30), z = R(-35, 35); p.set([x, y, z, x - 0.12, y - 0.7, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xdfe8f5, transparent: true, opacity: 0 })); rain.frustumCulled = false; scene.add(rain);
    rainbow = new THREE.Group();
    [0xe8483b, 0xf2924a, 0xf2c14e, 0x7bd389, 0x6ec6ff, 0x9b8bd0].forEach((c, i) => {
      const a = new THREE.Mesh(new THREE.TorusGeometry(150 - i * 3.2, 1.6, 6, 80, Math.PI), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, fog: false, depthWrite: false }));
      rainbow.add(a);
    });
    rainbow.position.set(40, -10, -260); scene.add(rainbow);
  }
  // 天氣跟著大家共同的時鐘走：每 75 秒一段，用段落編號算出天氣，所有人看到的都一樣
  const W_SLOT = 75000;
  const wHash = k => { let x = Math.sin(k * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const rainy = k => wHash(k) < 0.32;
  function weatherAt(ms) {
    const k = Math.floor(ms / W_SLOT), into = ms - k * W_SLOT;
    if (rainy(k)) return 'rain';
    if (rainy(k - 1) && into < 28000) return 'rainbow';
    return 'clear';
  }
  function sharedWeather() { const w = weatherAt(Date.now()); if (w !== weather) setWeather(w); }
  function setWeather(w) { weather = w; wTimer = w === 'rain' ? R(50, 80) : w === 'rainbow' ? 28 : R(60, 120); onWeather.forEach(fn => fn(w)); }
  function updateWeather(dt, t) {
    sharedWeather();
    if (false) { if (weather === 'clear') { if (rand() < 0.4) setWeather('rain'); else wTimer = R(50, 90); } else if (weather === 'rain') setWeather('rainbow'); else setWeather('clear'); }
    rainK += ((weather === 'rain' ? 1 : 0) - rainK) * Math.min(1, dt * 0.8);
    bowK += ((weather === 'rainbow' ? 1 : 0) - bowK) * Math.min(1, dt * 0.6);
    // 雨絲跟著鏡頭落下
    rain.material.opacity = 0.55 * rainK; rain.visible = rainK > 0.02;
    if (rain.visible) {
      rain.position.set(camera.position.x, 0, camera.position.z);
      const pa = rain.geometry.attributes.position.array;
      for (let i = 0; i < pa.length; i += 6) { pa[i + 1] -= 22 * dt; pa[i + 4] -= 22 * dt; if (pa[i + 4] < -2) { pa[i + 1] += 32; pa[i + 4] += 32; } }
      rain.geometry.attributes.position.needsUpdate = true;
      if (rand() < rainK * dt * 12) ripple(new V3(player.position.x + R(-10, 10), 0, player.position.z + R(-10, 10)), 0.5);
    }
    rainbow.children.forEach(m => m.material.opacity = 0.5 * bowK * (1 - tod.star));
    rainbow.visible = bowK > 0.02;
    // 下雨時天色變灰暗
    const grey = new THREE.Color(0x8a94ad), k = rainK * 0.5;
    skyU.top.value.setHex(tod.top).lerp(grey, k); skyU.mid.value.setHex(tod.mid).lerp(grey, k); skyU.bot.value.setHex(tod.bot).lerp(grey, k);
    scene.fog.color.setHex(tod.fog).lerp(grey, k);
    hemi.intensity = tod.hi * (1 - 0.3 * rainK); sun.intensity = tod.si * (1 - 0.6 * rainK);
  }

  // ---------- 各國小吃彩蛋：每座島藏一份小吃，找到就能吃 ----------
  const SNACKS = {
    tw: { name: '珍珠奶茶' }, jp: { name: '三色糰子' }, kr: { name: '辣炒年糕' },
    ph: { name: '哈囉哈囉' }, vn: { name: '越南法國麵包' }, th: { name: '芒果糯米飯' },
  };
  const snacks = {};
  function snackModel(id) {
    const g = new THREE.Group();
    bx(g, 0x9a6b42, 0.7, 0.36, 0.5, 0, 0.18, 0); bx(g, 0xb8834f, 0.76, 0.06, 0.56, 0, 0.39, 0);   // 小木箱桌
    const f = new THREE.Group(); f.position.y = 0.42; g.add(f);
    if (id === 'tw') { bx(f, 0xe8c9a0, 0.26, 0.4, 0.26, 0, 0.2, 0); for (const [x, z] of [[-0.07, 0.13], [0.04, 0.13], [0.09, 0.131], [-0.02, 0.131]]) bx(f, 0x3a2a22, 0.06, 0.06, 0.02, x, 0.05 + Math.abs(x) * 0.6, z); bx(f, 0xfffaf0, 0.28, 0.04, 0.28, 0, 0.42, 0); bx(f, 0xf4a7c0, 0.04, 0.3, 0.04, 0.05, 0.56, 0, 0, 0, -0.2); }
    if (id === 'jp') { bx(f, 0xfffaf0, 0.5, 0.03, 0.22, 0, 0.02, 0); bx(f, 0xc9a27a, 0.03, 0.03, 0.62, 0, 0.12, 0, Math.PI / 2 - 0.2, 0, 0); [0xf4a7b9, 0xfffaf0, 0x7bd389].forEach((c, i) => bx(f, c, 0.14, 0.14, 0.14, 0, 0.12 + i * 0.15 - 0.03, 0)); }
    if (id === 'kr') { bx(f, 0x3a3a44, 0.5, 0.05, 0.4, 0, 0.03, 0); for (let i = 0; i < 6; i++) bx(f, 0xe2402f, 0.2, 0.06, 0.07, -0.12 + (i % 3) * 0.12, 0.09 + Math.floor(i / 3) * 0.05, -0.08 + (i % 2) * 0.14, 0, i * 0.7, 0); for (let i = 0; i < 4; i++) bx(f, 0x7bd389, 0.04, 0.02, 0.04, -0.15 + i * 0.1, 0.15, 0.05 - (i % 2) * 0.1); }
    if (id === 'ph') { const c = [0xfff3df, 0xe85a7a, 0xf2c14e, 0xfffaf0, 0x9b6bd0]; c.forEach((col, i) => bx(f, col, 0.24, 0.08, 0.24, 0, 0.05 + i * 0.08, 0)); bx(f, 0x9b6bd0, 0.16, 0.12, 0.16, 0, 0.48, 0); bx(f, 0xf2924a, 0.06, 0.06, 0.06, 0.08, 0.56, 0.06); bx(f, 0xd9c8a0, 0.03, 0.28, 0.03, -0.08, 0.5, 0.05, 0, 0, 0.3); }
    if (id === 'vn') { bx(f, 0xd99a4a, 0.56, 0.14, 0.18, 0, 0.07, 0); bx(f, 0x7bd389, 0.5, 0.04, 0.12, 0, 0.15, 0.02); bx(f, 0xe2402f, 0.44, 0.03, 0.1, 0, 0.18, 0.02); bx(f, 0xe8b070, 0.56, 0.06, 0.16, 0, 0.21, -0.01, 0.15, 0, 0); }
    if (id === 'th') { bx(f, 0xfffaf0, 0.5, 0.03, 0.36, 0, 0.02, 0); bx(f, 0xfffaf3, 0.2, 0.12, 0.2, -0.1, 0.09, 0); bx(f, 0x3a2a22, 0.04, 0.02, 0.04, -0.1, 0.16, 0); for (let i = 0; i < 4; i++) bx(f, 0xffc93c, 0.07, 0.06, 0.22, 0.04 + i * 0.07, 0.06, 0.02, 0, 0, 0.12); }
    return { g, f };
  }
  function buildSnacks() {
    const prefer = { tw: [12.2, 300], jp: [9, 250], kr: [8.6, 120], ph: [9, 200], vn: [8.8, 330], th: [8.6, 60] };
    ISLANDS.forEach(I => {
      const [d, deg] = prefer[I.id]; let x, z, ok = false;
      for (let k = 0; k < 36 && !ok; k++) {
        const a = (deg + k * 23) * Math.PI / 180, dd = d - (k % 3) * 1.2; x = I.x + Math.cos(a) * dd; z = I.z + Math.sin(a) * dd;
        ok = groundAt(x, z) !== null && !blocked(x, z) && !colliders.some(c => Math.hypot(c.x - x, c.z - z) < c.r + 0.8) && !GAPS.some(G => G.I === I && Math.abs(Math.atan2(Math.sin(a - G.a), Math.cos(a - G.a))) < 0.35);
      }
      const { g, f } = snackModel(I.id); g.scale.setScalar(1.35); g.position.set(x, 0, z); g.rotation.y = Math.atan2(I.x - x, I.z - z); scene.add(g);
      const sp = sprite(STAR, 0xfff3b0, 0.5); sp.position.set(x, 1.75, z); scene.add(sp);
      colliders.push({ x, z, r: 0.45 });
      snacks[I.id] = { g, f, sp, x, z, eaten: false };
      interactables.push({ id: 'snack_' + I.id, snack: I.id, label: '吃' + SNACKS[I.id].name, x, z, r: 1.9 });
    });
  }
  function animateSnacks(t) {
    Object.values(snacks).forEach((s, i) => {
      s.f.position.y = 0.42 + Math.sin(t * 2 + i) * 0.03;
      const k = s.eaten ? 0.35 : 0.6 + Math.sin(t * 4 + i) * 0.35; s.sp.scale.set(k, k, 1); s.sp.material.rotation = t * 0.8 + i; s.sp.material.opacity = s.eaten ? 0.4 : 1;
    });
  }
  function eatSnack(id) {
    const s = snacks[id]; if (!s) return;
    s.eaten = true; player.rotation.y = Math.atan2(s.x - player.position.x, s.z - player.position.z);
    emote('me', 'cheer');
    const p = new V3(s.x, 0.8, s.z);
    for (let i = 0; i < 12; i++) { const h = sprite(GLOW, [0xff8fab, 0xffd166, 0xfff3b0][i % 3], 0.4); h.position.copy(p); scene.add(h); const a = rand() * TAU; fx.push({ obj: h, v: new V3(Math.cos(a) * 1.2, R(2, 3.5), Math.sin(a) * 1.2), life: 0, max: 1.2, kind: 'spark' }); }
  }
  // ---------- 環境小生物 ----------
  const critters = { gulls: [], fish: [], petals: [], magpies: [], flies: [], koi: [], fireflies: [] };
  let fishT = 2;
  function wingPair(g, col, w, y, z = 0) {
    return [-1, 1].map(s => { const wg = new THREE.Group(); wg.position.set(s * 0.08, y, z); g.add(wg); bx(wg, col, w, 0.03, w * 0.55, s * w / 2, 0, 0); wg.userData.s = s; return wg; });
  }
  function buildCritters() {
    const byId = Object.fromEntries(ISLANDS.map(I => [I.id, I]));
    // 海鷗：在海上繞圈飛
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group(); bx(g, 0xfffaf0, 0.18, 0.16, 0.42); bx(g, 0xfffaf0, 0.16, 0.16, 0.16, 0, 0.06, 0.26); bx(g, 0xf2a03a, 0.06, 0.04, 0.12, 0, 0.04, 0.38); bx(g, 0x9aa0a8, 0.12, 0.04, 0.14, 0, 0.02, -0.26);
      const wings = wingPair(g, 0xd8dde3, 0.62, 0.06); wings.forEach(w => bx(w, 0x5a5e66, 0.12, 0.035, 0.32, w.userData.s * 0.56, 0, 0));
      g.scale.setScalar(1.3); scene.add(g);
      critters.gulls.push({ g, wings, r: R(26, 56), h: R(6, 11), sp: R(0.12, 0.22) * (i % 2 ? 1 : -1), a: rand() * TAU, ph: rand() * 6 });
    }
    // 跳出水面的魚
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group(), c = [0xf2924a, 0xb8c4d0, 0x6ec6ff][i];
      bx(g, c, 0.12, 0.2, 0.42); bx(g, c, 0.04, 0.2, 0.14, 0, 0, -0.27); bx(g, DARK, 0.13, 0.04, 0.04, 0, 0.04, 0.14);
      g.visible = false; scene.add(g); critters.fish.push({ g, t: -1 });
    }
    // 日本：櫻花瓣
    const petalGeo = new THREE.PlaneGeometry(0.16, 0.12), petalMat = new THREE.MeshLambertMaterial({ color: 0xf8bccb, side: THREE.DoubleSide });
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(petalGeo, petalMat), I = byId.jp, a = rand() * TAU, d = Math.sqrt(rand()) * (I.r - 1);
      m.position.set(I.x + Math.cos(a) * d, R(0.2, 6), I.z + Math.sin(a) * d); scene.add(m);
      critters.petals.push({ m, I, sp: R(0.35, 0.7), ph: rand() * 6, spin: new V3(R(-2, 2), R(-2, 2), R(-2, 2)) });
    }
    // 韓國：喜鵲停在韓屋屋簷
    { const I = byId.kr; [[2, 4.2, -0.9], [2, 4.2, 0.8], [2, -4.2, 0.3]].forEach(([a, b, o], i) => {
      const p = L(I, a + o * 0.3, b + o), g = new THREE.Group();
      bx(g, 0x1f2430, 0.2, 0.22, 0.32, 0, 0.14, 0); bx(g, 0xfffaf0, 0.16, 0.14, 0.02, 0, 0.11, 0.165); bx(g, 0x2f5f9a, 0.22, 0.12, 0.24, 0, 0.17, -0.02);
      bx(g, 0x1f2430, 0.18, 0.18, 0.18, 0, 0.32, 0.12); bx(g, 0x3a3a44, 0.05, 0.04, 0.1, 0, 0.3, 0.25); bx(g, 0xffffff, 0.03, 0.03, 0.02, 0.06, 0.35, 0.215); bx(g, 0xffffff, 0.03, 0.03, 0.02, -0.06, 0.35, 0.215);
      bx(g, 0x1f2430, 0.08, 0.04, 0.4, 0, 0.12, -0.32, -0.35, 0, 0);
      g.position.set(p.x, 2.36, p.z); g.rotation.y = rand() * TAU; g.scale.setScalar(1.2); scene.add(g);
      critters.magpies.push({ g, base: g.rotation.y, t: R(1, 4) });
    }); }
    // 菲律賓蝴蝶、越南蜻蜓
    const fly = (I, cx, cz, rad, y0, kind, i) => {
      const g = new THREE.Group(), cols = [0xffd166, 0x6ec6ff, 0xf4a7c0, 0xff8f5a];
      let wings;
      if (kind === 'butterfly') { bx(g, DARK, 0.04, 0.04, 0.2); wings = wingPair(g, cols[i % 4], 0.22, 0, 0.02); wings.forEach(w => bx(w, shade(cols[i % 4], -0.2), 0.14, 0.032, 0.1, w.userData.s * 0.1, 0, -0.1)); }
      else { bx(g, 0x2f7fc1, 0.04, 0.04, 0.42); bx(g, 0x3fa66b, 0.08, 0.07, 0.08, 0, 0, 0.22); wings = [...wingPair(g, 0xdff4ff, 0.32, 0.02, 0.1), ...wingPair(g, 0xdff4ff, 0.28, 0.02, 0.0)]; wings.forEach(w => { w.children[0].material = new THREE.MeshLambertMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.6 }); }); }
      g.scale.setScalar(kind === 'butterfly' ? 1.7 : 1.6); scene.add(g); critters.flies.push({ g, wings, cx, cz, rad, y0, kind, ph: rand() * 20, sp: R(0.25, 0.5) });
    };
    { const I = byId.ph, c = L(I, -1, 0); for (let i = 0; i < 7; i++) fly(I, c.x, c.z, 6, 1.4, 'butterfly', i); }
    { const I = byId.vn, c = L(I, 5.5, 3.5); for (let i = 0; i < 5; i++) fly(I, c.x, c.z, 3.2, 2.2, 'dragonfly', i); }
    // 泰國：蓮花池錦鯉
    { const I = byId.th, lp = L(I, 0, 5.5); for (let i = 0; i < 4; i++) {
      const g = new THREE.Group(), c = [0xf2784a, 0xfffaf3, 0xf2c14e, 0xe8483b][i];
      bx(g, c, 0.12, 0.05, 0.3); bx(g, c, 0.1, 0.05, 0.1, 0, 0, -0.2); if (i === 1) bx(g, 0xf2784a, 0.08, 0.052, 0.1, 0, 0, 0.05);
      g.scale.setScalar(1.4); scene.add(g); critters.koi.push({ g, cx: lp.x, cz: lp.z, ph: i * 1.6, sp: R(0.3, 0.5) * (i % 2 ? 1 : -1) });
    } }
    // 台灣：夜晚的螢火蟲
    for (let i = 0; i < 45; i++) {
      const s = sprite(GLOW, 0xe6ff7a, 0.45), a = rand() * TAU, d = R(3, 13.5);
      s.position.set(Math.cos(a) * d, R(0.4, 2.2), Math.sin(a) * d); scene.add(s);
      critters.fireflies.push({ s, x: s.position.x, y: s.position.y, z: s.position.z, ph: rand() * 20 });
    }
  }
  function animateCritters(dt, t) {
    const C = critters;
    C.gulls.forEach(o => {
      o.a += o.sp * dt; const x = Math.cos(o.a) * o.r, z = Math.sin(o.a) * o.r;
      o.g.position.set(x, o.h + Math.sin(t * 0.7 + o.ph) * 0.8, z); o.g.rotation.y = Math.atan2(-Math.sin(o.a) * Math.sign(o.sp), Math.cos(o.a) * Math.sign(o.sp)) ;
      o.g.rotation.z = -Math.sign(o.sp) * 0.25;
      const f = Math.sin(t * 5 + o.ph); o.wings.forEach(w => w.rotation.z = w.userData.s * (f > 0.6 ? f * 0.5 : 0.15 + f * 0.3));
    });
    fishT -= dt;
    if (fishT <= 0) {
      fishT = R(2.5, 6); const f = C.fish.find(f => f.t < 0);
      if (f) for (let k = 0; k < 10; k++) {
        const a = rand() * TAU, d = R(20, 56), x = Math.cos(a) * d, z = Math.sin(a) * d;
        if (ISLANDS.every(I => Math.hypot(x - I.x, z - I.z) > I.r + 3)) { f.t = 0; f.x = x; f.z = z; f.dir = rand() * TAU; f.g.visible = true; splash(new V3(x, 0, z)); break; }
      }
    }
    C.fish.forEach(f => {
      if (f.t < 0) return; f.t += dt; const k = f.t / 1.1;
      const x = f.x + Math.cos(f.dir) * k * 2.2, z = f.z + Math.sin(f.dir) * k * 2.2;
      f.g.position.set(x, WATER_Y + Math.sin(k * Math.PI) * 1.8, z); f.g.rotation.set(-Math.cos(k * Math.PI) * 1.1, Math.atan2(Math.cos(f.dir), Math.sin(f.dir)), 0);
      if (k >= 1) { f.t = -1; f.g.visible = false; splash(new V3(x, 0, z)); }
    });
    C.petals.forEach(p => {
      const m = p.m; m.position.y -= p.sp * dt; m.position.x += Math.sin(t * 0.8 + p.ph) * 0.4 * dt + 0.15 * dt; m.position.z += Math.cos(t * 0.6 + p.ph) * 0.3 * dt;
      m.rotation.x += p.spin.x * dt; m.rotation.y += p.spin.y * dt; m.rotation.z += p.spin.z * dt;
      if (m.position.y < 0.03) { const a = rand() * TAU, d = Math.sqrt(rand()) * (p.I.r - 1); m.position.set(p.I.x + Math.cos(a) * d, R(4, 6), p.I.z + Math.sin(a) * d); }
    });
    C.magpies.forEach(o => {
      o.t -= dt; const g = o.g;
      if (o.t <= 0) { o.t = R(1.5, 4); o.hop = 0.35; o.base += R(-1.2, 1.2); }
      if (o.hop > 0) { o.hop -= dt; g.position.y = 2.36 + Math.sin((0.35 - o.hop) / 0.35 * Math.PI) * 0.18; }
      g.rotation.y += (o.base - g.rotation.y) * Math.min(1, dt * 8);
      g.children[g.children.length - 1].rotation.x = -0.35 + Math.sin(t * 3 + o.base) * 0.15;
    });
    C.flies.forEach(o => {
      const p = t * o.sp + o.ph, b = o.kind === 'butterfly';
      const x = o.cx + Math.sin(p * 1.3) * o.rad + Math.sin(p * 3.1) * 0.6, z = o.cz + Math.cos(p * 0.9) * o.rad * 0.8 + Math.cos(p * 2.3) * 0.5;
      const y = o.y0 + Math.sin(p * 2.2) * (b ? 0.6 : 0.3) + (b ? Math.abs(Math.sin(t * 6 + o.ph)) * 0.15 : 0);
      const g = o.g, dx = x - g.position.x, dz = z - g.position.z;
      if (Math.hypot(dx, dz) > 0.001) g.rotation.y = Math.atan2(dx, dz);
      g.position.set(x, y, z);
      const f = b ? Math.sin(t * 14 + o.ph) * 0.9 : Math.sin(t * 40 + o.ph) * 0.35;
      o.wings.forEach(w => w.rotation.z = w.userData.s * f);
    });
    C.koi.forEach(o => {
      const a = t * o.sp + o.ph, x = o.cx + Math.cos(a) * 1.45, z = o.cz + Math.sin(a) * 1.0;
      o.g.position.set(x, 0.065, z); o.g.rotation.y = Math.atan2(-Math.sin(a) * Math.sign(o.sp) * 1.45, Math.cos(a) * Math.sign(o.sp) * 1.0); o.g.children[1].rotation.y = Math.sin(t * 6 + o.ph) * 0.5;
    });
    const night = tod.lamp;
    C.fireflies.forEach(f => {
      f.s.visible = night > 0.2;
      if (!f.s.visible) return;
      f.s.position.set(f.x + Math.sin(t * 0.5 + f.ph) * 0.8, f.y + Math.sin(t * 0.9 + f.ph * 2) * 0.4, f.z + Math.cos(t * 0.4 + f.ph) * 0.8);
      f.s.material.opacity = night * (0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2 + f.ph)));
    });
  }

  // 拍照：用現在的鏡頭畫一張（濾鏡交給 2D 處理）
  function snapshot() { renderer.render(scene, camera); return renderer.domElement; }

  // ---------- 音效（由 sketch.js 的音樂模組提供） ----------
  let sfx = () => {};

  // ---------- 玩家 ----------
  let player, avatar, playerGlow, pet = null;
  function buildPlayer() {
    player = new THREE.Group(); scene.add(player);
    avatar = makeChibi(DEFAULT_APP); player.add(avatar);
    player.position.set(3.2, 0, 3.2);
    // 夜晚時角色身邊的一圈柔光，讓臉看得清楚
    playerGlow = new THREE.PointLight(0xffd9a0, 0, 7, 2); playerGlow.position.set(0, 2.4, 1.2); player.add(playerGlow);
  }
  function setAppearance(app) {
    const a = cleanApp(app);
    player.remove(avatar); avatar = makeChibi(a); player.add(avatar);
    if (pet && pet.parent) pet.parent.remove(pet);
    pet = a.pet === 'none' ? null : makePet(a.pet, a.petColor);
    if (pet) {
      if (showcase) { studio.add(pet); pet.position.set(-1.25, pet.userData.fly || 0, -0.5); pet.rotation.y = 0.5; }
      else { pet.position.copy(player.position).add(new V3(-1, 0, -1)); scene.add(pet); }
    }
    return a;
  }
  // 寵物跟著主人跑；鸚鵡停在肩膀上，金魚缸飄在旁邊
  function followPet(pt, owner, dt, t) {
    if (!pt) return;
    const u = pt.userData;
    if (u.shoulder) {
      const off = new V3(0.46, 1.42, -0.05).applyAxisAngle(new V3(0, 1, 0), owner.rotation.y);
      pt.position.copy(owner.position).add(off); pt.rotation.y = owner.rotation.y; return;
    }
    const back = new V3(-Math.sin(owner.rotation.y) * 1.3 - Math.cos(owner.rotation.y) * 0.8, 0, -Math.cos(owner.rotation.y) * 1.3 + Math.sin(owner.rotation.y) * 0.8);
    const target = owner.position.clone().add(back);
    const d = Math.hypot(target.x - pt.position.x, target.z - pt.position.z);
    if (d > 12) pt.position.copy(target);
    const moving = d > 0.25;
    if (moving) {
      const k = Math.min(1, dt * (d > 3 ? 5 : 3));
      pt.position.x += (target.x - pt.position.x) * k; pt.position.z += (target.z - pt.position.z) * k;
      const want = Math.atan2(target.x - pt.position.x, target.z - pt.position.z);
      let diff = want - pt.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); pt.rotation.y += diff * Math.min(1, dt * 8);
    }
    const gy = groundAt(pt.position.x, pt.position.z);
    pt.position.y = (gy === null ? WATER_Y - 0.15 : gy) + (u.fly ? u.fly + Math.sin(t * 2.5) * 0.1 : 0);
    u.body.position.y = moving && u.hop ? Math.abs(Math.sin(t * 10 * u.hop)) * 0.12 * u.hop : 0;
    if (u.fish) u.fish.rotation.y = t * 1.5, u.fish.position.x = Math.cos(t * 1.5) * 0.08;
    if (u.wings) u.wings.forEach((w, i) => w.rotation.z = (i ? -1 : 1) * (0.3 + Math.sin(t * 18) * 0.5));
  }


  // 捏角色時寵物的待機動作：東張西望、搖尾巴、偶爾跳一下；會飛的就在旁邊盤旋
  function petIdle(pt, dt, t) {
    if (!pt) return;
    const u = pt.userData, b = u.body;
    const cyc = t % 5;                                       // 每 5 秒一個循環
    b.rotation.y = Math.sin(t * 0.8) * 0.45 + (cyc > 3.2 && cyc < 3.8 ? Math.sin((cyc - 3.2) * 20) * 0.15 : 0);
    b.rotation.z = Math.sin(t * 6) * 0.04;                   // 小小地搖擺（像在搖尾巴）
    const hop = cyc > 1.6 && cyc < 2.2 ? Math.sin((cyc - 1.6) / 0.6 * Math.PI) : 0;
    b.position.y = u.fly ? 0 : hop * 0.22 * (u.hop ? Math.min(1.4, 0.6 + u.hop * 0.4) : 0.5) + Math.abs(Math.sin(t * 2)) * 0.02;
    if (u.fly) {
      const a = t * 0.9;
      pt.position.set(-1.25 + Math.cos(a) * 0.5, u.fly + Math.sin(t * 2.5) * 0.15, -0.5 + Math.sin(a) * 0.35);
      pt.rotation.y = a + Math.PI;
    }
    if (u.fish) { u.fish.rotation.y = t * 1.5; u.fish.position.x = Math.cos(t * 1.5) * 0.08; }
    if (u.wings) u.wings.forEach((w, i) => w.rotation.z = (i ? -1 : 1) * (0.3 + Math.sin(t * 18) * 0.5));
  }

  // ---------- 其他玩家（多人連線） ----------
  const remotes = new Map();
  function upsertRemote(id, x, z, r) {
    let o = remotes.get(id);
    if (!o) {
      o = { holder: new THREE.Group(), avatar: null, pet: null, tx: x, tz: z, tr: r, speed: 0 };
      o.holder.position.set(x, 0, z); scene.add(o.holder); remotes.set(id, o); setRemoteApp(id, null);
    }
    o.tx = x; o.tz = z; o.tr = r;
  }
  function setRemoteApp(id, app) {
    const o = remotes.get(id); if (!o) return;
    const a = cleanApp(app || { color: 0, pet: 'none' });
    if (o.avatar) o.holder.remove(o.avatar);
    o.avatar = makeChibi(a); o.holder.add(o.avatar);
    if (o.pet) scene.remove(o.pet);
    o.pet = a.pet === 'none' ? null : makePet(a.pet, a.petColor);
    if (o.pet) { o.pet.position.copy(o.holder.position); scene.add(o.pet); }
  }
  function removeRemote(id) { const o = remotes.get(id); if (!o) return; scene.remove(o.holder); if (o.pet) scene.remove(o.pet); remotes.delete(id); }
  function updateRemotes(dt, t) {
    remotes.forEach(o => {
      const h = o.holder, dx = o.tx - h.position.x, dz = o.tz - h.position.z, d = Math.hypot(dx, dz);
      if (d > 10) h.position.set(o.tx, 0, o.tz);
      else { const k = 1 - Math.pow(0.0008, dt); h.position.x += dx * k; h.position.z += dz * k; }
      o.speed = o.speed * 0.8 + (d / Math.max(dt, 0.001)) * 0.2 * k01(d);
      let diff = o.tr - h.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); h.rotation.y += diff * Math.min(1, dt * 10);
      const gy = groundAt(h.position.x, h.position.z); h.position.y += ((gy === null ? SWIM_Y + o.avatar.userData.swimK * 0.47 : gy) - h.position.y) * Math.min(1, dt * 12);
      o.avatar.userData.swim = gy === null; o.avatar.userData.rain = rainK > 0.5 && gy !== null;
      animateChibi(o.avatar, d > 0.04 ? 4 : 0, dt, t);
      followPet(o.pet, h, dt, t);
    });
  }
  const k01 = d => d > 0.04 ? 1 : 0;
  function emote(id, type) {
    const ch = id === 'me' ? avatar : remotes.get(id) && remotes.get(id).avatar;
    if (ch) { ch.userData.emote = type; ch.userData.emoteT = 2.2; }
  }
  // 3D 位置 → 螢幕座標（給名牌、聊天泡泡用）
  const tmpV = new V3();
  function project(x, y, z) {
    tmpV.set(x, y, z).project(camera);
    const r = renderer.domElement;
    return { x: (tmpV.x + 1) / 2 * r.clientWidth, y: (1 - tmpV.y) / 2 * r.clientHeight, vis: tmpV.z < 1 && tmpV.z > -1, dist: camera.position.distanceTo(new V3(x, y, z)) };
  }
  // 捏角色時的展示鏡頭
  let showcase = false, showYaw = 0, studio = null, savedPos = null;
  // 換裝用的「攝影棚」：只有角色、寵物和一個小舞台，不會被房子擋住
  function buildStudio() {
    studio = new THREE.Scene(); studio.background = new THREE.Color(0xcfe9ff);
    studio.add(new THREE.HemisphereLight(0xffffff, 0xbfd9a8, 0.75));
    const d = new THREE.DirectionalLight(0xfff1d6, 0.75); d.position.set(3, 6, 5); d.castShadow = true; d.shadow.mapSize.set(1024, 1024);
    Object.assign(d.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); studio.add(d);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 40), new THREE.MeshPhongMaterial({ color: 0xbfe3a8 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; studio.add(floor);
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.8, 0.12, 40), new THREE.MeshPhongMaterial({ color: 0xfffaf0 })); stage.position.y = -0.05; stage.receiveShadow = true; studio.add(stage);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.05, 6, 48), new THREE.MeshPhongMaterial({ color: 0xe8483b })); rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; studio.add(rim);
  }
  function enterStudio(on) {
    if (!studio) buildStudio();
    if (on) {
      savedPos = player.position.clone(); studio.add(player); player.position.set(0, 0, 0);
      if (pet) { studio.add(pet); pet.position.set(-1.25, pet.userData.fly || 0, -0.5); pet.rotation.y = 0.5; }
    } else {
      scene.add(player); if (savedPos) player.position.copy(savedPos);
      if (pet) { scene.add(pet); pet.position.copy(player.position).add(new V3(-1, 0, -1)); }
    }
  }

  // ---------- 操作：鍵盤、滑鼠、點地移動 ----------
  const keys = new Set();
  const cam = { yaw: 0, pitch: 0.42, dist: 14, tx: 0, ty: 1, tz: 5 };
  let path = [], clickMark = null, enabled = true, keyMode = 'both';
  const joy = { x: 0, y: 0 };
  const KEYMAP = { wasd: { KeyW: 'f', KeyS: 'b', KeyA: 'l', KeyD: 'r' }, arrows: { ArrowUp: 'f', ArrowDown: 'b', ArrowLeft: 'l', ArrowRight: 'r' } };
  function dirKey(code) {
    if (keyMode !== 'arrows' && KEYMAP.wasd[code]) return KEYMAP.wasd[code];
    if (keyMode !== 'wasd' && KEYMAP.arrows[code]) return KEYMAP.arrows[code];
    return null;
  }
  function bindInput(el) {
    addEventListener('keydown', e => {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      const d = dirKey(e.code); if (d) { keys.add(d); path = []; e.preventDefault(); }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.add('run');
    });
    addEventListener('keyup', e => { const d = dirKey(e.code); if (d) keys.delete(d); if (/Shift/.test(e.code)) keys.delete('run'); });
    addEventListener('blur', () => keys.clear());
    let down = null;
    el.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, moved: 0 }; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y; down.moved += Math.abs(dx) + Math.abs(dy);
      if (down.moved > 6 && showcase) { showYaw += dx * 0.01; } else if (down.moved > 6) { cam.yaw -= dx * 0.006; cam.pitch = Math.min(1.25, Math.max(0.18, cam.pitch + dy * 0.004)); }
      down.x = e.clientX; down.y = e.clientY;
    });
    el.addEventListener('pointerup', e => { if (down && down.moved <= 6 && !showcase) clickGround(e); down = null; });
    el.addEventListener('wheel', e => { cam.dist = Math.min(34, Math.max(camMin, cam.dist * (1 + e.deltaY * 0.001))); e.preventDefault(); }, { passive: false });
  }
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), groundPlane = new THREE.Plane(new V3(0, 1, 0), 0);
  function clickGround(e) {
    if (!enabled || mode !== 'walk') return;
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = new V3();
    if (!ray.ray.intersectPlane(groundPlane, hit)) return;
    if (groundAt(hit.x, hit.z) === null) return;
    walkTo(hit.x, hit.z);
  }
  // 自動走路：跨島時經過橋（台灣是中繼站）
  function islandIdx(x, z) {
    const rg = regionOf(x, z);
    if (rg.kind === 'island') return rg.I.id;
    if (rg.kind === 'bridge') { const p = onBridge(rg.B, x, z); return p.t < 0.5 ? 'tw' : rg.B.to; }
    return 'tw';
  }
  function walkTo(x, z) {
    const from = islandIdx(player.position.x, player.position.z), to = islandIdx(x, z);
    path = [];
    if (from !== to) {
      if (from !== 'tw') { const Br = BRIDGES.find(b => b.to === from); path.push({ x: Br.b.x, z: Br.b.z }, { x: Br.a.x, z: Br.a.z }); }
      if (to !== 'tw') { const Br = BRIDGES.find(b => b.to === to); path.push({ x: Br.a.x, z: Br.a.z }, { x: Br.b.x, z: Br.b.z }); }
    }
    path.push({ x, z });
    showClickMark(x, z);
  }
  function showClickMark(x, z) {
    if (!clickMark) {
      clickMark = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.55, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
      clickMark.rotation.x = -Math.PI / 2; scene.add(clickMark);
    }
    clickMark.position.set(x, (groundAt(x, z) || 0) + 0.05, z); clickMark.userData.t = 1;
  }

  // ---------- 每一格畫面更新 ----------
  let lastRegion = '';
  const onRegion = [], onNear = []; let camMin = 6, introCam = false, introT = 0;
  let lastNear = null;
  const DIVE_IT = { id: 'dive', label: '跳水' };
  function update(dt) {
    const t = (performance.now() - T0) / 1000;
    // 1) 玩家移動
    let mx = 0, mz = 0;
    if (enabled) {
      const f = (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) + (-joy.y);
      const s = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) + joy.x;
      if (f || s) {
        const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
        mx = fx * f + rx * s; mz = fz * f + rz * s;
      } else if (path.length) {
        const p = path[0], dx = p.x - player.position.x, dz = p.z - player.position.z, d = Math.hypot(dx, dz);
        if (d < 0.25) path.shift(); else { mx = dx / d; mz = dz / d; }
      }
    }
    const len = Math.hypot(mx, mz);
    let speed = 0;
    if (mode === 'dive' || mode === 'climb') {          // 跳水、爬上岸的動畫
      modeT += dt / (mode === 'dive' ? 0.85 : 0.7); const k = Math.min(1, modeT);
      player.position.lerpVectors(diveFrom, diveTo, k);
      player.position.y = diveFrom.y + (diveTo.y - diveFrom.y) * k + Math.sin(k * Math.PI) * (mode === 'dive' ? 1.6 : 0.8);
      avatar.userData.diveTilt = mode === 'dive' ? Math.sin(k * Math.PI) * 1.2 + k * 0.6 : 0;
      if (k >= 1) { avatar.userData.diveTilt = 0; if (mode === 'dive') { mode = 'swim'; splash(player.position); sfx('splash'); } else mode = 'walk'; }
    } else if (mode === 'swim') {                      // 游泳
      if (len > 0.01) {
        const sp = (keys.has('run') ? 7 : 5) * Math.min(1, len), ox = player.position.x, oz = player.position.z;
        swimStep(mx / len * sp * dt, mz / len * sp * dt);
        speed = Math.hypot(player.position.x - ox, player.position.z - oz) / dt;
        const want = Math.atan2(mx, mz); let diff = want - player.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); player.rotation.y += diff * Math.min(1, dt * 8);
      }
      if (Math.hypot(player.position.x, player.position.z) > SEA_R - 0.5) { const d = Math.hypot(player.position.x, player.position.z); player.position.x *= 1 - dt * 0.4; player.position.z *= 1 - dt * 0.4; }
      if (mode === 'swim') player.position.y = SWIM_Y + avatar.userData.swimK * 0.47 + Math.sin(t * 3) * 0.05;
      rippleT -= dt; if (rippleT <= 0) { ripple(player.position, speed > 0.3 ? 0.9 : 0.6); rippleT = speed > 0.3 ? 0.35 : 1.0; }
    } else if (len > 0.01) {
      const sp = (keys.has('run') ? 8.5 : 5) * Math.min(1, len);
      const vx = mx / len * sp * dt, vz = mz / len * sp * dt;
      const ox = player.position.x, oz = player.position.z;
      const ok = (x, z) => groundAt(x, z) !== null && !blocked(x, z);
      if (ok(ox + vx, oz + vz)) player.position.set(ox + vx, player.position.y, oz + vz);
      else if (ok(ox + vx, oz)) player.position.x = ox + vx;
      else if (ok(ox, oz + vz)) player.position.z = oz + vz;
      else if (path.length) path = [];
      speed = Math.hypot(player.position.x - ox, player.position.z - oz) / dt;
      const want = Math.atan2(mx, mz);
      let diff = want - player.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      player.rotation.y += diff * Math.min(1, dt * 12);
    }
    const gy = showcase ? 0 : groundAt(player.position.x, player.position.z);
    if (mode === 'walk') player.position.y += ((gy === null ? 0 : gy) - player.position.y) * Math.min(1, dt * 14);
    avatar.userData.swim = mode === 'swim'; avatar.userData.rain = rainK > 0.5 && mode === 'walk';
    { const fl = showcase ? 0 : groundAt(player.position.x, player.position.z); avatar.userData.lift = showcase ? 0 : Math.max(0, player.position.y - (fl === null ? WATER_Y : fl)); }
    animateChibi(avatar, speed, dt, t);
    if (mode === 'walk' && speed > 0.5 && tod.lamp > 0.5) { stepT -= dt; if (stepT <= 0) { footprint(); stepT = 0.32; } }
    if (!showcase) followPet(pet, player, dt, t); else petIdle(pet, dt, t);
    updateRemotes(dt, t);
    animateNPCs(t);
    // 靠近可以互動的地方（更衣室等）
    let near = null;
    if (!showcase && mode === 'walk') for (const it of interactables) if (Math.hypot(it.x - player.position.x, it.z - player.position.z) < it.r) near = it;
    if (!showcase && !near && nearDive()) near = DIVE_IT;
    if (near !== lastNear) { lastNear = near; onNear.forEach(fn => fn(near)); }

    // 2) 區域變化（給畫面上的「你在哪裡」用）
    const rg = regionOf(player.position.x, player.position.z);
    const rname = rg.kind === 'island' ? rg.I.name : rg.kind === 'bridge' ? rg.B.name : '海上';
    if (rname !== lastRegion) { lastRegion = rname; onRegion.forEach(fn => fn(rname, rg)); }

    // 3) 鏡頭：首頁時在高空繞著六座島飛；捏角色時拍攝影棚；平常跟著玩家
    if (introCam && !showcase) {
      introT += dt; const a = introT * 0.07 + 0.6;
      camera.position.set(Math.cos(a) * 64, 30 + Math.sin(introT * 0.25) * 4, Math.sin(a) * 64);
      camera.lookAt(-3, 0, -2); sky.position.copy(camera.position);
    } else if (showcase) {
      player.rotation.y += (showYaw - player.rotation.y) * Math.min(1, dt * 10);
      const wide = renderer.domElement.clientWidth > 820;
      const tx = player.position.x + (wide ? 1.15 : 0), ty = player.position.y + (wide ? 1.05 : 1.35), tz = player.position.z;
      camera.position.set(tx, ty + 0.35, tz + (wide ? 4.4 : 6.0));
      camera.lookAt(tx, ty, tz);
      sky.position.copy(camera.position);
      cam.tx = player.position.x; cam.ty = player.position.y + 1.1; cam.tz = player.position.z;
    } else {
    cam.tx += (player.position.x - cam.tx) * Math.min(1, dt * 6);
    cam.ty += (player.position.y + 1.1 - cam.ty) * Math.min(1, dt * 6);
    cam.tz += (player.position.z - cam.tz) * Math.min(1, dt * 6);
    camera.position.set(cam.tx + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist, cam.ty + Math.sin(cam.pitch) * cam.dist, cam.tz + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist);
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    sky.position.copy(camera.position);
    }

    // 4) 海浪
    const pos = water.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = waterBase[i * 3], z = waterBase[i * 3 + 2];
      pos.array[i * 3 + 1] = Math.sin(x * 0.16 + t * 1.1) * 0.07 + Math.cos(z * 0.13 + t * 0.9) * 0.07;
    }
    pos.needsUpdate = true; water.geometry.computeVertexNormals();
    water.position.x = Math.round(player.position.x / 20) * 20; water.position.z = Math.round(player.position.z / 20) * 20;

    flags.forEach((f, k) => {
      const pa = f.geometry.attributes.position, b = f.userData.base;
      for (let i = 0; i < pa.count; i++) { const x = b[i * 3]; pa.array[i * 3 + 2] = Math.sin(x * 2.4 - t * 5 + k) * 0.1 * x; pa.array[i * 3 + 1] = b[i * 3 + 1] - x * 0.04; }
      pa.needsUpdate = true;
    });
    if (train.center) train.cars.forEach((c, i) => { const a = t * 0.6 - i * 0.5; c.position.set(train.center.x + Math.cos(a) * 1.7, 0.1, train.center.z + Math.sin(a) * 1.7); c.rotation.y = -a; });
    skyLanterns.forEach(l => { const u = l.userData; u.y += u.sp * dt; if (u.y > 16) u.y = 2.5; l.position.set(Math.cos(u.a + t * 0.1) * u.r, u.y, Math.sin(u.a + t * 0.1) * u.r); l.scale.setScalar(u.y > 13 ? (16 - u.y) / 3 : 1); });
    updateFx(dt, t); updateWeather(dt, t); animateSnacks(t); animateCritters(dt, t);
    buoys.forEach((b, i) => { b.position.y = WATER_Y + Math.sin(t * 2 + i) * 0.08; });
    // 5) 時段漸變、雲、點擊標記
    if (todT < 1) { todT = Math.min(1, (performance.now() - todStart) / 2200); applyTime(lerpTime(todFrom, TIMES[timeIdx], ease(todT))); }
    clouds.forEach(c => { c.position.x += c.userData.speed * dt; if (c.position.x > 280) c.position.x = -280; });
    if (playerGlow) playerGlow.intensity = tod.lamp * 0.9;
    lanternLights.forEach((l, i) => l.intensity = tod.lamp * (1.6 + Math.sin(t * 3 + i) * 0.1));
    if (clickMark && clickMark.userData.t > 0) { clickMark.userData.t -= dt * 1.5; clickMark.material.opacity = Math.max(0, clickMark.userData.t); clickMark.scale.setScalar(1.6 - clickMark.userData.t * 0.6); }
    sun.position.set(player.position.x - 30, 50, player.position.z - 20); sun.target.position.copy(player.position);

    renderer.render(showcase ? studio : scene, camera);
  }

  // ---------- 時段 ----------
  const ease = x => x * x * (3 - 2 * x);
  function lerpTime(a, b, k) {
    const o = {};
    for (const key in b) {
      if (typeof b[key] !== 'number') { o[key] = b[key]; continue; }
      if (['top', 'mid', 'bot', 'fog', 'hs', 'hg', 'sc', 'water'].includes(key)) o[key] = new THREE.Color(a[key]).lerp(new THREE.Color(b[key]), k).getHex();
      else o[key] = a[key] + (b[key] - a[key]) * k;
    }
    return o;
  }
  function applyTime(o) {
    tod = o;
    skyU.top.value.setHex(o.top); skyU.mid.value.setHex(o.mid); skyU.bot.value.setHex(o.bot);
    scene.fog.color.setHex(o.fog);
    hemi.color.setHex(o.hs); hemi.groundColor.setHex(o.hg); hemi.intensity = o.hi;
    sun.color.setHex(o.sc); sun.intensity = o.si;
    water.material.color.setHex(o.water);
    stars.material.opacity = o.star;
    sunMesh.position.set(-180, 30 + 150 * o.sunUp, -300); sunMesh.material.opacity = Math.min(1, o.sunUp * 1.5 + 0.3) * (1 - o.star);
    sunMesh.material.color.setHex(o.sunUp > 0.5 ? 0xfff6c9 : 0xffd27a);
    moonMesh.position.set(160, 120, -320); moonMesh.material.opacity = o.star;
    clouds.forEach(c => c.children.forEach(b => { b.material.opacity = 0.9 * (1 - o.star * 0.8); b.material.color.setHex(o.sunUp > 0.5 ? 0xffffff : 0xf3c6c9); }));
    mats.forEach(m => { if (m.userData.glow) m.emissiveIntensity = m.userData.glow * (0.15 + o.lamp * 0.85); });
  }
  function setTime(i) { todFrom = { ...tod }; timeIdx = (i + TIMES.length) % TIMES.length; todT = 0; todStart = performance.now(); return TIMES[timeIdx].name; }
  function nextTime() { return setTime(timeIdx + 1); }

  return {
    init, update, nextTime, setTime, walkTo, ISLANDS, BRIDGES, GAPS, joy,
    get player() { return player; }, get camYaw() { return cam.yaw; },
    timeName: () => TIMES[timeIdx].name,
    setKeyMode: m => { keyMode = m; keys.clear(); },
    setEnabled: v => { enabled = v; if (!v) keys.clear(); },
    onRegion: fn => onRegion.push(fn),
    groundAt, project, emote, upsertRemote, setRemoteApp, removeRemote, cleanApp, PETS, SKINS, HAIRS, CLOTH,
    remoteIds: () => [...remotes.keys()],
    eatSnack, snackPos: id => snacks[id] ? { x: snacks[id].x, z: snacks[id].z } : null, setSnackEaten: id => { if (snacks[id]) snacks[id].eaten = true; },
    setIntro: on => { introCam = on; }, critterPos: (k, i) => { const o = critters[k][i]; const g = o.g || o.m || o.s; return { x: g.position.x, y: g.position.y, z: g.position.z }; }, snapshot, region: () => regionOf(player.position.x, player.position.z), setPhotoMode: on => { camMin = on ? 2.5 : 6; },
    npcPos: id => npcs[id] ? { x: npcs[id].x, z: npcs[id].z, face: npcs[id].face } : null,
    remotePos: id => { const o = remotes.get(id); return o ? o.holder.position : null; },
    setAppearance: a => setAppearance(a), photo, dive, celebrate, releaseLanterns, fireworks, splash,
    setWeather: (w, manual) => { if (w === 'auto') { weatherAuto = true; wTimer = Math.min(wTimer, 40); return; } if (manual !== undefined) weatherAuto = !manual; setWeather(w); }, weatherAuto: () => weatherAuto, onWeather: fn => onWeather.push(fn), weather: () => weather, mode: () => mode, setSfx: fn => { sfx = fn; }, setNpcDone, MASCOTS,
    faceNpc: id => { const n = npcs[id]; if (n) player.rotation.y = Math.atan2(n.x - player.position.x, n.z - player.position.z); },
    setShowcase: v => { if (v === showcase) return; showcase = v; showYaw = 0; if (v) { path = []; keys.clear(); } enterStudio(v); },
    onNear: fn => onNear.push(fn),
    state: () => { const p = showcase && savedPos ? savedPos : player.position; return { x: p.x, z: p.z, r: player.rotation.y }; },
    setView: (yaw, pitch, dist) => { cam.yaw = yaw; if (pitch) cam.pitch = pitch; if (dist) cam.dist = dist; },
  };
})();
