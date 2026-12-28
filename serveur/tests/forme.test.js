/* La forme des données est contrôlée à deux endroits : serveur/donnees/schema.js (plus les contraintes de la base) quand on écrit,
   js/forme.js quand la page reçoit une base. Les deux doivent rester d'accord, dans un sens précis :
   TOUT CE QUE LE SERVEUR ACCEPTE, L'INTERFACE DOIT L'ACCEPTER. Sinon une seule valeur écrite par l'API (ou par une version précédente)
   suffirait à faire refuser toute la base par la page, pour tout le monde.
   Audit du 30 novembre 2026 (P09, P10) : le contrôle de l'interface a été étendu à tous les champs ; cet essai garde les deux tables alignées. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { pathToFileURL } = require('url');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { COLLECTIONS, GROUPE, PREFIXES, versLigne } = require('../donnees/schema');
const { RACINE, dossierTemporaire, demo } = require('./aide');

const interface_ = f => import(pathToFileURL(path.join(RACINE, 'js', f)).href);
const cleDe = c => (c === 'stock' ? 'catalogId' : 'id');
const copie = o => JSON.parse(JSON.stringify(o));
function poser(o, chemin, v) { const ks = chemin.split('.'); let x = o; for (const k of ks.slice(0, -1)) x = x[k] || (x[k] = {}); if (v === undefined) delete x[ks.at(-1)]; else x[ks.at(-1)] = v; }
/* Valeurs d'essai : de tout, y compris ce qu'un fichier piégé contiendrait */
const VALEURS = [undefined, null, '', ' ', 'x', '<img src=x onerror=1>', 'constructor', 'toString', '__proto__', 0, -1, 1.5, 5000, 1e308, 2 ** 53, 2 ** 60, -(2 ** 60), '12', true, false, {}, [], ['a'], [1], { a: 1 }, { a: '<b>' },
  '#fff', '#12345g', 'data:image/png;base64,AAAA', 'https://exemple.invalid/a.png', '2026-01-15', '2026-02-31', 'active', 'up', 'rj45', 'access', 'data', 'planned', 'switch', 'add', 'cat6a'];

test('Les deux tables décrivent les mêmes collections et les mêmes champs', async () => {
  const { FORME, GROUPE: GROUPE_PAGE } = await interface_('forme.js');
  assert.deepStrictEqual(Object.keys(FORME).sort(), Object.keys(COLLECTIONS).sort(), 'collections');
  for (const [c, spec] of Object.entries(COLLECTIONS)) {
    const serveur = [...spec.champs.map(x => x[0]), ...(spec.extremites ? ['a', 'b'] : []), ...(spec.enfants ? [spec.enfants] : [])].sort();
    // « poe » : l'objet qui porte poe.capable et poe.watts, contrôlé en tant que tel par l'interface
    const page = Object.keys(FORME[c]).filter(p => !(c === 'ports' && p === 'poe')).sort();
    assert.deepStrictEqual(page, serveur, `champs de « ${c} »`);
  }
  assert.deepStrictEqual(Object.keys(GROUPE_PAGE).sort(), GROUPE.map(x => x[0]).sort(), 'groupes de ports du catalogue');
});

