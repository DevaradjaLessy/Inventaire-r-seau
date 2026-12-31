/* Règles vérifiées par le serveur avant de valider une transaction, en plus des contraintes de la base.
   Chaque fonction renvoie le message de la première anomalie trouvée, ou null. */
'use strict';

/* Aucun chevauchement dans une baie, et rien au-delà de sa hauteur */
function baies(p) {
  const lignes = p.tous(`SELECT e.nom_hote, e.u, MAX(1, c.hauteur_u) AS h, b.id AS baie, b.nom AS baie_nom, b.hauteur_u AS total
    FROM equipements e JOIN baies b ON b.id = e.baie_id JOIN catalogue c ON c.id = e.catalogue_id ORDER BY b.id, e.u`);
  // Les lignes arrivent triées par baie puis par U : un équipement chevauche le précédent s'il commence avant la fin déjà occupée.
  // Aucune boucle sur les U : une hauteur démesurée, écrite dans une base, ne doit pas figer le serveur à chaque écriture.
  let baie = null, fin = 0, dernier = '';
  for (const l of lignes) {
    if (l.baie !== baie) { baie = l.baie; fin = 0; dernier = ''; }
    if (l.u < 1 || l.u + l.h - 1 > l.total) return `${l.nom_hote} dépasse de la baie ${l.baie_nom} (U${l.u} à U${l.u + l.h - 1}, hauteur ${l.total} U).`;
    if (l.u <= fin) return `${l.nom_hote} chevauche ${dernier} dans la baie ${l.baie_nom} (U${l.u}).`;
    if (l.u + l.h - 1 > fin) { fin = l.u + l.h - 1; dernier = l.nom_hote; }
  }
  return null;
}
/* Un port actif reçoit un câble au plus ; un port passif ou une prise murale, deux (arrière et avant) */
function cables(p) {
  const port = p.un(`SELECT e.nom_hote, po.nom, po.role, COUNT(*) AS n FROM (SELECT a_port_id AS id FROM cables WHERE a_port_id IS NOT NULL UNION ALL SELECT b_port_id FROM cables WHERE b_port_id IS NOT NULL) x
    JOIN ports po ON po.id = x.id JOIN equipements e ON e.id = po.equipement_id GROUP BY x.id HAVING n > CASE WHEN po.role = 'pp' THEN 2 ELSE 1 END LIMIT 1`);
  if (port) return `Trop de câbles sur le port ${port.nom_hote} · ${port.nom} (${port.n} câbles, ${port.role === 'pp' ? 2 : 1} au plus).`;
  const prise = p.un(`SELECT pr.repere, COUNT(*) AS n FROM (SELECT a_prise_id AS id FROM cables WHERE a_prise_id IS NOT NULL UNION ALL SELECT b_prise_id FROM cables WHERE b_prise_id IS NOT NULL) x
    JOIN prises pr ON pr.id = x.id GROUP BY x.id HAVING n > 2 LIMIT 1`);
  if (prise) return `Trop de câbles sur la prise ${prise.repere} (${prise.n} câbles, 2 au plus).`;
  const boucle = p.un('SELECT id FROM cables WHERE (a_port_id IS NOT NULL AND a_port_id = b_port_id) OR (a_prise_id IS NOT NULL AND a_prise_id = b_prise_id) LIMIT 1');
  return boucle ? 'Un câble ne peut pas relier un élément à lui-même.' : null;
}
/* Une pièce reste à l'intérieur de son étage */
function pieces(p) {
  const l = p.un('SELECT pi.nom, e.nom AS etage FROM pieces pi JOIN etages e ON e.id = pi.etage_id WHERE pi.x < -0.001 OR pi.y < -0.001 OR pi.x + pi.largeur > e.largeur + 0.001 OR pi.y + pi.profondeur > e.profondeur + 0.001 LIMIT 1');
  return l ? `La pièce « ${l.nom} » dépasse de l'étage ${l.etage}.` : null;
}
/* Exemplaires en réserve : jamais plus d'exemplaires identifiés que le stock du modèle. Le stock reste le seul compteur ;
   pour sortir un exemplaire identifié, le même lot baisse le stock et retire l'exemplaire. */
