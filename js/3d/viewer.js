/* Moteur 3D — classe Viewer3D : scène, baie, équipements, ports cliquables, LEDs, cordons, caméra.
   La scène d'une pièce (sol, murs ou fichier 3D, objets posés) est construite par piece.js. */
import { CABLE_TYPES, COL, DEVICE_STATUS, PORT_KIND, PORT_ROLE, U_M } from '../config.js';
import { clamp, fmtSpeed, mulberry32, shade } from '../utils.js';
import { Store } from '../store.js';
import { byId, cablesOf, catOf, portsOf } from '../services/requetes.js';
import { effStatus, isPassiveNode, otherEnd, segment } from '../services/cablage.js';
import { OrbitControls, RoomEnvironment, THREE, threeReady } from './three.js';
import { drawFacade, facadeLayout, FACE_W, gabarit, labelCanvas, portModeColor, portNames, portTip } from './facades.js';
import { OBJECTS } from './objets.js';
import { montrerPiece } from './piece.js';
import { run, Tip } from '../ui/socle.js';

/* Zoom de la vue 3D : distance minimale au point visé (en mètres) et recul maximal (en multiple de la vue d'ensemble) */
const ZOOM_PRES = 0.16, RECUL_MAX = 1.8;
/* Vue 360 d'une pièce : hauteur des yeux (m), champ de vision (degrés), distance au mur gardée (m).
   La caméra tourne autour d'un point posé juste devant elle (RAYON_360) : c'est ce qui fait « regarder autour de soi ». */
const CHAMP = 35, YEUX = 1.6, CHAMP_360 = 70, RAYON_360 = 0.05, MARGE_360 = 0.3;
/* Vrai si l'utilisateur a demandé à son système de réduire les animations : la caméra se place alors d'un coup et rien ne tourne tout seul */
const mouvementReduit = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

