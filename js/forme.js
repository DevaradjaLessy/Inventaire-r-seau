/* Forme des données : ce qu'un fichier importé, une base relue dans le navigateur ou une base reçue du serveur doit respecter
   avant d'entrer dans la page. C'est le pendant, côté interface, de serveur/donnees/schema.js : mêmes champs, mêmes types.
   Un essai du serveur vérifie que les deux tables ne divergent pas.

   Pourquoi tout contrôler : ces valeurs sont insérées dans la page et servent aux calculs. Un texte à la place d'un nombre
   s'afficherait comme du balisage ; une référence vers rien ou un nom absent ferait planter l'affichage à chaque ouverture.

   Types : id (identifiant de l'objet, au préfixe de sa collection) · ref:c (identifiant d'un objet existant de la collection c ;
   plusieurs collections séparées par « | ») · ref?:c (ou vide) · lien? (identifiant bien formé, sans contrôle d'existence : l'objet
   visé a pu être supprimé depuis) · txt (texte, ou absent) · txt! (texte non vide) · num (nombre, ou absent) · num! (nombre) ·
   pos (nombre strictement positif) · int (entier, ou absent) · entpos (entier strictement positif) · bool · objet · liste ·
   textes (liste de textes, ou absent) ·
   obj (fichier 3D d'une pièce, au format OBJ) · coul (#rrggbb ou #rgb) · img (image intégrée « data:image/… », jamais une adresse) · date (AAAA-MM-JJ) · parmi:NOM (liste fermée).
   Un champ absent est accepté quand son type le permet : un export d'une version plus ancienne reste lisible. */
import { formeObj } from './services/modele-obj.js';
import { CABLE_TYPES, CATEGORIES, DEVICE_STATUS, HISTORY_TYPES, INTERV_STATUS, OUTLET_USAGE, PORT_KIND, PORT_ROLE, PORT_STATUS, PREFIX_TYPE } from './config.js';

const ID = /^[A-Za-z0-9_-]{1,64}$/, COULEUR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, COULEUR_ANCIENNE = /^#[0-9a-fA-F]{3,8}$/, IMAGE = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml)[;,]/, DATE = /^\d{4}-\d{2}-\d{2}$/;
const LISTES = { CABLE_TYPES, CATEGORIES, DEVICE_STATUS, HISTORY_TYPES, INTERV_STATUS, OUTLET_USAGE, PORT_KIND, PORT_ROLE, PORT_STATUS };
/* Genre attendu pour l'identifiant de chaque collection (celui que donne son préfixe : « dev-… » est un équipement) */
const GENRE = { sites: 'site', buildings: 'building', floors: 'floor', rooms: 'room', racks: 'rack', devices: 'device', ports: 'port', outlets: 'outlet', cables: 'cable', catalog: 'catalog', interventions: 'intervention', units: 'unit' };

