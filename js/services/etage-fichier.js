/* Fichier « étage » : lecture, contrôle, écriture et téléchargement.
   Un étage se décrit dans un fichier JSON (pièces, prises, baies), écrit à la main ou par une IA à partir d'un plan.
   La règle de ce fichier est dans regle-import.js ; ce module est ce qui la fait respecter.

   Trois fonctions, qui ne touchent ni à la page ni au magasin : elles reçoivent la base et se lancent aussi hors du navigateur.
   - lireEtage(texte, db)    contrôle tout le fichier contre la base, sans rien modifier → { erreur, plan }
   - ecrireEtage(db, plan)   applique un plan accepté (à appeler dans Store.commit : une seule opération, annulable)
   - exporterEtage(db, id)   rend un étage existant sous la même forme

   L'import ne supprime jamais rien : une pièce, une prise ou une baie absente du fichier reste où elle est. */
import { OUTLET_USAGE, ROOM_TYPES } from '../config.js';
import { nextId, today } from '../utils.js';
import { aPrendre, prendre } from './bibliotheque.js';

const TAILLE_MAX = 2e6, PIECES_MAX = 2000, PRISES_MAX = 20000, BAIES_MAX = 500, NOM_MAX = 100, T = 0.05;   // T : tolérance de chevauchement entre deux pièces (m), la même qu'à la saisie
const CLES = { racine: ['format', 'version', 'etage', 'pieces', 'prises', 'baies'], etage: ['site', 'batiment', 'niveau', 'nom', 'largeur', 'profondeur', 'hauteur'],
  piece: ['nom', 'type', 'x', 'y', 'largeur', 'profondeur'], prise: ['repere', 'piece', 'x', 'y', 'usage'], baie: ['nom', 'modele', 'piece', 'x', 'y'] };

class Refus extends Error {}
const refus = m => { throw new Refus(m); };
const estObjet = v => !!v && typeof v === 'object' && !Array.isArray(v);
const cle = s => s.trim().toLowerCase();   // deux noms qui ne diffèrent que par la casse désignent la même pièce
const arrondi = n => Math.round(n * 100) / 100;
/* Un modèle se reconnaît par son nom, avec ou sans la marque : les majuscules et les espaces en trop ne comptent pas, « x » vaut « × » */
const cleModele = s => String(s ?? '').trim().toLowerCase().replace(/×/g, 'x').replace(/\s+/g, ' ');
const nomsDuModele = k => [k.model, `${k.brand} ${k.model}`, k.ref, k.id].filter(Boolean);
/* Dans mon matériel d'abord, sinon dans la bibliothèque : le modèle entre alors dans mon matériel à l'import */
const trouverModele = (db, ecrit) => [...db.catalog, ...aPrendre(db)].find(k => nomsDuModele(k).some(v => cleModele(v) === cleModele(ecrit))) || null;
const nomComplet = k => `${k.brand} ${k.model}`.trim();
const dans = (o, r) => o.x >= r.x - 0.001 && o.x <= r.x + r.w + 0.001 && o.y >= r.y - 0.001 && o.y <= r.y + r.h + 0.001;

/* Contrôles d'une valeur ; « ou » dit de quel élément il s'agit (« Pièce n° 2 (« Bureau 102 ») ») */
function cles(o, admises, ou) {
  if (!estObjet(o)) refus(`${ou} : un objet est attendu ({ … }).`);
  for (const k of Object.keys(o)) if (!k.startsWith('_') && !admises.includes(k)) refus(`${ou} : clé « ${k.slice(0, 40)} » inconnue. Clés admises : ${admises.join(', ')}.`);
}
function texte(v, nom, ou, max = NOM_MAX) {
  if (typeof v !== 'string' || !v.trim()) refus(`${ou} : « ${nom} » est obligatoire (un texte).`);
  if (v.trim().length > max) refus(`${ou} : « ${nom} » est trop long (${max} caractères au plus).`);
  return v.trim();
}
function nombre(v, nom, ou, min, max, unite = '') {
  if (typeof v !== 'number' || !Number.isFinite(v)) refus(`${ou} : « ${nom} » doit être un nombre${typeof v === 'string' ? ' (sans guillemets)' : ''}.`);
  if (v < min || v > max) refus(`${ou} : « ${nom} » doit être compris entre ${min} et ${max}${unite}.`);
  return arrondi(v);
}
const liste = (v, nom) => { if (v === undefined || v === null) return []; if (!Array.isArray(v)) refus(`« ${nom} » doit être une liste ([ … ]).`); return v; };

