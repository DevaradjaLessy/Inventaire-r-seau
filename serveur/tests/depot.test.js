/* Tests de la couche d'accès aux données : schéma, migrations, lecture, lots de modifications, contraintes. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { dossierTemporaire, demo, depart, parCle, portsDuModele } = require('./aide');

const COLLECTIONS = ['vlans', 'sites', 'buildings', 'floors', 'rooms', 'racks', 'devices', 'ports', 'outlets', 'cables', 'catalog', 'stock', 'interventions', 'history'];
const cleDe = c => (c === 'stock' ? 'catalogId' : 'id');
async function baseDemo(t) {
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'netcarto.sqlite') });
  t.after(() => depot.fermer());
  const d = await demo();
  depot.remplacerBase(d);
  return { depot, d };
}
/* Attend une ErreurMetier d'un code donné, dont le message correspond */
function refuse(fn, code, motif) {
  assert.throws(fn, e => { assert.ok(e instanceof ErreurMetier, `ErreurMetier attendue, reçu : ${e.message}`); assert.strictEqual(e.code, code, e.message); if (motif) assert.match(e.message, motif); return true; });
}
const changer = (collection, avant, modifs) => ({ collection, op: 'modifier', cle: avant[cleDe(collection)], avant, apres: { ...avant, ...modifs } });

test('une base neuve reçoit le schéma et le modèle de départ, sans aucun site', async t => {
  const fichier = path.join(dossierTemporaire(t), 'netcarto.sqlite');
  const depot = ouvrirBase({ fichier, depart: await depart() });
  const b = depot.lireBase();
  assert.deepStrictEqual([b.meta.app, b.meta.demo, b.sites.length, b.devices.length], ['NetCarto', false, 0, 0]);
  assert.strictEqual(b.catalog.length, 0, 'aucun modèle d\'office : ils se prennent dans la bibliothèque'); assert.strictEqual(b.vlans.length, 8);
  // Les VLAN usuels sont proposés par leur numéro et leur nom, sans sous-réseau : ceux de l'entreprise ne sont pas ceux de la démonstration
  assert.ok(b.vlans.every(v => v.subnet === '' && v.name && v.color), JSON.stringify(b.vlans.map(v => v.subnet)));
  assert.deepStrictEqual(b.stock, []);
  assert.strictEqual(depot.versionSchema(), 10);
  depot.fermer();
  // Réouverture : rien n'est recréé ni perdu, les migrations ne sont pas rejouées
  const d2 = ouvrirBase({ fichier, depart: await depart() });
  assert.strictEqual(d2.lireBase().vlans.length, 8); assert.strictEqual(d2.versionSchema(), 10);
  d2.fermer();
});

test('le jeu de démonstration fait un aller-retour exact par les tables', async t => {
  const { depot, d } = await baseDemo(t);
  const b = depot.lireBase();
  for (const c of COLLECTIONS) assert.deepStrictEqual(parCle(b[c], cleDe(c)), parCle(d[c], cleDe(c)), `collection ${c}`);
  assert.strictEqual(b.meta.demo, true);
  // Ordres utiles à l'affichage : ports par rang, journal du plus récent au plus ancien
  const dev = b.devices.find(x => x.hostname === 'SW-A1-ACC-01');
  assert.deepStrictEqual(b.ports.filter(p => p.deviceId === dev.id).map(p => p.idx), [...Array(52).keys()]);
  assert.ok(b.history.every((h, i) => i === 0 || b.history[i - 1].ts >= h.ts));
});

