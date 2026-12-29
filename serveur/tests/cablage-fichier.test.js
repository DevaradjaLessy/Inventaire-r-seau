/* Fichier « câblage » et « dossier pour une IA ».
   Le fichier de câblage décrit des liaisons (prise, port de panneau, port d'équipement) ; une personne ou une IA l'écrit, NetCarto l'importe.
   Le dossier pour une IA réunit la consigne, les règles des fichiers et l'état du bâtiment : c'est ce qu'un collègue remet à son IA.
   Les modules essayés ici sont ceux de l'interface (js/services/) : ils ne touchent ni à la page ni au serveur, et se lancent sous Node.js.
   Les règles sont des textes produits par le code : ces essais importent les exemples qu'elles contiennent, l'un après l'autre. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { pathToFileURL } = require('url');
const { RACINE, demo } = require('./aide');

const interface_ = f => import(pathToFileURL(path.join(RACINE, 'js', f)).href);
const copie = o => JSON.parse(JSON.stringify(o));
const tout = db => Object.keys(db).filter(k => k !== 'meta');
/* Un étage neuf dans le bâtiment A de la démonstration, avec sa baie, un panneau, un switch, une borne et un tiroir optique */
async function etageEquipe() {
  const { lireEtage, ecrireEtage } = await interface_('services/etage-fichier.js'), { mkDevice } = await interface_('demo.js');
  const db = await demo(), m = motif => db.catalog.find(k => motif.test(`${k.brand} ${k.model}`)), baieModele = db.catalog.find(k => k.category === 'rack' && k.mount === 'floor');
  const f = { format: 'netcarto-etage', version: 1, etage: { batiment: 'A', niveau: 3, nom: '3e étage', largeur: 24, profondeur: 12 },
    pieces: [{ nom: 'Bureau 301', type: 'office', x: 0, y: 0, largeur: 6, profondeur: 5 }, { nom: 'Local technique', type: 'tech', x: 20, y: 0, largeur: 4, profondeur: 5 }],
    prises: [{ repere: 'A3-001', piece: 'Bureau 301', x: 0.3, y: 2.5, usage: 'data' }, { repere: 'A3-002', piece: 'Bureau 301', x: 3, y: 0.3, usage: 'ap' }, { repere: 'A3-003', piece: 'Bureau 301', x: 5, y: 0.3, usage: 'data' }],
    baies: [{ nom: 'BAIE-A3-01', modele: baieModele.model, piece: 'Local technique', x: 22, y: 2.5 }] };
  const { erreur, plan } = lireEtage(JSON.stringify(f), db); assert.strictEqual(erreur, '');
  ecrireEtage(db, plan);
  const baie = db.racks.find(r => r.name === 'BAIE-A3-01'), bureau = db.rooms.find(r => r.name === 'Bureau 301');
  mkDevice(db, m(/Panneau de brassage 24/), { hostname: 'PP-A3-01', rackId: baie.id, u: 40 });
  mkDevice(db, m(/9200L-24P-4G/), { hostname: 'SW-A3-01', rackId: baie.id, u: 38 });
  mkDevice(db, m(/Tiroir optique/), { hostname: 'FO-A3-01', rackId: baie.id, u: 36 });
  mkDevice(db, db.catalog.find(k => k.category === 'ap'), { hostname: 'AP-A3-01', roomId: bureau.id, x: 3, y: 2 });
  // Les ports d'un équipement neuf sont éteints : c'est le câblage qui les fait monter
  for (const p of db.ports) if (db.devices.find(d => d.id === p.deviceId && /-A3-/.test(d.hostname))) p.status = 'down';
  return db;
}
const prise = r => ({ prise: r }), port = (e, p) => ({ equipement: e, port: p });
const fichier = liaisons => JSON.stringify({ format: 'netcarto-cablage', version: 1, liaisons });
const CHAINE = [{ de: prise('A3-001'), vers: port('PP-A3-01', '1'), type: 'cat6a', longueur: 28 }, { de: port('PP-A3-01', '1'), vers: port('SW-A3-01', 'Gi1/0/1'), type: 'patch', longueur: 1 }];