const FORME = {
  vlans: { id: 'vlan', name: 'txt!', color: 'coul', subnet: 'txt' },
  sites: { id: 'id', name: 'txt!', code: 'txt', address: 'txt' },
  buildings: { id: 'id', siteId: 'ref:sites', code: 'txt!', name: 'txt!' },
  floors: { id: 'id', buildingId: 'ref:buildings', level: 'int', name: 'txt!', width: 'pos', height: 'pos', planImage: 'img', ceiling: 'num' },
  rooms: { id: 'id', floorId: 'ref:floors', name: 'txt!', type: 'txt!', x: 'num!', y: 'num!', w: 'num!', h: 'num!', model3d: 'obj' },
  catalog: { id: 'id', category: 'parmi:CATEGORIES', brand: 'txt', model: 'txt!', ref: 'txt', template: 'txt!', mount: 'txt!', heightU: 'int', layer: 'txt', poeBudgetW: 'num', poeDrawW: 'num', powerW: 'num',
    firmware: 'txt', specs: 'objet', 'visual.color': 'coul', 'visual.accent': 'coul', 'visual.logo': 'txt', 'visual.frontImage': 'img', 'visual.width': 'num', 'visual.depth': 'num', description: 'txt', ports: 'liste' },
  stock: { catalogId: 'ref:catalog', available: 'int', threshold: 'int', location: 'txt', roomId: 'ref?:rooms' },
  // Exemplaires en réserve : sous le compteur du stock d'un modèle, ceux dont on connaît le numéro de série
  units: { id: 'id', catalogId: 'ref:catalog', serial: 'txt!', roomId: 'ref?:rooms', location: 'txt', note: 'txt', date: 'date' },
  racks: { id: 'id', roomId: 'ref:rooms', catalogId: 'ref:catalog', name: 'txt!', heightU: 'entpos', x: 'num', y: 'num', serial: 'txt', installDate: 'date', status: 'parmi:DEVICE_STATUS' },
  devices: { id: 'id', catalogId: 'ref:catalog', hostname: 'txt!', rackId: 'ref?:racks', u: 'int', roomId: 'ref?:rooms', x: 'num', y: 'num', serial: 'txt', ip: 'txt', mac: 'txt', firmware: 'txt', installDate: 'date',
    status: 'parmi:DEVICE_STATUS', layer: 'txt', notes: 'txt' },
  ports: { id: 'id', deviceId: 'ref:devices', idx: 'int', name: 'txt!', kind: 'parmi:PORT_KIND', role: 'parmi:PORT_ROLE', speed: 'num', status: 'parmi:PORT_STATUS', vlan: 'int', poe: 'objet!', 'poe.capable': 'bool', 'poe.watts': 'num',
    mac: 'txt', connected: 'txt', description: 'txt' },
  outlets: { id: 'id', roomId: 'ref:rooms', label: 'txt!', x: 'num', y: 'num', usage: 'parmi:OUTLET_USAGE' },
  cables: { id: 'id', a: 'ref:ports|outlets', b: 'ref:ports|outlets', type: 'parmi:CABLE_TYPES', length: 'num', color: 'coul', label: 'txt' },
  interventions: { id: 'id', ref: 'lien?', title: 'txt!', note: 'txt', date: 'date', assignee: 'txt', status: 'parmi:INTERV_STATUS', createdBy: 'txt', createdAt: 'num', doneAt: 'num' },
  history: { id: 'lien?', ts: 'num', type: 'parmi:HISTORY_TYPES', text: 'txt', ref: 'lien?' },
};
/* Groupes de ports d'un modèle du catalogue */
const GROUPE = { kind: 'parmi:PORT_KIND', count: 'int', speed: 'num', poe: 'bool', role: 'txt', prefix: 'txt', start: 'int', names: 'textes' };

