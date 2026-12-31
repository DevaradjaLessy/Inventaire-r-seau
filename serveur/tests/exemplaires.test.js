/* Exemplaires en réserve : sous le compteur du stock d'un modèle, les exemplaires dont on connaît le numéro de série.
   Décision du 31 décembre 2026 : le matériel de réserve doit garder son numéro de série ; le stock reste UN nombre par modèle,
   et il n'y a jamais plus d'exemplaires identifiés que ce nombre. Les règles ci-dessous sont celles de l'interface, refaites par le serveur. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { demo, dossierTemporaire, requete, serveurDeTest } = require('./aide');

const copie = o => JSON.parse(JSON.stringify(o));
async function base(t) { const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'e.sqlite') }); t.after(() => depot.fermer()); const d = copie(await demo()); d.units = []; depot.remplacerBase(d); return { depot, d: depot.lireBase() }; }
const creer = (collection, o) => ({ collection, op: 'creer', cle: o.id, apres: o });
const changer = (collection, o, v, cle = 'id') => ({ collection, op: 'modifier', cle: o[cle], avant: o, apres: { ...o, ...v } });
const supprimer = (collection, o) => ({ collection, op: 'supprimer', cle: o.id, avant: o });
const refuse = (depot, changements, motif) => assert.throws(() => depot.appliquerLot({ changements }), e => e instanceof ErreurMetier && motif.test(e.message), `refus attendu : ${motif}`);
const exemplaire = (id, catalogId, serial, plus = {}) => ({ id, catalogId, serial, roomId: null, location: '', note: '', date: '', ...plus });

test('Exemplaires : un numéro de série, un rangement et une note s\'enregistrent et se relisent ; ils sont facultatifs dans une base ancienne', async t => {
  const { depot, d } = await base(t), ligne = d.stock.find(s => s.available >= 2), piece = d.rooms.find(r => r.type === 'storage');
  depot.appliquerLot({ changements: [creer('units', exemplaire('ex-1', ligne.catalogId, 'FOC2451X0AB', { roomId: piece.id, location: 'Armoire 1 › Étagère 2', note: 'Reçu en décembre', date: '2026-12-31' }))] });
  assert.deepStrictEqual(depot.lireBase().units, [{ id: 'ex-1', catalogId: ligne.catalogId, serial: 'FOC2451X0AB', roomId: piece.id, location: 'Armoire 1 › Étagère 2', note: 'Reçu en décembre', date: '2026-12-31' }]);
  // Un export d'avant cette version n'a pas la section : il se charge, sans exemplaire
  const ancien = copie(depot.lireBase()); delete ancien.units;
  assert.doesNotThrow(() => depot.remplacerBase(ancien)); assert.deepStrictEqual(depot.lireBase().units, []);
});

test('Exemplaires : jamais plus d\'exemplaires identifiés que le stock du modèle, dans un sens comme dans l\'autre', async t => {
  const { depot, d } = await base(t), ligne = d.stock.find(s => s.available === 2);
  depot.appliquerLot({ changements: [creer('units', exemplaire('ex-1', ligne.catalogId, 'SERIE-A')), creer('units', exemplaire('ex-2', ligne.catalogId, 'SERIE-B'))] });
  refuse(depot, [creer('units', exemplaire('ex-3', ligne.catalogId, 'SERIE-C'))], /plus d'exemplaires identifiés que de stock/);
  // Le stock ne descend pas sous le nombre d'exemplaires identifiés : il faut dire lequel sort
  refuse(depot, [changer('stock', ligne, { available: 1 }, 'catalogId')], /plus d'exemplaires identifiés que de stock/);
  // … ce que fait une sortie : le stock baisse et l'exemplaire part, dans le même lot
  depot.appliquerLot({ changements: [changer('stock', ligne, { available: 1 }, 'catalogId'), supprimer('units', depot.lireBase().units.find(u => u.id === 'ex-2'))] });
  assert.deepStrictEqual([depot.lireBase().stock.find(s => s.catalogId === ligne.catalogId).available, depot.lireBase().units.map(u => u.id)], [1, ['ex-1']]);
  // Un nouvel exemplaire qui arrive avec son numéro : le stock monte et l'exemplaire entre, dans le même lot
  const l2 = depot.lireBase().stock.find(s => s.catalogId === ligne.catalogId);
  depot.appliquerLot({ changements: [changer('stock', l2, { available: 2 }, 'catalogId'), creer('units', exemplaire('ex-4', ligne.catalogId, 'SERIE-D'))] });
});

test('Exemplaires : un numéro de série désigne un seul appareil, en réserve comme en service', async t => {
  const { depot, d } = await base(t), ligne = d.stock.find(s => s.available >= 2), enService = d.devices.find(x => x.serial);
  depot.appliquerLot({ changements: [creer('units', exemplaire('ex-1', ligne.catalogId, 'SERIE-A'))] });
  refuse(depot, [creer('units', exemplaire('ex-2', ligne.catalogId, 'serie-a'))], /numéro de série/i);
  refuse(depot, [creer('units', exemplaire('ex-2', ligne.catalogId, enService.serial))], /numéro de série.*déjà/i);
  refuse(depot, [creer('units', exemplaire('ex-2', ligne.catalogId, '   '))], /manquant|numéro de série/i);
  // Un équipement en service ne prend pas le numéro d'un exemplaire en réserve…
  const autre = d.devices.find(x => x.id !== enService.id);
  refuse(depot, [changer('devices', autre, { serial: 'SERIE-A' })], /numéro de série.*en réserve/i);
  // … sauf si c'est cet exemplaire qui est installé : il quitte la réserve dans le même lot, et son numéro le suit
  const stock = depot.lireBase().stock.find(s => s.catalogId === ligne.catalogId), ex = depot.lireBase().units[0];
  depot.appliquerLot({ changements: [supprimer('units', ex), changer('stock', stock, { available: stock.available - 1 }, 'catalogId'), changer('devices', autre, { serial: 'SERIE-A' })] });
  assert.strictEqual(depot.lireBase().devices.find(x => x.id === autre.id).serial, 'SERIE-A');
});

test('Exemplaires : la pièce et le modèle auxquels ils tiennent ne disparaissent pas sous eux', async t => {
  const { depot, d } = await base(t), ligne = d.stock.find(s => s.available >= 1 && !d.devices.some(x => x.catalogId === s.catalogId) && !d.racks.some(r => r.catalogId === s.catalogId));
  const etage = { ...d.floors[0], id: 'flr-reserve', level: 42, name: 'Niveau d\'essai', planImage: '' }, piece = { id: 'room-reserve', floorId: etage.id, name: 'Réserve', type: 'storage', x: 1, y: 1, w: 2, h: 2 };
  depot.appliquerLot({ changements: [creer('floors', etage), creer('rooms', piece), creer('units', exemplaire('ex-1', ligne.catalogId, 'SERIE-A', { roomId: piece.id, location: 'Boîte 3' }))] });
  refuse(depot, [creer('units', exemplaire('ex-9', ligne.catalogId, 'SERIE-Z', { roomId: 'room-absente' }))], /./);
  const lu = () => depot.lireBase();
  refuse(depot, [supprimer('rooms', lu().rooms.find(r => r.id === piece.id))], /exemplaire/i);
  // L'interface envoie la pièce supprimée et l'exemplaire dérangé dans le même lot : accepté, dans les deux ordres
  depot.appliquerLot({ changements: [supprimer('rooms', lu().rooms.find(r => r.id === piece.id)), changer('units', lu().units[0], { roomId: null })] });
  assert.deepStrictEqual([lu().units[0].roomId, lu().units[0].location], [null, 'Boîte 3']);
  // Un modèle ne se supprime pas tant qu'il a des exemplaires en réserve ; avec eux et sa ligne de stock, dans le même lot, oui
  const modele = lu().catalog.find(c => c.id === ligne.catalogId);
  refuse(depot, [supprimer('catalog', modele)], /./);
  depot.appliquerLot({ changements: [supprimer('units', lu().units[0]), { collection: 'stock', op: 'supprimer', cle: ligne.catalogId, avant: lu().stock.find(s => s.catalogId === ligne.catalogId) }, supprimer('catalog', modele)] });
  assert.strictEqual(lu().catalog.some(c => c.id === ligne.catalogId), false);
});

test('Exemplaires : l\'API les liste, et un compte en lecture seule ne peut pas en créer', async t => {
  const s = await serveurDeTest(t); await requete('PUT', s.api + '/base', { ...copie(await demo()), units: [] }, s.admin);
  const b = (await requete('GET', s.api + '/base', undefined, s.admin)).json, ligne = b.stock.find(x => x.available >= 1);
  const lot = { changements: [creer('units', exemplaire('ex-1', ligne.catalogId, 'SERIE-API'))] };
  assert.strictEqual((await requete('POST', s.api + '/lots', lot, s.lecteur)).code, 403);
  assert.strictEqual((await requete('POST', s.api + '/lots', lot, s.tech)).code, 200);
  assert.deepStrictEqual((await requete('GET', s.api + '/exemplaires', undefined, s.lecteur)).json.map(u => u.serial), ['SERIE-API']);
});