test('installer un équipement : équipement, ports et stock dans une seule transaction', async t => {
  const { depot, d } = await baseDemo(t);
  const rack = d.racks.find(r => r.name === 'BAIE-A2-01'), stock = d.stock.find(s => s.catalogId === 'cat-c9200l-24p-4g');
  const dev = { id: 'dev-test1', catalogId: 'cat-c9200l-24p-4g', hostname: 'SW-TEST-01', rackId: rack.id, u: 20, roomId: null, x: null, y: null, serial: '', ip: '10.10.99.200', mac: '', firmware: '', installDate: '2026-11-19', status: 'active', notes: '' };
  const port = i => ({ id: 'p-test' + i, deviceId: dev.id, idx: i, name: 'Gi1/0/' + (i + 1), kind: 'rj45', role: 'access', speed: 1000, status: 'down', vlan: 1, poe: { capable: true, watts: 0 }, mac: '', connected: '', description: '' });
  const ports = portsDuModele(depot.lire('catalog', dev.catalogId), dev.id, 'p-test');   // un équipement se crée avec tous les ports de son modèle
  const lot = { type: 'add', changements: [{ collection: 'devices', op: 'creer', cle: dev.id, apres: dev }, ...ports.map(x => ({ collection: 'ports', op: 'creer', cle: x.id, apres: x })), changer('stock', stock, { available: stock.available - 1 })] };
  const rev = depot.revision();
  const r = depot.appliquerLot(lot);
  assert.strictEqual(r.revision, rev + 1);
  assert.deepStrictEqual(depot.lire('devices', dev.id), dev);
  assert.strictEqual(depot.lister('ports', { deviceId: dev.id }).length, 28);
  assert.strictEqual(depot.lire('stock', stock.catalogId).available, stock.available - 1);
  // Même opération avec une IP déjà prise : tout est refusé, y compris les ports et le stock
  const dev2 = { ...dev, id: 'dev-test2', hostname: 'SW-TEST-02', u: 22 }, s2 = depot.lire('stock', stock.catalogId);
  refuse(() => depot.appliquerLot({ type: 'add', changements: [{ collection: 'ports', op: 'creer', cle: 'p-x', apres: { ...port(0), id: 'p-x', deviceId: dev2.id } }, changer('stock', s2, { available: s2.available - 1 }), { collection: 'devices', op: 'creer', cle: dev2.id, apres: dev2 }] }), 'regle', /adresse IP/i);
  assert.strictEqual(depot.lire('devices', dev2.id), null); assert.strictEqual(depot.lire('ports', 'p-x'), null);
  assert.strictEqual(depot.lire('stock', stock.catalogId).available, s2.available);
  assert.strictEqual(depot.revision(), rev + 1);
});

test('unicité : IP, MAC, nom d\'hôte, repère de prise, nom de baie', async t => {
  const { depot, d } = await baseDemo(t);
  const [a, b] = d.devices.filter(x => x.ip && x.mac);
  refuse(() => depot.appliquerLot({ changements: [changer('devices', a, { ip: b.ip })] }), 'regle', /adresse IP/i);
  refuse(() => depot.appliquerLot({ changements: [changer('devices', a, { mac: b.mac.toUpperCase() })] }), 'regle', /adresse MAC/i);
  refuse(() => depot.appliquerLot({ changements: [changer('devices', a, { hostname: b.hostname.toLowerCase() })] }), 'regle', /nom d'hôte/i);
  refuse(() => depot.appliquerLot({ changements: [changer('outlets', d.outlets[0], { label: d.outlets[1].label })] }), 'regle', /repère/i);
  refuse(() => depot.appliquerLot({ changements: [changer('racks', d.racks[0], { name: d.racks[1].name })] }), 'regle', /baie/i);
  // Un équipement hors service libère son IP et son nom
  depot.appliquerLot({ changements: [changer('devices', b, { status: 'retired', rackId: null, u: null, roomId: null, x: null, y: null })] });
  depot.appliquerLot({ changements: [changer('devices', a, { ip: b.ip })] });
  assert.strictEqual(depot.lire('devices', a.id).ip, b.ip);
});

test('clés étrangères et valeurs contrôlées', async t => {
  const { depot, d } = await baseDemo(t);
  const piece = d.rooms.find(r => d.racks.some(k => k.roomId === r.id));
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'rooms', op: 'supprimer', cle: piece.id, avant: piece }] }), 'regle', /encore référencé|contient encore|encore utilisé/i);
  refuse(() => depot.appliquerLot({ changements: [changer('devices', d.devices[0], { status: 'inconnu' })] }), 'regle');
  refuse(() => depot.appliquerLot({ changements: [changer('stock', d.stock[0], { available: -1 })] }), 'regle', /stock/i);
  refuse(() => depot.appliquerLot({ changements: [changer('ports', d.ports[0], { deviceId: 'dev-absent' })] }), 'regle', /référence/i);
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'inconnue', op: 'creer', cle: 'x', apres: {} }] }), 'invalide');
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'sites', op: 'creer', cle: 'site-x', apres: { id: 'site-x' } }] }), 'invalide', /name/);
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'sites', op: 'creer', cle: 'a b"c', apres: { id: 'a b"c', name: 'X', code: '', address: '' } }] }), 'invalide', /identifiant/i);
});

test('modifications concurrentes : la valeur « avant » doit correspondre à la base', async t => {
  const { depot, d } = await baseDemo(t);
  const dev = d.devices.find(x => x.hostname === 'SW-A1-ACC-01');
  depot.appliquerLot({ changements: [changer('devices', dev, { notes: 'modifié par Alice' })] });
  // Bob part de l'ancienne valeur : refus, rien n'est écrasé
  refuse(() => depot.appliquerLot({ changements: [changer('devices', dev, { notes: 'modifié par Bob' })] }), 'conflit', /SW-A1-ACC-01|modifié entre-temps/i);
  assert.strictEqual(depot.lire('devices', dev.id).notes, 'modifié par Alice');
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'devices', op: 'creer', cle: dev.id, apres: dev }] }), 'conflit');
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'sites', op: 'supprimer', cle: 'site-absent', avant: { id: 'site-absent', name: 'X', code: '', address: '' } }] }), 'conflit');
});

