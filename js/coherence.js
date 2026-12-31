/* Cohérence d'une base importée : ce que le serveur fait tenir par sa base (unicité, bornes, emplacement, baies, câbles, réserve),
   et que rien ne tenait pour un fichier importé sans serveur. Un fichier accepté en démonstration pouvait donc être refusé en service réel.
   Pendant de serveur/donnees/regles.js et des contraintes des migrations : serveur/tests/concordance-import.test.js compare les deux verdicts.

   incoherence(d) renvoie la première anomalie, en clair, ou null. Elle ne juge que ce qui entre (un fichier) : une base déjà
   enregistrée s'ouvre toujours, même avec un ancien écart. La forme de chaque champ est contrôlée avant, par forme.js. */

/* Minuscules comme les compare la base du serveur : seules les lettres sans accent sont rapprochées (« É » et « é » restent deux lettres) */
const min = s => String(s ?? '').replace(/[A-Z]/g, c => c.toLowerCase());
const NOMS = { stock: 'ligne de stock', catalog: 'modèle du catalogue', floors: 'étage', rooms: 'pièce', ports: 'port', cables: 'câble', devices: 'équipement', racks: 'baie', outlets: 'prise murale', buildings: 'bâtiment', units: 'exemplaire en réserve' };
const ROLES = ['access', 'uplink', 'pp'];
/* Mêmes bornes que le serveur (serveur/donnees/regles.js, BORNES) : sans elles, une baie de 500 millions de U figeait la page qui la dessine */
const BORNES = { hauteur: 100, portsDuGroupe: 1000, portsDuModele: 4000, cote: 10000 };

