/* Relecture indépendante du 30 décembre 2026 (défauts et sécurité) : un essai par constat corrigé.
   Les scripts de preuve d'origine montraient chaque défaut sur la version 0.27.0. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { demo, dossierTemporaire, lotDeModeles, requete, serveurDeTest } = require('./aide');

const copie = o => JSON.parse(JSON.stringify(o));
async function base(t) { const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'r.sqlite') }); t.after(() => depot.fermer()); depot.remplacerBase(copie(await demo())); return { depot, d: depot.lireBase() }; }
const changer = (collection, o, v, cle = 'id') => ({ collection, op: 'modifier', cle: o[cle], avant: o, apres: { ...o, ...v } });
const refuse = (depot, changements, motif) => assert.throws(() => depot.appliquerLot({ changements }), e => e instanceof ErreurMetier && motif.test(e.message), `refus attendu : ${motif}`);

test('D4 — une base sans site qui contient du stock ou un équipement n\'est pas « vide » : elle est sauvegardée avant d\'être remplacée', async t => {
  const s = await serveurDeTest(t), jeu = await demo();
  assert.strictEqual(s.app.depot.estVide(), true, 'au départ : rien à perdre');
  // Un modèle pris dans la bibliothèque, sans stock : toujours rien à perdre
  s.app.depot.appliquerLot(await lotDeModeles(['cat-u6-pro']));
  assert.strictEqual(s.app.depot.estVide(), true, 'un modèle sans stock ni équipement : rien à perdre');
  // Depuis la version 0.27.0, on peut saisir du stock et un équipement sans emplacement avant d'avoir créé le moindre site
  const ligne = s.app.depot.lireBase().stock[0];
  s.app.depot.appliquerLot({ changements: [changer('stock', ligne, { available: 5 }, 'catalogId')] });
  assert.strictEqual(s.app.depot.estVide(), false, 'du stock saisi : la base n\'est plus vide');
  const r = await requete('PUT', s.api + '/base', jeu, s.admin);
  assert.strictEqual(r.code, 200); assert.match(String(r.json.avant), /avant-remplacement/, 'l\'état d\'avant est sauvegardé');
});

test('F1 — une hauteur démesurée ne fige plus le serveur, et les grandeurs démesurées sont refusées', async t => {
  const { depot, d } = await base(t);
  const modele = d.catalog.find(c => c.mount === 'rack' && c.category === 'switch'), baie = d.racks[0];
  // Refusées à l'écriture : hauteur d'un modèle, hauteur d'une baie, nombre de ports d'un groupe, côté d'un étage
  refuse(depot, [changer('catalog', modele, { heightU: 15000000 })], /hauteur/i);
  refuse(depot, [changer('racks', baie, { heightU: 15000010 })], /hauteur/i);
  refuse(depot, [changer('catalog', d.catalog.find(c => !d.devices.some(x => x.catalogId === c.id) && c.ports?.length), { ports: [{ kind: 'rj45', count: 200000000, speed: 1000, poe: false, role: 'access', prefix: 'P', start: 1 }] })], /ports/i);
  refuse(depot, [changer('floors', d.floors[0], { width: 10000000 })], /étage|largeur/i);
  // Une base qui en contient déjà (écrite directement dans le fichier) reste rapide à modifier : la règle des baies compare des intervalles
  const { ouvrir } = require('../donnees/pilote-sqlite'), fichier = path.join(dossierTemporaire(t), 'geante.sqlite');
  const g = ouvrirBase({ fichier }); g.remplacerBase(copie(d)); g.fermer();
  // Un modèle de deux milliards de U, posé sur l'équipement le plus haut d'une baie de la même démesure
  const haut = d.devices.filter(x => x.rackId === baie.id).sort((a, b) => b.u - a.u)[0];
  const p = ouvrir(fichier); p.lancer('UPDATE baies SET hauteur_u = 2000000100 WHERE id = ?', [baie.id]);
  p.lancer("INSERT INTO catalogue (id, categorie, modele, gabarit, montage, hauteur_u) VALUES ('cat-geant', 'switch', 'Géant', 'switch', 'rack', 2000000000)");
  p.lancer("UPDATE equipements SET catalogue_id = 'cat-geant' WHERE id = ?", [haut.id]); p.fermer();
  const lent = ouvrirBase({ fichier }); t.after(() => lent.fermer());
  const autre = lent.lireBase().devices.find(x => x.rackId && x.rackId !== baie.id), debut = Date.now();
  lent.appliquerLot({ changements: [changer('devices', autre, { notes: 'modification ordinaire' })] });
  assert.ok(Date.now() - debut < 1500, `une modification ordinaire prend ${Date.now() - debut} ms`);
});

test('F3 — un identifiant qui n\'est pas un texte reçoit un refus, pas une « erreur interne »', async t => {
  const s = await serveurDeTest(t);
  for (const [chemin, corps] of [['/session', { identifiant: { toString: 1 }, motDePasse: 'x' }], ['/session', { identifiant: 'admin', motDePasse: { toString: 1 } }], ['/recuperation', { compte: { toString: 1 } }],
    ['/recuperation/verification', { jeton: { toString: 1 } }], ['/recuperation/mot-de-passe', { jeton: { toString: 1 }, motDePasse: 'Mot-de-passe-de-test-2' }], ['/initialisation', { code: { toString: 1 }, identifiant: 'x', motDePasse: 'y' }]]) {
    const r = await requete('POST', s.api + chemin, corps);
    assert.ok(r.code < 500, `${chemin} ${JSON.stringify(corps).slice(0, 50)} → ${r.code}`);
  }
  const r = await requete('POST', s.api + '/lots', { changements: [{ collection: { toString: 1 }, op: 'creer', cle: 'x', apres: {} }] }, s.tech);
  assert.ok(r.code >= 400 && r.code < 500, `/lots avec une collection qui n'est pas un texte → ${r.code}`);
});

test('F6 — ce que l\'interface refuse, le serveur le refuse aussi : repère de rangement démesuré, équipement posé hors de sa pièce', async t => {
  const { depot, d } = await base(t), ligne = d.stock[0], dev = d.devices.find(x => x.roomId && Number.isFinite(x.x)), piece = d.rooms.find(r => r.id === dev.roomId);
  refuse(depot, [changer('stock', ligne, { location: 'A'.repeat(121) }, 'catalogId')], /repère/i);
  depot.appliquerLot({ changements: [changer('stock', ligne, { location: 'Armoire 1 › Étagère 2' }, 'catalogId')] });
  refuse(depot, [changer('devices', dev, { x: 99999 })], /hors de la pièce/i);
  // Dans la pièce, ou sans position : accepté
  depot.appliquerLot({ changements: [changer('devices', dev, { x: piece.x + piece.w / 2, y: piece.y + piece.h / 2 })] });
  const lu = depot.lireBase().devices.find(x => x.id === dev.id);
  depot.appliquerLot({ changements: [changer('devices', lu, { x: null, y: null })] });
});

test('D2 — la page ne retient jamais une révision plus récente que la base qu\'elle a lue', async () => {
  const { pathToFileURL } = require('url'), { RACINE } = require('./aide');
  const { Sync } = await import(pathToFileURL(path.join(RACINE, 'js', 'sync.js')).href);
  // Un serveur simulé : un autre poste écrit juste après la première requête de la page
  const etat = { revision: 1, valeur: 'ancienne' }, appels = [];
  const fetchAvant = globalThis.fetch;
  globalThis.fetch = async url => { const chemin = String(url).replace('/api/essai', ''); appels.push(chemin);
    const corps = chemin === '/revision' ? { revision: etat.revision } : { valeur: etat.valeur, revision: etat.revision };
    if (appels.length === 1) { etat.revision = 2; etat.valeur = 'nouvelle'; }
    return { ok: true, status: 200, json: async () => corps }; };
  try {
    Sync.api = '/api/essai';
    const base = await Sync.charger();
    assert.ok(Sync.revision <= base.revision, `révision retenue ${Sync.revision}, base lue à la révision ${base.revision} (requêtes : ${appels.join(', ')})`);
    assert.deepStrictEqual(appels, ['/revision', '/base'], 'la révision est lue avant la base');
  } finally { globalThis.fetch = fetchAvant; Sync.api = null; }
});
