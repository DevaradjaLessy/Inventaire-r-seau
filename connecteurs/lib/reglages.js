/* Contrôle des réglages de la supervision, au démarrage. Une faute de frappe doit arrêter le serveur avec un message qui nomme la clé :
   la laisser passer donnait, selon le cas, des relevés sans pause (« intervalle = "30s" »), une communauté par défaut essayée à la place
   de la bonne (« communaute »), ou une panne apparente de tous les équipements (« authProtocol = "sha-256" »). */
'use strict';

const AUTH = ['md5', 'sha', 'sha224', 'sha256', 'sha384', 'sha512'], PRIV = ['des', 'aes', 'aes256b', 'aes256r'];
const texte = v => typeof v === 'string' && v.trim() !== '', entier = (v, min, max) => Number.isInteger(v) && v >= min && v <= max, vraiFaux = v => typeof v === 'boolean';
const adresse = v => texte(v) && /^https?:\/\//i.test(v);
/* Par type de source : clé → [contrôle, ce qui est attendu]. Un « ! » après le nom marque une clé obligatoire. */
const COMMUNES = { type: [texte, 'un texte'], nom: [texte, 'un texte'], timeoutMs: [v => entier(v, 100, 600000), 'un nombre entier de millisecondes, entre 100 et 600000'] };
const CLES = {
  prtg: { 'url!': [adresse, 'une adresse en http:// ou https://'], apiToken: [texte, 'un texte, ou « env:NOM »'], username: [texte, 'un texte'], passhash: [texte, 'un texte, ou « env:NOM »'], insecureTls: [vraiFaux, 'true ou false'] },
  zabbix: { 'url!': [adresse, 'une adresse en http:// ou https://'], 'apiToken!': [texte, 'le jeton d\'API, ou « env:NOM »'], groupes: [v => Array.isArray(v) && v.every(texte), 'une liste de noms de groupes'], seuilErreurs: [v => entier(v, 1, 1e9), 'un nombre entier positif'],
    ageMaxMinutes: [v => entier(v, 1, 10080), 'un nombre entier de minutes, entre 1 et 10080'], insecureTls: [vraiFaux, 'true ou false'] },
  json: { 'url!': [adresse, 'une adresse en http:// ou https://'], jeton: [texte, 'un texte, ou « env:NOM »'], insecureTls: [vraiFaux, 'true ou false'] },
  snmp: { version: [v => ['2c', '2', '3', 2, 3].includes(v), '« 2c » ou 3'], community: [texte, 'un texte, ou « env:NOM »'], user: [texte, 'un texte, ou « env:NOM »'], authKey: [texte, 'un texte, ou « env:NOM »'], privKey: [texte, 'un texte, ou « env:NOM »'],
    authProtocol: [v => AUTH.includes(v), `l'un de : ${AUTH.join(', ')}`], privProtocol: [v => PRIV.includes(v), `l'un de : ${PRIV.join(', ')}`], port: [v => entier(v, 1, 65535), 'un numéro de port'],
    'devices!': [v => Array.isArray(v), 'une liste d\'équipements : [{ ip, hostname }]'], lldp: [vraiFaux, 'true ou false'], macs: [vraiFaux, 'true ou false'], seuilErreurs: [v => entier(v, 1, 1e9), 'un nombre entier positif'],
    echecsAvantPanne: [v => entier(v, 1, 10), 'un nombre entier, entre 1 et 10'], budgetEquipementMs: [v => entier(v, 500, 600000), 'un nombre entier de millisecondes, entre 500 et 600000'] },
  // La simulation peut se faire passer pour une autre source dans une démonstration : elle admet une adresse et un jeton, qu'elle n'utilise pas
  simulation: { devices: [v => Array.isArray(v), 'une liste d\'équipements'], url: [texte, 'un texte'], apiToken: [texte, 'un texte'] },
};
/* Clés qui portent un secret : leur valeur n'est jamais citée dans un message d'erreur, qui part au journal */
const SECRETES = ['apiToken', 'passhash', 'jeton', 'community', 'authKey', 'privKey', 'user', 'username'];
const genre = v => (Array.isArray(v) ? 'liste' : typeof v === 'string' ? 'texte' : typeof v === 'number' ? 'nombre' : typeof v === 'boolean' ? 'vrai ou faux' : 'objet');
const EQUIPEMENT = { 'ip!': [texte, 'l\'adresse de l\'équipement'], hostname: [texte, 'un texte'], port: [v => entier(v, 1, 65535), 'un numéro de port'] };

/* Contrôle un objet contre sa table de clés. ou : « Source n° 2 (snmp) » */
function controler(o, table, ou) {
  const nu = k => k.replace(/!$/, ''), admises = Object.keys(table).map(nu);
  for (const k of Object.keys(o)) {
    if (k.startsWith('_')) continue;   // commentaire laissé dans le fichier
    if (!admises.includes(k)) throw new Error(`${ou} : clé « ${k} » inconnue. Clés admises : ${admises.join(', ')}.`);
  }
  for (const [k, [bon, attendu]] of Object.entries(table)) {
    const v = o[nu(k)];
    if (v === undefined || v === null) { if (k.endsWith('!')) throw new Error(`${ou} : la clé « ${nu(k)} » est obligatoire (${attendu}).`); continue; }
    if (!bon(v)) throw new Error(`${ou} : valeur refusée pour « ${nu(k)} » (${SECRETES.includes(nu(k)) ? `valeur de type ${genre(v)}, non affichée` : JSON.stringify(v).slice(0, 40)}). Attendu : ${attendu}.`);
  }
}
/* Contrôle une source. Lève une erreur en clair à la première faute. */
function controlerSource(c, rang) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(`Source n° ${rang} : un objet est attendu ({ type, … }), reçu une valeur de type ${c === null || c === undefined ? 'vide' : genre(c)}.`);
  // Object.hasOwn : « constructor » ou « toString » existent sur tout objet sans être des types de source
  const table = typeof c.type === 'string' && Object.hasOwn(CLES, c.type) ? CLES[c.type] : null;
  if (!table) throw new Error(`Source n° ${rang} : type « ${String(c.type).slice(0, 40)} » inconnu (attendu : ${Object.keys(CLES).join(', ')}).`);
  const ou = `Source n° ${rang} (${c.type})`;
  controler(c, { ...COMMUNES, ...table }, ou);
  if (c.type === 'prtg' && !c.apiToken && !(c.username && c.passhash)) throw new Error(`${ou} : donnez « apiToken », ou bien « username » et « passhash ».`);
  if (c.type === 'snmp') c.devices.forEach((d, i) => { if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error(`${ou}, équipement n° ${i + 1} : un objet est attendu ({ ip, hostname }).`); controler(d, EQUIPEMENT, `${ou}, équipement n° ${i + 1}`); });
}
/* L'intervalle entre deux relevés, en secondes. Un texte (« 30s ») ou un nombre hors bornes est refusé : passé tel quel à la minuterie,
   il la faisait tourner sans pause. */
function controlerIntervalle(v) {
  if (!entier(v, 5, 86400)) throw new Error(`Supervision : « intervalle » doit être un nombre entier de secondes, entre 5 et 86400 (reçu : ${JSON.stringify(v) ?? String(v)}).`);
  return v;
}
module.exports = { controlerSource, controlerIntervalle };
