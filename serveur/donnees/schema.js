/* Correspondance entre le modèle JSON de NetCarto (celui de l'interface et des exports) et les tables.
   Pour chaque collection : la table, la clé, et la liste des champs [propriété JSON, colonne, type].
   Types : id, ref (identifiant d'un autre objet), ref? (ou vide), obj (fichier 3D au format OBJ, ou vide), txt, txt! (non vide), num, num?, int, int?,
   bool, objet (objet JSON, pas une liste), textes (liste de textes), et trois textes à forme imposée parce qu'ils sont insérés dans la page : coul (couleur #rrggbb ou #rgb, ou vide),
   img (image intégrée « data:image/… », ou vide), date (AAAA-MM-JJ, ou vide). Un type suivi de « ~ » est facultatif : la propriété est absente du JSON quand la colonne est vide.
   Une propriété « a.b » désigne un objet imbriqué. */
'use strict';
const { ErreurMetier } = require('./erreurs');

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/* Formes imposées aux valeurs que l'interface insère dans la page, et longueur maximale d'un texte libre */
const COULEUR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, IMAGE = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml)[;,]/, DATE = /^\d{4}-\d{2}-\d{2}$/, IMAGE_MAX = 8 * 1048576, TEXTE_MAX = 20000;
/* Catégories du catalogue : la même liste que CATEGORIES dans js/config.js (serveur/tests/categories.test.js les compare).
   Elle était écrite dans une contrainte de la base jusqu'à la migration 009 ; elle est ici pour qu'une catégorie s'ajoute sans reconstruire une table. */