/* Contrôle le fichier contre la base. Renvoie { erreur: '', plan } ou { erreur: 'phrase pour l'utilisateur', plan: null }. */
function lireEtage(source, db) {
  try { return { erreur: '', plan: lire(source, db) }; }
  catch (e) { if (e instanceof Refus) return { erreur: e.message, plan: null }; throw e; }
}
function lire(source, db) {
  if (typeof source !== 'string' || source.length > TAILLE_MAX) refus('Fichier trop volumineux (2 Mo au plus).');
  let f;
  try { f = JSON.parse(source); } catch { refus('Fichier illisible : du JSON est attendu. Vérifiez les accolades, les guillemets et les virgules.'); }
  if (!estObjet(f)) refus('Le fichier doit contenir un objet ({ "format": "netcarto-etage", … }).');
  // Le format d'abord : un fichier de câblage donné par erreur est reconnu, au lieu d'être refusé pour une clé inconnue
  if (f.format !== 'netcarto-etage') refus(f.format === 'netcarto-cablage' ? 'Ce fichier décrit un câblage, pas un étage : importez-le par « Importer un câblage ».' : '« format » doit valoir "netcarto-etage" : ce fichier n\'est pas la description d\'un étage.');
  cles(f, CLES.racine, 'Fichier');
  if (f.version !== 1) refus('« version » doit valoir 1 : c\'est la seule version du fichier d\'étage que ce NetCarto sait lire.');

  /* --- L'étage et son bâtiment --- */
  const e = f.etage; cles(e, CLES.etage, 'Étage');
  const code = texte(e.batiment, 'batiment', 'Étage', 40), site = e.site === undefined ? '' : texte(e.site, 'site', 'Étage');
  let batiments = db.buildings.filter(b => cle(b.code) === cle(code));
  if (site) batiments = batiments.filter(b => { const s = db.sites.find(x => x.id === b.siteId); return s && [s.code, s.name].some(x => cle(String(x || '')) === cle(site)); });
  if (!batiments.length) refus(`Étage : aucun bâtiment « ${code} »${site ? ` sur le site « ${site} »` : ''}. Bâtiments existants : ${[...new Set(db.buildings.map(b => b.code))].join(', ') || 'aucun'}. Créez d'abord le bâtiment dans NetCarto, ou corrigez « batiment ».`);
  if (batiments.length > 1) refus(`Étage : plusieurs bâtiments portent le code « ${code} ». Ajoutez « site » (le code ou le nom du site) pour dire lequel.`);
  const batiment = batiments[0];
  if (!Number.isInteger(e.niveau) || e.niveau < -10 || e.niveau > 200) refus('Étage : « niveau » doit être un nombre entier, entre -10 et 200 (0 pour le rez-de-chaussée).');
  const etage = { level: e.niveau, name: texte(e.nom, 'nom', 'Étage'), width: nombre(e.largeur, 'largeur', 'Étage', 2, 1000, ' m'), height: nombre(e.profondeur, 'profondeur', 'Étage', 2, 1000, ' m') };
  if (e.hauteur !== undefined && e.hauteur !== null) etage.ceiling = nombre(e.hauteur, 'hauteur', 'Étage', 2, 20, ' m');
  const existant = db.floors.find(x => x.buildingId === batiment.id && x.level === etage.level) || null;
  const etageModifie = !!existant && (existant.name !== etage.name || existant.width !== etage.width || existant.height !== etage.height || (etage.ceiling !== undefined && existant.ceiling !== etage.ceiling));

  /* --- Les pièces --- */
  const lues = liste(f.pieces, 'pieces');
  if (!lues.length) refus('Le fichier doit décrire au moins une pièce (« pieces »).');
  if (lues.length > PIECES_MAX) refus(`Fichier trop long : ${PIECES_MAX} pièces au plus par étage.`);
  const enBase = existant ? db.rooms.filter(r => r.floorId === existant.id) : [], parNom = new Map(enBase.map(r => [cle(r.name), r]));
  const pieces = [], finales = new Map();   // finales : nom → { nom, rect, id (pièce existante) }
  lues.forEach((p, i) => {
    let ou = `Pièce n° ${i + 1}`;
    cles(p, CLES.piece, ou);
    const nom = texte(p.nom, 'nom', ou); ou += ` (« ${nom} »)`;
    if (typeof p.type !== 'string' || !Object.hasOwn(ROOM_TYPES, p.type)) refus(`${ou} : « type » doit être l'un de : ${Object.keys(ROOM_TYPES).join(', ')}.`);
    const v = { name: nom, type: p.type, x: nombre(p.x, 'x', ou, 0, 1000, ' m'), y: nombre(p.y, 'y', ou, 0, 1000, ' m'), w: nombre(p.largeur, 'largeur', ou, 1, 1000, ' m (1 m au moins)'), h: nombre(p.profondeur, 'profondeur', ou, 1, 1000, ' m (1 m au moins)') };
    if (finales.has(cle(nom))) refus(`${ou} : une autre pièce du fichier porte le même nom.`);
    const avant = parNom.get(cle(nom)) || null;
    const action = !avant ? 'creer' : ['name', 'type', 'x', 'y', 'w', 'h'].every(k => avant[k] === v[k]) ? 'inchangee' : 'modifier';
    pieces.push({ action, id: avant?.id || null, nom, v });
    finales.set(cle(nom), { nom, rect: v, id: avant?.id || null });
  });
  // Pièces de l'étage que le fichier ne cite pas : gardées telles quelles
  const gardees = enBase.filter(r => !finales.has(cle(r.name)));
  for (const r of gardees) finales.set(cle(r.name), { nom: r.name, rect: r, id: r.id });
  const toutes = [...finales.values()];
  for (const { nom, rect: r } of toutes) if (r.x < 0 || r.y < 0 || r.x + r.w > etage.width + 0.001 || r.y + r.h > etage.height + 0.001) refus(`La pièce « ${nom} » dépasse de l'étage (${etage.width} × ${etage.height} m).`);
  for (let i = 0; i < toutes.length; i++) for (let j = 0; j < i; j++) {
    const a = toutes[i].rect, b = toutes[j].rect;
    if (a.x < b.x + b.w - T && b.x < a.x + a.w - T && a.y < b.y + b.h - T && b.y < a.y + a.h - T) refus(`La pièce « ${toutes[i].nom} » chevauche « ${toutes[j].nom} ». Deux pièces peuvent se toucher, pas se recouvrir.`);
  }
  const parId = new Map(toutes.filter(x => x.id).map(x => [x.id, x]));

  /* --- Les prises --- */
  const prises = [], places = new Map();   // places : identifiant d'un objet existant → position que le fichier lui donne
  const lus = liste(f.prises, 'prises'), reperes = new Set();
  if (lus.length > PRISES_MAX) refus(`Fichier trop long : ${PRISES_MAX} prises au plus par étage.`);
  const piece = (nom, ou) => { const p = typeof nom === 'string' ? finales.get(cle(nom)) : null; if (!p) refus(`${ou} : la pièce « ${String(nom ?? '').slice(0, 60)} » n'existe ni dans le fichier ni sur cet étage.`); return p; };
  const etageDe = roomId => db.rooms.find(r => r.id === roomId)?.floorId;
  lus.forEach((o, i) => {
    let ou = `Prise n° ${i + 1}`;
    cles(o, CLES.prise, ou);
    const repere = texte(o.repere, 'repere', ou, 60); ou += ` (« ${repere} »)`;
    // Les majuscules ne comptent pas : « A0-001 » et « a0-001 » sont le même repère, comme pour la base du serveur
    if (reperes.has(cle(repere))) refus(`${ou} : une autre prise du fichier porte le même repère.`);
    reperes.add(cle(repere));
    const p = piece(o.piece, ou);
    if (typeof o.usage !== 'string' || !Object.hasOwn(OUTLET_USAGE, o.usage)) refus(`${ou} : « usage » doit être l'un de : ${Object.keys(OUTLET_USAGE).join(', ')}.`);
    const v = { label: repere, x: nombre(o.x, 'x', ou, 0, 1000, ' m'), y: nombre(o.y, 'y', ou, 0, 1000, ' m'), usage: o.usage };
    if (!dans(v, p.rect)) refus(`${ou} : sa position (${v.x} ; ${v.y}) est hors de la pièce « ${p.nom} ». Les positions se donnent dans le repère de l'étage, pas dans celui de la pièce.`);
    const avant = db.outlets.find(x => cle(x.label) === cle(repere)) || null;
    if (avant && (!existant || etageDe(avant.roomId) !== existant.id)) refus(`${ou} : ce repère existe déjà, à un autre étage. Un repère de prise est unique dans toute la base.`);
    const action = !avant ? 'creer' : avant.roomId === p.id && avant.x === v.x && avant.y === v.y && avant.usage === v.usage ? 'inchangee' : 'modifier';
    prises.push({ action, id: avant?.id || null, repere, piece: p.nom, v });
    if (avant) places.set(avant.id, v);
  });

  /* --- Les baies : une baie qui existe à cet étage est placée ; une baie inconnue est créée, si le fichier donne son modèle --- */
  const baies = [], noms = new Set(), lues2 = liste(f.baies, 'baies'), modelesDeBaie = [...db.catalog, ...aPrendre(db)].filter(k => k.category === 'rack');
  if (lues2.length > BAIES_MAX) refus(`Fichier trop long : ${BAIES_MAX} baies au plus par étage.`);
  lues2.forEach((k, i) => {
    let ou = `Baie n° ${i + 1}`;
    cles(k, CLES.baie, ou);
    const nom = texte(k.nom, 'nom', ou); ou += ` (« ${nom} »)`;
    if (noms.has(cle(nom))) refus(`${ou} : une autre baie du fichier porte le même nom.`);
    noms.add(cle(nom));
    const avant = db.racks.find(x => cle(x.name) === cle(nom)) || null;
    let modele = null;
    if (k.modele !== undefined && k.modele !== null) {
      const ecrit = texte(k.modele, 'modele', ou);
      modele = trouverModele(db, ecrit);
      const connus = modelesDeBaie.map(nomComplet).join(' ; ') || 'aucun';
      if (!modele) refus(`${ou} : le modèle « ${ecrit.slice(0, 60)} » n'est pas dans le catalogue de NetCarto. Modèles de baie du catalogue : ${connus}.`);
      if (modele.category !== 'rack') refus(`${ou} : « ${nomComplet(modele)} » n'est pas un modèle de baie. Modèles de baie du catalogue : ${connus}.`);
    }
    if (avant && (!existant || etageDe(avant.roomId) !== existant.id)) refus(`${ou} : cette baie est installée à un autre étage. Déplacez-la d'abord dans NetCarto, ou donnez un autre nom à la nouvelle baie.`);
    if (!avant && !modele) refus(`${ou} : cette baie n'existe pas dans NetCarto. Pour la créer, ajoutez « modele » : ${modelesDeBaie.map(nomComplet).join(' ; ') || 'aucun modèle de baie dans le catalogue'}.`);
    if (avant && modele && avant.catalogId !== modele.id) { const sien = db.catalog.find(c => c.id === avant.catalogId); refus(`${ou} : cette baie existe déjà, avec un autre modèle (${sien ? nomComplet(sien) : 'inconnu'}). Retirez « modele » du fichier, ou corrigez-le : un fichier d'étage ne change pas le modèle d'une baie.`); }
    const p = piece(k.piece, ou), v = { x: nombre(k.x, 'x', ou, 0, 1000, ' m'), y: nombre(k.y, 'y', ou, 0, 1000, ' m') };
    if (!dans(v, p.rect)) refus(`${ou} : sa position (${v.x} ; ${v.y}) est hors de la pièce « ${p.nom} ».`);
    if (!avant) { baies.push({ action: 'creer', id: null, nom, piece: p.nom, v, catalogId: modele.id, heightU: modele.heightU, modele: nomComplet(modele) }); return; }
    baies.push({ action: avant.roomId === p.id && avant.x === v.x && avant.y === v.y ? 'inchangee' : 'deplacer', id: avant.id, nom, piece: p.nom, v });
    places.set(avant.id, v);
  });

  /* --- Le contenu des pièces existantes : il suit sa pièce quand elle est déplacée, et doit rester dedans --- */
  const suivis = [];
  if (existant) {
    const contenu = [...db.racks.map(o => [o, `la baie « ${o.name} »`]), ...db.outlets.map(o => [o, `la prise « ${o.label} »`]), ...db.devices.filter(o => o.roomId && !o.rackId && Number.isFinite(o.x) && Number.isFinite(o.y)).map(o => [o, `l'équipement « ${o.hostname} »`])];
    for (const [o, quoi] of contenu) {
      const p = parId.get(o.roomId); if (!p || places.has(o.id)) continue;   // autre étage, ou objet que le fichier place lui-même
      const avant = enBase.find(r => r.id === o.roomId), dx = arrondi(p.rect.x - avant.x), dy = arrondi(p.rect.y - avant.y);
      const v = { x: arrondi(o.x + dx), y: arrondi(o.y + dy) };
      if (!dans(v, p.rect)) refus(`Avec ces dimensions, ${quoi} se retrouverait hors de la pièce « ${p.nom} ». Donnez sa nouvelle position dans le fichier, ou déplacez-la d'abord dans NetCarto.`);
      if (dx || dy) suivis.push({ id: o.id, ...v });
    }
  }
  return { batiment: { id: batiment.id, code: batiment.code, name: batiment.name }, etageId: existant?.id || null, etage, etageModifie, pieces, gardees: gardees.map(r => r.name), prises, baies, suivis };
}