const lire = (o, chemin) => chemin.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const absent = v => v === null || v === undefined;
const nombre = v => typeof v === 'number' && Number.isFinite(v);
/* Même limite que le serveur (schema.js) : un nombre tient dans la plage des entiers exacts, 2^53. Au-delà, la base du serveur ne sait plus le rendre. */
const dansLimites = v => nombre(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER;
/* Renvoie ce qui ne va pas dans la valeur, ou '' si elle convient. existe(collections, id) dit si la référence mène quelque part.
   ancienne : la valeur vient d'une base déjà enregistrée (serveur ou navigateur). Les règles resserrées depuis (couleur, type de câble, limite des nombres)
   gardent alors leur ancienne forme : une valeur écrite par une version précédente ne doit jamais faire refuser toute la base à l'ouverture.
   Elles restent inoffensives à l'affichage ; la règle stricte s'applique à tout ce qui entre (fichier importé, saisie). */
function defaut(v, type, existe, ancienne = false) {
  const [t, cible] = type.split(':'), bon = ancienne ? nombre : dansLimites;
  switch (t) {
    case 'id': case 'vlan': return '';   // contrôlés à part, avec l'unicité
    case 'ref': return typeof v === 'string' && ID.test(v) ? (existe(cible.split('|'), v) ? '' : 'référence vers un élément absent') : 'référence manquante ou invalide';
    case 'ref?': return absent(v) || v === '' ? '' : typeof v === 'string' && ID.test(v) ? (existe(cible.split('|'), v) ? '' : 'référence vers un élément absent') : 'référence invalide';
    case 'lien?': return absent(v) || v === '' || (typeof v === 'string' && ID.test(v)) ? '' : 'identifiant invalide';
    case 'txt': return absent(v) || typeof v === 'string' ? '' : 'texte attendu';
    case 'txt!': return typeof v === 'string' && v.trim() ? '' : 'texte manquant';
    case 'num': return absent(v) || bon(v) ? '' : 'nombre attendu';
    case 'num!': return bon(v) ? '' : 'nombre attendu';
    case 'pos': return bon(v) && v > 0 ? '' : 'nombre positif attendu';
    case 'int': return absent(v) || (Number.isInteger(v) && bon(v)) ? '' : 'nombre entier attendu';
    case 'entpos': return Number.isInteger(v) && bon(v) && v > 0 ? '' : 'nombre entier positif attendu';
    case 'bool': return absent(v) || typeof v === 'boolean' ? '' : 'vrai ou faux attendu';
    case 'objet': return absent(v) || (typeof v === 'object' && !Array.isArray(v)) ? '' : 'objet attendu';
    case 'objet!': return v && typeof v === 'object' && !Array.isArray(v) ? '' : 'objet attendu';
    case 'liste': return absent(v) || Array.isArray(v) ? '' : 'liste attendue';
    case 'textes': return absent(v) || (Array.isArray(v) && v.every(x => typeof x === 'string')) ? '' : 'liste de textes attendue';
    case 'coul': return absent(v) || v === '' || (typeof v === 'string' && (ancienne ? COULEUR_ANCIENNE : COULEUR).test(v)) ? '' : 'couleur attendue au format #rrggbb';
    case 'img': return absent(v) || v === '' || (typeof v === 'string' && IMAGE.test(v)) ? '' : 'image intégrée attendue (jamais une adresse)';
    // Fichier 3D d'une pièce : du texte au format OBJ, dont chaque ligne a une forme admise (services/modele-obj.js)
    case 'obj': return absent(v) || v === '' || formeObj(v) ? '' : 'fichier 3D attendu au format OBJ';
    // Une vraie date : « 2026-02-31 » a la bonne forme mais n'existe pas (même règle que le serveur)
    case 'date': return absent(v) || v === '' || (typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v) ? '' : 'date attendue au format AAAA-MM-JJ';
    // Liste fermée : la valeur doit être une clé de la liste elle-même (« constructor » ou « toString » n'en sont pas)
    case 'parmi': return typeof v === 'string' && (Object.hasOwn(LISTES[cible], v) || (ancienne && cible === 'CABLE_TYPES' && v.trim())) ? '' : 'valeur hors de la liste permise';
    default: return 'type de champ inconnu';
  }
}
/* Noms donnés à l'utilisateur quand une saisie est refusée (à défaut : le nom du champ) */
const LIBELLES = { model3d: 'fichier 3D', ceiling: 'hauteur sous plafond', threshold: 'seuil d\'alerte', available: 'stock disponible', heightU: 'hauteur en U', installDate: 'date d\'installation', date: 'date', planImage: 'fond de plan', 'visual.frontImage': 'photo de façade',
  'ports.count': 'nombre de ports', 'ports.start': 'premier numéro de port', 'ports.speed': 'débit des ports', poeBudgetW: 'budget PoE', poeDrawW: 'consommation PoE', powerW: 'puissance', speed: 'débit', length: 'longueur', vlan: 'VLAN',
  u: 'position en U', hostname: 'nom', name: 'nom', label: 'repère', catalogId: 'modèle', rackId: 'baie', roomId: 'pièce', floorId: 'étage', buildingId: 'bâtiment', siteId: 'site', deviceId: 'équipement', a: 'extrémité', b: 'extrémité',
  width: 'largeur', height: 'profondeur', w: 'largeur', h: 'profondeur', level: 'niveau', color: 'couleur', status: 'état', usage: 'usage', category: 'catégorie', title: 'titre', id: 'identifiant' };
const SECTIONS = { vlans: 'VLAN', sites: 'site', buildings: 'bâtiment', floors: 'étage', rooms: 'pièce', catalog: 'modèle', stock: 'stock', racks: 'baie', devices: 'équipement', ports: 'port', outlets: 'prise', cables: 'câble', interventions: 'intervention' };

const prefixeDe = k => Object.keys(PREFIX_TYPE).find(p => PREFIX_TYPE[p] === GENRE[k]);
/* L'identifiant porte-t-il le préfixe de sa section ? (« dev-… » pour un équipement) */
const horsPrefixe = (k, v) => !!GENRE[k] && !String(v).startsWith(prefixeDe(k) + '-');
/* Défaut de la clé d'un élément (identifiant, ou numéro de VLAN), ou '' */
function defautCle(k, v) {
  if (k === 'vlans') return Number.isInteger(v) && v >= 1 && v <= 4094 ? '' : 'numéro de VLAN attendu, entre 1 et 4094';
  return typeof v === 'string' && ID.test(v) ? '' : 'identifiant manquant ou invalide';
}
/* Premier défaut d'un élément : { prop, quoi }, ou null. La clé et l'unicité se contrôlent à part. */
function defautChamps(k, e, existe, ancienne = false) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return { prop: '', quoi: 'objet attendu' };
  for (const [prop, type] of Object.entries(FORME[k])) { const m = defaut(lire(e, prop), type, existe, ancienne); if (m) return { prop, quoi: m }; }
  if (k === 'catalog') for (const g of e.ports || []) {
    if (!g || typeof g !== 'object') return { prop: 'ports', quoi: 'groupe de ports invalide' };
    for (const [prop, type] of Object.entries(GROUPE)) { const m = defaut(g[prop], type, existe); if (m) return { prop: `ports.${prop}`, quoi: m }; }
  }
  return null;
}
/* Contrôle d'un élément qu'une saisie vient de créer ou de modifier. Renvoie une phrase pour l'utilisateur, ou ''.
   nouveau : l'élément vient d'être créé ; son identifiant doit alors porter le préfixe de sa section. */