function incoherence(d) {
  const ou = (k, i, nom) => `(${NOMS[k]} n° ${i + 1} : ${nom})`;
  const modeles = new Map(d.catalog.map(c => [c.id, c])), etages = new Map(d.floors.map(f => [f.id, f]));
  /* Premier élément de la section dont la clé a déjà été vue : son rang, ou -1. cle(e) rend null quand l'élément n'est pas concerné. */
  const double = (liste, cle) => { const vus = new Set(); for (let i = 0; i < liste.length; i++) { const c = cle(liste[i]); if (c === null) continue; if (vus.has(c)) return i; vus.add(c); } return -1; };
  let i;

  // --- Bornes de chaque élément ---
  for (i = 0; i < d.stock.length; i++) {
    const s = d.stock[i];
    if (s.available < 0) return `Le stock disponible ne peut pas être négatif ${ou('stock', i, s.catalogId)}.`;
    if (s.threshold < 0) return `Le seuil d'alerte du stock ne peut pas être négatif ${ou('stock', i, s.catalogId)}.`;
  }
  for (i = 0; i < d.catalog.length; i++) {
    const c = d.catalog[i];
    if (c.heightU < 0) return `La hauteur en U ne peut pas être négative ${ou('catalog', i, c.model)}.`;
    if (c.heightU > BORNES.hauteur) return `Hauteur démesurée pour le modèle ${c.model} : ${BORNES.hauteur} U au plus.`;
    const tailles = (c.ports || []).map(g => +g.count || 0);
    if (tailles.some(n => n > BORNES.portsDuGroupe) || tailles.reduce((a, b) => a + b, 0) > BORNES.portsDuModele) return `Trop de ports pour le modèle ${c.model} : ${BORNES.portsDuGroupe} par groupe et ${BORNES.portsDuModele} en tout, au plus.`;
    for (const g of c.ports || []) {
      if (g.count < 1) return `Un groupe de ports doit compter au moins un port ${ou('catalog', i, c.model)}.`;
      if (!ROLES.includes(g.role)) return `Rôle de port inconnu (attendu : access, uplink ou pp) ${ou('catalog', i, c.model)}.`;
    }
  }
  for (i = 0; i < d.floors.length; i++) {
    const f = d.floors[i];
    if (f.width > BORNES.cote || f.height > BORNES.cote) return `Étage ${f.name} démesuré : ${BORNES.cote} m de côté au plus.`;
    if (f.ceiling != null && (f.ceiling < 2 || f.ceiling > 20)) return `La hauteur sous plafond d'un étage doit être comprise entre 2 et 20 m ${ou('floors', i, f.name)}.`;
  }
  for (i = 0; i < d.rooms.length; i++) {
    const r = d.rooms[i], f = etages.get(r.floorId);
    if (!(r.w > 0) || !(r.h > 0)) return `Les dimensions d'une pièce doivent être positives ${ou('rooms', i, r.name)}.`;
    if (f && (r.x < -0.001 || r.y < -0.001 || r.x + r.w > f.width + 0.001 || r.y + r.h > f.height + 0.001)) return `La pièce « ${r.name} » dépasse de l'étage ${f.name}.`;
  }
  for (i = 0; i < d.racks.length; i++) if (d.racks[i].heightU > BORNES.hauteur) return `Hauteur démesurée pour la baie ${d.racks[i].name} : ${BORNES.hauteur} U au plus.`;
  for (i = 0; i < d.ports.length; i++) if (d.ports[i].poe?.watts < 0) return `La puissance PoE ne peut pas être négative ${ou('ports', i, d.ports[i].name)}.`;
  for (i = 0; i < d.cables.length; i++) if (d.cables[i].length < 0) return `La longueur d'un câble ne peut pas être négative ${ou('cables', i, d.cables[i].id)}.`;
  for (i = 0; i < d.devices.length; i++) {
    const x = d.devices[i], enBaie = !!x.rackId, enPiece = !!x.roomId;
    if (enBaie && enPiece) return `Un équipement est soit en baie, soit dans une pièce, pas les deux ${ou('devices', i, x.hostname)}.`;
    if (enBaie !== (x.u != null)) return `Un équipement en baie doit avoir une position en U, et seulement dans ce cas ${ou('devices', i, x.hostname)}.`;
  }

  // --- Unicité ---
  const actif = x => x.status !== 'retired';
  const UNIQUES = [
    ['buildings', b => b.siteId + '\n' + min(b.code), b => b.name, 'Code de bâtiment déjà utilisé sur ce site'],
    ['floors', f => f.buildingId + '\n' + f.level, f => f.name, 'Ce niveau existe déjà dans le bâtiment'],
    ['racks', r => min(r.name), r => r.name, 'Nom de baie déjà utilisé'],
    ['outlets', o => min(o.label), o => o.label, 'Repère de prise déjà utilisé'],
    ['devices', x => (actif(x) ? min(x.hostname) : null), x => x.hostname, 'Nom d\'hôte déjà utilisé par un autre équipement'],
    ['devices', x => (actif(x) && x.ip ? x.ip : null), x => x.hostname, 'Adresse IP déjà utilisée par un autre équipement'],
    ['devices', x => (x.mac ? min(x.mac) : null), x => x.hostname, 'Adresse MAC déjà utilisée par un autre équipement'],
    ['ports', p => p.deviceId + '\n' + p.idx, p => p.name, 'Deux ports du même équipement ont le même nom ou le même rang'],
    ['ports', p => p.deviceId + '\n' + min(p.name), p => p.name, 'Deux ports du même équipement ont le même nom ou le même rang'],
    ['units', u => min(String(u.serial).replace(/^ +| +$/g, '')), u => u.id, 'Numéro de série déjà porté par un autre exemplaire en réserve'],
  ];
  for (const [k, cle, nom, message] of UNIQUES) { i = double(d[k], cle); if (i >= 0) return `${message} ${ou(k, i, nom(d[k][i]))}.`; }

  // --- Baies : rien au-delà de la hauteur, aucun chevauchement ---
  const baies = new Map(d.racks.map(r => [r.id, { r, dedans: [] }]));
  for (const x of d.devices) if (x.rackId && baies.has(x.rackId)) baies.get(x.rackId).dedans.push(x);
  for (const { r, dedans } of baies.values()) {
    let fin = 0, dernier = '';
    for (const x of dedans.sort((a, b) => a.u - b.u)) {
      const h = Math.max(1, modeles.get(x.catalogId)?.heightU || 0), haut = x.u + h - 1;
      if (x.u < 1 || haut > r.heightU) return `${x.hostname} dépasse de la baie ${r.name} (U${x.u} à U${haut}, hauteur ${r.heightU} U).`;
      if (x.u <= fin) return `${x.hostname} chevauche ${dernier} dans la baie ${r.name} (U${x.u}).`;
      if (haut > fin) { fin = haut; dernier = x.hostname; }
    }
  }

  // --- Câbles : un par port actif, deux par port de panneau ou par prise ; jamais un élément relié à lui-même ---
  const ports = new Map(d.ports.map(p => [p.id, p])), prises = new Map(d.outlets.map(o => [o.id, o])), hotes = new Map(d.devices.map(x => [x.id, x])), poses = new Map();
  for (const c of d.cables) for (const bout of [c.a, c.b]) poses.set(bout, (poses.get(bout) || 0) + 1);
  for (const [bout, n] of poses) {
    const p = ports.get(bout), max = p && p.role !== 'pp' ? 1 : 2;
    if (n > max) return p ? `Trop de câbles sur le port ${hotes.get(p.deviceId)?.hostname} · ${p.name} (${n} câbles, ${max} au plus).` : `Trop de câbles sur la prise ${prises.get(bout)?.label} (${n} câbles, 2 au plus).`;
  }
  if (d.cables.some(c => c.a === c.b)) return 'Un câble ne peut pas relier un élément à lui-même.';

  // --- Réserve : jamais plus d'exemplaires identifiés que le stock du modèle ---
  const stock = new Map(d.stock.map(s => [s.catalogId, s.available])), identifies = new Map();
  for (const u of d.units || []) identifies.set(u.catalogId, (identifies.get(u.catalogId) || 0) + 1);
  for (const [id, n] of identifies) {
    const c = modeles.get(id), enStock = stock.get(id) || 0;
    if (n > enStock) return `${c?.brand} ${c?.model} : plus d'exemplaires identifiés que de stock (${n} pour ${enStock} en stock). Le stock ne descend pas sous le nombre d'exemplaires identifiés : dites lequel sort.`;
  }
  return null;
}

export { incoherence };