function reserve(p) {
  const l = p.un(`SELECT c.marque, c.modele, e.n, COALESCE(s.disponible, 0) AS stock FROM (SELECT catalogue_id, COUNT(*) AS n FROM exemplaires GROUP BY catalogue_id) e
    JOIN catalogue c ON c.id = e.catalogue_id LEFT JOIN stock s ON s.catalogue_id = e.catalogue_id WHERE e.n > COALESCE(s.disponible, 0) LIMIT 1`);
  return l ? `${l.marque} ${l.modele} : plus d'exemplaires identifiés que de stock (${l.n} pour ${l.stock} en stock). Le stock ne descend pas sous le nombre d'exemplaires identifiés : dites lequel sort.` : null;
}
/* --- Règles d'un lot de modifications : ce que l'interface refuse déjà de son côté ---
   Un script ou une IA qui écrit par l'API ne passe pas par l'interface : le serveur refait donc ces contrôles.
   Seul ce que le lot crée ou change est jugé. Une base déjà enregistrée avec un ancien écart reste ainsi modifiable,
   et l'écart se corrige : le lot qui le répare est accepté. */
const BLOC = 400;   // identifiants par requête
function chercher(p, ids, sql) {
  const l = [...ids];
  for (let i = 0; i < l.length; i += BLOC) { const m = l.slice(i, i + BLOC), r = p.un(sql.replace('(?)', '(' + m.map(() => '?').join(', ') + ')'), m); if (r) return r; }
  return null;
}
const change = (m, champs) => !m.avant || champs.some(c => JSON.stringify(m.avant[c]) !== JSON.stringify(m.apres[c]));
/* Identifiants créés par le lot, ou modifiés sur l'un des champs donnés */
const vises = (lot, collection, champs) => { const c = lot.get(collection); return c ? [...c.ecrits].filter(([, m]) => change(m, champs)).map(([k]) => k) : []; };

const TYPE_CABLE = { cat6a: ['câble Cat6A', false], patch: ['cordon de brassage RJ45', false], om3: ['fibre OM3', true], os2: ['fibre OS2', true], dac: ['câble DAC', true] };
/* Le cuivre (port RJ45, prise murale) ne se relie pas à l'optique (SFP, SFP+, LC), et le type de câble suit ses extrémités */
function supports(p, lot) {
  const c = chercher(p, vises(lot, 'cables', ['a', 'b', 'type']), `SELECT c.type, pa.type AS ta, pb.type AS tb, ea.nom_hote AS ha, pa.nom AS na, eb.nom_hote AS hb, pb.nom AS nb, ra.repere AS ra, rb.repere AS rb
    FROM cables c LEFT JOIN ports pa ON pa.id = c.a_port_id LEFT JOIN equipements ea ON ea.id = pa.equipement_id LEFT JOIN prises ra ON ra.id = c.a_prise_id
      LEFT JOIN ports pb ON pb.id = c.b_port_id LEFT JOIN equipements eb ON eb.id = pb.equipement_id LEFT JOIN prises rb ON rb.id = c.b_prise_id
    WHERE c.id IN (?) AND ((COALESCE(pa.type, 'rj45') = 'rj45') <> (COALESCE(pb.type, 'rj45') = 'rj45')
      OR (COALESCE(pa.type, 'rj45') = 'rj45') = (c.type IN ('om3', 'os2', 'dac'))) LIMIT 1`);
  if (!c) return null;
  const cuivre = t => (t || 'rj45') === 'rj45', nom = (h, n, r) => (r ? `prise ${r}` : `${h} · ${n}`), a = nom(c.ha, c.na, c.ra), b = nom(c.hb, c.nb, c.rb), [libelle] = TYPE_CABLE[c.type] || [c.type];
  if (cuivre(c.ta) !== cuivre(c.tb)) return `Un câble ne relie pas du cuivre à de la fibre : ${a} (${cuivre(c.ta) ? 'cuivre' : 'optique'}) et ${b} (${cuivre(c.tb) ? 'cuivre' : 'optique'}).`;
  return cuivre(c.ta) ? `Un ${libelle.replace(/^câble /, 'câble ').replace(/^fibre /, 'câble en fibre ')} ne se branche pas sur du cuivre : ${a} et ${b} sont des ports RJ45 ou des prises murales.`
    : `Un ${libelle} ne se branche pas sur des ports optiques : ${a} et ${b}. Prenez une fibre ou un câble DAC.`;
}
/* Deux pièces d'un même étage ne se recouvrent pas. Cinq centimètres de tolérance, comme dans l'interface : deux pièces peuvent se toucher,
   et un arrondi de calcul (16,8 + 4,4 = 21,200000000000003) n'est pas un chevauchement. */