const CATEGORIES = ['switch', 'router', 'firewall', 'ap', 'passive', 'rack', 'ups', 'server', 'phone', 'camera', 'printer', 'other', 'consumable'];
const COLLECTIONS = {
  vlans:     { table: 'vlans', cle: 'id', ordre: 'id', champs: [['id', 'id', 'int'], ['name', 'nom', 'txt!'], ['color', 'couleur', 'coul'], ['subnet', 'sous_reseau', 'txt']] },
  sites:     { table: 'sites', cle: 'id', champs: [['id', 'id', 'id'], ['name', 'nom', 'txt!'], ['code', 'code', 'txt'], ['address', 'adresse', 'txt']] },
  buildings: { table: 'batiments', cle: 'id', champs: [['id', 'id', 'id'], ['siteId', 'site_id', 'ref'], ['code', 'code', 'txt!'], ['name', 'nom', 'txt!']] },
  floors:    { table: 'etages', cle: 'id', champs: [['id', 'id', 'id'], ['buildingId', 'batiment_id', 'ref'], ['level', 'niveau', 'int'], ['name', 'nom', 'txt!'], ['width', 'largeur', 'num'], ['height', 'profondeur', 'num'], ['planImage', 'image_plan', 'img'], ['ceiling', 'hauteur_plafond', 'num~']] },
  rooms:     { table: 'pieces', cle: 'id', champs: [['id', 'id', 'id'], ['floorId', 'etage_id', 'ref'], ['name', 'nom', 'txt!'], ['type', 'type', 'txt!'], ['x', 'x', 'num'], ['y', 'y', 'num'], ['w', 'largeur', 'num'], ['h', 'profondeur', 'num'], ['model3d', 'modele_3d', 'obj~']] },
  catalog:   { table: 'catalogue', cle: 'id', enfants: 'ports', champs: [['id', 'id', 'id'], ['category', 'categorie', `parmi:${CATEGORIES.join('|')}`], ['brand', 'marque', 'txt'], ['model', 'modele', 'txt!'], ['ref', 'reference', 'txt'], ['template', 'gabarit', 'txt!'], ['mount', 'montage', 'txt!'], ['heightU', 'hauteur_u', 'int'], ['layer', 'niveau', 'txt?'],
               ['poeBudgetW', 'budget_poe_w', 'num'], ['poeDrawW', 'conso_poe_w', 'num'], ['powerW', 'puissance_w', 'num'], ['firmware', 'firmware', 'txt'], ['specs', 'caracteristiques', 'objet'],
               ['visual.color', 'couleur', 'coul'], ['visual.accent', 'accent', 'coul'], ['visual.logo', 'logo', 'txt'], ['visual.frontImage', 'image_facade', 'img'], ['visual.width', 'largeur_m', 'num~'], ['visual.depth', 'profondeur_m', 'num~'], ['description', 'description', 'txt']] },
  stock:     { table: 'stock', cle: 'catalogId', champs: [['catalogId', 'catalogue_id', 'id'], ['available', 'disponible', 'int'], ['threshold', 'seuil', 'int'], ['location', 'lieu', 'txt'], ['roomId', 'piece_id', 'ref?']] },
  units:     { table: 'exemplaires', cle: 'id', ordre: 'rowid', champs: [['id', 'id', 'id'], ['catalogId', 'catalogue_id', 'ref'], ['serial', 'serie', 'txt!'], ['roomId', 'piece_id', 'ref?'], ['location', 'lieu', 'txt'], ['note', 'note', 'txt'], ['date', 'date_entree', 'date']] },
  racks:     { table: 'baies', cle: 'id', champs: [['id', 'id', 'id'], ['roomId', 'piece_id', 'ref'], ['catalogId', 'catalogue_id', 'ref'], ['name', 'nom', 'txt!'], ['heightU', 'hauteur_u', 'int'], ['x', 'x', 'num'], ['y', 'y', 'num'], ['serial', 'serie', 'txt'], ['installDate', 'date_installation', 'date'], ['status', 'statut', 'txt!']] },
  devices:   { table: 'equipements', cle: 'id', champs: [['id', 'id', 'id'], ['catalogId', 'catalogue_id', 'ref'], ['hostname', 'nom_hote', 'txt!'], ['rackId', 'baie_id', 'ref?'], ['u', 'u', 'int?'], ['roomId', 'piece_id', 'ref?'], ['x', 'x', 'num?'], ['y', 'y', 'num?'], ['serial', 'serie', 'txt'], ['ip', 'ip', 'txt'], ['mac', 'mac', 'txt'],
               ['firmware', 'firmware', 'txt'], ['installDate', 'date_installation', 'date'], ['status', 'statut', 'txt!'], ['layer', 'niveau', 'txt~'], ['notes', 'notes', 'txt']] },
  ports:     { table: 'ports', cle: 'id', ordre: 'rowid', champs: [['id', 'id', 'id'], ['deviceId', 'equipement_id', 'ref'], ['idx', 'idx', 'int'], ['name', 'nom', 'txt!'], ['kind', 'type', 'txt!'], ['role', 'role', 'txt!'], ['speed', 'debit', 'num'], ['status', 'etat', 'txt!'], ['vlan', 'vlan', 'int?'],
               ['poe.capable', 'poe_possible', 'bool'], ['poe.watts', 'poe_watts', 'num'], ['mac', 'mac', 'txt'], ['connected', 'connecte', 'txt'], ['description', 'description', 'txt']] },
  outlets:   { table: 'prises', cle: 'id', champs: [['id', 'id', 'id'], ['roomId', 'piece_id', 'ref'], ['label', 'repere', 'txt!'], ['x', 'x', 'num'], ['y', 'y', 'num'], ['usage', 'usage', 'txt!']] },
  cables:    { table: 'cables', cle: 'id', extremites: true, champs: [['id', 'id', 'id'], ['type', 'type', 'parmi:cat6a|patch|om3|os2|dac'], ['length', 'longueur', 'num'], ['color', 'couleur', 'coul'], ['label', 'libelle', 'txt']] },
  interventions: { table: 'interventions', cle: 'id', ordre: 'cree_le, rowid', champs: [['id', 'id', 'id'], ['ref', 'ref', 'ref?'], ['title', 'titre', 'txt!'], ['note', 'note', 'txt'], ['date', 'date_prevue', 'date'], ['assignee', 'charge', 'txt'], ['status', 'statut', 'txt!'], ['createdBy', 'auteur', 'txt'], ['createdAt', 'cree_le', 'int'], ['doneAt', 'fait_le', 'int?']] },
  history:   { table: 'journal', cle: 'id', ordre: 'date DESC, rowid DESC', champs: [['id', 'id', 'id'], ['ts', 'date', 'int'], ['type', 'type', 'parmi:add|move|remove|edit|stock|import|catalog'], ['text', 'texte', 'txt'], ['ref', 'ref', 'ref?']] },
};
/* Ordre d'écriture qui respecte les dépendances (utile pour un remplacement complet) */
const ORDRE = ['vlans', 'sites', 'buildings', 'floors', 'rooms', 'catalog', 'stock', 'units', 'racks', 'devices', 'ports', 'outlets', 'cables', 'interventions', 'history'];
/* Sections ajoutées après la première version : un document plus ancien, qui ne les a pas, reste accepté */
const FACULTATIVES = ['interventions', 'units'];
/* Groupes de ports d'un modèle du catalogue (table fille) */
const GROUPE = [['kind', 'type', 'txt!'], ['count', 'nombre', 'int'], ['speed', 'debit', 'num'], ['poe', 'poe', 'bool'], ['role', 'role', 'txt!'], ['prefix', 'prefixe', 'txt'], ['start', 'debut', 'int'], ['names', 'noms', 'textes~']];
/* Préfixe de l'identifiant de chaque collection. L'interface reconnaît le genre d'un objet à son préfixe (« dev-… » est un équipement,
   « p-… » un port) : un identifiant sans le bon préfixe ne s'afficherait pas, ou ferait échouer la page. Même table que js/forme.js. */
