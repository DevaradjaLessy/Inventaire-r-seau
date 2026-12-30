/* Rangement du stock : chaque ligne de stock peut dire dans quelle pièce de la carte elle est rangée (roomId) et à quel repère
   (location, en texte libre : « Armoire 1 › Étagère 2 »). Les deux sont facultatifs : ajouter au stock reste rapide.
   Décision du 30 décembre 2026 : le rangement se précise dans l'onglet Matériel, pas dans l'Inventaire. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { demo, dossierTemporaire } = require('./aide');

async function base(t) { const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'r.sqlite') }); t.after(() => depot.fermer()); const d = await demo(); depot.remplacerBase(JSON.parse(JSON.stringify(d))); return { depot, d: depot.lireBase() }; }
const changer = (collection, o, v, cle = 'id') => ({ collection, op: 'modifier', cle: o[cle], avant: o, apres: { ...o, ...v } });

test('Stock : la pièce de rangement et le repère s\'enregistrent, se relisent, et restent facultatifs', async t => {
  const { depot, d } = await base(t), ligne = d.stock[0], piece = d.rooms.find(r => r.type === 'storage');
  assert.ok(piece, 'la démonstration a une pièce de stockage');
  depot.appliquerLot({ changements: [changer('stock', ligne, { roomId: piece.id, location: 'Armoire 1 › Étagère 2' }, 'catalogId')] });
  const relu = depot.lireBase().stock.find(s => s.catalogId === ligne.catalogId);
  assert.deepStrictEqual([relu.roomId, relu.location, relu.available], [piece.id, 'Armoire 1 › Étagère 2', ligne.available]);
  // Sans pièce : accepté, et relu comme « non rangé »
  depot.appliquerLot({ changements: [changer('stock', relu, { roomId: null, location: '' }, 'catalogId')] });
  assert.deepStrictEqual((s => [s.roomId, s.location])(depot.lireBase().stock.find(s => s.catalogId === ligne.catalogId)), [null, '']);
});

test('Stock : une pièce de rangement qui n\'existe pas est refusée ; une pièce où du stock est rangé ne se supprime pas seule', async t => {
  const { depot, d } = await base(t), ligne = d.stock[0];
  assert.throws(() => depot.appliquerLot({ changements: [changer('stock', ligne, { roomId: 'room-absente' }, 'catalogId')] }), e => e instanceof ErreurMetier, 'pièce inconnue refusée');
  // Un étage neuf et sa pièce, vide, qui sert de rangement
  const etage = { ...d.floors[0], id: 'flr-reserve', level: 42, name: 'Niveau d\'essai', planImage: '' };
  const reserve = { id: 'room-reserve', floorId: etage.id, name: 'Réserve d\'essai', type: 'storage', x: 1, y: 1, w: 2, h: 2 };
  depot.appliquerLot({ changements: [{ collection: 'floors', op: 'creer', cle: etage.id, apres: etage }, { collection: 'rooms', op: 'creer', cle: reserve.id, apres: reserve }, changer('stock', ligne, { roomId: reserve.id, location: 'Boîte 3' }, 'catalogId')] });
  // Un script qui supprime la pièce sans s'occuper du stock : refusé, avec un message qui nomme le stock ; rien n'a changé
  assert.throws(() => depot.appliquerLot({ changements: [{ collection: 'rooms', op: 'supprimer', cle: reserve.id, avant: depot.lireBase().rooms.find(r => r.id === reserve.id) }] }), e => e instanceof ErreurMetier && /stock/i.test(e.message));
  const apres = depot.lireBase().stock.find(s => s.catalogId === ligne.catalogId);
  assert.deepStrictEqual([apres.roomId, apres.location, apres.available], [reserve.id, 'Boîte 3', ligne.available]);
});

test('Stock : l\'interface envoie dans le même lot la pièce supprimée et le stock qui n\'y est plus rangé', async t => {
  const { depot, d } = await base(t), ligne = d.stock[0];
  const etage = { ...d.floors[0], id: 'flr-reserve', level: 42, name: 'Niveau d\'essai', planImage: '' };
  const reserve = { id: 'room-reserve', floorId: etage.id, name: 'Réserve d\'essai', type: 'storage', x: 1, y: 1, w: 2, h: 2 };
  depot.appliquerLot({ changements: [{ collection: 'floors', op: 'creer', cle: etage.id, apres: etage }, { collection: 'rooms', op: 'creer', cle: reserve.id, apres: reserve }, changer('stock', ligne, { roomId: reserve.id, location: 'Boîte 3' }, 'catalogId')] });
  const range = depot.lireBase().stock.find(s => s.catalogId === ligne.catalogId), piece = depot.lireBase().rooms.find(r => r.id === reserve.id);
  for (const ordre of [['stock', 'rooms'], ['rooms', 'stock']]) {
    const lot = { stock: changer('stock', range, { roomId: null }, 'catalogId'), rooms: { collection: 'rooms', op: 'supprimer', cle: reserve.id, avant: piece } };
    depot.appliquerLot({ changements: ordre.map(c => lot[c]) });
    const apres = depot.lireBase();
    assert.deepStrictEqual([apres.rooms.some(r => r.id === reserve.id), apres.stock.find(s => s.catalogId === ligne.catalogId).roomId], [false, null], `ordre ${ordre.join(' puis ')}`);
    depot.appliquerLot({ changements: [{ collection: 'rooms', op: 'creer', cle: reserve.id, apres: reserve }, changer('stock', apres.stock.find(s => s.catalogId === ligne.catalogId), { roomId: reserve.id }, 'catalogId')] });
  }
});

test('Stock : une base exportée avant cette version, sans pièce de rangement, se recharge telle quelle', async t => {
  const { depot, d } = await base(t), ancienne = JSON.parse(JSON.stringify(d));
  for (const s of ancienne.stock) delete s.roomId;
  assert.doesNotThrow(() => depot.remplacerBase(ancienne));
  assert.ok(depot.lireBase().stock.every(s => s.roomId === null), 'chaque ligne est relue « non rangée »');
});