function recouvrements(p, lot) {
  const l = chercher(p, vises(lot, 'rooms', ['floorId', 'x', 'y', 'w', 'h']), `SELECT a.nom, b.nom AS autre FROM pieces a JOIN pieces b ON b.etage_id = a.etage_id AND b.id <> a.id
    AND a.x < b.x + b.largeur - 0.05 AND b.x < a.x + a.largeur - 0.05 AND a.y < b.y + b.profondeur - 0.05 AND b.y < a.y + a.profondeur - 0.05 WHERE a.id IN (?) LIMIT 1`);
  return l ? `La pièce « ${l.nom} » chevauche « ${l.autre} ». Deux pièces peuvent se toucher, pas se recouvrir.` : null;
}
/* Une prise reste dans sa pièce, bords compris : celles que le lot pose ou déplace, et celles d'une pièce qu'il redimensionne */
function prisesEnPlace(p, lot) {
  const dehors = 'pr.x < pi.x - 0.001 OR pr.x > pi.x + pi.largeur + 0.001 OR pr.y < pi.y - 0.001 OR pr.y > pi.y + pi.profondeur + 0.001';
  const l = chercher(p, vises(lot, 'outlets', ['roomId', 'x', 'y']), `SELECT pr.repere, pi.nom FROM prises pr JOIN pieces pi ON pi.id = pr.piece_id WHERE pr.id IN (?) AND (${dehors}) LIMIT 1`)
    || chercher(p, vises(lot, 'rooms', ['x', 'y', 'w', 'h']), `SELECT pr.repere, pi.nom FROM prises pr JOIN pieces pi ON pi.id = pr.piece_id WHERE pi.id IN (?) AND (${dehors}) LIMIT 1`);
  return l ? `La prise ${l.repere} serait hors de la pièce « ${l.nom} ». Une prise se place dans sa pièce, bords compris.` : null;
}
/* Le VLAN d'un port existe (le VLAN 1, celui d'origine de tout switch, est toujours admis) ; un VLAN encore affecté ne se supprime pas */
function vlans(p, lot) {
  const l = chercher(p, vises(lot, 'ports', ['vlan']), `SELECT e.nom_hote, po.nom, po.vlan FROM ports po JOIN equipements e ON e.id = po.equipement_id
    WHERE po.id IN (?) AND po.vlan IS NOT NULL AND po.vlan <> 1 AND po.vlan NOT IN (SELECT id FROM vlans) LIMIT 1`);
  if (l) return `Le VLAN ${l.vlan} n'existe pas (port ${l.nom_hote} · ${l.nom}). Créez-le d'abord, ou laissez le port sans VLAN.`;
  for (const id of lot.get('vlans')?.supprimes || []) {
    if (p.un('SELECT id FROM vlans WHERE id = ?', [id])) continue;   // supprimé puis recréé dans le même lot
    const n = p.un('SELECT COUNT(*) AS n FROM ports WHERE vlan = ?', [id]).n;
    if (n) return `Le VLAN ${id} est encore affecté à ${n} port${n > 1 ? 's' : ''} : changez-les de VLAN avant de le supprimer.`;
  }
  return null;
}
/* Le sous-réseau d'un VLAN est vide, ou un vrai sous-réseau : quatre nombres de 0 à 255 et un masque de 0 à 32 */
const SOUS_RESEAU = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/;
function sousReseaux(p, lot) {
  for (const [id, m] of lot.get('vlans')?.ecrits || []) {
    if (!change(m, ['subnet'])) continue;
    const sr = String(m.apres.subnet || '').trim(), g = SOUS_RESEAU.exec(sr);
    if (sr && !(g && g.slice(1, 5).every(n => +n <= 255) && +g[5] <= 32)) return `Sous-réseau impossible pour le VLAN ${id} : quatre nombres de 0 à 255, puis un masque de 0 à 32, par exemple 10.10.10.0/24.`;
  }
  return null;
}
/* Un équipement se crée avec tous les ports de son modèle : sans eux, il ne se câble pas et s'affiche vide */
function portsDuModele(p, lot) {
  const crees = [...(lot.get('devices')?.ecrits || [])].filter(([, m]) => !m.avant).map(([k]) => k);
  const l = chercher(p, crees, `SELECT * FROM (SELECT e.nom_hote, (SELECT COALESCE(SUM(cp.nombre), 0) FROM catalogue_ports cp WHERE cp.catalogue_id = e.catalogue_id) AS attendu,
    (SELECT COUNT(*) FROM ports po WHERE po.equipement_id = e.id) AS n FROM equipements e WHERE e.id IN (?)) WHERE attendu <> n LIMIT 1`);
  return l ? `${l.nom_hote} doit être créé avec les ${l.attendu} ports de son modèle (${l.n} reçu${l.n > 1 ? 's' : ''}). Un équipement se crée avec ses ports, dans le même lot.` : null;
}
/* Grandeurs démesurées : aucune baie ne fait cent U, aucun modèle n'a mille ports, aucun étage ne mesure dix kilomètres.
   Sans borne, un seul lot rendait le serveur et la page inutilisables (boucles sur chaque U, chaque port, chaque mètre). */