function defautSaisie(k, e, existe, nouveau) {
  if (!FORME[k]) return '';
  const cle = k === 'stock' ? 'catalogId' : 'id';
  let d = null;
  const c = k === 'stock' ? '' : defautCle(k, e?.[cle]);
  if (c) d = { prop: cle, quoi: c };
  else if (nouveau && horsPrefixe(k, e[cle])) d = { prop: cle, quoi: `l'identifiant doit commencer par « ${prefixeDe(k)}- »` };
  else d = defautChamps(k, e, existe);
  return d ? `${SECTIONS[k] || k}, « ${LIBELLES[d.prop] || d.prop} » : ${d.quoi}.` : '';
}
/* Contrôle le contenu de toutes les sections d'une base. Renvoie le premier défaut trouvé, en clair, ou null.
   sections : les noms de section attendus (toutes doivent déjà être des listes).
   admis(section, identifiant) : dit si un identifiant sans le préfixe de sa section est admis quand même — c'est le cas d'un objet
   déjà en base, créé avant que la règle existe. Sans cette fonction, tout identifiant doit porter son préfixe (fichier venu d'ailleurs).
   ancienne : la base est déjà enregistrée ; les règles resserrées depuis gardent leur ancienne forme (voir « defaut »). */
function controlerContenu(d, sections, admis = null, ancienne = false) {
  const ou = (k, i, prop, quoi) => `Section « ${k} », élément n° ${i + 1}, « ${prop} » : ${quoi}.`;
  // 1. Identifiants : bien formés, du bon genre, uniques — et relevés pour le contrôle des références
  const ids = {}, anciens = new Map();
  for (const k of sections) {
    if (!FORME[k]) continue;
    const vus = ids[k] = new Set(), cle = k === 'stock' ? 'catalogId' : 'id';
    for (let i = 0; i < d[k].length; i++) {
      const e = d[k][i];
      if (!e || typeof e !== 'object' || Array.isArray(e)) return `Section « ${k} », élément n° ${i + 1} : objet attendu.`;
      const v = e[cle];
      if (k === 'history') { if (!absent(v)) vus.add(v); continue; }   // l'historique n'est visé par aucune référence
      const m = defautCle(k, v);
      if (m) return ou(k, i, cle, m);
      if (horsPrefixe(k, v)) {
        if (!admis || !admis(k, v)) return ou(k, i, cle, `l'identifiant ne porte pas le préfixe de sa section (« ${prefixeDe(k)}- »)`);
        // Sans préfixe, le genre de l'objet ne se lit plus dans son identifiant : il doit au moins être unique dans toute la base
        if (anciens.has(v)) return ou(k, i, cle, `identifiant déjà utilisé dans la section « ${anciens.get(v)} »`);
        anciens.set(v, k);
      }
      if (vus.has(v)) return ou(k, i, cle, 'identifiant en double');
      vus.add(v);
    }
  }
  const existe = (collections, v) => collections.some(c => ids[c]?.has(v));
  // 2. Chaque champ a la forme attendue ; chaque référence mène à un élément présent
  for (const k of sections) {
    if (!FORME[k]) continue;
    for (let i = 0; i < d[k].length; i++) { const m = defautChamps(k, d[k][i], existe, ancienne); if (m) return ou(k, i, m.prop, m.quoi); }
  }
  return null;
}

export { controlerContenu, defautSaisie, horsPrefixe, FORME, GENRE, GROUPE, IMAGE };