class Viewer3D {
  constructor(host, o = {}) {
    Object.assign(this, { host, o, ok: false, mode: 'none', cablesOn: true, kind: null, key: '', ports: [], portIdx: new Map(), devGroups: new Map(), cableMeshes: new Map(), bodies: [], texCache: new Map(), matCache: new Map(), hl: null, anim: null, dirty: true, lastLed: 0, queue: null, selId: null, hover: null, zones: [], coupe: true });
    host.classList.add('v3d');
    threeReady.then(ok => {
      if (ok) run(() => this.init());
      if (!this.ok) host.innerHTML = '<div class="empty">Vue 3D indisponible : Three.js n\'a pas pu être chargé (fichiers manquants ou WebGL désactivé).<br>Le reste de l\'application fonctionne normalement.</div>';
      else if (this.queue) this.queue();
    });
  }
  init() {
    const T = THREE;
    const r = this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
    // Ombres portées douces, recalculées seulement quand la scène change (pas à chaque clignotement de LED)
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    r.localClippingEnabled = true;   // vue en coupe d'une pièce
    this.host.appendChild(r.domElement);
    const s = this.scene = new T.Scene();
    s.background = new T.Color('#0a100f'); s.fog = new T.Fog('#0a100f', 7, 16);
    this.applyTheme(); document.addEventListener('netcarto:theme', () => this.applyTheme());
    const pm = new T.PMREMGenerator(r); s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    this.camera = new T.PerspectiveCamera(CHAMP, 1, 0.01, 60);
    const ct = this.controls = new OrbitControls(this.camera, r.domElement);
    ct.enableDamping = true; ct.dampingFactor = 0.12; ct.minDistance = 0.12; ct.maxDistance = 9; ct.maxPolarAngle = Math.PI * 0.55; ct.zoomSpeed = 1.1;
    ct.addEventListener('change', () => { this.dirty = true; });
    // Un geste de la main arrête un déplacement en cours ; dans la vue 360, le déplacement est d'abord mené à son terme
    ct.addEventListener('start', () => { ct.autoRotate = false; if (this.anim && this.interieur) this.finirAnim(); this.anim = null; });
    // Éclairage : une lumière principale qui porte les ombres, un contre-jour froid, une ambiance douce
    const dl = this.key = new T.DirectionalLight('#fff4e6', 2.1); dl.position.set(1.9, 3.6, 4.4); dl.castShadow = true;
    dl.shadow.mapSize.set(2048, 2048); dl.shadow.bias = -0.0003; dl.shadow.normalBias = 0.01; dl.shadow.radius = 4;
    Object.assign(dl.shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 0.5, far: 14 });
    dl.target.position.set(0, 1, 0); s.add(dl, dl.target);
    const fill = new T.DirectionalLight('#9fc4ff', 0.55); fill.position.set(-3, 1.5, 2); s.add(fill);
    const rim = new T.DirectionalLight('#bfe9dc', 0.5); rim.position.set(-1.5, 2.5, -3.5); s.add(rim);
    this.hemi = new T.HemisphereLight('#cfe3ff', '#1c2026', 0.5); s.add(this.hemi);
    // Vue 360 : une lampe douce suit la caméra, pour qu'une pièce fermée ne soit pas sombre de l'intérieur (éteinte en vue d'ensemble)
    this.lampe = new T.PointLight('#fff1e0', 0, 0, 1); s.add(this.lampe);
    this.root = new T.Group(); s.add(this.root);
    this.ray = new T.Raycaster();
    // Géométries partagées
    this.unitBox = new T.BoxGeometry(1, 1, 1);
    const sh = new T.Shape(); sh.moveTo(-0.64, -0.66); sh.lineTo(0.64, -0.66); sh.lineTo(0.64, 0.66); sh.lineTo(-0.64, 0.66); sh.closePath();
    const hole = new T.Path(); hole.moveTo(-0.5, -0.5); hole.lineTo(-0.5, 0.5); hole.lineTo(0.5, 0.5); hole.lineTo(0.5, -0.5); hole.closePath(); sh.holes.push(hole);
    this.frameGeo = new T.ShapeGeometry(sh);
    const fr = col => { const m = new T.Mesh(this.frameGeo, new T.MeshBasicMaterial({ color: col, toneMapped: false, depthTest: false, transparent: true })); m.visible = false; m.renderOrder = 10; s.add(m); return m; };
    this.hoverFrame = fr('#ffffff'); this.selFrame = fr(COL.accent);
    this.selBox = new T.LineSegments(new T.EdgesGeometry(this.unitBox), new T.LineBasicMaterial({ color: COL.accent, toneMapped: false })); this.selBox.visible = false; s.add(this.selBox);
    this.hlCableMat = new T.MeshBasicMaterial({ color: COL.accent, toneMapped: false }); this.hlCableMat.userData.keep = true;
    // Cordons « fantômes » : presque effacés quand un port ou un équipement est choisi, pour dégager la vue
    this.ghostMat = new T.MeshBasicMaterial({ color: '#8a97a6', transparent: true, opacity: 0.07, depthWrite: false, toneMapped: false }); this.ghostMat.userData.keep = true;
    this.isoler = true;
    // Souris : survol (infobulle) et clic
    const el = r.domElement; let down = null;
    el.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointermove', e => { if (e.buttons) { Tip.hide(); return; } this.onHover(e); });
    el.addEventListener('pointerleave', () => { this.setHover(null); Tip.hide(); });
    el.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) this.onClick(e); down = null; });
    el.dataset.tipkeep = '1';
    // Clavier : le canevas se prend avec Tab, a un nom pour un lecteur d'écran, et « + » / « - » zooment vers le centre d'intérêt
    el.tabIndex = 0; el.setAttribute('role', 'img'); this.nommer();
    el.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey) return;
      // Vue 360 : les flèches tournent le regard (gauche, droite) et font un pas (haut, bas)
      const fleche = this.interieur && { ArrowLeft: () => this.tourner(Math.PI / 8), ArrowRight: () => this.tourner(-Math.PI / 8), ArrowUp: () => this.pas(0.6), ArrowDown: () => this.pas(-0.6) }[e.key];
      if (fleche) { e.preventDefault(); fleche(); return; }
      const k = e.key === '+' || e.key === '=' ? 0.85 : e.key === '-' ? 1 / 0.85 : 0;
      if (k) { e.preventDefault(); if (this.interieur) this.champ(k); else this.zoomVers(this.controls.target.clone(), k); }
    });
    // Molette et pavé tactile : le zoom est pris ici, avant les contrôles d'orbite (voir zoomVers)
    this.host.addEventListener('wheel', e => this.onWheel(e), { capture: true, passive: false });
    new ResizeObserver(() => this.resize()).observe(this.host);
    this.applyTheme();
    this.ok = true;
    this.tick = this.tick.bind(this); requestAnimationFrame(this.tick);
  }
  /* Le fond de la scène suit le thème clair ou sombre */
  applyTheme() {
    const c = getComputedStyle(document.documentElement).getPropertyValue('--scene').trim() || '#0a100f';
    const light = document.documentElement.dataset.theme === 'light';
    this.scene.background.set(c); this.scene.fog.color.set(c);
    // Sol, mur et exposition suivent aussi le thème
    this.theme = { floor: light ? '#e3e7e4' : '#8b929a', wall: light ? '#f2f4f2' : '#1b2321', plinth: light ? '#c9d0cc' : '#0f1513', exposure: light ? 1.18 : 1.1 };
    this.floorMat?.color.set(this.theme.floor); this.wallMat?.color.set(this.theme.wall); this.plinthMat?.color.set(this.theme.plinth);
    if (this.renderer) this.renderer.toneMappingExposure = this.theme.exposure;
    this.eclairer();
    this.dirty = true;
  }
  /* Nom du canevas pour un lecteur d'écran : il dit la vue en cours et ses touches */
  nommer() {
    this.renderer.domElement.setAttribute('aria-label', this.interieur
      ? 'Vue 360 de la pièce. Glisser, ou flèches gauche et droite, pour regarder autour ; flèches haut et bas pour avancer et reculer.'
      : 'Vue 3D. Glisser pour tourner, molette ou touches plus et moins pour zoomer.');
  }
  /* Ambiance et lampe de la vue 360, selon le thème et selon qu'on est dans la pièce ou au-dessus */
  eclairer() {
    const clair = document.documentElement.dataset.theme === 'light';
    if (this.hemi) this.hemi.intensity = (clair ? 0.85 : 0.5) * (this.interieur ? 1.7 : 1);
    if (this.lampe) this.lampe.intensity = this.interieur ? (clair ? 3.2 : 4.5) : 0;
    this.dirty = true;
  }
  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h || !this.ok) return;
    this.renderer.setSize(w, h, false); this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dirty = true;
  }
  /* Boucle de rendu : en pause si la vue est cachée ; LEDs rafraîchies environ 10 fois par seconde */
  tick(t) {
    requestAnimationFrame(this.tick);
    if (!this.host.offsetParent) return;
    if (this.renderer.domElement.width < 2) this.resize();
    if (this.anim) this.stepAnim(t);
    this.controls.update(); this.garderDehors();
    if (this.interieur) this.lampe.position.copy(this.camera.position);
    if (t - this.lastLed > 100) { this.lastLed = t; if (this.updateLeds(t)) this.dirty = true; if (this.hlMesh) { this.hlMesh.material.opacity = 0.55 + 0.45 * Math.sin(t / 160); this.dirty = true; } }
    if (this.errMesh && t - this.lastErr > 60) { this.lastErr = t; this.errMesh.material.opacity = 0.45 + 0.55 * Math.abs(Math.sin(t / 380)); this.dirty = true; }
    if (this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.camera); this.placeLabel(); }
  }
  /* --- Matériaux et textures --- */
  mat(color, metal = 0.5, rough = 0.5, extra = null) {
    const k = `${color}|${metal}|${rough}|${extra ? JSON.stringify(extra) : ''}`;
    if (!this.matCache.has(k)) { const m = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...(extra || {}) }); m.userData.keep = true; this.matCache.set(k, m); }
    return this.matCache.get(k);
  }
  canvasTex(cv) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.renderer.capabilities.getMaxAnisotropy(); return t; }
  facadeMat(cat) {
    const img = cat.visual?.frontImage, key = img ? 'img:' + img : drawFacade(cat);
    if (!this.texCache.has(key)) {
      let tex;
      if (img) { tex = new THREE.TextureLoader().load(img, () => { this.dirty = true; }); tex.colorSpace = THREE.SRGBColorSpace; }
      else tex = this.canvasTex(key);
      // Légère auto-illumination : la façade (voyants, afficheur) reste lisible même dans l'ombre de la baie
      const m = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.3, roughness: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.16 }); m.userData.keep = true;
      this.texCache.set(key, m);
    }
    return this.texCache.get(key);
  }
  clear() {
    this.root.traverse(o => {
      if (o.geometry && o.geometry !== this.unitBox && o.geometry !== this.frameGeo && !o.geometry.userData.keep) o.geometry.dispose();
      for (const m of [].concat(o.material || [])) if (!m.userData.keep) { m.map?.dispose(); m.dispose(); }
      if (o.isInstancedMesh) o.dispose();
    });
    for (const m of this.cableMeshes?.values() || []) if (m.userData.base && m.userData.base !== m.material && !m.userData.base.userData.keep) m.userData.base.dispose();
    this.root.clear();
    Object.assign(this, { errMesh: null, nFantomes: 0, ports: [], portIdx: new Map(), devGroups: new Map(), cableMeshes: new Map(), bodies: [], overlay: null, leds: null, glow: null, hlMesh: null, cableGroup: null, ledPorts: [], zones: [], matsCoupe: [], vueEnsemble: null, modele: null });
    this.hoverFrame.visible = this.selFrame.visible = this.selBox.visible = false;
    this.controls.autoRotate = false;
  }
  box(parent, w, h, d, x, y, z, m) { const me = new THREE.Mesh(this.unitBox, m); me.scale.set(w, h, d); me.position.set(x, y, z); parent.add(me); return me; }
  /* Sol en dalles de faux plancher et ombre de contact */
  addFloor(shadowW, shadowD, wallZ = null) {
    const T = THREE;
    if (!this.floorMat) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d'), rnd = mulberry32(3);
      c.fillStyle = '#5c636b'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${rnd() * 0.07})`; c.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 3, 2); }
      c.strokeStyle = '#2a2e33'; c.lineWidth = 5; c.strokeRect(0, 0, 256, 256);
      const t = this.canvasTex(cv); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(30, 30);
      this.floorMat = new T.MeshStandardMaterial({ map: t, metalness: 0.2, roughness: 0.48, color: this.theme.floor }); this.floorMat.userData.keep = true;
      this.wallMat = new T.MeshStandardMaterial({ color: this.theme.wall, metalness: 0, roughness: 0.92 }); this.wallMat.userData.keep = true;
      this.plinthMat = new T.MeshStandardMaterial({ color: this.theme.plinth, metalness: 0.1, roughness: 0.7 }); this.plinthMat.userData.keep = true;
      const sc = document.createElement('canvas'); sc.width = sc.height = 128; const s2 = sc.getContext('2d'), g2 = s2.createRadialGradient(64, 64, 20, 64, 64, 64);
      g2.addColorStop(0, 'rgba(0,0,0,.75)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); s2.fillStyle = g2; s2.fillRect(0, 0, 128, 128);
      this.shadowMat = new T.MeshBasicMaterial({ map: new T.CanvasTexture(sc), transparent: true, depthWrite: false }); this.shadowMat.userData.keep = true;
    }
    // Le sol s'étend avec la scène (une pièce est plus grande qu'une baie) ; les dalles gardent leurs 60 cm
    const S = this.solTaille || 18; this.floorMat.map.repeat.set(S / 0.6, S / 0.6);
    const fl = new T.Mesh(new T.PlaneGeometry(S, S), this.floorMat); fl.rotation.x = -Math.PI / 2; fl.userData.noCast = true; this.root.add(fl);
    const sd = new T.Mesh(new T.PlaneGeometry(shadowW, shadowD), this.shadowMat); sd.rotation.x = -Math.PI / 2; sd.position.y = 0.002; sd.userData.noShadow = true; this.root.add(sd);
    // Mur du fond et plinthe : donnent un repère de pièce et reçoivent l'ombre
    if (wallZ != null) {
      const wl = new T.Mesh(new T.PlaneGeometry(18, 4.2), this.wallMat); wl.position.set(0, 2.1, wallZ); wl.userData.noCast = true; this.root.add(wl);
      const pl = this.box(this.root, 18, 0.09, 0.015, 0, 0.045, wallZ + 0.008, this.plinthMat); pl.userData.noCast = true;
    }
  }
  /* Met l'éclairage, les ombres, la brume, la portée de la caméra et le sol à l'échelle de la scène.
     R : rayon de la scène en mètres. 1,9 est celui d'une baie, pour lequel tout le reste de ce fichier est réglé. */
  echelle(R = 1.9) {
    const k = Math.max(1, R / 1.9), dl = this.key;
    this.scene.fog.near = 7 * k; this.scene.fog.far = 16 * k;
    dl.position.set(1.9 * k, 3.6 * k, 4.4 * k);
    Object.assign(dl.shadow.camera, { left: -1.9 * k, right: 1.9 * k, top: 1.9 * k, bottom: -1.9 * k, near: 0.5, far: 14 * k }); dl.shadow.camera.updateProjectionMatrix();
    this.camera.near = 0.01 * k; this.camera.far = 60 * k; this.camera.updateProjectionMatrix();
    this.solTaille = 18 * k;
  }
  /* --- Pièce : voir piece.js --- */
  showRoom(roomId, keepCam = false) {
    if (!this.ok) { this.queue = () => this.showRoom(roomId); return; }
    montrerPiece(this, roomId, keepCam);
  }
  /* Vue en coupe d'une pièce (murs et mobilier coupés à hauteur de table), ou vue entière */
  setCoupe(on) {
    this.coupe = on;
    for (const m of this.matsCoupe || []) { m.clippingPlanes = on ? [this.planCoupe] : []; m.needsUpdate = true; }
    if (this.ok) { this.renderer.shadowMap.needsUpdate = true; this.dirty = true; }
  }
  /* --- Baie ou coffret --- */
  buildEnclosure(rc, HU, name) {
    const T = THREE, g = new T.Group(), wall = !!gabarit(rc).wall;
    const W = rc.visual?.width || 0.75, D = rc.visual?.depth || 1.07, innerH = HU * U_M, fr = 0.05, H = innerH + 2 * fr;
    const y0 = wall ? 1.05 : 0.06, zF = D / 2 - (wall ? 0.07 : 0.11);
    const mF = this.mat(shade(rc.visual?.color || '#17191c', 0.07), 0.6, 0.42), mIn = this.mat('#0c0e11', 0.3, 0.8);
    this.box(g, W, fr, D, 0, y0 + fr / 2, 0, mF); this.box(g, W, fr, D, 0, y0 + H - fr / 2, 0, mF);
    for (const sx of [-1, 1]) {
      this.box(g, 0.012, innerH, D - 0.02, sx * (W / 2 - 0.006), y0 + fr + innerH / 2, 0, mF);
      for (const sz of [-1, 1]) this.box(g, 0.04, innerH, 0.04, sx * (W / 2 - 0.02), y0 + fr + innerH / 2, sz * (D / 2 - 0.02), mF);
    }
    this.box(g, W - 0.02, innerH, 0.012, 0, y0 + fr + innerH / 2, -D / 2 + 0.006, mIn);
    // Montants 19" percés, avec le numéro de chaque U
    const rc2 = document.createElement('canvas'); rc2.width = 64; rc2.height = HU * 48; const c = rc2.getContext('2d');
    c.fillStyle = '#868d95'; c.fillRect(0, 0, 64, rc2.height);
    for (let u = 1; u <= HU; u++) {
      const yb = rc2.height - u * 48;
      c.fillStyle = '#0a0c0e'; for (const k of [7, 24, 41]) c.fillRect(8, yb + k - 4, 9, 9);
      c.fillStyle = '#14181c'; c.font = '700 20px system-ui, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(u, 42, yb + 25);
      c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(0, yb, 64, 1);
    }
    const railMat = new T.MeshStandardMaterial({ map: this.canvasTex(rc2), metalness: 0.6, roughness: 0.45 });
    for (const sx of [-1, 1]) this.box(g, 0.02, innerH, 0.003, sx * 0.2326, y0 + fr + innerH / 2, zF - 0.0035, railMat);
    if (!wall) for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const f = new T.Mesh(new T.CylinderGeometry(0.025, 0.03, 0.06, 12), this.mat('#0c0d0f', 0.4, 0.6)); f.position.set(sx * (W / 2 - 0.06), 0.03, sz * (D / 2 - 0.06)); g.add(f); }
    if (!wall) {
      // Passe-câbles verticaux : une platine et des doigts de guidage de chaque côté des montants
      const mCm = this.mat('#101315', 0.35, 0.6), fingers = new T.InstancedMesh(this.unitBox, mCm, HU * 4), M = new T.Matrix4(), q = new T.Quaternion();
      let n = 0;
      for (const sx of [-1, 1]) {
        this.box(g, W / 2 - 0.2426 - 0.02, innerH, 0.004, sx * (0.2426 + (W / 2 - 0.2426) / 2 - 0.004), y0 + fr + innerH / 2, zF - 0.02, mCm);
        for (let u = 0; u < HU; u++) for (const fx of [0.252, W / 2 - 0.03]) { M.compose(new T.Vector3(sx * fx, y0 + fr + (u + 0.5) * U_M, zF + 0.022), q, new T.Vector3(0.005, 0.011, 0.085)); fingers.setMatrixAt(n++, M); }
      }
      g.add(fingers);
      // Bandeaux de prises électriques au fond de la baie, avec leur voyant
      const pc = document.createElement('canvas'); pc.width = 32; pc.height = 512; const pcx = pc.getContext('2d');
      pcx.fillStyle = '#1a1d21'; pcx.fillRect(0, 0, 32, 512);
      for (let i = 0; i < 12; i++) { pcx.fillStyle = '#07080a'; pcx.fillRect(7, 14 + i * 41, 18, 26); pcx.fillStyle = '#2b3036'; pcx.fillRect(13, 20 + i * 41, 6, 3); pcx.fillRect(13, 31 + i * 41, 6, 3); }
      const pduMat = new T.MeshStandardMaterial({ map: this.canvasTex(pc), metalness: 0.4, roughness: 0.6 });
      for (const sx of [-1, 1]) {
        this.box(g, 0.05, innerH * 0.82, 0.045, sx * (W / 2 - 0.06), y0 + fr + innerH * 0.5, -D / 2 + 0.06, pduMat);
        const led = this.box(g, 0.008, 0.008, 0.003, sx * (W / 2 - 0.06), y0 + fr + innerH * 0.93, -D / 2 + 0.084, new T.MeshBasicMaterial({ color: '#3dff66', toneMapped: false })); led.userData.noShadow = true;
      }
    }
    if (name) { const pl = new T.Mesh(new T.PlaneGeometry(0.2, 0.034), new T.MeshBasicMaterial({ map: this.canvasTex(labelCanvas(name, { w: 384, h: 64, bg: '#0d1117', fg: '#e6edf3', px: 34 })) })); pl.position.set(0, y0 + H - fr / 2, D / 2 + 0.001); g.add(pl); }
    return { g, geo: { W, D, HU, H, yBase: y0 + fr, yTop: y0 + H, zF, sideX: W / 2 - (wall ? 0.028 : 0.085), wall } };
  }
  /* --- Équipement 19" --- */
  buildDevice(cat, dev) {
    const T = THREE, g = new T.Group(), tpl = gabarit(cat), L = facadeLayout(cat), depth = tpl.depth || 0.3, base = cat.visual?.color || '#2a3038';
    const side = this.mat(shade(base, -0.3), 0.55, 0.5);
    const body = new T.Mesh(this.unitBox, [side, side, this.topMat(base, tpl.decor), side, this.facadeMat(cat), side]);
    body.scale.set(FACE_W, L.H, depth); body.position.z = -depth / 2; body.userData.devId = dev?.id || null;
    g.add(body); this.bodies.push(body);
    const earM = this.mat(shade(base, -0.1), 0.6, 0.45), scr = this.mat('#c9ced4', 0.9, 0.3);
    for (const sx of [-1, 1]) {
      this.box(g, 0.0215, L.H, 0.003, sx * (FACE_W / 2 + 0.0107), 0, -0.0015, earM);
      for (const sy of L.hU > 1 ? [-1, 1] : [0]) { const s = new T.Mesh(this.screwGeo || (this.screwGeo = Object.assign(new T.CylinderGeometry(0.0042, 0.0042, 0.002, 10).rotateX(Math.PI / 2), { userData: { keep: true } })), scr); s.position.set(sx * 0.2326, sy * (L.H / 2 - 0.012), 0.001); g.add(s); }
    }
    if (tpl.decor === 'cablemgr') {
      const rg = this.ringGeo || (this.ringGeo = Object.assign(new T.TorusGeometry(0.0155, 0.0024, 6, 16).rotateY(Math.PI / 2), { userData: { keep: true } }));
      for (let i = 0; i < 5; i++) { const r = new T.Mesh(rg, this.mat('#15171a', 0.5, 0.5)); r.position.set(-0.16 + i * 0.08, 0, 0.0155); g.add(r); }
    }
    if (dev) {
      const st = new T.Mesh(new T.PlaneGeometry(0.034, 0.0068), new T.MeshBasicMaterial({ map: this.canvasTex(labelCanvas(dev.hostname, { w: 240, h: 48 })) }));
      st.position.set(-FACE_W / 2 + 0.019, -L.H / 2 + 0.0056, 0.0004); g.add(st);
    }
    return { g, L };
  }
  /* Dessus d'un équipement : tôle avec zone d'aération perforée et étiquette de conformité */
  topMat(base, decor) {
    const key = `top|${base}|${decor === 'patch' || decor === 'cablemgr' ? 'plain' : 'vent'}`;
    if (!this.matCache.has(key)) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d'), col = shade(base, -0.22);
      c.fillStyle = col; c.fillRect(0, 0, 256, 256);
      if (!key.endsWith('plain')) {
        c.fillStyle = 'rgba(0,0,0,.55)';
        for (let y = 18; y < 120; y += 9) for (let x = 20 + ((y / 9) % 2) * 5; x < 236; x += 10) { c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fill(); }
        c.fillStyle = '#e8eaec'; c.fillRect(188, 214, 48, 24); c.fillStyle = '#30353b'; for (let i = 0; i < 3; i++) c.fillRect(192, 219 + i * 6, 22 + (i * 9) % 16, 2);
      }
      c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 2; c.strokeRect(1, 1, 254, 254);
      const m = new THREE.MeshStandardMaterial({ map: this.canvasTex(cv), metalness: 0.55, roughness: 0.5 }); m.userData.keep = true;
      this.matCache.set(key, m);
    }
    return this.matCache.get(key);
  }
  /* Ombres : chaque maillage en porte et en reçoit, sauf les éléments lumineux ou transparents */
  finishScene() {
    this.root.traverse(o => { if (!o.isMesh) return; const off = o.userData.noShadow || o.material?.isMeshBasicMaterial; o.castShadow = !off && !o.userData.noCast; o.receiveShadow = !off; });
    this.renderer.shadowMap.needsUpdate = true; this.dirty = true;
  }
  /* Affiche une baie complète */
  showRack(rackId, keepCam) {
    if (!this.ok) { this.queue = () => this.showRack(rackId); return; }
    const T = THREE, rack = byId(rackId);
    this.clear(); this.kind = 'rack'; this.rackId = rackId; this.echelle();
    const rc = catOf(rack), { g, geo } = this.buildEnclosure(rc, rack.heightU, rack.name);
    this.geo = geo; this.root.add(g); this.addFloor(geo.W * 2.2, geo.D * 1.9, -geo.D / 2 - (geo.wall ? 0.004 : 0.75));
    this.key.target.position.set(0, geo.yBase + geo.H / 2, 0);
    // Recul maximal : un peu moins de deux fois la vue d'ensemble, pour que la baie reste lisible
    this.controls.maxDistance = ((geo.H / 2) / Math.tan(this.camera.fov * Math.PI / 360) * 1.12 + geo.zF) * RECUL_MAX;
    this.centre = new T.Vector3(0, geo.yBase + geo.H / 2 - 0.05, 0);
    const ledPorts = [], plugs = [];
    for (const dev of Store.idx.devByRack.get(rackId) || []) {
      const cat = catOf(dev), { g: dg, L } = this.buildDevice(cat, dev);
      const yc = geo.yBase + (dev.u - 1) * U_M + L.hU * U_M / 2;
      dg.position.set(0, yc, geo.zF); this.root.add(dg);
      this.devGroups.set(dev.id, { g: dg, y: yc, H: L.H, depth: gabarit(cat).depth || 0.3 });
      portsOf(dev.id).forEach((p, i) => {
        const lp = L.ports[i]; if (!lp) return;
        const e = { p, dev, lp, x: lp.x, y: yc + lp.y, z: geo.zF, w: lp.w, h: lp.h };
        this.portIdx.set(p.id, this.ports.length); this.ports.push(e);
        if (p.role !== 'pp') ledPorts.push(e);
        const fc = this.frontCable(p); if (fc) { e.cable = fc; plugs.push(e); }
      });
    }
    this.buildPortMeshes(ledPorts, plugs);
    this.buildCables(plugs);
    this.buildErrors();
    this.refreshColors(); this.applyHighlight(); this.setSelected(this.selId);
    if (!keepCam) this.frameAll(false);
    this.finishScene();
  }
  /* Câble visible en façade : le cordon (et non le lien permanent à l'arrière d'un panneau) */
  frontCable(p) { return cablesOf(p.id).find(c => p.role !== 'pp' || !isPassiveNode(otherEnd(c, p.id))) || null; }
  buildPortMeshes(ledPorts, plugs) {
    const T = THREE, M = new T.Matrix4(), q = new T.Quaternion(), V = (x, y, z) => new T.Vector3(x, y, z), col = new T.Color();
    const n = this.ports.length;
    if (!n) return;
    // Zones de clic et surcouche de couleur
    this.overlay = new T.InstancedMesh(this.unitBox, new T.MeshBasicMaterial({ transparent: true, opacity: 0, toneMapped: false, depthWrite: false }), n);
    this.ports.forEach((e, i) => { M.compose(V(e.x, e.y, e.z + 0.0007), q, V(e.w + 0.0012, e.h + 0.0012, 0.0012)); this.overlay.setMatrixAt(i, M); this.overlay.setColorAt(i, col.set('#000')); });
    this.root.add(this.overlay);
    // LEDs
    this.ledPorts = ledPorts;
    if (ledPorts.length) {
      this.leds = new T.InstancedMesh(this.unitBox, new T.MeshBasicMaterial({ toneMapped: false }), ledPorts.length);
      ledPorts.forEach((e, i) => { M.compose(V(e.x - e.w / 2 + 0.0019, e.y + (e.lp.top ? 1 : -1) * (e.h / 2 + 0.002), e.z + 0.0004), q, V(0.0028, 0.0014, 0.0008)); this.leds.setMatrixAt(i, M); this.leds.setColorAt(i, col.set('#11151a')); e.phase = Math.random() * 10; });
      this.root.add(this.leds);
      // Halo lumineux autour de chaque LED (mélange additif : une LED éteinte n'ajoute rien)
      if (!this.glowTex) { const gc = document.createElement('canvas'); gc.width = gc.height = 64; const g2 = gc.getContext('2d'), gr = g2.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(0.25, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 64, 64); this.glowTex = new T.CanvasTexture(gc); this.glowGeo = Object.assign(new T.PlaneGeometry(1, 1), { userData: { keep: true } }); }
      const gm = new T.MeshBasicMaterial({ map: this.glowTex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }); gm.userData.keep = false;
      this.glow = new T.InstancedMesh(this.glowGeo, gm, ledPorts.length);
      ledPorts.forEach((e, i) => { M.compose(V(e.x - e.w / 2 + 0.0019, e.y + (e.lp.top ? 1 : -1) * (e.h / 2 + 0.002), e.z + 0.0012), q, V(0.013, 0.011, 1)); this.glow.setMatrixAt(i, M); this.glow.setColorAt(i, col.set('#000')); });
      this.glow.userData.noShadow = true; this.root.add(this.glow);
    }
    // Fiches branchées
    if (plugs.length) {
      // Fiche : corps clair (RJ45 translucide ou module SFP métallique), puis manchon à la couleur du cordon
      this.plugs = new T.InstancedMesh(this.unitBox, this.mat('#ffffff', 0.15, 0.3), plugs.length);
      const boots = new T.InstancedMesh(this.unitBox, this.mat('#ffffff', 0.05, 0.7), plugs.length);
      plugs.forEach((e, i) => {
        const sf = e.lp.kind !== 'rj45', cc = e.cable.color || CABLE_TYPES[e.cable.type]?.color || '#3987e5';
        M.compose(V(e.x, e.y, e.z + (sf ? 0.009 : 0.005)), q, V(e.w * 0.84, e.h * 0.76, sf ? 0.018 : 0.010)); this.plugs.setMatrixAt(i, M); this.plugs.setColorAt(i, col.set(sf ? '#b9bfc6' : '#dfe6ea'));
        M.compose(V(e.x, e.y - (sf ? 0 : e.h * 0.06), e.z + (sf ? 0.022 : 0.0145)), q, V(e.w * (sf ? 0.7 : 0.62), e.h * (sf ? 0.6 : 0.56), sf ? 0.010 : 0.010)); boots.setMatrixAt(i, M); boots.setColorAt(i, col.set(cc));
      });
      this.root.add(this.plugs, boots);
    }
  }
  /* Cordons de brassage : un tube par cordon, qui passe par le côté de la baie */
  buildCables(plugs) {
    const T = THREE, grp = this.cableGroup = new T.Group(), geo = this.geo, done = new Set();
    grp.visible = this.cablesOn; this.root.add(grp);
    let k = 0;
    for (const a of plugs) {
      const cab = a.cable; if (done.has(cab.id)) continue; done.add(cab.id);
      const bi = this.portIdx.get(otherEnd(cab, a.p.id)), b = bi != null ? this.ports[bi] : null;
      const j = ((k * 37) % 17) / 17, zo = 0.03 + j * 0.03, fib = CABLE_TYPES[cab.type]?.fiber && cab.type !== 'dac'; k++;
      const side = ((a.x + (b ? b.x : a.x)) >= 0 ? 1 : -1), sx = side * (geo.sideX - j * 0.022);
      const A = new T.Vector3(a.x, a.y, a.z + 0.019), pts = [A, new T.Vector3(a.x, a.y - 0.004, a.z + zo)];
      if (b) {
        const B = new T.Vector3(b.x, b.y, b.z + 0.019);
        if (Math.abs(a.y - b.y) < 0.03 && Math.abs(a.x - b.x) < 0.1) pts.push(new T.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2 - 0.012, a.z + zo + 0.01));
        else pts.push(new T.Vector3(sx, a.y - 0.012, a.z + zo * 0.6), new T.Vector3(sx, b.y + (a.y > b.y ? 0.012 : -0.012), b.z + zo * 0.6));
        pts.push(new T.Vector3(b.x, b.y - 0.004, b.z + zo), B);
      } else {
        // L'autre extrémité est ailleurs : le cordon part par le côté puis vers le haut de la baie
        pts.push(new T.Vector3(sx, a.y + 0.02, a.z + zo * 0.5), new T.Vector3(sx, geo.yTop - 0.06, a.z - 0.02));
      }
      const tube = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts, false, 'catmullrom', 0.25), b ? 26 : 16, fib ? 0.0016 : cab.type === 'dac' ? 0.003 : 0.0027, 7), this.mat(cab.color || CABLE_TYPES[cab.type]?.color || '#3987e5', 0.02, 0.55));
      tube.userData.cabId = cab.id; tube.userData.base = tube.material; grp.add(tube); this.cableMeshes.set(cab.id, tube);
    }
  }
  /* Affiche un objet seul : aperçu d'un modèle du catalogue, ou équipement hors baie */
  showObject(cat, dev = null) {
    if (!this.ok) { this.queue = () => this.showObject(cat, dev); return; }
    const T = THREE, tpl = gabarit(cat);
    this.clear(); this.kind = 'object'; this.rackId = null; this.echelle();
    let size = 0.3, cy = 0.1;
    if (tpl.type === 'enclosure') {
      const { g, geo } = this.buildEnclosure(cat, cat.heightU || 42, cat.model.split(' ').slice(0, 2).join(' '));
      this.root.add(g); this.addFloor(geo.W * 2.2, geo.D * 1.9, -geo.D / 2 - (geo.wall ? 0.004 : 0.75)); size = geo.H * 0.9; cy = geo.yBase + geo.H / 2 - 0.05;
    } else {
      this.addFloor(0.9, 0.9);
      const ped = new T.Mesh(new T.CylinderGeometry(0.36, 0.38, 0.03, 48), this.mat('#161b22', 0.4, 0.5)); ped.position.y = 0.015; this.root.add(ped);
      if (tpl.type === 'facade') {
        const { g, L } = this.buildDevice(cat, dev);
        const yc = 0.03 + L.H / 2 + 0.002; g.position.set(0, yc, (tpl.depth || 0.3) / 2 > 0.3 ? 0.3 : (tpl.depth || 0.3) / 2);
        this.root.add(g);
        // Ports survolables (informations du catalogue)
        const names = portNames(cat); let n = 0;
        for (const grp of cat.ports || []) { const cnt = grp.names ? grp.names.length : grp.count; for (let i = 0; i < cnt; i++, n++) { const lp = L.ports[n]; this.ports.push({ info: { name: names[n], grp }, lp, x: lp.x, y: yc + lp.y, z: g.position.z, w: lp.w, h: lp.h }); } }
        this.buildPortMeshes([], []);
        size = 0.27; cy = yc;
      } else {
        const o = OBJECTS[cat.template] ? OBJECTS[cat.template](this, cat) : OBJECTS.sfp(this, cat);
        o.g.position.y = 0.03; this.root.add(o.g); size = o.size; cy = 0.03 + o.h / 2;
      }
    }
    const dist = size / Math.tan(this.camera.fov * Math.PI / 360) * 0.95;
    this.controls.maxDistance = dist * 3; this.centre = new THREE.Vector3(0, cy, 0);
    this.controls.target.set(0, cy, 0); this.camera.position.set(dist * 0.42, cy + dist * 0.42, dist * 0.82);
    this.controls.autoRotate = !dev && !mouvementReduit(); this.controls.autoRotateSpeed = 1.2;
    this.key.target.position.set(0, cy, 0);
    this.controls.update(); this.finishScene();
  }
  /* --- Couleurs, LEDs, surbrillance --- */
  setMode(m) { this.mode = m; this.refreshColors(); }
  setCables(on) { this.cablesOn = on; if (this.cableGroup) this.cableGroup.visible = on; this.renderer.shadowMap.needsUpdate = true; this.dirty = true; }
  refreshColors() {
    if (!this.overlay) return;
    const col = new THREE.Color();
    this.overlay.material.opacity = this.mode === 'none' ? 0 : 0.86;
    if (this.mode !== 'none') { this.ports.forEach((e, i) => { if (e.p) this.overlay.setColorAt(i, col.set(portModeColor(e.p, this.mode))); }); this.overlay.instanceColor.needsUpdate = true; }
    this.dirty = true;
  }
  updateLeds(t) {
    if (!this.leds) return this.controls?.autoRotate;
    const col = new THREE.Color();
    this.ledPorts.forEach((e, i) => {
      const s = effStatus(e.p);
      let c = '#161b20';
      if (s === 'up') c = Math.random() < 0.22 ? '#0e5a1c' : '#3dff66';
      else if (s === 'error') c = Math.sin(t / 220 + e.phase) > 0 ? '#ff9a1f' : '#4a2b05';
      this.leds.setColorAt(i, col.set(c));
      this.glow?.setColorAt(i, col.set(s === 'up' || s === 'error' ? c : '#000000'));
    });
    this.leds.instanceColor.needsUpdate = true;
    if (this.glow) this.glow.instanceColor.needsUpdate = true;
    return true;
  }
  /* Surbrillance d'un chemin : { nodeSet, cableSet } */
  setHighlight(hl) { this.hl = hl; if (this.ok) this.applyHighlight(); }
  applyHighlight() {
    const T = THREE;
    if (this.hlMesh) { this.root.remove(this.hlMesh); this.hlMesh.material.dispose(); this.hlMesh.dispose(); this.hlMesh = null; }
    this.refreshCables();
    const list = this.hl ? this.ports.filter(e => e.p && this.hl.nodeSet.has(e.p.id)) : [];
    if (list.length) {
      const M = new T.Matrix4(), q = new T.Quaternion();
      this.hlMesh = new T.InstancedMesh(this.frameGeo, new T.MeshBasicMaterial({ color: COL.accent, toneMapped: false, transparent: true, depthTest: false }), list.length);
      list.forEach((e, i) => { M.compose(new T.Vector3(e.x, e.y, e.z + 0.002), q, new T.Vector3(e.w * 1.25, e.h * 1.25, 1)); this.hlMesh.setMatrixAt(i, M); });
      this.hlMesh.renderOrder = 9; this.root.add(this.hlMesh);
    }
    this.dirty = true;
  }
  /* Cadres rouges sur les ports en erreur : visibles à travers les cordons, dans tous les modes */
  buildErrors() {
    const T = THREE, list = this.ports.filter(e => e.p && e.p.role !== 'pp' && effStatus(e.p) === 'error');
    if (!list.length) return;
    const M = new T.Matrix4(), q = new T.Quaternion();
    this.errMesh = new T.InstancedMesh(this.frameGeo, new T.MeshBasicMaterial({ color: COL.crit, toneMapped: false, transparent: true, depthTest: false }), list.length);
    list.forEach((e, i) => { M.compose(new T.Vector3(e.x, e.y, e.z + 0.003), q, new T.Vector3(e.w * 1.7, e.h * 1.7, 1)); this.errMesh.setMatrixAt(i, M); });
    this.errMesh.renderOrder = 8; this.errMesh.userData.noShadow = true; this.root.add(this.errMesh); this.lastErr = 0;
  }
  /* Cordons à garder pleins quand la sélection isole : ceux du port choisi (jusqu'à l'autre bout) ou de l'équipement choisi */
  cordonsGardes() {
    const id = this.selId;
    if (this.portIdx.has(id)) return new Set(segment(id).cables.map(c => c.id));
    if (this.devGroups.has(id)) return new Set(portsOf(id).flatMap(p => cablesOf(p.id).map(c => c.id)));
    return null;
  }
  refreshCables() {
    const garde = this.isoler ? this.cordonsGardes() : null;
    let n = 0;
    for (const [id, m] of this.cableMeshes) {
      const hl = !!this.hl?.cableSet.has(id), fantome = !hl && !!garde && !garde.has(id);
      m.material = hl ? this.hlCableMat : fantome ? this.ghostMat : m.userData.base;
      m.castShadow = !fantome; m.renderOrder = fantome ? 1 : 0;
      if (fantome) n++;
    }
    this.nFantomes = n;
    if (this.renderer) this.renderer.shadowMap.needsUpdate = true;
    this.dirty = true;
  }
  setIsoler(on) { this.isoler = on; this.refreshCables(); }
  /* État lisible de la vue (pour l'interface et les tests) */
  etat() { return { fantomes: this.nFantomes || 0, cordons: this.cableMeshes.size, erreurs: this.errMesh ? this.errMesh.count : 0, isoler: this.isoler }; }
  /* Étiquette HTML accrochée au port choisi : l'interface fournit l'élément et son contenu, la vue le place */
  setLabel(el) { this.labelEl = el; this.placeLabel(); }
  placeLabel() {
    const el = this.labelEl, i = this.portIdx?.get(this.selId);
    if (!el || i == null) return;
    const e = this.ports[i], v = new THREE.Vector3(e.x, e.y + e.h * 0.9, e.z + 0.02).project(this.camera), r = this.renderer.domElement;
    el.classList.toggle('hors', v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05);
    el.style.transform = `translate(${Math.round((v.x + 1) / 2 * r.clientWidth)}px, ${Math.round((1 - v.y) / 2 * r.clientHeight)}px) translate(-50%, -100%) translateY(-14px)`;
  }
  placeFrame(fr, e) { if (!e) { fr.visible = false; return; } fr.position.set(e.x, e.y, e.z + 0.0025); fr.scale.set(e.w, e.h, 1); fr.visible = true; }
  setSelected(id) {
    this.selId = id; if (!this.ok) return;
    if (this.kind === 'room') {
      // Dans une pièce : un cadre autour de l'objet choisi (baie, prise, équipement)
      const z = this.zones.find(c => c.userData.objId === id);
      this.selFrame.visible = false; this.selBox.visible = !!z;
      if (z) { z.updateWorldMatrix(true, false); z.getWorldPosition(this.selBox.position); this.selBox.scale.copy(z.scale); }
      this.dirty = true; return;
    }
    const i = this.portIdx.get(id), dg = this.devGroups.get(id);
    this.placeFrame(this.selFrame, i != null ? this.ports[i] : null);
    this.selBox.visible = !!dg;
    if (dg) { this.selBox.position.set(0, dg.y, this.geo.zF - dg.depth / 2); this.selBox.scale.set(FACE_W + 0.05, dg.H + 0.003, dg.depth + 0.004); }
    this.refreshCables();
  }
  setHover(e) { if (this.hover === e) return; this.hover = e; this.placeFrame(this.hoverFrame, e); this.host.style.cursor = e ? 'pointer' : ''; this.dirty = true; }
  /* --- Souris --- */
  pick(ev) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1), this.camera);
    if (this.kind === 'room') { const z = this.ray.intersectObjects(this.zones, false)[0]; return z ? { objId: z.object.userData.objId, tip: z.object.userData.tip } : null; }
    const hit = this.ray.intersectObjects([this.overlay, ...this.bodies].filter(Boolean), false)[0];
    if (!hit) return null;
    if (hit.object === this.overlay) return { port: this.ports[hit.instanceId] };
    return { devId: hit.object.userData.devId };
  }
  onHover(ev) {
    const h = this.pick(ev);
    if (h?.objId) { this.setHover(null); this.host.style.cursor = 'pointer'; Tip.show(Tip.fmt(h.tip), ev.clientX, ev.clientY); return; }
    if (h?.port) {
      this.setHover(h.port);
      const e = h.port;
      Tip.show(Tip.fmt(e.p ? portTip(e.p, true) : `${e.info.name}|${PORT_KIND[e.info.grp.kind]} · ${PORT_ROLE[e.info.grp.role]}|Débit : ${fmtSpeed(e.info.grp.speed)}${e.info.grp.poe ? '|PoE : oui' : ''}`), ev.clientX, ev.clientY);
    } else {
      this.setHover(null);
      const d = h?.devId && byId(h.devId);
      if (d) { const c = catOf(d); Tip.show(Tip.fmt(`${d.hostname}|${c.brand} ${c.model}|${d.rackId ? `U${d.u}${c.heightU > 1 ? '–' + (d.u + c.heightU - 1) : ''}` : ''}${d.ip ? ' · ' + d.ip : ''}|État : ${DEVICE_STATUS[d.status].label}`), ev.clientX, ev.clientY); this.host.style.cursor = 'pointer'; }
      else Tip.hide();
    }
  }
  onClick(ev) {
    const h = this.pick(ev);
    // Vue 360 : hors d'un objet de NetCarto, un clic mène à l'endroit visé
    if (this.interieur && !h) { this.avancer(ev); return; }
    if (h?.port?.p) this.o.onPort?.(h.port.p.id);
    else if (h?.devId) this.o.onDevice?.(h.devId);
    else if (h?.objId) this.o.onObject?.(h.objId);
  }
  /* --- Caméra --- */
  /* Point de la scène visé à l'écran (x, y en pixels) : la première surface visible sous la souris.
     Sans surface, le point du rayon à la profondeur du centre d'intérêt. */
  pointVise(cx, cy) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((cx - r.left) / r.width * 2 - 1, -(cy - r.top) / r.height * 2 + 1), this.camera);
    const visible = o => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
    const plein = o => { const m = [].concat(o.material || [])[0]; return o.isMesh && m && !(m.transparent && m.opacity < 0.3); };
    const hit = this.ray.intersectObjects(this.root.children, true).find(h => plein(h.object) && visible(h.object));
    if (hit) return hit.point.clone();
    const rayon = this.ray.ray, d = this.controls.target.clone().sub(rayon.origin).dot(rayon.direction);
    return rayon.at(Math.max(d, 0.3), new THREE.Vector3());
  }
  /* Molette ou pavé tactile. L'amplitude suit le mouvement : un cran de molette fait environ 10 %,
     et les nombreux petits mouvements d'un pavé tactile s'additionnent au lieu de compter chacun pour un cran. */
  onWheel(e) {
    // Vue 360 : la molette change le champ de vision, on ne se déplace pas
    if (this.ok && this.interieur) { e.preventDefault(); e.stopPropagation(); Tip.hide(); const d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1); if (d) this.champ(Math.exp(clamp(d, -300, 300) * 0.001)); return; }
    if (!this.ok || !this.controls.enableZoom) return;
    e.preventDefault(); e.stopPropagation(); Tip.hide();
    let d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1);
    if (e.ctrlKey) d *= 8;   // pincement sur un pavé tactile : le navigateur l'envoie comme une molette avec Ctrl, en petites valeurs
    if (!d) return;
    // Le point visé est gardé tant que la souris ne bouge pas : le zoom ne dérive pas pendant un même geste
    const a = this.ancreZoom, t = performance.now();
    const ancre = a && t - a.t < 400 && Math.hypot(e.clientX - a.x, e.clientY - a.y) < 4 ? a : { x: e.clientX, y: e.clientY, P: this.pointVise(e.clientX, e.clientY) };
    ancre.t = t; this.ancreZoom = ancre;
    this.zoomVers(ancre.P, Math.exp(clamp(d, -300, 300) * 0.001 * this.controls.zoomSpeed));
  }
  /* Rapproche (k < 1) ou éloigne (k > 1) la caméra du point P, qui reste à la même place à l'écran.
     Butées : jamais plus près que ZOOM_PRES de P, donc jamais à travers une façade ; jamais plus loin que le recul maximal. */
  zoomVers(P, k) {
    const ct = this.controls, cam = this.camera, dP = cam.position.distanceTo(P), D = cam.position.distanceTo(ct.target);
    if (!(dP > 1e-4) || !(D > 1e-4)) return;
    ct.autoRotate = false; this.anim = null;
    if (k < 1) k = Math.max(k, Math.min(1, Math.max(ZOOM_PRES / dP, ct.minDistance / D))); else k = Math.min(k, Math.max(1, ct.maxDistance / D));
    if (k === 1) return;
    cam.position.sub(P).multiplyScalar(k).add(P); ct.target.sub(P).multiplyScalar(k).add(P);
    // En reculant, la vue revient peu à peu vers le centre de la scène : au recul maximal, on retrouve la vue d'ensemble
    if (k > 1 && this.centre) { const f = clamp((D * k - D) / Math.max(ct.maxDistance - D, 1e-6), 0, 1), dep = this.centre.clone().sub(ct.target).multiplyScalar(f); ct.target.add(dep); cam.position.add(dep); }
    ct.update(); this.dirty = true;
  }
  /* La caméra ne reste jamais à l'intérieur de la baie (rotation serrée, pincement sur un écran tactile) : elle ressort par la face la plus proche */
  garderDehors() {
    const g = this.geo, c = this.camera.position, m = 0.06;
    if (this.kind !== 'rack' || !g || this.anim) return;
    const dedans = [['x', 1, g.W / 2 + m - c.x], ['x', -1, c.x + g.W / 2 + m], ['z', 1, g.zF + m - c.z], ['z', -1, c.z + g.D / 2 + m], ['y', 1, g.yTop + m - c.y]];
    if (c.y < 0 || dedans.some(f => f[2] <= 0)) return;
    const [axe, sens, prof] = dedans.reduce((a, b) => b[2] < a[2] ? b : a);
    c[axe] += sens * prof; this.controls.update(); this.dirty = true;
  }
  /* Solde l'élan laissé par un glissement : les contrôles continuent de tourner quelques images après le geste.
     Sans cela, un déplacement décidé juste après (clic sur le sol, flèche, recentrage) partirait d'un regard qui bouge encore,
     et d'autant plus longtemps que la machine affiche peu d'images par seconde. */
  figer() { const ct = this.controls; if (!ct.enableDamping) return; ct.enableDamping = false; ct.update(); ct.enableDamping = true; }
  flyTo(pos, target, animate = true) {
    this.figer();
    if (!animate || mouvementReduit()) { this.anim = { p1: pos, q1: target }; this.finirAnim(); return; }
    this.anim = { t0: performance.now(), p0: this.camera.position.clone(), q0: this.controls.target.clone(), p1: pos, q1: target };
  }
  stepAnim(t) {
    const a = this.anim, k = clamp((t - a.t0) / 450, 0, 1), e = k * k * (3 - 2 * k);
    this.camera.position.lerpVectors(a.p0, a.p1, e); this.controls.target.lerpVectors(a.q0, a.q1, e);
    this.dirty = true; if (k >= 1) this.finirAnim();
  }
  /* Mène le déplacement en cours à son terme, puis applique ce qui attendait la fin (les butées de la vue 360) */
  finirAnim() {
    const a = this.anim, suite = this.apresAnim; this.anim = null; this.apresAnim = null;
    if (a) { this.camera.position.copy(a.p1); this.controls.target.copy(a.q1); }
    this.controls.update(); suite?.(); this.dirty = true;
  }
  /* --- Vue 360 d'une pièce : la caméra est dans la pièce, à hauteur d'yeux ---
     On regarde autour de soi en glissant, on se rend à un endroit d'un clic sur le sol. La vue d'ensemble n'est pas touchée :
     en sortant, on la retrouve telle qu'on l'avait laissée (coupe comprise). */
  entrerInterieur(garder = false) {
    if (!this.ok || this.kind !== 'room' || !this.limites) return;
    const ct = this.controls, cam = this.camera, { W, D, H } = this.limites;
    if (!this.interieur) this.avantInterieur = { coupe: this.coupe, near: cam.near };
    this.interieur = true; this.yeux = Math.min(YEUX, H - 0.25);
    this.setCoupe(false); this.eclairer(); this.nommer();
    cam.fov = this.champ360 || CHAMP_360; cam.near = 0.03; cam.updateProjectionMatrix();
    // Pendant le trajet, aucune butée ; à l'arrivée, la caméra reste à RAYON_360 de son point de visée, sans se retourner
    Object.assign(ct, { enableZoom: false, enablePan: false, rotateSpeed: -0.4, minDistance: 0.001, maxDistance: 1e3, minPolarAngle: 0, maxPolarAngle: Math.PI });
    this.apresAnim = () => { Object.assign(ct, { minDistance: RAYON_360, maxDistance: RAYON_360, minPolarAngle: Math.PI * 0.12, maxPolarAngle: Math.PI * 0.88 }); ct.update(); };
    const dedans = garder && Math.abs(cam.position.x) < W / 2 && Math.abs(cam.position.z) < D / 2 && Math.abs(cam.position.y - this.yeux) < 0.05;
    // Au départ : au milieu de la pièce, le regard dans le sens de sa plus grande longueur
    const pos = dedans ? cam.position.clone() : new THREE.Vector3(0, this.yeux, 0);
    const dir = dedans ? ct.target.clone().sub(cam.position).normalize() : D >= W ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(-1, 0, 0);
    this.flyTo(pos, pos.clone().addScaledVector(dir, RAYON_360), !dedans);
  }
  sortirInterieur() {
    if (!this.interieur) return;
    const ct = this.controls, cam = this.camera, a = this.avantInterieur || {};
    if (this.anim) this.finirAnim();
    this.interieur = false; this.apresAnim = null; this.champ360 = cam.fov; this.eclairer(); this.nommer();
    cam.fov = CHAMP; if (a.near) cam.near = a.near; cam.updateProjectionMatrix();
    Object.assign(ct, { enableZoom: true, enablePan: true, rotateSpeed: 1, minDistance: 0.12, maxDistance: this.reculMax || 9, minPolarAngle: 0, maxPolarAngle: Math.PI * 0.55 });
    this.setCoupe(a.coupe ?? true);
    if (this.vueEnsemble) this.flyTo(this.vueEnsemble.pos.clone(), this.vueEnsemble.cible.clone());
  }
  /* Direction du regard, et son cap à plat */
  regard() { return this.controls.target.clone().sub(this.camera.position).normalize(); }
  /* Tourne le regard vers une direction du sol (dx, dz), en gardant la hauteur du regard si dy n'est pas donné */
  regarderVers(dx, dz, dy = 0) {
    if (!this.interieur || !(Math.hypot(dx, dz) > 1e-6)) return;
    if (this.anim) this.finirAnim();
    this.figer();
    const d = new THREE.Vector3(dx, 0, dz).normalize(); d.y = dy; d.normalize();
    this.controls.target.copy(this.camera.position).addScaledVector(d, RAYON_360); this.controls.update(); this.dirty = true;
  }
  /* Tourne le regard sur place, d'un angle en radians (positif : vers la gauche) */
  tourner(angle) { this.figer(); const d = this.regard(), c = Math.cos(angle), s = Math.sin(angle), plat = Math.hypot(d.x, d.z) || 1; this.regarderVers(d.x * c + d.z * s, -d.x * s + d.z * c, d.y / plat); }
  /* Se rend au point (x, z) du sol, ramené dans la pièce à MARGE_360 des murs ; le regard garde sa direction */
  allerA(x, z, animate = true) {
    if (!this.interieur) return;
    if (this.anim) this.finirAnim();
    this.figer();
    const { W, D } = this.limites, mx = Math.max(0, W / 2 - MARGE_360), mz = Math.max(0, D / 2 - MARGE_360), d = this.regard();
    const pos = new THREE.Vector3(clamp(x, -mx, mx), this.yeux, clamp(z, -mz, mz));
    this.flyTo(pos, pos.clone().addScaledVector(d, RAYON_360), animate);
  }
  /* Un pas en avant (d > 0) ou en arrière, dans la direction du regard */
  pas(d) { const r = this.regard(), plat = Math.hypot(r.x, r.z); if (plat > 1e-6) this.allerA(this.camera.position.x + r.x / plat * d, this.camera.position.z + r.z / plat * d); }
  /* Élargit (k > 1) ou resserre le champ de vision */
  champ(k) { this.camera.fov = clamp(this.camera.fov * k, 30, 85); this.camera.updateProjectionMatrix(); this.dirty = true; }
  /* Clic dans la vue 360 : sur le sol, on s'y rend ; sur un mur ou un meuble, on s'en approche sans y entrer */
  avancer(ev) {
    this.figer(); this.camera.updateMatrixWorld();
    const r = this.renderer.domElement.getBoundingClientRect(), cam = this.camera.position;
    this.ray.setFromCamera(new THREE.Vector2((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1), this.camera);
    const plein = o => { const m = [].concat(o.material || [])[0]; return o.isMesh && m && m.visible !== false && !(m.transparent && m.opacity < 0.3); };
    const P = this.ray.intersectObjects(this.root.children, true).find(h => plein(h.object))?.point;
    if (!P) return;
    if (P.y <= 0.12) { this.allerA(P.x, P.z); return; }
    const dx = P.x - cam.x, dz = P.z - cam.z, d = Math.hypot(dx, dz);
    if (d > 1) this.allerA(P.x - dx / d * 0.8, P.z - dz / d * 0.8);
  }
  frameAll(animate = true) {
    // Vue 360 : « recentrer » ramène au milieu de la pièce
    if (this.interieur) { this.entrerInterieur(); return; }
    if (this.kind === 'room' && this.vueEnsemble) { this.flyTo(this.vueEnsemble.pos.clone(), this.vueEnsemble.cible.clone(), animate); return; }
    const g = this.geo; if (!g) return;
    const yc = g.yBase + g.H / 2 - 0.05, dist = (g.H / 2) / Math.tan(this.camera.fov * Math.PI / 360) * 1.12;
    this.flyTo(new THREE.Vector3(dist * 0.3, yc + dist * 0.08, g.zF + dist * 0.95), new THREE.Vector3(0, yc, 0), animate);
  }
  /* Vue de face, bien droite : sur le port ou l'équipement choisi, sinon sur toute la baie */
  face() {
    const g = this.geo; if (!g) return;
    const i = this.portIdx.get(this.selId), dg = this.devGroups.get(this.selId), V = (x, y, z) => new THREE.Vector3(x, y, z);
    if (i != null) { const e = this.ports[i]; this.flyTo(V(0, e.y, g.zF + 0.62), V(0, e.y, g.zF)); }
    else if (dg) this.flyTo(V(0, dg.y, g.zF + 0.9), V(0, dg.y, g.zF));
    else { const yc = g.yBase + g.H / 2, dist = (g.H / 2) / Math.tan(this.camera.fov * Math.PI / 360) * 1.1; this.flyTo(V(0, yc, g.zF + dist), V(0, yc, 0)); }
  }
  /* Rapproche la caméra d'un équipement ou d'un port de la baie affichée */
  focus(id) {
    const i = this.portIdx.get(id), dg = this.devGroups.get(id), g = this.geo;
    if (i != null) { const e = this.ports[i]; this.flyTo(new THREE.Vector3(e.x * 0.7 + 0.05, e.y + 0.06, g.zF + 0.5), new THREE.Vector3(e.x, e.y, g.zF)); }
    else if (dg) this.flyTo(new THREE.Vector3(0.18, dg.y + 0.14, g.zF + 1.2), new THREE.Vector3(0, dg.y, g.zF));
    else this.frameAll();
  }
}

export { Viewer3D };
