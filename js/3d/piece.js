/* Moteur 3D — scène d'une pièce : son sol, ses murs (ou le fichier 3D importé pour elle), puis ce que NetCarto y connaît,
   à sa place réelle : baies, prises murales, équipements hors baie. Chaque objet de NetCarto se survole et se choisit.

   Repère de la pièce : l'origine est son coin en haut à gauche, au sol ; X vers la droite du plan, Z vers le bas du plan, Y vers le haut.
   C'est le repère du fichier 3D (services/modele-obj.js) et celui des positions du plan : aucun calcul ne les sépare. */
import { DEVICE_STATUS, OUTLET_USAGE, sansHeritage } from '../config.js';
import { Store } from '../store.js';
import { fourni } from '../services/bibliotheque.js';
import { byId, catOf } from '../services/requetes.js';
import { outletInfo, STATE_COL, STATE_LABEL } from '../services/cablage.js';
import { lireObj } from '../services/modele-obj.js';
import { THREE } from './three.js';
import { gabarit } from './facades.js';
import { OBJECTS } from './objets.js';

const HAUTEUR = 2.7;    // hauteur sous plafond quand l'étage n'en donne pas (m)
const COUPE = 1.2;      // hauteur de la vue en coupe (m) : murs et mobilier sont coupés là, pour voir dans la pièce
const MUR = 0.1;        // épaisseur des murs dessinés quand la pièce n'a pas de fichier 3D (m)
/* Matières d'un fichier 3D → [couleur en thème sombre, couleur en thème clair, métal, rugosité, réglages en plus] */
const MATIERES_3D = {
  mur: ['#3a4844', '#dfe5e1', 0, 0.92], sol: ['#2b3431', '#aab6ae', 0, 0.9], bois: ['#8a6a48', '#b98f62', 0, 0.7], metal: ['#69757f', '#9aa5ad', 0.7, 0.4],
  verre: ['#7fb5c9', '#a9d3e2', 0, 0.1, { transparent: true, opacity: 0.35, depthWrite: false }], tissu: ['#3f5a6b', '#5f7f93', 0, 0.95], plastique: ['#4a5159', '#d7dbde', 0.1, 0.6],
  plante: ['#2f7d4a', '#3f9a5d', 0, 0.9], sombre: ['#14181c', '#2a2f35', 0.2, 0.5], clair: ['#d9dee2', '#ffffff', 0, 0.8],
};
/* Hauteur de pose d'un équipement hors baie, selon le montage de son modèle (m) */
const POSE = { desk: 0.74, wall: 1.5, floor: 0 };
sansHeritage(MATIERES_3D, POSE);

/* Tourne la façade d'un objet vers l'intérieur de la pièce : dos au mur le plus proche */
function versInterieur(x, z, W, D) {
  const d = [[z, 0], [D - z, Math.PI], [x, Math.PI / 2], [W - x, -Math.PI / 2]];
  return d.reduce((a, b) => (b[0] < a[0] ? b : a))[1];
}