/* Applique un plan rendu par lireEtage. Renvoie l'identifiant de l'étage. À appeler dans une opération du magasin (Store.commit). */
function ecrireEtage(db, plan) {
  let etage = plan.etageId ? db.floors.find(f => f.id === plan.etageId) : null;
  if (!etage) { etage = { id: nextId(db, 'flr'), buildingId: plan.batiment.id, ...plan.etage, planImage: '' }; db.floors.push(etage); }
  else if (plan.etageModifie) Object.assign(etage, plan.etage);
  const ids = new Map(db.rooms.filter(r => r.floorId === etage.id).map(r => [cle(r.name), r.id]));
  for (const p of plan.pieces) {
    if (p.action === 'creer') { const r = { id: nextId(db, 'room'), floorId: etage.id, ...p.v }; db.rooms.push(r); ids.set(cle(p.nom), r.id); }
    else if (p.action === 'modifier') { Object.assign(db.rooms.find(r => r.id === p.id), p.v); ids.set(cle(p.nom), p.id); }
  }
  const trouver = (table, id) => db[table].find(o => o.id === id);
  for (const s of plan.suivis) { const o = trouver('racks', s.id) || trouver('outlets', s.id) || trouver('devices', s.id); if (o) { o.x = s.x; o.y = s.y; } }
  for (const o of plan.prises) {
    const roomId = ids.get(cle(o.piece));
    if (o.action === 'creer') db.outlets.push({ id: nextId(db, 'o'), roomId, label: o.v.label, x: o.v.x, y: o.v.y, usage: o.v.usage });
    else if (o.action === 'modifier') Object.assign(trouver('outlets', o.id), { roomId, x: o.v.x, y: o.v.y, usage: o.v.usage });
  }
  for (const k of plan.baies) {
    if (k.action === 'deplacer') Object.assign(trouver('racks', k.id), { roomId: ids.get(cle(k.piece)), x: k.v.x, y: k.v.y });
    // Une baie créée décrit du matériel déjà en place : comme pour l'import CSV, le stock n'est pas modifié
    else if (k.action === 'creer') { prendre(db, k.catalogId); db.racks.push({ id: nextId(db, 'rack'), roomId: ids.get(cle(k.piece)), catalogId: k.catalogId, name: k.nom, heightU: k.heightU, x: k.v.x, y: k.v.y, serial: '', installDate: today(), status: 'active' }); }
  }
  return etage.id;
}

