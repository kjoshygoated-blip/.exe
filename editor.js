import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { buildObject, loadClips, Game } from './runtime/engine.js';

const { ipcRenderer, shell } = require('electron'), fs = require('fs'), path = require('path'), os = require('os');
const $ = s => document.querySelector(s);
const status = t => ($('#status').textContent = t);

let project = { name: 'MyGame', settings: { sky: '#87b5e8' }, objects: [] };
let uid = 1, sel = null, game = null;
const nodes = new Map(), previews = new Map();

// ---------- viewport ----------
const vp = $('#vp');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.enabled = true; vp.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 1), new THREE.GridHelper(40, 40, 0x666666, 0x333333));
const cam = new THREE.PerspectiveCamera(60, 1, 0.05, 3000); cam.position.set(6, 5, 8);
const orbit = new OrbitControls(cam, renderer.domElement); orbit.target.set(0, 1, 0);
const tc = new TransformControls(cam, renderer.domElement);
scene.add(tc.getHelper ? tc.getHelper() : tc);
tc.addEventListener('dragging-changed', e => (orbit.enabled = !e.value));
tc.addEventListener('objectChange', () => {
  const d = cur(); if (!d) return; const o = nodes.get(d.id);
  d.pos = o.position.toArray();
  d.rot = [o.rotation.x, o.rotation.y, o.rotation.z].map(r => +((r * 180) / Math.PI).toFixed(2));
  d.scale = o.scale.toArray(); syncTransform();
});
function resize() { const w = vp.clientWidth, h = vp.clientHeight; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(vp);
const clock = new THREE.Clock();
(function loop() {
  requestAnimationFrame(loop); const dt = clock.getDelta();
  if (game) return;
  previews.forEach(m => m.update(dt)); orbit.update(); renderer.render(scene, cam);
})();

// picking
const ray = new THREE.Raycaster(); let downAt = null;
renderer.domElement.addEventListener('pointerdown', e => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', e => {
  if (!downAt || tc.dragging || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
  const hits = ray.intersectObjects([...nodes.values()], true);
  for (const h of hits) { let o = h.object; while (o && o.userData.id == null) o = o.parent; if (o) { select(o.userData.id); return; } }
  select(null);
});

// ---------- project ----------
const cur = () => project.objects.find(o => o.id === sel);
const base = (name, extra) => ({ id: uid++, name, type: 'box', pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], anim: {}, clips: [], script: '', ...extra });

function mount(d) {
  let o;
  try { o = buildObject(d); } catch (e) {
    console.error(e); alert('Failed to load ' + d.name + ': ' + e.message);
    o = new THREE.Group(); o.userData.clips = []; o.userData.id = d.id;
  }
  if (d.type === 'light') o.add(new THREE.Mesh(new THREE.SphereGeometry(0.3), new THREE.MeshBasicMaterial({ color: 0xffdd55 })));
  scene.add(o); nodes.set(d.id, o);
  if (d.anim?.idle) preview(d.id, d.anim.idle);
  return o;
}
function remount(d) {
  const old = nodes.get(d.id); if (old) scene.remove(old);
  previews.delete(d.id); const o = mount(d);
  if (sel === d.id) tc.attach(o);
}
function addObj(d, select_ = true) { project.objects.push(d); mount(d); refreshList(); if (select_) select(d.id); return d; }
function clearAll() { tc.detach(); nodes.forEach(o => scene.remove(o)); nodes.clear(); previews.clear(); project.objects = []; sel = null; }
function loadProject(p) {
  clearAll(); project = p; uid = Math.max(0, ...p.objects.map(o => o.id)) + 1;
  $('#gname').value = p.name; $('#sky').value = p.settings.sky; scene.background = new THREE.Color(p.settings.sky);
  p.objects.forEach(mount); refreshList(); inspector();
}
function newProject() {
  clearAll(); project = { name: 'MyGame', settings: { sky: '#87b5e8' }, objects: [] };
  $('#gname').value = 'MyGame'; $('#sky').value = '#87b5e8'; scene.background = new THREE.Color('#87b5e8');
  addObj(base('Ground', { type: 'plane', scale: [60, 1, 60], color: '#5a8f4e' }), false);
  addObj(base('Sun', { type: 'light', pos: [10, 20, 10], color: '#ffffff', intensity: 2 }), false);
  refreshList(); select(null);
}

