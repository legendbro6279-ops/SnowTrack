// SnowTrack · game.js — rendering, race rules, HUD, effects
(() => {
const $ = id => document.getElementById(id);
const show = (id, on) => $(id).classList.toggle('hidden', !on);
const wait = ms => new Promise(r => setTimeout(r, ms));
const LAPS = 3, FL = 1500, SPRAY = 180;

// ---- renderer, camera, colour pipeline
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;          // soft shadows
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xe6f3ef, 0.004);            // volumetric haze
const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 2000);
const pmrem = new THREE.PMREMGenerator(renderer);
function onResize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', onResize); onResize();

// ---- procedural sky (HDRI stand-in), also used for image-based reflections
const skyU = { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sun: { value: new THREE.Vector3(0, 1, 0) } };
const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: skyU,
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform vec3 sun; varying vec3 vP;' +
    'void main(){ vec3 d = normalize(vP); vec3 c = mix(bot, top, smoothstep(-0.05, 0.6, d.y));' +
    'c += vec3(1.0, 0.93, 0.8) * pow(max(dot(d, normalize(sun)), 0.0), 6.0) * 0.8; gl_FragColor = vec4(c, 1.0); }' });
const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat);
scene.add(dome);
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(80, 24, 12), skyMat));
let envTex = null;
const sunDir = new THREE.Vector3(0.5, 0.8, 0.3);

// ---- lights: soft sun shadows, hemisphere fill, god-ray shafts
scene.add(new THREE.HemisphereLight(0xeafff6, 0x2b4d3c, 0.8));
const sun = new THREE.DirectionalLight(0xfff2dc, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const shafts = [0, 1, 2].map(() => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(2, 34, 160, 20, 1, true), new THREE.MeshBasicMaterial({
    color: 0xfff6d8, transparent: true, opacity: 0.04, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  scene.add(m); return m;
});

// ---- snowfall and tyre spray particles
const fp = new Float32Array(FL * 3);
for (let i = 0; i < FL; i++) { fp[i * 3] = (Math.random() - 0.5) * 120; fp[i * 3 + 1] = Math.random() * 50; fp[i * 3 + 2] = (Math.random() - 0.5) * 120; }
const flakeGeo = new THREE.BufferGeometry();
flakeGeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
const flakes = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, transparent: true, opacity: 0.9, depthWrite: false }));
scene.add(flakes);

const sp = new Float32Array(SPRAY * 3), sv = new Float32Array(SPRAY * 3), sl = new Float32Array(SPRAY);
const sprayGeo = new THREE.BufferGeometry();
sprayGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
scene.add(new THREE.Points(sprayGeo, new THREE.PointsMaterial({ color: 0xf4fbff, size: 0.45, transparent: true, opacity: 0.85, depthWrite: false })));
let sprayIdx = 0;
function emitSpray(p, vx, vy, vz) {
  const i = sprayIdx++ % SPRAY;
  sp.set([p.x, p.y, p.z], i * 3); sv.set([vx, vy, vz], i * 3); sl[i] = 1;
}
function updateSpray(dt) {
  for (let i = 0; i < SPRAY; i++) {
    if (sl[i] <= 0) { sp[i * 3 + 1] = -999; continue; }
    sl[i] -= dt * 1.4;
    for (let k = 0; k < 3; k++) sp[i * 3 + k] += sv[i * 3 + k] * dt;
    sv[i * 3 + 1] -= 9.8 * dt;
  }
  sprayGeo.attributes.position.needsUpdate = true;
}

// ---- shared textures
const tireTex = new THREE.CanvasTexture(Terrain.noiseCanvas(256, 3));   // procedural roughness map
const aoCanvas = document.createElement('canvas');
aoCanvas.width = aoCanvas.height = 128;
const ag = aoCanvas.getContext('2d'), gr = ag.createRadialGradient(64, 64, 4, 64, 64, 64);
gr.addColorStop(0, 'rgba(0,30,15,0.6)'); gr.addColorStop(1, 'rgba(0,30,15,0)');
ag.fillStyle = gr; ag.fillRect(0, 0, 128, 128);
const aoTex = new THREE.CanvasTexture(aoCanvas);             // contact ambient occlusion
function numTex(n) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 170;
  const g = c.getContext('2d');
  g.fillStyle = '#f6faf8'; g.fillRect(0, 0, 256, 170);
  g.fillStyle = '#0f5a2c'; g.font = '900 150px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(n, 128, 92);
  return new THREE.CanvasTexture(c);
}

