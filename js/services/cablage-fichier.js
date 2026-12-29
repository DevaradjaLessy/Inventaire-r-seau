/* Fichier « câblage » : lecture, contrôle, écriture et téléchargement.
   Un câblage se décrit dans un fichier JSON : une liste de liaisons, chacune entre une prise murale ou un port d'équipement
   et une autre prise ou un autre port. Il s'écrit à la main ou par une IA, après l'étage et les équipements.
   La règle de ce fichier est dans regle-import.js ; ce module est ce qui la fait respecter.

   Les contrôles sont ceux de la fenêtre « Connecter » (services/connexion.js) et du serveur (serveur/donnees/regles.js) :
   ce que la page refuse à la main, le fichier le refuse aussi.

   Ces fonctions ne touchent ni à la page ni au magasin : elles reçoivent la base et se lancent aussi hors du navigateur.
   - lireCablage(texte, db)      contrôle tout le fichier contre la base, sans rien modifier → { erreur, plan }
   - ecrireCablage(db, plan)     applique un plan accepté (à appeler dans Store.commit : une seule opération, annulable)
   - exporterCablage(db, id)     rend le câblage d'un bâtiment ou d'un étage sous la même forme (toute la base sans identifiant)

   L'import ne débranche jamais rien : une liaison absente du fichier reste en place. */
import { CABLE_TYPES } from '../config.js';
import { nextId } from '../utils.js';

const TAILLE_MAX = 2e6, LIAISONS_MAX = 20000, LONGUEUR_DEFAUT = 2;
const CLES = { racine: ['format', 'version', 'liaisons'], liaison: ['de', 'vers', 'type', 'longueur'], bout: ['prise', 'equipement', 'port'] };
const NET = ['switch', 'router', 'firewall'];

class Refus extends Error {}
const refus = m => { throw new Refus(m); };
const estObjet = v => !!v && typeof v === 'object' && !Array.isArray(v);
const cle = s => String(s).trim().toLowerCase();
const paire = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function cles(o, admises, ou) {
  if (!estObjet(o)) refus(`${ou} : un objet est attendu ({ … }).`);
  for (const k of Object.keys(o)) if (!k.startsWith('_') && !admises.includes(k)) refus(`${ou} : clé « ${k.slice(0, 40)} » inconnue. Clés admises : ${admises.join(', ')}.`);
}
function texte(v, nom, ou, max = 100) {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);   // un port de panneau s'appelle « 1 », « 2 »… : le nombre est admis
  if (typeof v !== 'string' || !v.trim()) refus(`${ou} : « ${nom} » est obligatoire (un texte).`);
  if (v.trim().length > max) refus(`${ou} : « ${nom} » est trop long (${max} caractères au plus).`);
  return v.trim();
}

/* Ce qu'il faut savoir de la base pour juger une liaison */
function indexer(db) {
  const prises = new Map(db.outlets.map(o => [cle(o.label), o])), equipements = new Map(db.devices.map(d => [cle(d.hostname), d]));
  const portsDe = new Map(), objet = new Map(), estPrise = new Set(db.outlets.map(o => o.id));
  for (const o of db.outlets) objet.set(o.id, o);
  for (const p of db.ports) { objet.set(p.id, p); if (!portsDe.has(p.deviceId)) portsDe.set(p.deviceId, []); portsDe.get(p.deviceId).push(p); }
  const equipement = new Map(db.devices.map(d => [d.id, d]));
  const passif = id => estPrise.has(id) || objet.get(id)?.role === 'pp';
  const cuivre = id => estPrise.has(id) || objet.get(id)?.kind === 'rj45';
  const libelle = id => (estPrise.has(id) ? `prise ${objet.get(id).label}` : `${equipement.get(objet.get(id).deviceId)?.hostname || '?'} · ${objet.get(id).name}`);
  return { prises, equipements, portsDe, objet, estPrise, equipement, passif, cuivre, libelle };
}