const PREFIXES = { sites: 'site', buildings: 'bld', floors: 'flr', rooms: 'room', racks: 'rack', devices: 'dev', ports: 'p', outlets: 'o', cables: 'cab', catalog: 'cat', interventions: 'int', units: 'ex' };
/* Nom des ressources dans les adresses de l'API */
const RESSOURCES = { sites: 'sites', batiments: 'buildings', etages: 'floors', pieces: 'rooms', baies: 'racks', equipements: 'devices', ports: 'ports', prises: 'outlets', cables: 'cables', catalogue: 'catalog', stock: 'stock', exemplaires: 'units', vlans: 'vlans', interventions: 'interventions', journal: 'history' };

const lire = (o, chemin) => chemin.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
function ecrire(o, chemin, v) { const ks = chemin.split('.'); let x = o; for (const k of ks.slice(0, -1)) x = x[k] || (x[k] = {}); x[ks.at(-1)] = v; }
/* Fichier 3D d'une pièce, au format OBJ : du texte, une ligne par sommet ou par face. La même forme de ligne est écrite dans
   js/services/modele-obj.js (LIGNE) : un essai vérifie que les deux s'accordent. Ni lien, ni image, ni code ne passent cette forme. */
const OBJ_MAX = 512000, OBJ_LIGNE_MAX = 500, NB = '-?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?', REF = '-?\\d+(?:/-?\\d*){0,2}', NOM = '[\\w.\\-][\\w .\\-]{0,59}';
const OBJ_LIGNE = new RegExp(`^(?:#.*|v(?:[ \\t]+${NB}){3,6}|vn(?:[ \\t]+${NB}){3}|vt(?:[ \\t]+${NB}){1,3}|f(?:[ \\t]+${REF}){3,32}|l(?:[ \\t]+${REF}){2,32}|[og][ \\t]+${NOM}|s[ \\t]+(?:off|on|\\d+)|usemtl[ \\t]+${NOM}|mtllib[ \\t]+${NOM})$`);
function formeObj(texte) {
  if (typeof texte !== 'string' || !texte || texte.length > OBJ_MAX) return false;
  for (const brute of texte.split('\n')) { const l = brute.trim(); if (l && (l.length > OBJ_LIGNE_MAX || !OBJ_LIGNE.test(l))) return false; }
  return true;
}
/* Un nombre de la base tient dans la plage des entiers exacts de JavaScript (2^53). Au-delà, la base le range mais ne sait plus le rendre :
   toute lecture de la table échoue, pour tout le monde. Aucune grandeur de l'inventaire n'approche cette limite. */
const nombre = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER;
const refus = (ou, prop, quoi) => new ErreurMetier('invalide', `${ou} : ${quoi} pour « ${prop} ».`);