function select(id) {
  sel = id; const o = nodes.get(id);
  if (o) tc.attach(o); else tc.detach();
  refreshList(); inspector();
}
function refreshList() {
  $('#list').innerHTML = project.objects.map(o =>
    `<div class="item ${o.id === sel ? 'sel' : ''}" data-id="${o.id}">${{ model: '🧍', box: '🟫', plane: '▭', light: '💡' }[o.type]} ${o.name}${o.player ? ' ⭐' : ''}</div>`).join('');
}
$('#list').onclick = e => { const i = e.target.closest('.item'); if (i) select(+i.dataset.id); };

// ---------- animation preview ----------
function preview(id, name) {
  const o = nodes.get(id); if (!o) return;
  let m = previews.get(id); if (!m) { m = new THREE.AnimationMixer(o); previews.set(id, m); }
  m.stopAllAction();
  const c = o.userData.clips.find(c => c.name === name); if (c) m.clipAction(c).play();
}
function autoAnim(d) {
  const names = nodes.get(d.id).userData.clips.map(c => c.name);
  const rx = { idle: /idle|stand/i, walk: /walk/i, run: /run|jog|sprint/i, jump: /jump/i };
  d.anim = d.anim || {};
  for (const k in rx) if (!d.anim[k]) { const n = names.find(n => rx[k].test(n)); if (n) d.anim[k] = n; }
}

// ---------- inspector ----------
const TEMPLATE = `// Runs once when the game starts
function onStart(api) {
  api.log('Hello from ' + api.object.name);
}
// Runs every frame (dt = seconds since last frame)
function onUpdate(api, dt) {
  api.object.rotation.y += dt;            // spin
  // api.input.isDown('KeyE')               // check a key
  // api.find('Box').position.y += dt;      // find another object by name
  // api.player()                           // the player's Object3D
}`;