/* Contrôle le fichier contre la base. Renvoie { erreur: '', plan } ou { erreur: 'phrase pour l'utilisateur', plan: null }. */
function lireCablage(source, db) {
  try { return { erreur: '', plan: lire(source, db) }; }
  catch (e) { if (e instanceof Refus) return { erreur: e.message, plan: null }; throw e; }
}
function lire(source, db) {
  if (typeof source !== 'string' || source.length > TAILLE_MAX) refus('Fichier trop volumineux (2 Mo au plus).');
  let f;
  try { f = JSON.parse(source); } catch { refus('Fichier illisible : du JSON est attendu. Vérifiez les accolades, les guillemets et les virgules.'); }
  if (!estObjet(f)) refus('Le fichier doit contenir un objet ({ "format": "netcarto-cablage", … }).');
  // Le format d'abord : un fichier d'étage donné par erreur est reconnu, au lieu d'être refusé pour une clé inconnue
  if (f.format !== 'netcarto-cablage') refus(f.format === 'netcarto-etage' ? 'Ce fichier décrit un étage, pas un câblage : importez-le par « Importer un étage ».' : '« format » doit valoir "netcarto-cablage" : ce fichier n\'est pas la description d\'un câblage.');
  cles(f, CLES.racine, 'Fichier');
  if (f.version !== 1) refus('« version » doit valoir 1 : c\'est la seule version du fichier de câblage que ce NetCarto sait lire.');
  if (!Array.isArray(f.liaisons)) refus('« liaisons » doit être une liste ([ … ]).');
  if (!f.liaisons.length) refus('Le fichier doit décrire au moins une liaison (« liaisons »).');
  if (f.liaisons.length > LIAISONS_MAX) refus(`Fichier trop long : ${LIAISONS_MAX} liaisons au plus par import.`);

  const X = indexer(db);
  /* Une extrémité : une prise par son repère, ou un port par le nom de son équipement et son propre nom */
  const bout = (b, ou, quel) => {
    cles(b, CLES.bout, `${ou}, « ${quel} »`);
    const aPrise = b.prise !== undefined && b.prise !== null, aEquipement = b.equipement !== undefined && b.equipement !== null;
    if (aPrise === aEquipement) refus(`${ou}, « ${quel} » : indiquez soit une prise ({ "prise": "A3-001" }), soit un port ({ "equipement": "SW-A3-01", "port": "Gi1/0/1" }).`);
    if (aPrise) {
      if (b.port !== undefined && b.port !== null) refus(`${ou}, « ${quel} » : une prise murale n'a pas de port. Retirez « port ».`);
      const repere = texte(b.prise, 'prise', ou, 60), o = X.prises.get(cle(repere));
      if (!o) refus(`${ou} : la prise « ${repere} » n'existe pas dans NetCarto. Importez d'abord l'étage qui la contient, ou corrigez le repère.`);
      return o.id;
    }
    const nom = texte(b.equipement, 'equipement', ou), d = X.equipements.get(cle(nom));
    if (!d) refus(`${ou} : l'équipement « ${nom} » n'existe pas dans NetCarto. Importez d'abord les équipements, ou corrigez le nom.`);
    if (d.status === 'retired') refus(`${ou} : l'équipement « ${d.hostname} » est retiré du service : il ne se câble plus.`);
    const ports = X.portsDe.get(d.id) || [];
    if (b.port === undefined || b.port === null) refus(`${ou}, « ${quel} » : indiquez le port de « ${d.hostname} » (« port »).`);
    const ecrit = texte(b.port, 'port', ou, 60), p = ports.find(x => x.name === ecrit) || ports.find(x => cle(x.name) === cle(ecrit));
    if (!p) refus(`${ou} : « ${d.hostname} » n'a pas de port « ${ecrit} ». ${ports.length ? `Ses ports : ${ports.slice(0, 8).map(x => x.name).join(', ')}${ports.length > 8 ? `… (${ports.length} ports)` : ''}.` : 'Cet équipement n\'a aucun port.'}`);
    return p.id;
  };

  // État du câblage : celui de la base, puis celui que le fichier construit liaison après liaison
  const voisins = new Map(), ajouter = (a, b) => { if (!voisins.has(a)) voisins.set(a, []); voisins.get(a).push(b); };
  const existants = new Map();
  for (const c of db.cables) { ajouter(c.a, c.b); ajouter(c.b, c.a); existants.set(paire(c.a, c.b), c); }
  /* Un port actif n'accepte qu'un câble ; une prise ou un port de panneau en accepte un à l'arrière (vers un autre élément passif) et un à l'avant */
  const occupant = (id, autre) => {
    const v = voisins.get(id) || [];
    if (!X.passif(id)) return v[0] || null;
    const arriere = X.passif(autre);
    return v.find(k => X.passif(k) === arriere) || null;
  };
  const vues = new Map(), liaisons = [];
  f.liaisons.forEach((l, i) => {
    let ou = `Liaison n° ${i + 1}`;
    cles(l, CLES.liaison, ou);
    const a = bout(l.de, ou, 'de'), b = bout(l.vers, ou, 'vers');
    ou += ` (${X.libelle(a)} ↔ ${X.libelle(b)})`;
    if (a === b) refus(`${ou} : un câble ne relie pas un élément à lui-même.`);
    if (X.estPrise.has(a) && X.estPrise.has(b)) refus(`${ou} : deux prises murales ne se relient pas directement. Une prise va vers un port de panneau de brassage ou d'équipement.`);
    if (!X.estPrise.has(a) && !X.estPrise.has(b) && X.objet.get(a).deviceId === X.objet.get(b).deviceId) refus(`${ou} : les deux ports sont sur le même équipement.`);
    const cu = X.cuivre(a);
    if (cu !== X.cuivre(b)) refus(`${ou} : un câble ne relie pas du cuivre à de la fibre. ${X.libelle(a)} est en ${cu ? 'cuivre' : 'optique'}, ${X.libelle(b)} en ${cu ? 'optique' : 'cuivre'}.`);
    const admis = Object.keys(CABLE_TYPES).filter(k => CABLE_TYPES[k].fiber === !cu);
    if (typeof l.type !== 'string' || !Object.hasOwn(CABLE_TYPES, l.type)) refus(`${ou} : « type » doit être l'un de : ${Object.keys(CABLE_TYPES).join(', ')}.`);
    if (!admis.includes(l.type)) refus(`${ou} : le type « ${l.type} » ne convient pas à des ${cu ? 'ports RJ45 ou des prises murales (cuivre)' : 'ports optiques'}. Types possibles ici : ${admis.join(', ')}.`);
    let longueur = null;
    if (l.longueur !== undefined && l.longueur !== null) {
      if (typeof l.longueur !== 'number' || !Number.isFinite(l.longueur)) refus(`${ou} : « longueur » doit être un nombre de mètres${typeof l.longueur === 'string' ? ' (sans guillemets)' : ''}.`);
      if (l.longueur < 0.1 || l.longueur > 10000) refus(`${ou} : « longueur » doit être comprise entre 0.1 et 10000 m.`);
      longueur = Math.round(l.longueur * 100) / 100;
    }
    const k = paire(a, b);
    if (vues.has(k)) refus(`${ou} : cette liaison est déjà décrite, à la liaison n° ${vues.get(k)}.`);
    vues.set(k, i + 1);
    const avant = existants.get(k) || null, de = X.libelle(a), vers = X.libelle(b);
    if (avant) {
      const v = { type: l.type, length: longueur ?? avant.length };
      liaisons.push({ action: avant.type === v.type && avant.length === v.length ? 'inchangee' : 'modifier', id: avant.id, a, b, de, vers, ...v });
      return;
    }
    for (const [x, y] of [[a, b], [b, a]]) { const pris = occupant(x, y); if (pris) refus(`${ou} : ${X.libelle(x)} est déjà câblé${X.passif(x) ? ' de ce côté' : ''}, vers ${X.libelle(pris)}. Débranchez-le d'abord dans NetCarto, ou corrigez la liaison.`); }
    ajouter(a, b); ajouter(b, a);
    liaisons.push({ action: 'creer', id: null, a, b, de, vers, type: l.type, length: longueur ?? LONGUEUR_DEFAUT });
  });
  return { liaisons };
}