// ---- rally car: green body, white roof and belt, rally wing, roof light bar, number doors
function buildCar(bodyHex, num) {
  const root = new THREE.Group(), car = new THREE.Group();
  car.rotation.order = 'YXZ';
  root.add(car);
  const paint = new THREE.MeshPhysicalMaterial({ color: bodyHex, roughness: 0.3, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf6faf8, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x101712, roughness: 0.6 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1c0, emissiveIntensity: 2 });
  const box = (w, h, d, m, x, y, z) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z); b.castShadow = true; car.add(b); return b;
  };
  box(1.7, 0.42, 3.9, paint, 0, 0.05, 0);
  box(1.72, 0.1, 3.9, white, 0, 0.14, 0);
  box(1.46, 0.46, 1.9, white, 0, 0.5, -0.15);
  box(1.6, 0.06, 0.45, white, 0, 0.8, -1.95);
  box(0.07, 0.3, 0.07, dark, -0.6, 0.6, -1.95);
  box(0.07, 0.3, 0.07, dark, 0.6, 0.6, -1.95);
  box(1.25, 0.08, 0.14, dark, 0, 0.78, 0.45);
  box(0.36, 0.12, 0.05, lamp, -0.55, 0.12, 2.0);
  box(0.36, 0.12, 0.05, lamp, 0.55, 0.12, 2.0);
  const nm = new THREE.MeshStandardMaterial({ map: numTex(num), roughness: 0.5 });
  for (const sg of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.6), nm);
    p.position.set(sg * 0.86, 0.12, 0.25); p.rotation.y = sg * Math.PI / 2; car.add(p);
  }
  const tireGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 28).rotateZ(Math.PI / 2);
  const tire = new THREE.MeshStandardMaterial({ color: 0x17191a, roughness: 1, roughnessMap: tireTex });
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.32, 18).rotateZ(Math.PI / 2);
  const rim = new THREE.MeshStandardMaterial({ color: 0xdfe9e4, metalness: 0.7, roughness: 0.25 });
  const strutGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 8);
  const wheels = [];
  for (let i = 0; i < 4; i++) {
    const sx = i % 2 ? 1 : -1, front = i < 2, lz = front ? 1.25 : -1.25;
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.85, -0.42, lz);
    car.add(pivot);
    const spin = new THREE.Group();
    pivot.add(spin);
    const t = new THREE.Mesh(tireGeo, tire); t.castShadow = true; spin.add(t);
    spin.add(new THREE.Mesh(rimGeo, rim));
    const strut = new THREE.Mesh(strutGeo, dark);
    strut.position.set(sx * 0.85, -0.2, lz); car.add(strut);
    wheels.push({ pivot, spin, strut, front });
  }
  return { root, car, wheels };
}
function pose(rig, x, y, z, yaw, pitch, roll, steer, legs) {
  rig.root.position.set(x, y, z);
  rig.root.rotation.y = yaw;
  rig.car.rotation.set(pitch, 0, roll);
  rig.wheels.forEach((w, i) => {
    const L = legs[i].len;
    w.pivot.position.y = -L;
    w.strut.position.y = -L / 2; w.strut.scale.y = L;
    w.pivot.rotation.y = w.front ? steer : 0;
    w.spin.rotation.x = legs[i].spin;
  });
}

// ---- world objects, rebuilt per map
const world = new THREE.Group();
scene.add(world);
let T = null, player = null, rig = null, ao = null, rivals = [], curMap = 0;
let mode = 'menu', paused = false, countT = 0, raceT = 0, lapCount = 0, lapStart = 0, lapTimes = [], prevIdx = 0, camSnap = true;
const keys = {};
const down = (...c) => (c.some(k => keys[k]) ? 1 : 0);