test('Identifiants : le serveur impose le même préfixe par collection que l\'interface', async t => {
  const { GENRE } = await interface_('forme.js'), { PREFIX_TYPE } = await interface_('config.js');
  const attendu = Object.fromEntries(Object.entries(GENRE).map(([c, genre]) => [c, Object.keys(PREFIX_TYPE).find(p => PREFIX_TYPE[p] === genre)]));
  assert.deepStrictEqual(PREFIXES, attendu);
  const d = await demo();
  for (const c of Object.keys(PREFIXES)) {
    const e = d[c][0], bon = `${PREFIXES[c]}-essai`;
    assert.doesNotThrow(() => versLigne(c, { ...e, id: bon }), `« ${bon} » dans ${c}`);
    for (const mauvais of ['essai', 'zz-1', `${PREFIXES[c]}x-1`, `x${PREFIXES[c]}-1`, c === 'devices' ? 'p-1' : 'dev-1'])
      assert.throws(() => versLigne(c, { ...e, id: mauvais }), err => err instanceof ErreurMetier && err.code === 'invalide' && /doit commencer par/.test(err.message), `« ${mauvais} » dans ${c}`);
    // Un élément déjà en base (valeur « avant » d'un lot) reste lisible même si son identifiant est ancien : on doit pouvoir le corriger ou le supprimer
    assert.doesNotThrow(() => versLigne(c, { ...e, id: 'zz-1' }, true));
  }
  // De bout en bout : la création est refusée, rien n'est écrit
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'netcarto.sqlite') }); t.after(() => depot.fermer());
  depot.remplacerBase(d);
  assert.throws(() => depot.appliquerLot({ changements: [{ collection: 'sites', op: 'creer', cle: 'siege', apres: { id: 'siege', name: 'Siège', code: '', address: '' } }] }), /doit commencer par « site- »/);
  assert.throws(() => depot.remplacerBase({ ...d, sites: [...d.sites, { id: 'dev-9', name: 'Faux site', code: '', address: '' }] }), /doit commencer par « site- »/);
  assert.strictEqual(depot.lireBase().sites.length, d.sites.length);
});

test('Identifiants anciens : un objet créé sans préfixe par une version précédente reste lisible, modifiable, supprimable, restaurable — seule une création nouvelle est refusée', async t => {
  // Audit d'exploitation du 30 novembre 2026 (I01, M02) : la règle du préfixe, ajoutée ce jour-là, s'appliquait aussi aux objets déjà en base.
  // Un site créé par l'API sous la version précédente ne se modifiait plus, et la sauvegarde d'avant mise à jour ne se restaurait plus.
  const d = await demo();
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'netcarto.sqlite') }); t.after(() => depot.fermer());
  const ancien = { id: 'ANCIEN-SITE', name: 'Site d\'avant', code: 'ANC', address: '' }, modele = { ...d.catalog[0], id: 'modele-maison-1', model: 'Modèle maison' };
  // Une sauvegarde d'avant mise à jour se restaure telle quelle : c'est le chemin « anciens »
  depot.remplacerBase({ ...d, sites: [...d.sites, ancien], catalog: [...d.catalog, modele], stock: [...d.stock, { catalogId: modele.id, available: 0, threshold: 0, location: '' }] }, null, undefined, { anciens: true });
  assert.deepStrictEqual(depot.identifiantsHorsNorme(), [{ collection: 'sites', id: 'ANCIEN-SITE' }, { collection: 'catalog', id: 'modele-maison-1' }]);
  // Modifier
  let lu = depot.lire('sites', 'ANCIEN-SITE');
  depot.appliquerLot({ changements: [{ collection: 'sites', op: 'modifier', cle: 'ANCIEN-SITE', avant: lu, apres: { ...lu, name: 'Renommé' } }] });
  assert.strictEqual(depot.lire('sites', 'ANCIEN-SITE').name, 'Renommé');
  // Rattacher un objet neuf à l'ancien : permis (le neuf, lui, porte son préfixe)
  depot.appliquerLot({ changements: [{ collection: 'buildings', op: 'creer', cle: 'bld-neuf', apres: { id: 'bld-neuf', siteId: 'ANCIEN-SITE', code: 'N', name: 'Bâtiment neuf' } }] });
  // Remplacer la base par son propre export (import, réinitialisation) : les identifiants déjà en base sont admis, pas un nouveau
  const exportee = depot.lireBase();
  assert.doesNotThrow(() => depot.remplacerBase(exportee));
  assert.throws(() => depot.remplacerBase({ ...exportee, sites: [...exportee.sites, { id: 'AUTRE', name: 'X', code: '', address: '' }] }), /doit commencer par « site- »/);
  assert.strictEqual(depot.lire('sites', 'ANCIEN-SITE').name, 'Renommé', 'le remplacement refusé n\'a rien changé');
  // Supprimer (le bâtiment d'abord)
  depot.appliquerLot({ changements: [{ collection: 'buildings', op: 'supprimer', cle: 'bld-neuf', avant: depot.lire('buildings', 'bld-neuf') }] });
  lu = depot.lire('sites', 'ANCIEN-SITE');
  depot.appliquerLot({ changements: [{ collection: 'sites', op: 'supprimer', cle: 'ANCIEN-SITE', avant: lu }] });
  assert.strictEqual(depot.lire('sites', 'ANCIEN-SITE'), null);
  // Une fois supprimé, il ne se recrée plus sous cette forme
  assert.throws(() => depot.appliquerLot({ changements: [{ collection: 'sites', op: 'creer', cle: 'ANCIEN-SITE', apres: lu }] }), /doit commencer par « site- »/);
  assert.deepStrictEqual(depot.identifiantsHorsNorme(), [{ collection: 'catalog', id: 'modele-maison-1' }]);
});