/* Applique un plan rendu par lireCablage. Renvoie le nombre de câbles créés. À appeler dans une opération du magasin (Store.commit). */
function ecrireCablage(db, plan) {
  const crees = [];
  for (const l of plan.liaisons) {
    if (l.action === 'creer') { const c = { id: nextId(db, 'cab'), a: l.a, b: l.b, type: l.type, length: l.length, color: CABLE_TYPES[l.type].color, label: '' }; db.cables.push(c); crees.push(c); }
    else if (l.action === 'modifier') { const c = db.cables.find(x => x.id === l.id); if (c) { if (c.type !== l.type) c.color = CABLE_TYPES[l.type].color; c.type = l.type; c.length = l.length; } }
  }
  /* Comme à la main : quand une liaison relie maintenant deux ports actifs, le lien monte, et un cordon prend la couleur du VLAN du port réseau */
  const X = indexer(db), fils = new Map();
  for (const c of db.cables) for (const n of [c.a, c.b]) { if (!fils.has(n)) fils.set(n, []); fils.get(n).push(c); }
  const suivre = (noeud, parCable) => {
    const vus = new Set(); let n = noeud, c = parCable;
    for (;;) {
      if (!X.passif(n)) return X.objet.get(n) || null;
      if (vus.has(n)) return null;
      vus.add(n);
      const suite = (fils.get(n) || []).find(k => k !== c);
      if (!suite) return null;
      n = suite.a === n ? suite.b : suite.a; c = suite;
    }
  };
  for (const c of crees) {
    const bouts = [suivre(c.a, c), suivre(c.b, c)];
    if (!bouts[0] || !bouts[1]) continue;
    for (const p of bouts) if (p.status === 'down') p.status = 'up';
    const reseau = bouts.find(p => NET.includes(db.catalog.find(k => k.id === X.equipement.get(p.deviceId)?.catalogId)?.category));
    const couleur = c.type === 'patch' && reseau && reseau.vlan != null ? db.vlans.find(v => v.id === reseau.vlan)?.color : null;
    if (couleur) c.color = couleur;
  }
  return crees.length;
}

