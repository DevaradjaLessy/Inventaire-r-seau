/* Moteur 3D — objets autonomes en géométrie procédurale (borne, téléphone, caméra, imprimantes, boîtier, prise, module SFP, cordon). */
import { sansHeritage } from '../config.js';
import { shade } from '../utils.js';
import { THREE } from './three.js';
import { labelCanvas } from './facades.js';

/* ---------- Objets autonomes (géométrie procédurale) ----------
   Chaque fonction renvoie { g: groupe posé sur y = 0, h: hauteur, size: rayon de cadrage } */
function roundedSlab(T, w, d, h, r) {
  const s = new T.Shape(), x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const b = Math.min(h * 0.25, 0.004);
  const g = new T.ExtrudeGeometry(s, { depth: h - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 8 });
  g.rotateX(-Math.PI / 2); g.translate(0, b, 0);
  return g;
}
const OBJECTS = {
  ap(v, cat) {
    const T = THREE, g = new T.Group(), col = cat.visual?.color || '#f1f2f3';
    const body = new T.Mesh(roundedSlab(T, 0.22, 0.22, 0.04, 0.045), v.mat(col, 0.05, 0.42)); g.add(body);
    const plate = new T.Mesh(roundedSlab(T, 0.17, 0.17, 0.006, 0.03), v.mat(shade(col, -0.05), 0.05, 0.35)); plate.position.y = 0.038; g.add(plate);
    const led = new T.Mesh(new T.CylinderGeometry(0.006, 0.006, 0.002, 16), new T.MeshBasicMaterial({ color: '#3dff66', toneMapped: false })); led.position.set(0, 0.0455, 0.06); g.add(led);
    const lg = new T.Mesh(new T.PlaneGeometry(0.09, 0.022), new T.MeshBasicMaterial({ map: v.canvasTex(labelCanvas(cat.visual?.logo || cat.brand, { w: 256, h: 64, bg: shade(col, -0.05), fg: cat.visual?.accent || '#555', px: 34 })) })); lg.rotation.x = -Math.PI / 2; lg.position.set(0, 0.0445, -0.01); g.add(lg);
    return { g, h: 0.045, size: 0.19 };
  },
  phone(v, cat) {
    const T = THREE, g = new T.Group(), col = cat.visual?.color || '#2a2d31', m = v.mat(col, 0.1, 0.5);
    // Corps incliné : profil extrudé
    const s = new T.Shape(); s.moveTo(-0.09, 0); s.lineTo(0.09, 0); s.lineTo(0.09, 0.02); s.lineTo(-0.07, 0.095); s.lineTo(-0.09, 0.085); s.closePath();
    const bg = new T.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2 }); bg.translate(0, 0, -0.1); bg.rotateY(-Math.PI / 2);
    g.add(new T.Mesh(bg, m));
    const ang = Math.atan2(0.075, 0.16), tilt = new T.Group(); tilt.position.set(0, 0.0605, 0.01); tilt.rotation.x = -Math.PI / 2 + ang; g.add(tilt);
    // Écran
    const sc = document.createElement('canvas'); sc.width = 256; sc.height = 160; const c = sc.getContext('2d');
    const gr = c.createLinearGradient(0, 0, 0, 160); gr.addColorStop(0, '#16335c'); gr.addColorStop(1, '#0a1a33'); c.fillStyle = gr; c.fillRect(0, 0, 256, 160);
    c.fillStyle = '#dbe9ff'; c.font = '700 30px system-ui'; c.fillText('10:42', 14, 40); c.font = '16px system-ui'; c.fillStyle = '#9fc0ee'; c.fillText('Poste 4217 (fictif)', 14, 68);
    for (let i = 0; i < 4; i++) { c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(14, 86 + i * 18, 228, 12); }
    const scr = new T.Mesh(new T.PlaneGeometry(0.085, 0.053), new T.MeshBasicMaterial({ map: v.canvasTex(sc) })); scr.position.set(0.035, 0.045, 0.004); tilt.add(scr);
    const bez = new T.Mesh(new T.PlaneGeometry(0.095, 0.063), v.mat('#050607', 0.2, 0.3)); bez.position.set(0.035, 0.045, 0.0035); tilt.add(bez);
    // Clavier
    for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) { const key = v.box(tilt, 0.016, 0.011, 0.004, 0.012 + k * 0.022, -0.012 - r * 0.016, 0.004, v.mat('#40454c', 0.1, 0.6)); key.userData.k = 1; }
    // Combiné
    const hs = new T.Mesh(roundedSlab(T, 0.045, 0.19, 0.026, 0.018), v.mat(shade(col, -0.15), 0.1, 0.45)); hs.rotation.x = Math.PI / 2; hs.position.set(-0.062, 0.01, 0.018); tilt.add(hs);
    return { g, h: 0.1, size: 0.17 };
  },
  camera(v, cat) {
    const T = THREE, g = new T.Group(), col = cat.visual?.color || '#f0f0ee';
    const base = new T.Mesh(new T.CylinderGeometry(0.075, 0.078, 0.035, 40), v.mat(col, 0.05, 0.45)); base.position.y = 0.0175; g.add(base);
    const ring = new T.Mesh(new T.CylinderGeometry(0.066, 0.075, 0.012, 40), v.mat(shade(col, -0.08), 0.05, 0.4)); ring.position.y = 0.041; g.add(ring);
    const inner = new T.Mesh(new T.SphereGeometry(0.05, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), v.mat('#0b0c0e', 0.3, 0.4)); inner.position.y = 0.045; g.add(inner);
    const lens = new T.Mesh(new T.CylinderGeometry(0.014, 0.016, 0.02, 20), v.mat('#15181c', 0.8, 0.2)); lens.position.set(0, 0.078, 0.03); lens.rotation.x = 0.9; g.add(lens);
    const glass = new T.Mesh(new T.SphereGeometry(0.063, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new T.MeshPhysicalMaterial({ color: '#20262c', metalness: 0, roughness: 0.05, transparent: true, opacity: 0.38 })); glass.position.y = 0.045; g.add(glass);
    return { g, h: 0.11, size: 0.15 };
  },
  /* Imprimante multifonction au sol : meuble à bacs, corps, sortie papier, scanner et son chargeur, pupitre */
  printer(v, cat) {
    const T = THREE, g = new T.Group(), col = cat.visual?.color || '#e6e8ea', clair = v.mat(col, 0.05, 0.5), sombre = v.mat('#23272c', 0.1, 0.6), gris = v.mat(shade(col, -0.12), 0.05, 0.5);
    v.box(g, 0.56, 0.48, 0.54, 0, 0.26, 0, clair);                                          // meuble à bacs, sur roulettes
    for (const [x, z] of [[-0.23, -0.22], [0.23, -0.22], [-0.23, 0.22], [0.23, 0.22]]) v.box(g, 0.05, 0.02, 0.05, x, 0.01, z, sombre);
    for (const y of [0.14, 0.3]) { v.box(g, 0.5, 0.004, 0.004, 0, y + 0.075, 0.271, sombre); v.box(g, 0.12, 0.018, 0.012, 0, y, 0.274, gris); }   // deux bacs et leurs poignées
    v.box(g, 0.56, 0.24, 0.54, 0, 0.62, 0, clair);                                          // corps
    v.box(g, 0.44, 0.07, 0.4, -0.03, 0.775, 0.03, sombre);                                  // sortie papier, en creux
    v.box(g, 0.3, 0.004, 0.22, -0.03, 0.745, 0.04, v.mat('#fbfbf8', 0, 0.9));               // feuilles sorties
    v.box(g, 0.08, 0.07, 0.54, 0.24, 0.775, 0, clair); v.box(g, 0.48, 0.07, 0.1, -0.04, 0.775, -0.22, clair);   // montants autour de la sortie
    v.box(g, 0.58, 0.07, 0.56, 0, 0.845, 0, gris);                                          // scanner
    v.box(g, 0.5, 0.06, 0.38, -0.02, 0.91, -0.06, clair);                                   // chargeur de documents
    v.box(g, 0.34, 0.008, 0.2, -0.04, 0.944, -0.05, gris);
    // Pupitre incliné, à droite, et son écran
    const pupitre = new T.Group(); pupitre.position.set(0.17, 0.9, 0.24); pupitre.rotation.x = -0.9; g.add(pupitre);
    v.box(pupitre, 0.2, 0.012, 0.11, 0, 0, 0, sombre);
    const ecran = new T.Mesh(new T.PlaneGeometry(0.12, 0.075), new T.MeshBasicMaterial({ color: '#2f6fb0', toneMapped: false })); ecran.rotation.x = -Math.PI / 2; ecran.position.set(-0.03, 0.0065, 0); pupitre.add(ecran);
    const led = new T.Mesh(new T.CylinderGeometry(0.006, 0.006, 0.002, 16), new T.MeshBasicMaterial({ color: '#3dff66', toneMapped: false })); led.position.set(0.075, 0.0065, 0.03); pupitre.add(led);
    // Marque, en façade
    const lg = new T.Mesh(new T.PlaneGeometry(0.2, 0.05), new T.MeshBasicMaterial({ map: v.canvasTex(labelCanvas(cat.visual?.logo || cat.brand, { w: 256, h: 64, bg: col, fg: cat.visual?.accent || '#555', px: 34 })) })); lg.position.set(-0.14, 0.66, 0.2705); g.add(lg);
    return { g, h: 0.95, size: 0.9 };
  },
  /* Imprimante de bureau : corps, bac en bas, sortie sur le dessus */
  deskprinter(v, cat) {
    const T = THREE, g = new T.Group(), col = cat.visual?.color || '#e6e8ea', clair = v.mat(col, 0.05, 0.5), sombre = v.mat('#23272c', 0.1, 0.6);
    g.add(new T.Mesh(roundedSlab(T, 0.38, 0.36, 0.24, 0.03), clair));
    v.box(g, 0.32, 0.004, 0.004, 0, 0.06, 0.181, sombre); v.box(g, 0.1, 0.014, 0.01, 0, 0.035, 0.184, v.mat(shade(col, -0.12), 0.05, 0.5));   // bac
    v.box(g, 0.28, 0.02, 0.2, 0, 0.235, 0.01, sombre);                                      // sortie sur le dessus
    v.box(g, 0.24, 0.004, 0.16, 0, 0.238, 0.03, v.mat('#fbfbf8', 0, 0.9));
    v.box(g, 0.09, 0.03, 0.006, 0.12, 0.17, 0.182, sombre);                                 // petit écran
    const led = new T.Mesh(new T.CylinderGeometry(0.005, 0.005, 0.002, 16), new T.MeshBasicMaterial({ color: '#3dff66', toneMapped: false })); led.rotation.x = Math.PI / 2; led.position.set(0.15, 0.125, 0.182); g.add(led);
    const lg = new T.Mesh(new T.PlaneGeometry(0.14, 0.035), new T.MeshBasicMaterial({ map: v.canvasTex(labelCanvas(cat.visual?.logo || cat.brand, { w: 256, h: 64, bg: col, fg: cat.visual?.accent || '#555', px: 34 })) })); lg.position.set(-0.09, 0.17, 0.1815); g.add(lg);
    return { g, h: 0.25, size: 0.36 };
  },
  /* Boîtier simple : pour tout matériel qui n'a pas sa forme ici (passerelle, convertisseur, lecteur…) */
  box(v, cat) {
    const T = THREE, g = new T.Group(), col = cat.visual?.color || '#2a3038';
    g.add(new T.Mesh(roundedSlab(T, 0.24, 0.16, 0.045, 0.012), v.mat(col, 0.15, 0.5)));
    const lg = new T.Mesh(new T.PlaneGeometry(0.13, 0.032), new T.MeshBasicMaterial({ map: v.canvasTex(labelCanvas(cat.visual?.logo || cat.brand, { w: 256, h: 64, bg: col, fg: cat.visual?.accent || '#cfd6dd', px: 34 })) })); lg.rotation.x = -Math.PI / 2; lg.position.set(-0.03, 0.0455, 0.03); g.add(lg);
    const led = new T.Mesh(new T.CylinderGeometry(0.004, 0.004, 0.002, 12), new T.MeshBasicMaterial({ color: '#3dff66', toneMapped: false })); led.position.set(0.09, 0.0455, 0.055); g.add(led);
    return { g, h: 0.05, size: 0.2 };
  },
  outlet(v, cat) {
    const T = THREE, g = new T.Group(), up = new T.Group(); up.rotation.x = -Math.PI / 2 + 1.15; up.position.y = 0.045; g.add(up);
    up.add(new T.Mesh(roundedSlab(T, 0.086, 0.086, 0.011, 0.008).rotateX(Math.PI / 2), v.mat(cat.visual?.color || '#eceeef', 0.02, 0.5)));
    v.box(up, 0.05, 0.05, 0.003, 0, 0, 0.012, v.mat('#dfe2e4', 0.02, 0.5));
    v.box(up, 0.0125, 0.0105, 0.002, 0, -0.004, 0.0142, v.mat('#050607', 0.2, 0.5));
    v.box(up, 0.03, 0.007, 0.0006, 0, 0.012, 0.0138, v.mat('#ffffff', 0, 0.8));
    return { g, h: 0.09, size: 0.085 };
  },
  sfp(v, cat) {
    const g = new THREE.Group(), y = 0.006;
    v.box(g, 0.0135, 0.0085, 0.056, 0, y, 0, v.mat('#b9bec4', 0.9, 0.3));
    v.box(g, 0.014, 0.0098, 0.012, 0, y, 0.031, v.mat('#22262b', 0.3, 0.5));
    v.box(g, 0.0045, 0.0045, 0.002, -0.0032, y, 0.0372, v.mat('#050607', 0.2, 0.5)); v.box(g, 0.0045, 0.0045, 0.002, 0.0032, y, 0.0372, v.mat('#050607', 0.2, 0.5));
    v.box(g, 0.0145, 0.0012, 0.014, 0, y + 0.0054, 0.03, v.mat(cat.visual?.accent || '#d8cbb0', 0.4, 0.4));
    return { g, h: 0.012, size: 0.04 };
  },
  cable(v, cat) {
    const T = THREE, g = new T.Group(), m = v.mat(cat.visual?.color || '#3987e5', 0.05, 0.55);
    for (let i = 0; i < 4; i++) { const t = new T.Mesh(new T.TorusGeometry(0.06 + (i % 2) * 0.004, 0.0032, 8, 48), m); t.rotation.x = Math.PI / 2; t.position.y = 0.004 + i * 0.0062; g.add(t); }
    v.box(g, 0.012, 0.008, 0.022, 0.066, 0.006, 0.02, v.mat('#e9ecef', 0.1, 0.4)); v.box(g, 0.012, 0.008, 0.022, 0.062, 0.02, -0.024, v.mat('#e9ecef', 0.1, 0.4));
    return { g, h: 0.03, size: 0.085 };
  },
};
sansHeritage(OBJECTS);

export { OBJECTS };