const BORNES = { hauteur: 100, portsDuGroupe: 1000, portsDuModele: 4000, cote: 10000, repere: 120 };
/* Noms des ports d'un modèle, comme l'interface les donne (js/3d/facades.js, portNames) ; premier nom porté deux fois, ou null.
   Les majuscules sans accent ne comptent pas : c'est ainsi que la base compare les noms de ports. */
function nomEnDouble(groupes) {
  const vus = new Set();
  for (const g of Array.isArray(groupes) ? groupes : []) {
    const noms = Array.isArray(g?.names) ? g.names : Array.from({ length: Math.min(+g?.count || 0, BORNES.portsDuGroupe) }, (_, i) => `${g.prefix || ''}${(g.start ?? 1) + i}`);
    for (const n of noms) { const k = String(n).replace(/[A-Z]/g, x => x.toLowerCase()); if (vus.has(k)) return String(n); vus.add(k); }
  }
  return null;
}
function grandeurs(p, lot) {
  const ecrits = (c, champs) => [...(lot.get(c)?.ecrits || [])].filter(([, m]) => change(m, champs)).map(([, m]) => m.apres);
  for (const c of ecrits('catalog', ['heightU', 'ports'])) {
    if (c.heightU > BORNES.hauteur) return `Hauteur démesurée pour le modèle ${c.model} : ${BORNES.hauteur} U au plus.`;
    const tailles = (Array.isArray(c.ports) ? c.ports : []).map(g => (Array.isArray(g?.names) ? g.names.length : +g?.count || 0));
    if (tailles.some(n => n > BORNES.portsDuGroupe) || tailles.reduce((a, b) => a + b, 0) > BORNES.portsDuModele) return `Trop de ports pour le modèle ${c.model} : ${BORNES.portsDuGroupe} par groupe et ${BORNES.portsDuModele} en tout, au plus.`;
    // Deux groupes qui donnent les mêmes noms (deux fois « 1 à 24 ») : tout équipement de ce modèle serait refusé, ses ports portant deux fois le même nom
    const double = nomEnDouble(c.ports);
    if (double !== null) return `Deux ports du modèle ${c.model} porteraient le même nom (« ${double} ») : changez le préfixe ou le premier numéro d'un groupe.`;
  }
  for (const b of ecrits('racks', ['heightU'])) if (b.heightU > BORNES.hauteur) return `Hauteur démesurée pour la baie ${b.name} : ${BORNES.hauteur} U au plus.`;
  for (const e of ecrits('floors', ['width', 'height'])) if (e.width > BORNES.cote || e.height > BORNES.cote) return `Étage ${e.name} démesuré : ${BORNES.cote} m de côté au plus.`;
  // Le repère de rangement : même longueur que dans l'interface (js/services/rangement.js)
  for (const s of ecrits('stock', ['location'])) if (typeof s.location === 'string' && s.location.length > BORNES.repere) return `Repère de rangement trop long : ${BORNES.repere} caractères au plus.`;
  return null;
}
/* Un équipement posé dans une pièce, avec une position, reste dans cette pièce, bords compris. Sans position, il est seulement rattaché à la pièce. */
function equipementsEnPlace(p, lot) {
  const l = chercher(p, vises(lot, 'devices', ['roomId', 'x', 'y']), `SELECT e.nom_hote, pi.nom FROM equipements e JOIN pieces pi ON pi.id = e.piece_id WHERE e.id IN (?) AND e.x IS NOT NULL AND e.y IS NOT NULL
    AND (e.x < pi.x - 0.001 OR e.x > pi.x + pi.largeur + 0.001 OR e.y < pi.y - 0.001 OR e.y > pi.y + pi.profondeur + 0.001) LIMIT 1`);
  return l ? `${l.nom_hote} serait hors de la pièce « ${l.nom} ». Un équipement se place dans sa pièce, ou sans position.` : null;
}
/* Un numéro de série désigne un seul appareil : un exemplaire en réserve ne porte pas celui d'un équipement ou d'une baie en service,
   et l'inverse. Installer un exemplaire le fait quitter la réserve dans le même lot : à la validation, il n'y a plus de doublon. */