test('règles vérifiées par le serveur : chevauchement en baie, câbles en trop, pièce hors de l\'étage', async t => {
  const { depot, d } = await baseDemo(t);
  const sw = d.devices.find(x => x.hostname === 'SW-A1-ACC-01'), pp = d.devices.find(x => x.hostname === 'PP-A1-01');
  refuse(() => depot.appliquerLot({ changements: [changer('devices', pp, { u: sw.u })] }), 'regle', /U38|chevauche/i);
  refuse(() => depot.appliquerLot({ changements: [changer('devices', pp, { u: 60 })] }), 'regle', /dépasse|hauteur/i);
  const cab = d.cables.find(c => c.type === 'patch' && c.b.startsWith('p-')), autre = d.outlets.find(o => !d.cables.some(c => c.a === o.id && c.b.startsWith('p-') === false));
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'cables', op: 'creer', cle: 'cab-x', apres: { id: 'cab-x', a: d.outlets[0].id, b: cab.b, type: 'patch', length: 1, color: '#3987e5', label: '' } }] }), 'regle', /câble/i);
  const piece = d.rooms[0];
  refuse(() => depot.appliquerLot({ changements: [changer('rooms', piece, { x: 500 })] }), 'regle', /étage/i);
  assert.ok(autre);
});

test('remplacement complet : tout ou rien, et lecture filtrée', async t => {
  const { depot, d } = await baseDemo(t);
  const casse = JSON.parse(JSON.stringify(d)); casse.ports[5].deviceId = 'dev-absent';
  refuse(() => depot.remplacerBase(casse), 'regle');
  assert.strictEqual(depot.lireBase().devices.length, d.devices.length);
  const b = d.buildings[0];
  assert.strictEqual(depot.lister('floors', { buildingId: b.id }).length, d.floors.filter(f => f.buildingId === b.id).length);
  assert.strictEqual(depot.lister('devices', { status: 'fault' }).length, d.devices.filter(x => x.status === 'fault').length);
  refuse(() => depot.lister('devices', { colonneInconnue: 'x' }), 'invalide');
  assert.strictEqual(depot.lire('sites', 'site-absent'), null);
});

test('interventions planifiées : création, avancement, valeurs contrôlées, et base plus ancienne acceptée', async t => {
  const { depot, d } = await baseDemo(t), dev = d.devices.find(x => x.hostname === 'AP-B0-03');
  const i = { id: 'int-essai-1', ref: dev.id, title: 'Remplacer la borne en panne', note: 'Borne de rechange en stock', date: '2026-12-02', assignee: 'tech', status: 'planned', createdBy: 'admin', createdAt: 1700000000000, doneAt: null };
  depot.appliquerLot({ changements: [{ collection: 'interventions', op: 'creer', cle: i.id, apres: i }] });
  assert.deepStrictEqual(depot.lireBase().interventions.find(x => x.id === i.id), i);
  // Avancement : en cours, puis faite
  const fait = { ...i, status: 'done', doneAt: 1700000500000 };
  depot.appliquerLot({ changements: [changer('interventions', i, { status: 'done', doneAt: 1700000500000 })] });
  assert.deepStrictEqual(depot.lire('interventions', i.id), fait);
  // Valeurs refusées : état inconnu, date mal écrite, titre vide, propriété inconnue
  const neuf = m => ({ changements: [{ collection: 'interventions', op: 'creer', cle: 'int-essai-2', apres: { ...i, id: 'int-essai-2', ...m } }] });
  refuse(() => depot.appliquerLot(neuf({ status: 'annulee' })), 'regle');
  refuse(() => depot.appliquerLot(neuf({ date: '02/12/2026' })), 'invalide', /date/);
  refuse(() => depot.appliquerLot(neuf({ title: '  ' })), 'invalide', /title/);
  refuse(() => depot.appliquerLot(neuf({ priorite: 'haute' })), 'invalide', /inconnue/);
  refuse(() => depot.appliquerLot(neuf({ note: 'x'.repeat(20001) })), 'invalide', /trop long/);
  assert.strictEqual(depot.lireBase().interventions.length, d.interventions.length + 1, 'aucun refus n\'a rien écrit');
  // Sans objet visé, sans date, sans personne : une intervention générale est permise
  depot.appliquerLot(neuf({ ref: null, date: '', assignee: '' }));
  assert.strictEqual(depot.lire('interventions', 'int-essai-2').ref, null);
  // L'objet visé peut disparaître : l'intervention reste, pour mémoire
  depot.appliquerLot({ changements: [{ collection: 'interventions', op: 'supprimer', cle: 'int-essai-2', avant: depot.lire('interventions', 'int-essai-2') }] });
  // Un export fait avant l'existence des interventions se recharge : la section manquante vaut une liste vide
  const ancien = { ...d }; delete ancien.interventions;
  depot.remplacerBase(ancien);
  assert.deepStrictEqual(depot.lireBase().interventions, []);
});
test('les données survivent à la fermeture, dans le dossier indiqué', async t => {
  const dossier = dossierTemporaire(t), fichier = path.join(dossier, 'sous-dossier', 'netcarto.sqlite');
  const a = ouvrirBase({ fichier }); a.remplacerBase(await demo()); const rev = a.revision(); a.fermer();
  assert.ok(fs.existsSync(fichier));
  const b = ouvrirBase({ fichier });
  assert.strictEqual(b.lireBase().devices.length, 102); assert.strictEqual(b.revision(), rev);
  b.fermer();
});