test('Un fichier de câblage correct crée les liaisons, en une base que le contrôle accepte ; le lien monte quand deux ports actifs sont reliés', async () => {
  const { lireCablage, ecrireCablage, resumeCablage } = await interface_('services/cablage-fichier.js'), { controlerContenu } = await interface_('forme.js');
  const db = await etageEquipe(), avant = db.cables.length, borne = db.ports.find(p => p.deviceId === db.devices.find(d => d.hostname === 'AP-A3-01').id);
  const liaisons = [...CHAINE,
    { de: prise('A3-002'), vers: port('PP-A3-01', 2), type: 'cat6a' },                                   // le port d'un panneau peut s'écrire en nombre ; sans longueur : 2 m
    { de: port('pp-a3-01', '2'), vers: port('sw-a3-01', 'gi1/0/2'), type: 'patch', longueur: 0.5 },      // les majuscules ne comptent pas
    { de: port('AP-A3-01', borne.name), vers: prise('A3-002'), type: 'patch', longueur: 3, _note: 'cordon de la borne' }];
  // Le port du switch où arrive la borne est réglé sur un VLAN de la base : son cordon en prendra la couleur
  const vlan = db.vlans[1]; db.ports.find(p => p.name === 'Gi1/0/2' && p.deviceId === db.devices.find(d => d.hostname === 'SW-A3-01').id).vlan = vlan.id;
  const { erreur, plan } = lireCablage(fichier(liaisons), db);
  assert.strictEqual(erreur, '');
  assert.deepStrictEqual(plan.liaisons.map(l => [l.action, l.de, l.vers, l.type, l.length]), [
    ['creer', 'prise A3-001', 'PP-A3-01 · 1', 'cat6a', 28], ['creer', 'PP-A3-01 · 1', 'SW-A3-01 · Gi1/0/1', 'patch', 1], ['creer', 'prise A3-002', 'PP-A3-01 · 2', 'cat6a', 2],
    ['creer', 'PP-A3-01 · 2', 'SW-A3-01 · Gi1/0/2', 'patch', 0.5], ['creer', `AP-A3-01 · ${borne.name}`, 'prise A3-002', 'patch', 3]]);
  assert.deepStrictEqual(resumeCablage(plan), { creees: 5, modifiees: 0, inchangees: 0, rien: false });
  assert.strictEqual(ecrireCablage(db, plan), 5); assert.strictEqual(db.cables.length, avant + 5);
  assert.strictEqual(controlerContenu(db, tout(db)), null, 'la base obtenue passe le contrôle de l\'interface');
  const sw = n => db.ports.find(p => p.name === n && p.deviceId === db.devices.find(d => d.hostname === 'SW-A3-01').id);
  // Prise A3-001 : brassée jusqu'au switch, mais rien n'y est branché → le port du switch reste éteint. Prise A3-002 : la borne est au bout → les deux ports montent.
  assert.deepStrictEqual([sw('Gi1/0/1').status, sw('Gi1/0/2').status, borne.status], ['down', 'up', 'up']);
  const crees = db.cables.slice(avant);
  assert.ok(crees.every(c => /^cab-/.test(c.id) && /^#[0-9a-f]{6}$/i.test(c.color) && c.label === ''));
  // Le cordon qui arrive sur le switch, dans une liaison qui relie deux ports actifs, prend la couleur du VLAN du port du switch
  const { CABLE_TYPES } = await interface_('config.js');
  assert.strictEqual(crees[3].color, vlan.color); assert.strictEqual(crees[1].color, CABLE_TYPES.patch.color, 'liaison sans terminal : couleur ordinaire du cordon'); assert.strictEqual(crees[0].color, CABLE_TYPES.cat6a.color);
  // Réimporté tel quel : rien à faire. Une longueur corrigée : la liaison est modifiée, pas doublée.
  const encore = lireCablage(fichier(liaisons), db);
  assert.deepStrictEqual(resumeCablage(encore.plan), { creees: 0, modifiees: 0, inchangees: 5, rien: true });
  const corrige = lireCablage(fichier([{ ...CHAINE[0], longueur: 31.5 }, { de: CHAINE[1].vers, vers: CHAINE[1].de, type: 'patch' }]), db);
  assert.deepStrictEqual(corrige.plan.liaisons.map(l => [l.action, l.length]), [['modifier', 31.5], ['inchangee', 1]], 'le sens d\'écriture ne compte pas ; sans longueur, celle de la base est gardée');
  assert.strictEqual(ecrireCablage(db, corrige.plan), 0); assert.strictEqual(db.cables.length, avant + 5); assert.strictEqual(crees[0].length, 31.5);
});

test('Chaque règle du câblage est contrôlée, avec un message qui nomme la liaison ; rien n\'est importé à moitié', async () => {
  const { lireCablage, ecrireCablage } = await interface_('services/cablage-fichier.js');
  const db = await etageEquipe();
  const refus = (source, motif) => { const avant = JSON.stringify(db), r = lireCablage(typeof source === 'string' ? source : fichier(source), db); assert.match(r.erreur, motif, typeof source === 'string' ? source.slice(0, 80) : JSON.stringify(source)); assert.strictEqual(r.plan, null); assert.strictEqual(JSON.stringify(db), avant, 'rien n\'a été modifié'); };
  // Forme du fichier
  refus('pas du json', /illisible/); refus('[]', /objet/); refus(JSON.stringify({ format: 'netcarto-etage', version: 1, liaisons: [] }), /décrit un étage.*Importer un étage/);
  refus(JSON.stringify({ format: 'netcarto-etage', version: 1, etage: {}, pieces: [] }), /décrit un étage.*Importer un étage/);
  { const { lireEtage } = await interface_('services/etage-fichier.js'); assert.match(lireEtage(fichier(CHAINE), db).erreur, /décrit un câblage, pas un étage.*Importer un câblage/); }
  refus(JSON.stringify({ format: 'autre', version: 1, liaisons: [] }), /« format »/); refus(JSON.stringify({ format: 'netcarto-cablage', version: 2, liaisons: [] }), /« version »/);
  refus(JSON.stringify({ format: 'netcarto-cablage', version: 1, liaisons: {} }), /liste/); refus([], /au moins une liaison/);
  refus(JSON.stringify({ format: 'netcarto-cablage', version: 1, liaisons: CHAINE, cables: [] }), /clé « cables » inconnue/);
  refus('x'.repeat(2e6 + 1), /volumineux/);
  refus([{ ...CHAINE[0], couleur: 'bleu' }], /Liaison n° 1 : clé « couleur » inconnue/);
  // Extrémités
  refus([{ de: {}, vers: port('PP-A3-01', '1'), type: 'cat6a' }], /Liaison n° 1, « de » : indiquez soit une prise.*soit un port/s);
  refus([{ de: { prise: 'A3-001', equipement: 'SW-A3-01' }, vers: port('PP-A3-01', '1'), type: 'cat6a' }], /soit une prise.*soit un port/s);
  refus([{ de: { prise: 'A3-001', port: '1' }, vers: port('PP-A3-01', '1'), type: 'cat6a' }], /une prise murale n'a pas de port/);
  refus([{ de: prise('A3-999'), vers: port('PP-A3-01', '1'), type: 'cat6a' }], /Liaison n° 1 : la prise « A3-999 » n'existe pas/);
  refus([{ de: prise('A3-001'), vers: port('PP-INCONNU', '1'), type: 'cat6a' }], /l'équipement « PP-INCONNU » n'existe pas/);
  refus([{ de: prise('A3-001'), vers: { equipement: 'PP-A3-01' }, type: 'cat6a' }], /« vers » : indiquez le port de « PP-A3-01 »/);
  refus([{ de: prise('A3-001'), vers: port('SW-A3-01', 'Gi9/9/9'), type: 'patch' }], /« SW-A3-01 » n'a pas de port « Gi9\/9\/9 »\. Ses ports : Gi1\/0\/1, Gi1\/0\/2.*\(28 ports\)/);
  refus([CHAINE[0], { de: 'A3-001', vers: port('PP-A3-01', '2'), type: 'cat6a' }], /Liaison n° 2, « de » : un objet est attendu/);
  // Ce que la fenêtre « Connecter » refuse à la main
  refus([{ de: prise('A3-001'), vers: prise('A3-002'), type: 'cat6a' }], /Liaison n° 1 \(prise A3-001 ↔ prise A3-002\) : deux prises murales ne se relient pas directement/);
  refus([{ de: port('SW-A3-01', 'Gi1/0/1'), vers: port('SW-A3-01', 'Gi1/0/2'), type: 'patch' }], /même équipement/);
  refus([{ de: port('SW-A3-01', 'Gi1/0/1'), vers: port('SW-A3-01', 'Gi1/0/1'), type: 'patch' }], /lui-même/);
  refus([{ de: prise('A3-001'), vers: port('FO-A3-01', '1'), type: 'cat6a' }], /ne relie pas du cuivre à de la fibre\. prise A3-001 est en cuivre, FO-A3-01 · 1 en optique/);
  refus([{ de: prise('A3-001'), vers: port('PP-A3-01', '1'), type: 'om3' }], /le type « om3 » ne convient pas à des ports RJ45 ou des prises murales \(cuivre\)\. Types possibles ici : cat6a, patch/);
  refus([{ de: port('FO-A3-01', '1'), vers: port('SW-A3-01', 'Gi1/1/1'), type: 'patch' }], /le type « patch » ne convient pas à des ports optiques\. Types possibles ici : om3, os2, dac/);
  refus([{ de: prise('A3-001'), vers: port('PP-A3-01', '1'), type: 'cuivre' }], /« type » doit être l'un de : cat6a, patch, om3, os2, dac/);
  refus([{ de: prise('A3-001'), vers: port('PP-A3-01', '1') }], /« type » doit être l'un de/);
  refus([{ ...CHAINE[0], longueur: '28' }], /« longueur » doit être un nombre de mètres \(sans guillemets\)/); refus([{ ...CHAINE[0], longueur: 0 }], /entre 0\.1 et 10000/);
  // Capacité : un port actif n'a qu'un câble ; une prise ou un port de panneau en a un de chaque côté. Jugée dans le fichier comme contre la base.
  refus([...CHAINE, { de: port('SW-A3-01', 'Gi1/0/1'), vers: port('PP-A3-01', '3'), type: 'patch' }], /Liaison n° 3 \(SW-A3-01 · Gi1\/0\/1 ↔ PP-A3-01 · 3\) : SW-A3-01 · Gi1\/0\/1 est déjà câblé, vers PP-A3-01 · 1/);
  refus([CHAINE[0], { de: prise('A3-003'), vers: port('PP-A3-01', '1'), type: 'cat6a' }], /Liaison n° 2.*PP-A3-01 · 1 est déjà câblé de ce côté, vers prise A3-001/);
  refus([CHAINE[0], CHAINE[0]], /Liaison n° 2.*déjà décrite, à la liaison n° 1/);
  refus([CHAINE[0], { de: CHAINE[0].vers, vers: CHAINE[0].de, type: 'cat6a' }], /Liaison n° 2.*déjà décrite, à la liaison n° 1/);
  // Contre la base : une fois la chaîne importée, la prise est prise des deux côtés
  ecrireCablage(db, lireCablage(fichier(CHAINE), db).plan);
  refus([{ de: prise('A3-001'), vers: port('PP-A3-01', '5'), type: 'cat6a' }], /prise A3-001 est déjà câblé de ce côté, vers PP-A3-01 · 1.*Débranchez-le d'abord/s);
  // Un équipement retiré du service ne se câble plus
  db.devices.find(d => d.hostname === 'FO-A3-01').status = 'retired';
  refus([{ de: port('FO-A3-01', '1'), vers: port('SW-A3-01', 'Gi1/1/1'), type: 'om3' }], /« FO-A3-01 » est retiré du service/);
});

test('Le câblage d\'un bâtiment se télécharge au même format ; ce fichier refait tout le câblage sur une base qui n\'en a plus', async () => {
  const { lireCablage, ecrireCablage, exporterCablage, resumeCablage } = await interface_('services/cablage-fichier.js'), { controlerContenu } = await interface_('forme.js');
  const db = await demo(), f = exporterCablage(db);
  assert.deepStrictEqual([f.format, f.version, Object.keys(f)], ['netcarto-cablage', 1, ['format', 'version', 'liaisons']]);
  assert.strictEqual(f.liaisons.length, db.cables.length); assert.deepStrictEqual(Object.keys(f.liaisons[0]), ['de', 'vers', 'type', 'longueur']);
  assert.ok(f.liaisons.every(l => [l.de, l.vers].every(b => (typeof b.prise === 'string') !== (typeof b.equipement === 'string' && typeof b.port === 'string'))));
  assert.doesNotMatch(JSON.stringify(f), /"id"|cab-|p-[0-9a-z]+"|10\.\d+\.\d+\.\d+/, 'ni identifiant technique ni adresse');
  // Réimporté sur la même base : rien à faire
  const meme = lireCablage(JSON.stringify(f), db);
  assert.strictEqual(meme.erreur, ''); assert.deepStrictEqual(resumeCablage(meme.plan), { creees: 0, modifiees: 0, inchangees: db.cables.length, rien: true });
  // Sur une base débranchée : tous les câbles de la démonstration reviennent, aux mêmes extrémités, sans un refus de capacité
  const nue = copie(db); nue.cables = [];
  const refait = lireCablage(JSON.stringify(f), nue);
  assert.strictEqual(refait.erreur, ''); assert.strictEqual(ecrireCablage(nue, refait.plan), db.cables.length);
  const signature = d => d.cables.map(c => [[c.a, c.b].sort().join('|'), c.type, c.length].join(' ')).sort();
  assert.deepStrictEqual(signature(nue), signature(db)); assert.strictEqual(controlerContenu(nue, tout(nue)), null);
  // Un bâtiment, un étage : seulement les liaisons qui y ont une extrémité
  const batA = db.buildings.find(b => b.code === 'A'), batB = db.buildings.find(b => b.code === 'B'), etage = db.floors.find(x => x.buildingId === batA.id && x.level === 1);
  const a = exporterCablage(db, batA.id).liaisons.length, b = exporterCablage(db, batB.id).liaisons.length, e = exporterCablage(db, etage.id).liaisons.length;
  assert.ok(a > 0 && b > 0 && e > 0 && e < a && a < db.cables.length && a + b >= db.cables.length, `A ${a}, B ${b}, étage ${e}, base ${db.cables.length}`);
});

/* Les trois règles se suivent : l'exemple de l'étage crée la baie, celui des équipements la remplit, celui du câblage relie le tout */
test('Les règles disent vrai : leurs trois exemples s\'importent l\'un après l\'autre, leurs listes sont celles du code', async () => {
  const R = await interface_('services/regle-import.js'), { lireEtage, ecrireEtage, trouverModele } = await interface_('services/etage-fichier.js');
  const { lireCablage, ecrireCablage } = await interface_('services/cablage-fichier.js'), { mkDevice } = await interface_('demo.js'), { lireCsv } = await interface_('services/import-csv.js');
  const { CABLE_TYPES, DEVICE_STATUS } = await interface_('config.js'), { controlerContenu } = await interface_('forme.js');
  const db = await demo();
  // 1. L'étage, avec sa baie : le bloc de la règle est l'exemple, mot pour mot
  const regleEtage = R.regleImport(), blocEtage = /```json\n([\s\S]*?)\n```/.exec(regleEtage);
  assert.deepStrictEqual(JSON.parse(blocEtage[1]), R.exempleEtage()); assert.strictEqual(blocEtage[1], R.texteExemple());
  const etage = lireEtage(blocEtage[1], db); assert.strictEqual(etage.erreur, ''); assert.deepStrictEqual(etage.plan.baies.map(b => [b.action, b.nom]), [['creer', 'BAIE-A3-01']]);
  ecrireEtage(db, etage.plan);
  for (const mot of ['**crée** une baie', '« modele »', 'pour créer', 'ne change pas le modèle', 'l\'étage, puis les équipements, puis le câblage']) assert.ok(regleEtage.replace(/`/g, '«').replace(/«modele«/g, '« modele »').includes(mot) || regleEtage.includes(mot), `la règle de l'étage parle de : ${mot}`);
  assert.doesNotMatch(regleEtage, /il n'en crée pas|place des baies/, 'plus de phrase de l\'ancienne règle');
  // 2. Les équipements : chaque ligne de l'exemple cite un modèle du catalogue, une baie ou une pièce qui existe, et des colonnes que l'import connaît
  const regleEq = R.regleEquipements(), blocEq = /```csv\n([\s\S]*?)\n```/.exec(regleEq)[1];
  assert.strictEqual(blocEq, R.exempleEquipements().replace(/\r\n/g, '\n'));
  const { lignes } = lireCsv(R.exempleEquipements()), tetes = lignes[0], cellule = (l, c) => l[tetes.indexOf(c)] || '';
  const { MODELES } = await interface_('services/import-csv.js');
  assert.deepStrictEqual(tetes, MODELES.equipements.split('\r\n')[0].split(';'), 'mêmes colonnes que le modèle de fichier de l\'onglet Inventaire');
  for (const c of tetes) assert.ok(regleEq.includes(`\`${c}\``), `la règle décrit la colonne ${c}`);
  for (const l of lignes.slice(1)) {
    const k = trouverModele(db, cellule(l, 'modele')); assert.ok(k, `modèle du catalogue : ${cellule(l, 'modele')}`);
    const baie = db.racks.find(r => r.name === cellule(l, 'baie')), piece = db.rooms.find(r => r.name === cellule(l, 'piece') && db.floors.find(f => f.id === r.floorId).name === cellule(l, 'etage'));
    assert.ok(k.mount === 'rack' ? baie : piece, `${cellule(l, 'nom')} : baie ou pièce existante`);
    assert.deepStrictEqual([cellule(l, 'ip'), cellule(l, 'mac'), cellule(l, 'numero_serie')], ['', '', ''], 'l\'exemple n\'invente aucune adresse');
    mkDevice(db, k, { hostname: cellule(l, 'nom'), ...(baie ? { rackId: baie.id, u: +cellule(l, 'u') } : { roomId: piece.id, x: +cellule(l, 'x'), y: +cellule(l, 'y') }) });
  }
  for (const s of Object.values(DEVICE_STATUS).filter((_, i) => Object.keys(DEVICE_STATUS)[i] !== 'retired')) assert.ok(regleEq.includes(`« ${s.label} »`), `statut ${s.label}`);
  // 3. Le câblage
  const regleCab = R.regleCablage(), blocCab = /```json\n([\s\S]*?)\n```/.exec(regleCab);
  assert.deepStrictEqual(JSON.parse(blocCab[1]), R.exempleCablage()); assert.strictEqual(blocCab[1], R.texteExempleCablage());
  const cab = lireCablage(blocCab[1], db); assert.strictEqual(cab.erreur, ''); assert.strictEqual(ecrireCablage(db, cab.plan), 5);
  for (const [k, v] of Object.entries(CABLE_TYPES)) assert.ok(regleCab.includes(`| \`${k}\` | ${v.label} | ${v.fiber ? 'ports optiques' : 'ports RJ45'}`), `type ${k}`);
  assert.strictEqual(controlerContenu(db, tout(db)), null, 'la base construite par les trois exemples passe le contrôle');
  // La borne de l'exemple est reliée de bout en bout à son port de switch : les deux ports sont montés
  const etat = (hote, nom) => db.ports.find(p => p.name === nom && p.deviceId === db.devices.find(d => d.hostname === hote).id).status;
  assert.deepStrictEqual([etat('AP-A3-01', 'Eth0'), etat('SW-A3-01', 'Gi1/0/2')], ['up', 'up']);
  // Chaque règle porte sa consigne pour une IA, qui demande de ne rien inventer et de poser la question
  for (const r of [regleEtage, regleEq, regleCab, R.regleModele()]) { assert.match(r, /Consigne à donner à une IA/); assert.match(r, /demande-l[ae]-moi/); assert.match(r, /Si je t'ai dit de faire au mieux, choisis, et dis-moi ce que tu as choisi/, 'l\'interdit d\'inventer a son exception'); }
  // Phrases corrigées après l'essai Windows : repère des positions, zone sans pièce, colonnes facultatives, longueur d'un câble
  assert.match(regleEtage, /\| `x`, `y` \| oui \| Position dans le repère de l'étage, pas dans celui de la pièce/); assert.match(regleEtage, /Les pièces n'ont pas à couvrir tout l'étage/);
  assert.doesNotMatch(regleEtage, /\| Position dans sa pièce, bords compris|Position du centre de la baie, dans sa pièce \|/);
  assert.match(regleEq, /`batiment`, `etage` \| non \|[^|]*conseillés pour un équipement hors baie/); assert.doesNotMatch(regleEq, /seulement si deux pièces portent le même nom/);
  assert.match(regleCab, /Sans valeur, NetCarto inscrit 2 m.*estimation/s);
});

test('Dossier pour une IA : consigne, état du bâtiment et règles en un seul fichier ; les adresses n\'y sont que sur demande', async () => {
  const { dossierIA } = await interface_('services/dossier-ia.js'), R = await interface_('services/regle-import.js');
  const db = await demo(), batA = db.buildings.find(b => b.code === 'A'), batB = db.buildings.find(b => b.code === 'B'), etage = db.floors.find(f => f.buildingId === batA.id && f.level === 1);
  const d = dossierIA(db, batA.id, { version: '0.24.0', date: new Date(2027, 0, 5) });
  assert.match(d, /^# NetCarto — dossier pour une IA\n\nBâtiment \*\*Bâtiment A — Administration\*\* \(code `A`\), site Campus Démo\. État du 2027-01-05, NetCarto 0\.24\.0\./);
  // Les quatre parties, dans l'ordre, et un seul titre de premier niveau
  const titres = d.split('\n').filter(l => /^## /.test(l)).map(l => l.slice(3, 40));
  assert.deepStrictEqual(titres.map(t => t.slice(0, 2)), ['1.', '2.', '3.', '4.', '5.', '6.', '7.']);
  let code = false; const premiers = d.split('\n').filter(l => { if (l.startsWith('```')) code = !code; return !code && /^# /.test(l); });
  assert.strictEqual(premiers.length, 1, 'les règles sont devenues des sections du dossier');
  // La consigne : pas d'accès à NetCarto, des questions avant d'écrire, l'ordre des fichiers, où les importer, ce qu'il ne faut jamais faire
  for (const mot of ['Tu n\'accèdes pas à NetCarto', 'pose tes questions', 'au lieu de la deviner en silence', 'Importer un étage', 'Importer un câblage', 'contenu « Équipements »', 'Importer un fichier 3D', 'N\'invente ni adresse IP', 'N\'invente pas de modèle', 'Ne renomme rien', 'aucun mot de passe', 'etage-A-<niveau>.json']) assert.ok(d.includes(mot), `la consigne dit : ${mot}`);
  // Les règles y sont entières, exemples compris
  for (const ex of [R.texteExemple(), R.exempleEquipements().replace(/\r\n/g, '\n'), R.texteExempleCablage(), R.exempleModele().texte.trimEnd()]) assert.ok(d.includes(ex), 'exemple présent, tel quel');
  assert.ok(d.includes('# Bureau 301 : exemple de fichier 3D'), 'le commentaire d\'un fichier OBJ n\'est pas pris pour un titre');
  // L'état : ce bâtiment seulement, avec ses pièces, ses baies, ses équipements, ses prises et le catalogue
  const baieA = db.racks.find(r => db.rooms.find(x => x.id === r.roomId && db.floors.find(f => f.id === x.floorId && f.buildingId === batA.id)));
  const baieB = db.racks.find(r => db.rooms.find(x => x.id === r.roomId && db.floors.find(f => f.id === x.floorId && f.buildingId === batB.id)));
  assert.ok(d.includes(`| ${baieA.name} |`)); assert.ok(!d.includes(baieB.name), 'rien d\'un autre bâtiment');
  assert.ok(d.includes('| SW-A1-ACC-01 | Cisco Catalyst 9200L-48P-4X |')); assert.match(d, /\| A1-010 \| R\+1 \| Open space Commercial \| ap \(Borne Wi-Fi\) \| [\d.]+ \| [\d.]+ \| PP-A1-01 · 10 \| AP-A1-01 · Eth0 \|/);
  assert.match(d, /\| APC NetShelter SX 42U 750×1070 \| Baie \| au sol \| 42 U \|/);
  // Le catalogue dit ce qu'il faut pour choisir un modèle : l'alimentation PoE et la nature de chaque groupe de ports (constat de l'essai Windows : un switch PoE avait été écarté faute de le savoir)
  assert.match(d, /\| Cisco Catalyst 9200L-24P-4G \| Switch \| en baie \| 1 U \| fournit 370 W \| 24 RJ45 PoE, cuivre : Gi1\/0\/1 à Gi1\/0\/24 ; 4 SFP, optique : Gi1\/1\/1 à Gi1\/1\/4 \|/);
  assert.match(d, /\| Cisco Catalyst 9500-16X \| Switch \| en baie \| 1 U \| — \| 16 SFP\+, optique : Te1\/0\/1 à Te1\/0\/16 \|/); assert.match(d, /\| Ubiquiti U6-Pro \| Borne Wi-Fi \|[^|]+\|[^|]*\| consomme 13 W \| 1 RJ45, cuivre : Eth0 \|/);
  assert.match(d, /\| Générique Panneau de brassage 24 ports Cat6A 1U \| Passif \| en baie \| 1 U \| — \| 24 RJ45, cuivre : 1 à 24 \|/);
  // Phrases demandées par l'essai : quand choisir soi-même, une convention de noms pour un bâtiment vide, les trois fichiers d'un coup, les longueurs
  for (const mot of ['fais au mieux', 'choisis, puis écris ce que tu as choisi', 'Si rien n\'existe encore', '-001', 'BAIE-A0-01', 'les trois fichiers d\'un coup', 'n\'est pas disponible', 'estime-la d\'après le plan']) assert.ok(d.includes(mot), `le dossier dit : ${mot}`);
  assert.doesNotMatch(d, /Ne devine jamais une information qui manque : demande-la au technicien/, 'l\'interdit ne s\'écrit plus sans son exception');
  assert.match(d, /\| 20 \| VOIX \|/);
  // Ports libres : un port de switch câblé n'est pas proposé
  const ligneSw = d.split('\n').find(l => l.startsWith('| SW-A1-ACC-01 | équipement actif |'));
  assert.ok(ligneSw && !/Gi1\/0\/1[, ]/.test(ligneSw.replace(/Gi1\/0\/1\d/g, '')), ligneSw);
  // Sans demande : aucune adresse IP, aucune adresse MAC, aucun numéro de série de la base
  const sensibles = db.devices.flatMap(x => [x.ip, x.mac, x.serial]).filter(Boolean);
  assert.ok(sensibles.length > 50); for (const v of sensibles) assert.ok(!d.includes(v), `valeur sensible dans le dossier : ${v}`);
  assert.ok(!db.ports.some(p => p.mac && d.includes(p.mac))); assert.ok(d.includes('ont été retirés de ce dossier')); assert.doesNotMatch(d, /Adresse IP \| Adresse MAC/);
  assert.ok(!db.vlans.some(v => v.subnet && d.includes(v.subnet)), 'les sous-réseaux non plus');
  // Sur demande : elles y sont, et le dossier le dit en tête
  const avec = dossierIA(db, batA.id, { adresses: true }), sw = db.devices.find(x => x.hostname === 'SW-A1-ACC-01');
  assert.ok(avec.includes(`| ${sw.ip} | ${sw.mac} | ${sw.serial} |`)); assert.match(avec, /\*\*Ce dossier contient des adresses IP, des adresses MAC et des numéros de série\.\*\*/);
  // Demandé depuis un étage : c'est le dossier de son bâtiment. Un texte de la base ne casse pas un tableau.
  assert.strictEqual(dossierIA(db, etage.id, { date: new Date(2027, 0, 5), version: '0.24.0' }), d);
  const piege = copie(db); piege.rooms.find(r => r.floorId === etage.id).name = 'Salle | piège\nligne';
  assert.ok(dossierIA(piege, batA.id).includes('| Salle piège ligne |'));
  assert.throws(() => dossierIA(db, 'inconnu'), /Choisissez un bâtiment ou un étage/);
  // Un bâtiment vide : le dossier se fait quand même, et dit quoi faire
  const vide = copie(db); vide.buildings.push({ id: 'bld-vide', siteId: batA.siteId, code: 'Z', name: 'Bâtiment vide' });
  const dv = dossierIA(vide, 'bld-vide'); assert.match(dv, /aucun étage : le premier fichier d'étage le créera/); assert.match(dv, /Aucune baie\. Le fichier d'étage peut en créer\./);
});