/* Construit la scène de la pièce dans la visionneuse v. keepCam : la caméra reste où l'utilisateur l'a mise. */
function montrerPiece(v, roomId, keepCam = false) {
  const T = THREE, room = byId(roomId), floor = byId(room.floorId), I = Store.idx;
  const W = room.w, D = room.h, H = Number.isFinite(floor.ceiling) ? floor.ceiling : HAUTEUR, clair = document.documentElement.dataset.theme === 'light';
  v.clear(); v.kind = 'room'; v.rackId = null; v.geo = null; v.roomId = roomId; v.limites = { W, D, H };
  v.echelle(Math.max(W, D) * 0.75 + H);
  v.addFloor(W * 1.3, D * 1.3);
  const g = new T.Group(); g.position.set(-W / 2, 0, -D / 2); v.root.add(g);
  // Vue en coupe : un plan horizontal coupe les murs et le mobilier. Les objets de NetCarto, eux, restent entiers.
  v.planCoupe = v.planCoupe || new T.Plane(new T.Vector3(0, -1, 0), COUPE);
  v.matsCoupe = [];
  const matiere = nom => {
    const [sombre, claire, metal, rugosite, extra] = MATIERES_3D[nom] || MATIERES_3D.mur;
    const m = new T.MeshStandardMaterial({ color: clair ? claire : sombre, metalness: metal, roughness: rugosite, side: T.DoubleSide, clippingPlanes: v.coupe ? [v.planCoupe] : [], clipShadows: true, ...(extra || {}) });
    v.matsCoupe.push(m); return m;
  };
  const dalle = v.box(g, W, 0.02, D, W / 2, 0.01, D / 2, new T.MeshStandardMaterial({ color: clair ? MATIERES_3D.sol[1] : MATIERES_3D.sol[0], metalness: 0, roughness: 0.9 })); dalle.userData.noCast = true;
  // Plafond : il ne se voit que du dessous, donc de l'intérieur (vue 360) ; vu d'en haut, il laisse voir la pièce.
  // Aucune lumière ne vient d'en bas : il porte sa propre clarté, sinon il serait noir.
  const plafond = new T.Mesh(new T.PlaneGeometry(W, D).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: clair ? '#f4f6f4' : '#55625e', emissive: clair ? '#f4f6f4' : '#55625e', emissiveIntensity: clair ? 0.45 : 0.6, metalness: 0, roughness: 0.95 }));
  plafond.position.set(W / 2, H, D / 2); plafond.userData.noShadow = true; g.add(plafond);
  // Le fichier 3D de la pièce, s'il existe ; sinon quatre murs simples à ses dimensions
  const lu = room.model3d ? lireObj(room.model3d) : null;
  v.modele = lu?.modele ? { triangles: lu.modele.triangles, objets: lu.modele.objets.length } : null;
  if (lu?.modele) {
    for (const grp of lu.modele.groupes) {
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(grp.positions, 3)); geo.computeVertexNormals();
      g.add(new T.Mesh(geo, matiere(grp.matiere)));
    }
  } else {
    const m = matiere('mur');
    for (const [l, p, x, z] of [[W, MUR, W / 2, MUR / 2], [W, MUR, W / 2, D - MUR / 2], [MUR, D - 2 * MUR, MUR / 2, D / 2], [MUR, D - 2 * MUR, W - MUR / 2, D / 2]]) v.box(g, l, H, p, x, H / 2, z, m);
  }
  /* Zone de survol et de clic d'un objet de NetCarto : une boîte invisible autour de lui */
  v.zoneMat = v.zoneMat || Object.assign(new T.MeshBasicMaterial({ visible: false }), { userData: { keep: true } });
  const zone = (id, x, y, z, l, h, p, tip) => { const c = new T.Mesh(v.unitBox, v.zoneMat); c.scale.set(l, h, p); c.position.set(x, y, z); c.userData = { objId: id, tip, noShadow: true }; g.add(c); v.zones.push(c); };
  /* Repère coloré au-dessus (ou au-dessous) d'un petit objet : sans lui, une prise de huit centimètres ne se voit pas dans une pièce */
  v.repereGeo = v.repereGeo || Object.assign(new T.SphereGeometry(0.05, 16, 12), { userData: { keep: true } });
  const repere = (x, y, z, couleur) => { const s = new T.Mesh(v.repereGeo, new T.MeshBasicMaterial({ color: couleur, toneMapped: false })); s.position.set(x, y, z); s.userData.noShadow = true; g.add(s); };

  for (const rk of I.racksByRoom.get(roomId) || []) {
    const { g: rg, geo } = v.buildEnclosure(catOf(rk), rk.heightU, rk.name), x = rk.x - room.x, z = rk.y - room.y, tourne = versInterieur(x, z, W, D);
    rg.position.set(x, 0, z); rg.rotation.y = tourne; g.add(rg);
    const large = Math.abs(Math.sin(tourne)) > 0.5 ? [geo.D, geo.W] : [geo.W, geo.D];
    zone(rk.id, x, geo.yTop / 2, z, large[0] + 0.04, geo.yTop + 0.04, large[1] + 0.04, `${rk.name}|Baie · ${rk.heightU} U|${(I.devByRack.get(rk.id) || []).length} équipement(s)`);
  }
  // Une prise créée par un fichier n'a pas forcément son modèle dans mon matériel : son dessin vient alors de la bibliothèque
  const catPrise = I.cat.get('cat-outlet') || Store.db.catalog.find(c => c.template === 'outlet') || fourni('cat-outlet');
  for (const ot of I.outByRoom.get(roomId) || []) {
    const x = ot.x - room.x, z = ot.y - room.y, inf = outletInfo(ot.id);
    if (catPrise) { const o = OBJECTS.outlet(v, catPrise); o.g.position.set(x, 0.3, z); o.g.rotation.y = versInterieur(x, z, W, D); g.add(o.g); }
    repere(x, 0.5, z, STATE_COL[inf.status]);
    zone(ot.id, x, 0.36, z, 0.24, 0.42, 0.24, `${ot.label}|Prise murale · ${OUTLET_USAGE[ot.usage] || ''}|${STATE_LABEL[inf.status] || ''}`);
  }
  for (const dev of I.devByRoom.get(roomId) || []) {
    if (!Number.isFinite(dev.x) || !Number.isFinite(dev.y)) continue;
    const cat = catOf(dev), tpl = gabarit(cat), x = dev.x - room.x, z = dev.y - room.y;
    let objet, h;
    if (tpl.type === 'facade') { const b = v.buildDevice(cat, dev); objet = b.g; h = b.L.H; objet.position.y = h / 2; }
    else { const o = (OBJECTS[cat.template] || OBJECTS.sfp)(v, cat); objet = o.g; h = o.h; }
    const auPlafond = cat.mount === 'ceiling', y = auPlafond ? H - h - 0.02 : POSE[cat.mount] ?? POSE.desk, pose = new T.Group();
    pose.add(objet); pose.position.set(x, y, z); pose.rotation.y = versInterieur(x, z, W, D); g.add(pose);
    repere(x, auPlafond ? y - 0.14 : y + h + 0.14, z, DEVICE_STATUS[dev.status]?.color || STATE_COL.idle);
    zone(dev.id, x, y + h / 2, z, 0.36, h + 0.34, 0.36, `${dev.hostname}|${cat.brand} ${cat.model}|État : ${DEVICE_STATUS[dev.status]?.label || ''}${dev.ip ? ' · ' + dev.ip : ''}`);
  }
  // Caméra : vue plongeante sur toute la pièce
  const dist = (Math.max(W, D) / 2) / Math.tan(v.camera.fov * Math.PI / 360) * 1.3;
  v.centre = new T.Vector3(0, 0.3, 0);
  v.vueEnsemble = { pos: new T.Vector3(dist * 0.22, dist * 0.74, dist * 0.7), cible: v.centre.clone() };
  v.reculMax = dist * 2.4; v.key.target.position.set(0, 0, 0);
  // Vue 360 ouverte : on y reste (même place si c'est la même pièce, milieu de la nouvelle pièce sinon) ; sinon, la vue d'ensemble
  if (v.interieur) v.entrerInterieur(keepCam);
  else { v.controls.maxDistance = v.reculMax; if (!keepCam) v.flyTo(v.vueEnsemble.pos.clone(), v.vueEnsemble.cible.clone(), false); }
  v.setSelected(v.selId); v.finishScene();
}

export { COUPE, HAUTEUR, montrerPiece };