function buildTerrain(t) {
  const geo = new THREE.PlaneGeometry(600, 600, 180, 180).rotateX(-Math.PI / 2);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) p.setY(i, t.height(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const n = geo.attributes.normal, c = new THREE.Color();
  const snow = new THREE.Color(0xf7fcf9), shade = new THREE.Color(0xb4d8c4), rock = new THREE.Color(0x7a9088);
  for (let i = 0; i < p.count; i++) {
    const ny = n.getY(i), flat = Math.min(1, Math.max(0, (ny - 0.82) / 0.12));
    c.lerpColors(shade, snow, flat).lerp(rock, Math.min(1, Math.max(0, (0.72 - ny) / 0.12)));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.85,
    sheen: 0.7, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff) })); // sheen approximates snow subsurface glow
  mesh.receiveShadow = true;
  return mesh;
}
function buildRoad(t) {
  const N = t.NS, W = 4.6, pos = [], idx = [];
  for (let i = 0; i < N; i++) {
    const y = t.ph[i] + 0.05;
    pos.push(t.px[i] + t.nx[i] * W, y, t.pz[i] + t.nz[i] * W, t.px[i] - t.nx[i] * W, y, t.pz[i] - t.nz[i] * W);
    const j = (i + 1) % N, a = 2 * i, b = a + 1, cc = 2 * j, d = cc + 1;
    idx.push(a, cc, b, b, cc, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8fb3a0, roughness: 0.6, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  return m;
}
function buildPosts(t) {
  const n = Math.floor(t.NS / 8), im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 1.2, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x1f7a3a }), n), d = new THREE.Object3D();
  let k = 0;
  for (let i = 0; i < t.NS && k < n; i += 8) {
    const sg = (k % 2) ? 1 : -1;
    d.position.set(t.px[i] + t.nx[i] * 6.2 * sg, t.ph[i] + 0.6, t.pz[i] + t.nz[i] * 6.2 * sg);
    d.updateMatrix(); im.setMatrixAt(k++, d.matrix);
  }
  im.castShadow = true;
  return im;
}
function buildTrees(t) {
  const n = 420, im = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 5, 7).translate(0, 2.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x1d5e3a, roughness: 0.9, flatShading: true }), n), d = new THREE.Object3D();
  let k = 0, tries = 0;
  while (k < n && tries < n * 6) {
    tries++;
    const x = (Math.random() * 2 - 1) * 280, z = (Math.random() * 2 - 1) * 280;
    if (t.near(x, z).d < 16) continue;
    const s = 0.8 + Math.random() * 1.1;
    d.position.set(x, t.height(x, z), z); d.scale.set(s, s, s); d.updateMatrix();
    im.setMatrixAt(k++, d.matrix);
  }
  im.count = k; im.castShadow = true;
  return im;
}

// ---- race setup
const idxOf = s => ((Math.floor(s / T.segLen) % T.NS) + T.NS) % T.NS;
function spawnPlayer() {
  player = LarYY.create(T.px[0], T.pz[0], Math.atan2(T.tx[0], T.tz[0]), T.height);
}
function buildCars() {
  ao = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 6.2), new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false }));
  ao.rotation.order = 'YXZ';
  world.add(ao);
  rig = buildCar(0x1f7a3a, '07');
  world.add(rig.root);
  spawnPlayer();
  rivals = [[0xf6faf8, '12'], [0x2a332d, '21'], [0x5fbf7a, '33']].map(([col, num], k) => {
    const r = buildCar(col, num); world.add(r.root);
    return { rig: r, s: 0, v: 0, base: 22 + k * 2.5, lat: k % 2 ? 2.2 : -2.2, spin: 0, ph: k * 1.7 };
  });
}
function applyMap(i) {
  const m = Terrain.MAPS[i];
  skyU.top.value.set(m.sky); skyU.bot.value.set(m.bot);
  sunDir.set(...m.sun).normalize(); skyU.sun.value.copy(sunDir);
  scene.fog.color.set(m.bot); scene.fog.density = m.fog;
  if (envTex) envTex.dispose();
  envTex = pmrem.fromScene(envScene, 0.02).texture;
  scene.environment = envTex;
  $('mapname').textContent = m.name.toUpperCase();
}
function startRace() {
  raceT = 0; lapCount = 0; lapTimes = []; lapStart = 0; prevIdx = 0; countT = 3.4; mode = 'countdown'; camSnap = true;
  spawnPlayer();
  rivals.forEach((a, k) => { a.s = -(k + 1) * 11; a.spin = 0; });
  show('finish', false); show('pause', false); show('hud', true); show('keys', true); show('big', true);
  $('big').textContent = '3';
}
async function loadMap(i) {
  curMap = i;
  ['menu', 'finish', 'pause', 'hud', 'keys', 'big'].forEach(id => show(id, false));
  show('loader', true);
  const setL = (p, t) => { $('fill').style.width = p + '%'; $('ltxt').textContent = t; };
  setL(0, 'Carving ' + Terrain.MAPS[i].name + '…'); await wait(40);
  world.clear();
  T = Terrain.create(i);
  setL(25, 'Shaping the snowfield…'); await wait(30);
  world.add(buildTerrain(T), buildRoad(T));
  setL(50, 'Planting pines and markers…'); await wait(30);
  world.add(buildTrees(T), buildPosts(T));
  setL(70, 'Mounting the snow rally cars…'); await wait(30);
  buildCars();
  setL(88, 'Lighting the sky…'); applyMap(i); await wait(30);
  setL(100, 'Ready — good luck'); await wait(350);
  show('loader', false);
  startRace();
}
function setPause(on) {
  if (mode !== 'countdown' && mode !== 'race') return;
  paused = on; show('pause', on);
}
function toMenu() {
  mode = 'menu'; paused = false;
  ['hud', 'keys', 'big', 'pause', 'finish'].forEach(id => show(id, false));
  show('menu', true);
}
function finish() {
  mode = 'finished';
  const best = lapTimes.length ? Math.min(...lapTimes) : 0;
  $('fres').innerHTML = `<div class="big2">${fmt(raceT)}</div><div>${$('pos').textContent} · best lap ${fmt(best)}</div>` +
    `<div class="dim">${lapTimes.map((t, i) => `Lap ${i + 1} ${fmt(t)}`).join(' · ')}</div>`;
  show('finish', true);
}
function fmt(t) {
  const m = Math.floor(t / 60), s = (t % 60).toFixed(2).padStart(5, '0');
  return String(m).padStart(2, '0') + ':' + s;
}