function inspector() {
  const d = cur(), el = $('#insp');
  if (!d) { el.innerHTML = '<p class="hint">Nothing selected.<br><br>1. Import FBX models<br>2. Place them with the gizmo<br>3. Pick one as ⭐ Player and add animations<br>4. ▶ Play to test<br>5. 📦 Export .exe</p>'; return; }
  const v3 = (k, a) => `<div class="r3">${[0, 1, 2].map(i => `<input type="number" step="any" data-p="${k}.${i}" value="${a[i]}">`).join('')}</div>`;
  let h = `<h4>${d.type.toUpperCase()}</h4><label>Name</label><input data-p="name" value="${d.name}">
    <label>Position</label>${v3('pos', d.pos)}<label>Rotation (deg)</label>${v3('rot', d.rot)}<label>Scale</label>${v3('scale', d.scale)}`;
  if (d.type !== 'model') h += `<label>Color</label><input type="color" data-p="color" value="${d.color || '#cccccc'}">`;
  if (d.type === 'light') h += `<label>Intensity</label><input type="number" step="0.1" data-p="intensity" value="${d.intensity}">`;
  if (d.type === 'box' || d.type === 'plane') h += `<label class="chk"><input type="checkbox" data-p="solid" ${d.solid ? 'checked' : ''}> Solid (player collides / stands on it)</label>`;
  if (d.type === 'model') {
    const names = nodes.get(d.id).userData.clips.map(c => c.name);
    const sl = k => `<label>${k}</label><select data-p="anim.${k}"><option value="">(none)</option>${names.map(n => `<option ${d.anim?.[k] === n ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    h += `<label class="chk"><input type="checkbox" data-p="player" ${d.player ? 'checked' : ''}> ⭐ Main character (you control it)</label>
      <label class="chk"><input type="checkbox" data-p="solid" ${d.solid ? 'checked' : ''}> Solid (blocks / can stand on)</label>`;
    if (d.player) h += `<label>Move speed</label><input type="number" data-p="speed" value="${d.speed || 3}"><label>Facing offset (deg)</label><input type="number" data-p="faceOffset" value="${d.faceOffset || 0}">
      <label class="chk"><input type="checkbox" data-p="inPlace" ${d.inPlace !== false ? 'checked' : ''}> Lock root motion (walk in place)</label>`;
    h += `<h4>Animations</h4>${['idle', 'walk', 'run', 'jump'].map(sl).join('')}
      <label>Your animations (use api.play('Name') in scripts)</label>
      ${d.clips.map((c, i) => `<div class="item">${c.name} <span data-rm="${i}" style="float:right;cursor:pointer">✕</span></div>`).join('') || '<p class="hint">None yet</p>'}
      <button id="addAnim" style="margin-top:6px;width:100%">+ Add animation FBX from file</button>
      <h4>Mixamo</h4><button id="mx" style="width:100%;background:#6b3fa0">🌐 Open Mixamo</button>
      <label class="chk"><input type="checkbox" id="watch" ${watcher ? 'checked' : ''}> Auto-import FBX files I download</label>
      <p class="hint">1) Log in to Mixamo, upload your character, pick an animation.<br>2) Download → Format FBX, Skin: <b>Without Skin</b>.<br>3) It is added to this character automatically.</p>`;
  }
  h += `<h4>Script</h4><textarea spellcheck="false" data-p="script" placeholder="JavaScript...">${d.script.replace(/</g, '&lt;')}</textarea>
    <button id="tpl" style="margin-top:4px">Insert template</button>`;
  el.innerHTML = h;
  $('#addAnim')?.addEventListener('click', () => addAnim(d));
  $('#mx')?.addEventListener('click', () => shell.openExternal('https://www.mixamo.com'));
  $('#watch')?.addEventListener('change', e => watchDownloads(e.target.checked));
  document.querySelectorAll('[data-rm]').forEach(x => x.onclick = () => { d.clips.splice(+x.dataset.rm, 1); remount(d); apply(d); inspector(); });
  $('#tpl')?.addEventListener('click', () => { d.script = TEMPLATE; inspector(); });
}
function syncTransform() {
  const d = cur(); if (!d) return;
  document.querySelectorAll('#insp input[data-p^="pos."],#insp input[data-p^="rot."],#insp input[data-p^="scale."]').forEach(i => {
    const [k, n] = i.dataset.p.split('.'); i.value = d[k][+n];
  });
}
function apply(d) {
  const o = nodes.get(d.id); if (!o) return;
  o.position.set(...d.pos); o.rotation.set(...d.rot.map(r => (r * Math.PI) / 180)); o.scale.set(...d.scale);
  if (d.color) { if (o.material) o.material.color.set(d.color); if (o.isLight) o.color.set(d.color); }
  if (o.isLight) o.intensity = d.intensity;
  o.name = d.name;
}
$('#insp').addEventListener('input', e => {
  const el = e.target, p = el.dataset.p, d = cur(); if (!p || !d) return;
  let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) || 0 : el.value;
  const parts = p.split('.'); let t = d;
  for (let i = 0; i < parts.length - 1; i++) t = t[parts[i]] ??= {};
  t[parts.at(-1)] = v;
  if (p === 'player' && v) project.objects.forEach(o => { if (o !== d) o.player = false; });
  if (p === 'player') { refreshList(); inspector(); }
  if (p === 'name') refreshList();
  if (p.startsWith('anim.')) preview(d.id, v);
  apply(d);
});

const LIB = path.join(process.env.APPDATA || os.homedir(), 'JasonEngine', 'animations');
function importAnimFile(d, f) {
  fs.mkdirSync(LIB, { recursive: true });
  let dest = path.join(LIB, path.basename(f));
  if (fs.existsSync(dest)) dest = path.join(LIB, Date.now() + '_' + path.basename(f));
  fs.copyFileSync(f, dest);
  const clips = loadClips(dest), b = path.basename(f, path.extname(f));
  if (!clips.length) { fs.rmSync(dest); return 0; }
  clips.forEach((c, i) => {
    let name = clips.length > 1 ? b + '_' + i : b, n = 2;
    while (d.clips.some(x => x.name === name) || nodes.get(d.id).userData.clips.some(x => x.name === name)) name = b + '_' + n++;
    d.clips.push({ name, file: dest, index: i });
  });
  remount(d); autoAnim(d); apply(d); inspector(); return clips.length;
}
async function addAnim(d) {
  const f = await ipcRenderer.invoke('open', [{ name: 'FBX', extensions: ['fbx'] }]); if (!f) return;
  try { importAnimFile(d, f) ? status('Added animation ' + path.basename(f)) : alert('That FBX has no animation in it.'); }
  catch (e) { alert('Could not read animation: ' + e.message); }
}
let watcher = null; const seen = new Set();
function watchDownloads(on) {
  watcher?.close(); watcher = null; if (!on) return status('Stopped watching Downloads.');
  const dir = path.join(os.homedir(), 'Downloads');
  watcher = fs.watch(dir, (ev, fn) => {
    if (!fn || !/\.fbx$/i.test(fn) || seen.has(fn)) return; seen.add(fn);
    const attempt = tries => setTimeout(() => {
      const d = cur();
      if (!d || d.type !== 'model') { seen.delete(fn); return status('Downloaded ' + fn + ' - select your character first, then download again.'); }
      try {
        const n = importAnimFile(d, path.join(dir, fn));
        status(n ? 'Mixamo animation added: ' + fn : fn + ' has no animation (skipped)');
      } catch (e) { if (tries < 3) attempt(tries + 1); else status('Import failed: ' + e.message); }
    }, 1500);
    attempt(0);
  });
  status('Watching ' + dir + ' for Mixamo FBX downloads...');
}