/* Le câblage existant, sous la forme du fichier. id : un bâtiment ou un étage (les liaisons qui y ont au moins une extrémité) ; sans id, toute la base. */
function exporterCablage(db, id = null) {
  const X = indexer(db), piece = new Map(db.rooms.map(r => [r.id, r])), etage = new Map(db.floors.map(f => [f.id, f])), baie = new Map(db.racks.map(r => [r.id, r]));
  const lieu = n => {
    const o = X.objet.get(n); if (!o) return [];
    const d = X.estPrise.has(n) ? null : X.equipement.get(o.deviceId), r = piece.get(X.estPrise.has(n) ? o.roomId : d?.rackId ? baie.get(d.rackId)?.roomId : d?.roomId), f = r && etage.get(r.floorId);
    return f ? [f.id, f.buildingId] : [];
  };
  const bout = n => (X.estPrise.has(n) ? { prise: X.objet.get(n).label } : { equipement: X.equipement.get(X.objet.get(n).deviceId).hostname, port: X.objet.get(n).name });
  const liaisons = db.cables.filter(c => X.objet.has(c.a) && X.objet.has(c.b) && (!id || lieu(c.a).includes(id) || lieu(c.b).includes(id)))
    .map(c => ({ de: bout(c.a), vers: bout(c.b), type: c.type, longueur: c.length, _tri: X.libelle(c.a) }))
    .sort((a, b) => a._tri.localeCompare(b._tri, 'fr', { numeric: true })).map(({ _tri, ...l }) => l);
  return { format: 'netcarto-cablage', version: 1, liaisons };
}

/* Ce qu'un plan va faire, en nombres : pour l'aperçu avant import */
function resumeCablage(plan) {
  const n = a => plan.liaisons.filter(x => x.action === a).length;
  return { creees: n('creer'), modifiees: n('modifier'), inchangees: n('inchangee'), rien: plan.liaisons.every(x => x.action === 'inchangee') };
}

export { ecrireCablage, exporterCablage, lireCablage, resumeCablage };