test('Tout ce que le serveur accepte, l\'interface l\'accepte : aucune valeur écrite par l\'API ne peut bloquer la page', async t => {
  const { controlerContenu, FORME } = await interface_('forme.js');
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'netcarto.sqlite') }); t.after(() => depot.fermer());
  depot.remplacerBase(await demo());
  const base = depot.lireBase(), sections = Object.keys(FORME);
  assert.strictEqual(controlerContenu(base, sections), null, 'la base de démonstration relue du serveur est acceptée par l\'interface');
  const ecarts = []; let acceptees = 0, refusees = 0;
  const essayer = (c, i, prop, v, fabriquer) => {
    const avant = base[c][i], apres = fabriquer(copie(avant));
    try { depot.appliquerLot({ changements: [{ collection: c, op: 'modifier', cle: avant[cleDe(c)], avant, apres }] }); } catch (e) { if (!(e instanceof ErreurMetier)) throw e; refusees++; return; }
    acceptees++;
    // Ce que la page recevrait : l'élément tel que le serveur le relit
    const lu = depot.lire(c, avant[cleDe(c)]); base[c][i] = lu;
    const defaut = controlerContenu(base, sections);
    if (defaut) ecarts.push(`${c}.${prop} = ${JSON.stringify(v)} → ${defaut}`);
    depot.appliquerLot({ changements: [{ collection: c, op: 'modifier', cle: avant[cleDe(c)], avant: lu, apres: avant }] }); base[c][i] = avant;
  };
  for (const [c, spec] of Object.entries(COLLECTIONS)) {
    if (!base[c].length) continue;
    // Deux éléments par collection quand c'est possible : le premier et le dernier (en baie et hors baie, RJ45 et fibre…)
    for (const i of new Set([0, base[c].length - 1])) {
      for (const [prop] of spec.champs) { if (prop === spec.cle) continue; for (const v of VALEURS) essayer(c, i, prop, v, o => { poser(o, prop, v); return o; }); }
      if (c === 'ports') for (const v of VALEURS) essayer(c, i, 'poe', v, o => { poser(o, 'poe', v); return o; });
      if (spec.enfants) {
        for (const v of VALEURS) essayer(c, i, spec.enfants, v, o => { poser(o, spec.enfants, v); return o; });
        for (const [prop] of GROUPE) for (const v of VALEURS) essayer(c, i, `${spec.enfants}[0].${prop}`, v, o => { if (!o[spec.enfants].length) o[spec.enfants].push({ kind: 'rj45', count: 1, speed: 1000, poe: false, role: 'access', prefix: '', start: 1 }); poser(o[spec.enfants][0], prop, v); return o; });
      }
    }
  }
  assert.deepStrictEqual(ecarts, [], 'valeurs acceptées par le serveur et refusées par l\'interface');
  // L'essai n'est pas creux : le serveur a bien accepté et refusé des valeurs
  assert.ok(acceptees > 300 && refusees > 300, `valeurs acceptées : ${acceptees}, refusées : ${refusees}`);
});