// ---------- toolbar ----------
$('#imp').onclick = async () => {
  const f = await ipcRenderer.invoke('open', [{ name: 'FBX model', extensions: ['fbx'] }]); if (!f) return;
  const d = addObj(base(path.basename(f, path.extname(f)), { type: 'model', file: f }));
  const o = nodes.get(d.id), h = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).y;
  if (h > 50) { d.scale = [0.01, 0.01, 0.01]; apply(d); }
  autoAnim(d); preview(d.id, d.anim.idle); inspector(); status('Imported ' + f);
};
$('#del').onclick = () => {
  const d = cur(); if (!d) return; scene.remove(nodes.get(d.id)); nodes.delete(d.id);
  project.objects = project.objects.filter(o => o !== d); select(null);
};
$('#dup').onclick = () => {
  const d = cur(); if (!d) return; const c = JSON.parse(JSON.stringify(d));
  c.id = uid++; c.name += ' copy'; c.pos[0] += 1; c.player = false; addObj(c);
};
$('#mx2').onclick = () => shell.openExternal('https://www.mixamo.com');
$('#mT').onclick = () => tc.setMode('translate'); $('#mR').onclick = () => tc.setMode('rotate'); $('#mS').onclick = () => tc.setMode('scale');
addEventListener('keydown', e => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || game) return;
  if (e.key === 'w') tc.setMode('translate'); if (e.key === 'e') tc.setMode('rotate'); if (e.key === 'r') tc.setMode('scale');
  if (e.key === 'Delete') $('#del').click();
});
$('#gname').oninput = e => (project.name = e.target.value);
$('#sky').oninput = e => { project.settings.sky = e.target.value; scene.background = new THREE.Color(e.target.value); };
$('#new').onclick = () => confirm('Start a new project? Unsaved changes are lost.') && newProject();
$('#save').onclick = async () => {
  const f = await ipcRenderer.invoke('save', project.name + '.json'); if (!f) return;
  fs.writeFileSync(f, JSON.stringify(project, null, 1)); status('Saved ' + f);
};
$('#open').onclick = async () => {
  const f = await ipcRenderer.invoke('open', [{ name: 'Project', extensions: ['json'] }]); if (!f) return;
  try { loadProject(JSON.parse(fs.readFileSync(f, 'utf8'))); status('Opened ' + f); } catch (e) { alert('Open failed: ' + e.message); }
};

$('#play').onclick = () => {
  if (game) return;
  if (!project.objects.some(o => o.player)) status('Tip: no ⭐ Player set - you will just see the scene.');
  const ov = document.createElement('div'); ov.style.cssText = 'position:fixed;inset:0;z-index:99;background:#000';
  document.body.append(ov);
  game = new Game(ov, JSON.parse(JSON.stringify(project)));
  const b = document.createElement('button'); b.textContent = '■ Stop'; b.style.cssText = 'position:absolute;right:12px;top:12px;z-index:100';
  b.onclick = () => { game.dispose(); game = null; ov.remove(); };
  ov.append(b);
};
$('#export').onclick = async () => {
  const dir = await ipcRenderer.invoke('folder'); if (!dir) return;
  status('Exporting... (copying runtime, may take a few seconds)');
  try {
    const out = await ipcRenderer.invoke('export', project, dir);
    status('Exported to ' + out); alert('Done! Your game is in:\n' + out + '\n\nRun the .exe inside that folder.');
  } catch (e) { alert('Export failed: ' + e.message); status('Export failed'); }
};

newProject();