// ---- per-frame simulation and visuals
function update(dt) {
  const H = T.height;
  if (mode === 'countdown') {
    countT -= dt;
    $('big').textContent = countT > 0 ? Math.ceil(countT) : 'GO!';
    if (countT <= 0) mode = 'race';
    if (countT <= -0.9) $('big').textContent = '';
  }
  const active = mode === 'race';
  if (active) raceT += dt;
  const inp = active
    ? { throttle: down('KeyW', 'ArrowUp'), brake: down('KeyS', 'ArrowDown'), steer: down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'), hb: down('Space') }
    : { throttle: 0, brake: 0, steer: 0, hb: 0 };
  for (let k = 0; k < 4; k++) LarYY.step(player, inp, H, dt / 4);

  // lap counting from the nearest track sample
  const pn = T.near(player.x, player.z);
  if (active) {
    if (prevIdx > T.NS * 0.85 && pn.i < T.NS * 0.15) { lapCount++; lapTimes.push(raceT - lapStart); lapStart = raceT; }
    else if (prevIdx < T.NS * 0.15 && pn.i > T.NS * 0.85) lapCount = Math.max(0, lapCount - 1);
  }
  prevIdx = pn.i;

  pose(rig, player.x, player.y, player.z, player.yaw, player.pitch, player.roll, player.steer,
    player.w.map(w => ({ len: w.len, spin: w.spin })));
  ao.position.set(player.x, H(player.x, player.z) + 0.05, player.z);
  ao.rotation.set(-Math.PI / 2, player.yaw, 0, 'YXZ');

  // rivals drive the track centreline with a little pace variation
  for (const a of rivals) {
    const v = active ? a.base * (0.9 + 0.1 * Math.sin(a.s * 0.02 + a.ph)) : 0;
    a.s += v * dt; a.spin += v * dt / 0.38;
    const i = idxOf(a.s), x = T.px[i] + T.nx[i] * a.lat, z = T.pz[i] + T.nz[i] * a.lat;
    pose(a.rig, x, H(x, z) + 0.8, z, Math.atan2(T.tx[i], T.tz[i]), 0, 0, 0,
      [0, 1, 2, 3].map(() => ({ len: 0.42, spin: a.spin })));
  }

  const myProg = lapCount * T.len + pn.i * T.segLen;
  const place = 1 + rivals.filter(a => a.s > myProg).length;
  if (active && lapCount >= LAPS) finish();

  // HUD
  const kmh = Math.hypot(player.vx, player.vz) * 3.6;
  $('spd').textContent = Math.round(kmh);
  $('lap').textContent = `LAP ${Math.min(lapCount + 1, LAPS)}/${LAPS}`;
  $('pos').textContent = `P${place}/${rivals.length + 1}`;
  $('time').textContent = fmt(raceT);
  $('last').textContent = lapTimes.length ? 'LAST LAP ' + fmt(lapTimes[lapTimes.length - 1]) : '';
  // speed streaks: screen-space motion blur approximation
  $('streaks').style.opacity = Math.min(0.5, Math.max(0, (kmh - 70) / 160)).toFixed(2);

  // tyre spray from slipping wheels
  if (active) for (let i = 0; i < 4; i++) {
    const w = player.w[i];
    if (w.fn > 200 && w.slip > 3 && Math.random() < 0.6) {
      const p = rig.wheels[i].pivot.getWorldPosition(new THREE.Vector3());
      emitSpray(p, -player.vx * 0.2 + (Math.random() - 0.5) * 2, 2 + Math.random() * 2, -player.vz * 0.2 + (Math.random() - 0.5) * 2);
    }
  }
  updateSpray(dt);

  // camera: chase cam with speed-based FOV
  const spd = Math.hypot(player.vx, player.vz), fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
  const back = 7.5 + spd * 0.03;
  const tgt = new THREE.Vector3(player.x - fx * back, player.y + 3 + spd * 0.012, player.z - fz * back);
  tgt.y = Math.max(tgt.y, H(tgt.x, tgt.z) + 1.6);
  if (camSnap) { camera.position.copy(tgt); camSnap = false; }
  camera.position.lerp(tgt, Math.min(1, dt * 5));
  camera.lookAt(player.x + fx * 5, player.y + 1.1, player.z + fz * 5);
  camera.fov += (60 + Math.min(16, spd * 0.22) - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();

  // environment follows the camera; sun and shafts follow the car
  dome.position.copy(camera.position);
  sun.position.set(player.x + sunDir.x * 120, player.y + sunDir.y * 120, player.z + sunDir.z * 120);
  sun.target.position.set(player.x, player.y, player.z);
  shafts.forEach((m, k) => m.position.set(player.x + (k - 1) * 22, 70, player.z - 10 + k * 6));
  flakes.position.set(player.x, player.y, player.z);
  for (let i = 0; i < FL; i++) {
    fp[i * 3 + 1] -= (3 + (i % 5) * 0.6) * dt;
    fp[i * 3] -= 1.2 * dt;
    if (fp[i * 3 + 1] < -2) fp[i * 3 + 1] = 50;
  }
  flakeGeo.attributes.position.needsUpdate = true;
}

let last = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  if (T && !paused && dt > 0) update(dt);
  renderer.render(scene, camera);
}

// ---- input
const block = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', e => {
  if (block.includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'Escape') setPause(!paused);
  if (e.code === 'KeyR' && (mode === 'race' || mode === 'countdown')) spawnPlayer();
});
addEventListener('keyup', e => { keys[e.code] = false; });
$('resume').onclick = () => setPause(false);
$('quit').onclick = toMenu;
$('toMenu').onclick = toMenu;
$('again').onclick = () => { show('finish', false); startRace(); };