test('historique : le serveur le borne lui-même à 400 entrées ; deux postes qui retirent la même entrée ancienne ne se gênent pas', async t => {
  // Audit d'exploitation du 30 novembre 2026 (M01) : chaque poste envoyait la suppression de la plus ancienne entrée ; passé 400 entrées,
  // le second poste, pas encore relu, supprimait la même et son lot entier — la saisie de l'utilisateur — était refusé.
  const { depot } = await baseDemo(t);
  const n = 400 - depot.lister('history').length;
  depot.appliquerLot({ changements: Array.from({ length: n }, (_, i) => ({ collection: 'history', op: 'creer', cle: 'h-vieux' + i, apres: { id: 'h-vieux' + i, ts: 1000 + i, type: 'edit', text: 'Ancienne action ' + i, ref: null } })) });
  assert.strictEqual(depot.lister('history').length, 400);
  const plusAncienne = depot.lister('history').at(-1);
  assert.strictEqual(plusAncienne.id, 'h-vieux0');
  // Deux postes partis du même état : chacun modifie SON équipement, ajoute sa ligne d'historique et retire la plus ancienne
  const [a, b] = depot.lister('devices');
  const lot = (dev, hid) => ({ changements: [
    { collection: 'history', op: 'supprimer', cle: plusAncienne.id, avant: plusAncienne },
    changer('devices', dev, { notes: 'saisie de ' + hid }),
    { collection: 'history', op: 'creer', cle: hid, apres: { id: hid, ts: Date.now(), type: 'edit', text: 'Modification de ' + dev.hostname, ref: dev.id } }] });
  depot.appliquerLot(lot(a, 'h-poste1'));
  assert.doesNotThrow(() => depot.appliquerLot(lot(b, 'h-poste2')), 'le second poste n\'est pas refusé pour une ligne d\'historique déjà retirée');
  assert.deepStrictEqual([depot.lire('devices', a.id).notes, depot.lire('devices', b.id).notes], ['saisie de h-poste1', 'saisie de h-poste2']);
  // Un poste qui n'envoie aucune suppression : le serveur élague seul
  const c = depot.lister('devices')[2];
  depot.appliquerLot({ changements: [changer('devices', c, { notes: 'x' }), { collection: 'history', op: 'creer', cle: 'h-poste3', apres: { id: 'h-poste3', ts: Date.now() + 1, type: 'edit', text: 'Autre', ref: c.id } }] });
  const h = depot.lister('history');
  assert.strictEqual(h.length, 400); assert.strictEqual(h[0].id, 'h-poste3'); assert.ok(!h.some(x => ['h-vieux0', 'h-vieux1', 'h-vieux2'].includes(x.id)), 'les plus anciennes sont parties');
  // Annulation d'un poste : il supprime sa ligne et recrée celle qu'il avait retirée ; une ligne d'historique déjà là ne fait pas échouer le lot
  const dernier = h[1];   // h-poste2
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [{ collection: 'history', op: 'creer', cle: dernier.id, apres: dernier }, { collection: 'history', op: 'supprimer', cle: 'h-jamais-vue', avant: { id: 'h-jamais-vue', ts: 1, type: 'edit', text: '', ref: null } }] }));
  assert.strictEqual(depot.lister('history').length, 400);
  // Les autres collections, elles, gardent leur contrôle strict
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'devices', op: 'supprimer', cle: 'dev-absent', avant: { ...a, id: 'dev-absent' } }] }), 'conflit', /introuvable/);
});