const court = (v, prop, ou) => { if (v.length > TEXTE_MAX) throw refus(ou, prop, `texte trop long (${TEXTE_MAX} caractères au plus)`); return v; };
/* Contrôle et convertit une valeur JSON vers sa valeur de colonne */
function versColonne(v, type, prop, ou) {
  const facultatif = type.endsWith('~'), t = facultatif ? type.slice(0, -1) : type;
  if (facultatif && v === undefined) return null;
  const vide = v === null || v === undefined;
  // Liste fermée : « parmi:a|b|c ». Pour un champ affiché dans la page, c'est la seule forme sûre.
  if (t.startsWith('parmi:')) { if (typeof v !== 'string' || !t.slice(6).split('|').includes(v)) throw refus(ou, prop, `valeur hors de la liste permise (${t.slice(6).split('|').join(', ')})`); return v; }
  switch (t) {
    case 'id': if (typeof v !== 'string' || !ID.test(v)) throw refus(ou, prop, 'identifiant invalide (lettres, chiffres, tirets ; 64 caractères au plus)'); return v;
    case 'ref': if (typeof v !== 'string' || !ID.test(v)) throw refus(ou, prop, 'référence manquante ou invalide'); return v;
    case 'ref?': if (vide || v === '') return null; if (typeof v !== 'string' || !ID.test(v)) throw refus(ou, prop, 'référence invalide'); return v;
    case 'txt': if (typeof v !== 'string') throw refus(ou, prop, 'texte attendu'); return court(v, prop, ou);
    case 'txt!': if (typeof v !== 'string' || !v.trim()) throw refus(ou, prop, 'valeur manquante'); return court(v, prop, ou);
    case 'txt?': if (vide) return null; if (typeof v !== 'string') throw refus(ou, prop, 'texte attendu'); return court(v, prop, ou);
    case 'coul': if (vide || v === '') return ''; if (typeof v !== 'string' || !COULEUR.test(v)) throw refus(ou, prop, 'couleur attendue au format #rrggbb'); return v;
    case 'img': if (vide || v === '') return ''; if (typeof v !== 'string' || !IMAGE.test(v) || v.length > IMAGE_MAX) throw refus(ou, prop, 'image intégrée attendue (PNG, JPEG, WebP, GIF ou SVG, 8 Mo au plus)'); return v;
    case 'obj': if (vide || v === '') return null; if (!formeObj(v)) throw refus(ou, prop, 'fichier 3D attendu au format OBJ (texte, 512 Ko au plus ; lignes v, vn, vt, f, l, o, g, s, usemtl, mtllib)'); return v;
    case 'date': if (vide || v === '') return ''; if (typeof v !== 'string' || !DATE.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) throw refus(ou, prop, 'date attendue au format AAAA-MM-JJ'); return v;
    case 'num': if (!nombre(v)) throw refus(ou, prop, 'nombre attendu (dans les limites admises)'); return v;
    case 'num?': if (vide) return null; if (!nombre(v)) throw refus(ou, prop, 'nombre attendu (dans les limites admises)'); return v;
    case 'int': if (!Number.isSafeInteger(v)) throw refus(ou, prop, 'nombre entier attendu (dans les limites admises)'); return v;
    case 'int?': if (vide) return null; if (!Number.isSafeInteger(v)) throw refus(ou, prop, 'nombre entier attendu (dans les limites admises)'); return v;
    case 'bool': if (typeof v !== 'boolean') throw refus(ou, prop, 'vrai ou faux attendu'); return v ? 1 : 0;
    case 'objet': { if (vide || typeof v !== 'object' || Array.isArray(v)) throw refus(ou, prop, 'objet attendu'); const j = JSON.stringify(v); if (j.length > TEXTE_MAX) throw refus(ou, prop, `objet trop volumineux (${TEXTE_MAX} caractères au plus)`); return j; }
    case 'textes': if (!Array.isArray(v) || v.some(x => typeof x !== 'string' || x.length > 100)) throw refus(ou, prop, 'liste de textes attendue'); return JSON.stringify(v);
    default: throw new Error('type de champ inconnu : ' + type);
  }
}
function versValeur(c, type) {
  const facultatif = type.endsWith('~'), t = facultatif ? type.slice(0, -1) : type;
  if (facultatif && c === null) return undefined;
  if (t === 'bool') return !!c;
  if (t === 'objet' || t === 'textes') return c === null ? null : JSON.parse(c);
  return c;
}
/* Refuse toute propriété inconnue : sans cela, elle serait perdue en silence à l'enregistrement */
function sansInconnues(o, champs, ou, extra = []) {
  const connus = new Set(extra);
  for (const [prop] of champs) { connus.add(prop.split('.')[0]); }
  for (const k of Object.keys(o)) if (!connus.has(k)) throw new ErreurMetier('invalide', `${ou} : propriété inconnue « ${k} ».`);
  for (const [prop] of champs) if (prop.includes('.')) { const [parent, enfant] = prop.split('.'); void enfant; const sous = o[parent]; if (sous == null || typeof sous !== 'object') throw refus(ou, parent, 'objet attendu'); const permis = new Set(champs.filter(([p]) => p.startsWith(parent + '.')).map(([p]) => p.split('.')[1])); for (const k of Object.keys(sous)) if (!permis.has(k)) throw new ErreurMetier('invalide', `${ou} : propriété inconnue « ${parent}.${k} ».`); }
}
/* Extrémité d'un câble : l'identifiant d'un port (p-…) ou d'une prise (o-…) */
function extremite(v, prop, ou) {
  if (typeof v !== 'string' || !ID.test(v)) throw refus(ou, prop, 'extrémité manquante ou invalide');
  if (v.startsWith('p-')) return { port: v, prise: null };
  if (v.startsWith('o-')) return { port: null, prise: v };
  throw refus(ou, prop, 'extrémité qui n\'est ni un port ni une prise');
}
/* Objet JSON → ligne de table (et lignes filles éventuelles).
   existant : l'objet décrit un élément déjà en base (la valeur « avant » d'un lot) ; son identifiant n'est alors pas rejugé,
   pour qu'un élément créé par une version précédente reste modifiable et supprimable. */