/* Un étage existant, sous la forme du fichier : sans identifiant technique, pièces lues de haut en bas puis de gauche à droite */
function exporterEtage(db, floorId) {
  const e = db.floors.find(f => f.id === floorId), b = db.buildings.find(x => x.id === e.buildingId), s = db.sites.find(x => x.id === b.siteId);
  const pieces = db.rooms.filter(r => r.floorId === floorId).sort((a, c) => a.y - c.y || a.x - c.x || a.name.localeCompare(c.name)), nom = new Map(pieces.map(r => [r.id, r.name]));
  const etage = { ...(s && (s.code || s.name) ? { site: s.code || s.name } : {}), batiment: b.code, niveau: e.level, nom: e.name, largeur: e.width, profondeur: e.height, ...(Number.isFinite(e.ceiling) ? { hauteur: e.ceiling } : {}) };
  return { format: 'netcarto-etage', version: 1, etage,
    pieces: pieces.map(r => ({ nom: r.name, type: r.type, x: r.x, y: r.y, largeur: r.w, profondeur: r.h })),
    prises: db.outlets.filter(o => nom.has(o.roomId)).sort((a, c) => a.label.localeCompare(c.label, 'fr', { numeric: true })).map(o => ({ repere: o.label, piece: nom.get(o.roomId), x: o.x, y: o.y, usage: o.usage })),
    baies: db.racks.filter(k => nom.has(k.roomId)).sort((a, c) => a.name.localeCompare(c.name, 'fr', { numeric: true })).map(k => { const m = db.catalog.find(c => c.id === k.catalogId); return { nom: k.name, ...(m ? { modele: nomComplet(m) } : {}), piece: nom.get(k.roomId), x: k.x, y: k.y }; }) };
}

/* Ce qu'un plan va faire, en nombres : pour l'aperçu avant import */
function resumeEtage(plan) {
  const n = (l, a) => l.filter(x => x.action === a).length;
  return { nouvelEtage: !plan.etageId, etageModifie: plan.etageModifie,
    pieces: { creees: n(plan.pieces, 'creer'), modifiees: n(plan.pieces, 'modifier'), inchangees: n(plan.pieces, 'inchangee'), gardees: plan.gardees.length },
    prises: { creees: n(plan.prises, 'creer'), modifiees: n(plan.prises, 'modifier'), inchangees: n(plan.prises, 'inchangee') },
    baies: { creees: n(plan.baies, 'creer'), deplacees: n(plan.baies, 'deplacer') }, suivis: plan.suivis.length,
    rien: !!plan.etageId && !plan.etageModifie && !plan.suivis.length && [...plan.pieces, ...plan.prises, ...plan.baies].every(x => x.action === 'inchangee') };
}

export { cleModele, ecrireEtage, exporterEtage, lireEtage, nomComplet, resumeEtage, trouverModele };