// ---- menu cards
Terrain.MAPS.forEach((m, i) => {
  const b = document.createElement('button');
  b.className = 'card';
  b.innerHTML = `<b>${m.name}</b><small>${m.tag}</small>`;
  b.onclick = () => loadMap(i);
  $('cards').appendChild(b);
});

// ---- loader: falling snow, rotating tips, boot progress
const TIPS = ['Lift off the throttle before the apex to keep the rear planted.',
  'Tap the handbrake mid-corner to rotate into hairpins.',
  'Snow grips on straights and slides on the sweepers.',
  'Heavy spray means you are losing grip.'];
let tipI = 0;
$('tip').textContent = TIPS[0];
setInterval(() => { $('tip').textContent = TIPS[++tipI % TIPS.length]; }, 2600);
for (let i = 0; i < 60; i++) {
  const f = document.createElement('span');
  f.className = 'flake'; f.textContent = '❄';
  f.style.left = Math.random() * 100 + '%';
  f.style.fontSize = (8 + Math.random() * 16) + 'px';
  f.style.animationDuration = (6 + Math.random() * 10) + 's';
  f.style.animationDelay = -(Math.random() * 12) + 's';
  $('flakes').appendChild(f);
}
let p = 0;
const boot = setInterval(() => {
  p = Math.min(100, p + 4);
  $('fill').style.width = p + '%';
  if (p >= 100) {
    clearInterval(boot);
    $('ltxt').textContent = 'Choose your stage';
    setTimeout(() => { show('loader', false); show('menu', true); }, 400);
  }
}, 60);

requestAnimationFrame(tick);
})();