function seriesUniques(p, lot) {
  const en = "lower(trim(x.serie)) = lower(trim(o.serie)) AND trim(o.serie) <> ''";
  const u = chercher(p, vises(lot, 'units', ['serial']), `SELECT x.serie, o.nom_hote AS nom FROM exemplaires x JOIN equipements o ON ${en} WHERE x.id IN (?) LIMIT 1`)
    || chercher(p, vises(lot, 'units', ['serial']), `SELECT x.serie, o.nom AS nom FROM exemplaires x JOIN baies o ON ${en} WHERE x.id IN (?) LIMIT 1`);
  if (u) return `Numéro de série ${u.serie} déjà porté par ${u.nom}, en service. Un numéro de série désigne un seul appareil.`;
  const d = chercher(p, vises(lot, 'devices', ['serial']), `SELECT o.nom_hote AS nom, o.serie FROM equipements o JOIN exemplaires x ON ${en} WHERE o.id IN (?) LIMIT 1`)
    || chercher(p, vises(lot, 'racks', ['serial']), `SELECT o.nom AS nom, o.serie FROM baies o JOIN exemplaires x ON ${en} WHERE o.id IN (?) LIMIT 1`);
  return d ? `Numéro de série ${d.serie} : c'est celui d'un exemplaire en réserve. Pour installer cet exemplaire, sortez-le du stock dans la même opération (${d.nom}).` : null;
}
const REGLES_DU_LOT = [supports, recouvrements, prisesEnPlace, vlans, sousReseaux, portsDuModele, grandeurs, equipementsEnPlace, seriesUniques];

/* Règles à contrôler selon les collections touchées par la transaction */
const DECLENCHEURS = [[['units', 'stock'], reserve], [['devices', 'racks', 'catalog'], baies], [['cables', 'ports', 'outlets'], cables], [['rooms', 'floors'], pieces]];
/* lot : pour chaque collection, ce que le lot a écrit ({ avant, apres }) et supprimé ; absent quand toute la base est remplacée */
/* Les mêmes bornes, pour une base remplacée en entier par un fichier : un fichier importé pouvait porter une baie de 500 millions de U ;
   le serveur l'acceptait, et la page se figeait en la dessinant. Une sauvegarde de cette base, elle, se restaure toujours (voir depot.js). */
function grandeursDeLaBase(p) {
  let l = p.un('SELECT modele FROM catalogue WHERE hauteur_u > ? LIMIT 1', [BORNES.hauteur]);
  if (l) return `Hauteur démesurée pour le modèle ${l.modele} : ${BORNES.hauteur} U au plus.`;
  l = p.un('SELECT c.modele FROM catalogue_ports g JOIN catalogue c ON c.id = g.catalogue_id GROUP BY g.catalogue_id HAVING MAX(g.nombre) > ? OR SUM(g.nombre) > ? LIMIT 1', [BORNES.portsDuGroupe, BORNES.portsDuModele]);
  if (l) return `Trop de ports pour le modèle ${l.modele} : ${BORNES.portsDuGroupe} par groupe et ${BORNES.portsDuModele} en tout, au plus.`;
  l = p.un('SELECT nom FROM baies WHERE hauteur_u > ? LIMIT 1', [BORNES.hauteur]);
  if (l) return `Hauteur démesurée pour la baie ${l.nom} : ${BORNES.hauteur} U au plus.`;
  l = p.un('SELECT nom FROM etages WHERE largeur > ? OR profondeur > ? LIMIT 1', [BORNES.cote, BORNES.cote]);
  // Le repère de rangement n'est pas rejugé ici : il n'a pas toujours été borné, et un export ancien peut en porter un long, sans risque pour la page
  return l ? `Étage ${l.nom} démesuré : ${BORNES.cote} m de côté au plus.` : null;
}
function verifier(pilote, touchees, lot = null) {
  for (const [collections, regle] of DECLENCHEURS) if (!touchees || collections.some(c => touchees.has(c))) { const m = regle(pilote); if (m) return m; }
  if (lot) for (const regle of REGLES_DU_LOT) { const m = regle(pilote, lot); if (m) return m; }
  return null;
}
module.exports = { verifier, grandeursDeLaBase, BORNES };
