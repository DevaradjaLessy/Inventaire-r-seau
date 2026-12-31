/* Catégories du catalogue. La version 0.27.0 a ajouté « Imprimantes » et « Autres » dans l'interface seulement : la base refusait
   ces deux valeurs (contrainte écrite dans la migration 001), et la fonction ne marchait donc qu'en démonstration.
   Relecture du 30 décembre 2026 (D1). Depuis la migration 009, la liste est tenue par le code, des deux côtés, et cet essai les garde d'accord. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { pathToFileURL } = require('url');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { CATEGORIES } = require('../donnees/schema');
const { ouvrir } = require('../donnees/pilote-sqlite');
const { migrer } = require('../donnees/migrations');
const { RACINE, demo, dossierTemporaire } = require('./aide');

const modele = (base, categorie, gabarit, montage) => ({ ...JSON.parse(JSON.stringify(base)), id: `cat-essai-${categorie}`, category: categorie, model: `Essai ${categorie}`, template: gabarit, mount: montage, heightU: 0, ports: [{ kind: 'rj45', count: 1, speed: 1000, poe: false, role: 'access', prefix: 'LAN', start: 1 }] });

test('Catalogue : un modèle des catégories Imprimantes et Autres s\'enregistre ; une catégorie inconnue est refusée', async t => {
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'c.sqlite') }); t.after(() => depot.fermer());
  const d = await demo(); depot.remplacerBase(JSON.parse(JSON.stringify(d)));
  const gabarit = d.catalog.find(c => c.category === 'phone');
  for (const [categorie, forme, montage] of [['printer', 'printer', 'floor'], ['printer', 'deskprinter', 'desk'], ['other', 'box', 'desk']]) {
    const m = { ...modele(gabarit, categorie, forme, montage), id: `cat-essai-${forme}` };
    depot.appliquerLot({ changements: [{ collection: 'catalog', op: 'creer', cle: m.id, apres: m }] });
    assert.strictEqual(depot.lireBase().catalog.find(c => c.id === m.id).category, categorie);
  }
  assert.throws(() => { const m = modele(gabarit, 'drone', 'box', 'desk'); depot.appliquerLot({ changements: [{ collection: 'catalog', op: 'creer', cle: m.id, apres: m }] }); },
    e => e instanceof ErreurMetier && /liste permise/.test(e.message), 'une catégorie hors de la liste est refusée, avec la liste');
  // Une base entière qui contient une imprimante (exportée de la démonstration, par exemple) se charge
  const avecImprimante = JSON.parse(JSON.stringify(depot.lireBase()));
  assert.doesNotThrow(() => depot.remplacerBase(avecImprimante));
});

test('Catalogue : le serveur et l\'interface connaissent les mêmes catégories', async () => {
  const { CATEGORIES: PAGE } = await import(pathToFileURL(path.join(RACINE, 'js', 'config.js')).href);
  assert.deepStrictEqual([...CATEGORIES].sort(), Object.keys(PAGE).sort());
});

test('Migration 009 : une base remplie au niveau 8 arrive au niveau 9 sans rien perdre, références comprises', async t => {
  const dossier = dossierTemporaire(t), reference = path.join(dossier, 'reference.sqlite'), ancienne = path.join(dossier, 'ancienne.sqlite');
  // La référence : la démonstration, écrite par le programme d'aujourd'hui
  const ref = ouvrirBase({ fichier: reference }); ref.remplacerBase({ ...JSON.parse(JSON.stringify(await demo())), units: [] }); const attendu = ref.lireBase(); ref.fermer();
  // La même base, telle qu'elle était au niveau 8 : les tables sont recopiées telles quelles dans un fichier arrêté à la migration 008
  const p = ouvrir(ancienne); assert.strictEqual(migrer(p, { jusqua: 8 }).version, 8);
  p.executer(`ATTACH DATABASE '${reference.replace(/'/g, "''")}' AS source`);
  // Seules les tables qui existaient au niveau 8 : celles des migrations suivantes arrivent ensuite, vides
  const tables = p.tous("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'migrations'").map(l => l.name);
  p.transaction(() => { for (const table of tables) { p.executer(`DELETE FROM main."${table}"`); p.executer(`INSERT INTO main."${table}" SELECT * FROM source."${table}"`); } });
  p.executer('DETACH DATABASE source');
  assert.match(p.un("SELECT sql FROM sqlite_master WHERE name = 'catalogue'").sql, /categorie IN \(/, 'au niveau 8, la liste est encore écrite dans la base');
  p.fermer();
  // Ouverture par le programme : la migration 009 s'applique
  const depot = ouvrirBase({ fichier: ancienne }); t.after(() => depot.fermer());
  assert.strictEqual(depot.versionSchema(), 10);
  assert.deepStrictEqual(depot.lireBase(), attendu, 'catalogue, groupes de ports, stock, baies, équipements : tout est là, à l\'identique');
  // Les références vers le catalogue tiennent toujours : un équipement d'un modèle absent est refusé, un modèle utilisé ne se supprime pas
  const d = depot.lireBase(), utilise = d.catalog.find(c => d.devices.some(x => x.catalogId === c.id));
  assert.throws(() => depot.appliquerLot({ changements: [{ collection: 'catalog', op: 'supprimer', cle: utilise.id, avant: utilise }] }), e => e instanceof ErreurMetier);
  const m = { ...modele(d.catalog.find(c => c.category === 'phone'), 'printer', 'printer', 'floor') };
  depot.appliquerLot({ changements: [{ collection: 'catalog', op: 'creer', cle: m.id, apres: m }] });
  assert.strictEqual(depot.lireBase().catalog.at(-1).category, 'printer');
});