function versLigne(collection, o, existant = false) {
  const spec = COLLECTIONS[collection], ou = collection;
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new ErreurMetier('invalide', `${ou} : objet attendu.`);
  sansInconnues(o, spec.champs, ou, [...(spec.extremites ? ['a', 'b'] : []), ...(spec.enfants ? [spec.enfants] : [])]);
  const ligne = {};
  for (const [prop, col, type] of spec.champs) ligne[col] = versColonne(lire(o, prop), type, prop, ou);
  const prefixe = PREFIXES[collection];
  if (prefixe && !existant && !o.id.startsWith(prefixe + '-')) throw new ErreurMetier('invalide', `${ou} : l'identifiant « ${o.id} » doit commencer par « ${prefixe}- ».`);
  if (spec.extremites) { const a = extremite(o.a, 'a', ou), b = extremite(o.b, 'b', ou); Object.assign(ligne, { a_port_id: a.port, a_prise_id: a.prise, b_port_id: b.port, b_prise_id: b.prise }); }
  let filles = null;
  if (spec.enfants) {
    if (!Array.isArray(o[spec.enfants])) throw refus(ou, spec.enfants, 'liste attendue');
    filles = o[spec.enfants].map((g, i) => { const w = `${ou}.${spec.enfants}[${i}]`; if (!g || typeof g !== 'object') throw new ErreurMetier('invalide', `${w} : objet attendu.`); sansInconnues(g, GROUPE, w); const l = { ordre: i }; for (const [prop, col, type] of GROUPE) l[col] = versColonne(g[prop], type, prop, w); return l; });
  }
  return { ligne, filles };
}
/* Ligne de table → objet JSON */
function versObjet(collection, ligne, filles = null) {
  const spec = COLLECTIONS[collection], o = {};
  for (const [prop, col, type] of spec.champs) { const v = versValeur(ligne[col], type); if (v !== undefined) ecrire(o, prop, v); }
  if (spec.extremites) { o.a = ligne.a_port_id || ligne.a_prise_id; o.b = ligne.b_port_id || ligne.b_prise_id; }
  if (spec.enfants) o[spec.enfants] = (filles || []).map(l => { const g = {}; for (const [prop, col, type] of GROUPE) { const v = versValeur(l[col], type); if (v !== undefined) g[prop] = v; } return g; });
  return o;
}
const colonnes = collection => { const s = COLLECTIONS[collection]; return [...s.champs.map(c => c[1]), ...(s.extremites ? ['a_port_id', 'a_prise_id', 'b_port_id', 'b_prise_id'] : [])]; };
const colonneCle = collection => { const s = COLLECTIONS[collection]; return s.champs.find(c => c[0] === s.cle)[1]; };

module.exports = { CATEGORIES, COLLECTIONS, ORDRE, FACULTATIVES, GROUPE, PREFIXES, RESSOURCES, ID, versLigne, versObjet, colonnes, colonneCle };
