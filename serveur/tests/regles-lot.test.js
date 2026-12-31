/* Règles que le serveur applique à un lot de modifications, en plus des contraintes de la base : celles que l'interface
   applique déjà de son côté. Un script ou une IA qui écrit par l'API ne passe pas par l'interface : sans ces règles, il
   pouvait enregistrer ce qu'elle refuse (audit par l'usage du 28 décembre 2026, constat C01). */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { demo, dossierTemporaire } = require('./aide');

async function base(t) { const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'r.sqlite') }); t.after(() => depot.fermer()); const d = await demo(); depot.remplacerBase(JSON.parse(JSON.stringify(d))); return { depot, d: depot.lireBase() }; }
const creer = (collection, o) => ({ collection, op: 'creer', cle: o.id, apres: o });
const changer = (collection, o, v) => ({ collection, op: 'modifier', cle: o.id, avant: o, apres: { ...o, ...v } });
const refuse = (fn, motif) => assert.throws(fn, e => e instanceof ErreurMetier && e.code === 'regle' && motif.test(e.message), `refus attendu : ${motif}`);
const libre = (d, kind, role) => d.ports.find(p => p.kind === kind && (!role || p.role === role) && !d.cables.some(c => c.a === p.id || c.b === p.id));
const cable = (id, a, b, type) => ({ id, type, length: 1, color: '#3a7bd5', label: '', a, b });

test('Câble : le cuivre ne se relie pas à la fibre, et le type de câble suit ses extrémités', async t => {
  const { depot, d } = await base(t), rj = libre(d, 'rj45', 'access'), rj2 = d.ports.find(p => p.kind === 'rj45' && p.role === 'access' && p.id !== rj.id && !d.cables.some(c => c.a === p.id || c.b === p.id)), lc = libre(d, 'lc'), sfp = libre(d, 'sfp+');
  refuse(() => depot.appliquerLot({ changements: [creer('cables', cable('cab-r1', rj.id, lc.id, 'patch'))] }), /cuivre.*fibre|fibre.*cuivre/i);
  refuse(() => depot.appliquerLot({ changements: [creer('cables', cable('cab-r2', rj.id, sfp.id, 'dac'))] }), /cuivre.*fibre|fibre.*cuivre/i);
  // Deux ports cuivre reliés par une fibre, deux ports optiques reliés par un cordon RJ45 : le type ne convient pas
  refuse(() => depot.appliquerLot({ changements: [creer('cables', cable('cab-r3', rj.id, rj2.id, 'om3'))] }), /OM3|om3|fibre/);
  refuse(() => depot.appliquerLot({ changements: [creer('cables', cable('cab-r4', sfp.id, lc.id, 'patch'))] }), /cordon|patch|cuivre/i);
  // Une prise murale est en cuivre
  const prise = d.outlets.find(o => d.cables.filter(c => c.a === o.id || c.b === o.id).length < 2);
  refuse(() => depot.appliquerLot({ changements: [creer('cables', cable('cab-r5', prise.id, lc.id, 'om3'))] }), /cuivre.*fibre|fibre.*cuivre/i);
  // Ce qui est juste passe : cuivre ↔ cuivre en cordon, optique ↔ optique en fibre ou en DAC
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('cables', cable('cab-ok1', rj.id, rj2.id, 'patch'))] }));
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('cables', cable('cab-ok2', sfp.id, lc.id, 'om3'))] }));
  // Un câble déjà en base n'est pas rejugé quand on touche à autre chose
  const autre = depot.lireBase().cables.find(c => c.id !== 'cab-ok1'); assert.doesNotThrow(() => depot.appliquerLot({ changements: [changer('cables', autre, { label: 'relu' })] }));
});

test('Pièces : deux pièces d\'un même étage ne se recouvrent pas ; elles peuvent se toucher', async t => {
  const { depot, d } = await base(t), r = d.rooms[0], voisines = d.rooms.filter(x => x.floorId === r.floorId);
  refuse(() => depot.appliquerLot({ changements: [creer('rooms', { id: 'room-r1', floorId: r.floorId, name: 'Recouvre', type: 'office', x: r.x + 1, y: r.y + 1, w: 2, h: 2 })] }), /chevauche/);
  // Agrandir une pièce sur sa voisine : refusé aussi
  const droite = voisines.find(x => Math.abs(x.x - (r.x + r.w)) < 0.01 && x.y < r.y + r.h && r.y < x.y + x.h);
  if (droite) refuse(() => depot.appliquerLot({ changements: [changer('rooms', r, { w: r.w + 2 })] }), /chevauche/);
  // Un étage neuf : deux pièces qui se touchent, à un arrondi de calcul près (16,8 + 4,4 = 21,200000000000003), sont admises ; 5 cm de tolérance comme dans la page
  const f = { ...d.floors[0], id: 'flr-r', level: 42, name: 'Essai', width: 30, height: 10 };
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('floors', f), creer('rooms', { id: 'room-regle-a', floorId: f.id, name: 'A', type: 'office', x: 16.8, y: 0, w: 4.4, h: 5 }), creer('rooms', { id: 'room-regle-b', floorId: f.id, name: 'B', type: 'office', x: 21.2, y: 0, w: 4.4, h: 5 }), creer('rooms', { id: 'room-regle-c', floorId: f.id, name: 'C', type: 'office', x: 25.56, y: 0, w: 4, h: 5 })] }));
  refuse(() => depot.appliquerLot({ changements: [creer('rooms', { id: 'room-regle-d', floorId: f.id, name: 'D', type: 'office', x: 20, y: 4, w: 3, h: 3 })] }), /chevauche.*« [AB] »/);
  // Même place à un autre étage : ce n'est pas un chevauchement
  const autreEtage = d.floors.find(x => x.id !== r.floorId);
  assert.ok(depot.lireBase().rooms.length >= d.rooms.length + 3 && autreEtage);
});

test('Prise : elle reste dans sa pièce', async t => {
  const { depot, d } = await base(t), r = d.rooms.find(x => d.outlets.some(o => o.roomId === x.id)), o = d.outlets.find(x => x.roomId === r.id);
  refuse(() => depot.appliquerLot({ changements: [creer('outlets', { id: 'o-r1', roomId: r.id, label: 'HORS-1', x: 500, y: r.y + 1, usage: 'data' })] }), /hors de la pièce/);
  refuse(() => depot.appliquerLot({ changements: [changer('outlets', o, { y: r.y + r.h + 3 })] }), /hors de la pièce/);
  // Sur le mur exactement : admis (une prise murale est sur un mur)
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('outlets', { id: 'o-r2', roomId: r.id, label: 'MUR-1', x: r.x, y: r.y + r.h, usage: 'data' })] }));
  // Rétrécir la pièce sous ses prises : refusé, comme dans la page
  refuse(() => depot.appliquerLot({ changements: [changer('rooms', r, { w: 0.5, h: 0.5 })] }), /hors de la pièce|dépasse|chevauche/);
});

test('Port : son VLAN existe ; un VLAN encore affecté ne se supprime pas', async t => {
  const { depot, d } = await base(t), p = d.ports.find(x => x.role === 'access' && x.vlan), v = d.vlans.find(x => d.ports.some(q => q.vlan === x.id));
  refuse(() => depot.appliquerLot({ changements: [changer('ports', p, { vlan: 999 })] }), /VLAN 999.*n'existe pas/);
  // Sans VLAN (trunk), VLAN 1 (celui d'origine de tout switch) ou VLAN connu : admis
  for (const vlan of [null, 1, d.vlans[0].id]) { const cur = depot.lireBase().ports.find(x => x.id === p.id); assert.doesNotThrow(() => depot.appliquerLot({ changements: [changer('ports', cur, { vlan })] }), `VLAN ${vlan}`); }
  refuse(() => depot.appliquerLot({ changements: [{ collection: 'vlans', op: 'supprimer', cle: v.id, avant: v }] }), new RegExp(`VLAN ${v.id}.*encore affecté`));
  // Créer le VLAN et l'affecter dans le même lot : admis
  const cur = depot.lireBase().ports.find(x => x.id === p.id);
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('vlans', { id: 777, name: 'NEUF', color: '#336699', subnet: '' }), changer('ports', cur, { vlan: 777 })] }));
});

test('VLAN : son sous-réseau est un vrai sous-réseau, ou reste vide', async t => {
  const { depot } = await base(t), v = n => ({ id: n, name: 'ESSAI' + n, color: '#336699', subnet: '' });
  for (const sr of ['10.42.300.0/24', '10.42.60.0/33', '10.42.60/24', 'dix.zero.zero.un/8', '10.42.60.0'])
    refuse(() => depot.appliquerLot({ changements: [creer('vlans', { ...v(801), subnet: sr })] }), /sous-réseau/i);
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('vlans', v(802)), creer('vlans', { ...v(803), subnet: '10.42.60.0/24' }), creer('vlans', { ...v(804), subnet: '192.0.2.4/30' })] }));
  // Un VLAN déjà enregistré avec un sous-réseau fautif se renomme encore ; son sous-réseau, lui, ne se change que pour un bon
  const d = await demo(); d.vlans[0].subnet = '10.10.999.0/24'; depot.remplacerBase(JSON.parse(JSON.stringify(d)));
  const ancien = depot.lireBase().vlans[0];
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [changer('vlans', ancien, { name: 'RENOMME' })] }));
  refuse(() => depot.appliquerLot({ changements: [changer('vlans', { ...ancien, name: 'RENOMME' }, { subnet: '10.10.888.0/24' })] }), /sous-réseau/i);
});

test('Équipement : il se crée avec tous les ports de son modèle', async t => {
  const { depot, d } = await base(t), modele = d.catalog.find(c => c.id === 'cat-c9200l-24p-4g'), baie = d.racks[0], libreU = (() => { for (let u = baie.heightU; u > 0; u--) if (!d.devices.some(x => x.rackId === baie.id && x.u === u)) return u; })();
  const dev = { id: 'dev-r1', catalogId: modele.id, hostname: 'SW-REGLE-01', rackId: baie.id, u: libreU, roomId: null, x: null, y: null, serial: '', ip: '', mac: '', firmware: '', installDate: '2026-12-29', status: 'active', notes: '' };
  const ports = []; let idx = 0; for (const g of modele.ports) for (let i = 0; i < g.count; i++) { ports.push({ id: `p-r1-${idx}`, deviceId: dev.id, idx, name: (g.prefix || '') + ((g.start ?? 1) + i), kind: g.kind, role: g.role, speed: g.speed, status: 'down', vlan: null, poe: { capable: !!g.poe, watts: 0 }, mac: '', connected: '', description: '' }); idx++; }
  refuse(() => depot.appliquerLot({ changements: [creer('devices', dev)] }), /SW-REGLE-01.*28 ports.*0/);
  refuse(() => depot.appliquerLot({ changements: [creer('devices', dev), ...ports.slice(0, 10).map(x => creer('ports', x))] }), /28 ports.*10/);
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('devices', dev), ...ports.map(x => creer('ports', x))] }));
  // Un modèle sans port (passe-câbles) se crée seul ; modifier un équipement existant ne rejuge pas ses ports
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('devices', { ...dev, id: 'dev-r2', hostname: 'PC-REGLE-01', catalogId: 'cat-mgr1u', u: (() => { for (let u = baie.heightU; u > 0; u--) if (u !== libreU && !d.devices.some(x => x.rackId === baie.id && x.u === u)) return u; })() })] }));
  const existant = depot.lireBase().devices.find(x => x.id === d.devices[0].id); assert.doesNotThrow(() => depot.appliquerLot({ changements: [changer('devices', existant, { notes: 'relu' })] }));
});

test('Équipement : l\'emplacement est facultatif — sans baie ni pièce, ou dans une pièce sans position, il est enregistré', async t => {
  // Décision du 30 décembre 2026 : le logiciel avertit qu'un équipement n'a pas d'emplacement, il ne l'interdit pas.
  // Le serveur l'accepte donc, comme la page ; ce qui reste refusé, c'est une position hors de la pièce donnée.
  const { depot, d } = await base(t), modele = d.catalog.find(c => c.id === 'cat-mgr1u'), piece = d.rooms[0];
  const dev = { id: 'dev-lieu-1', catalogId: modele.id, hostname: 'PC-LIEU-01', rackId: null, u: null, roomId: null, x: null, y: null, serial: '', ip: '', mac: '', firmware: '', installDate: '2026-12-30', status: 'active', notes: '' };
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('devices', dev)] }), 'sans emplacement');
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [creer('devices', { ...dev, id: 'dev-lieu-2', hostname: 'PC-LIEU-02', roomId: piece.id })] }), 'pièce seule, sans position');
  const lu = depot.lireBase().devices;
  assert.deepStrictEqual(lu.filter(x => x.id.startsWith('dev-lieu-')).map(x => [x.rackId, x.roomId, x.x, x.y]), [[null, null, null, null], [null, piece.id, null, null]]);
  // Retirer son emplacement à un équipement en place : accepté aussi
  const enPlace = lu.find(x => x.rackId && !d.cables.some(c => d.ports.some(p => p.deviceId === x.id && (c.a === p.id || c.b === p.id))));
  if (enPlace) assert.doesNotThrow(() => depot.appliquerLot({ changements: [changer('devices', enPlace, { rackId: null, u: null })] }));
});

test('Une base déjà enregistrée avec un ancien écart reste modifiable : seul ce que le lot touche est jugé', async t => {
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'a.sqlite') }); t.after(() => depot.fermer());
  const d = await demo(), r = d.rooms[0], o = d.outlets.find(x => x.roomId !== r.id), p = d.ports.find(x => x.role === 'access');
  // Écarts d'avant ces règles : une pièce qui en recouvre une autre, une prise hors de sa pièce, un port sur un VLAN disparu
  d.rooms.push({ id: 'room-ancienne', floorId: r.floorId, name: 'Ancienne', type: 'office', x: r.x + 0.5, y: r.y + 0.5, w: 1, h: 1 }); o.x = 900; p.vlan = 888;
  assert.doesNotThrow(() => depot.remplacerBase(JSON.parse(JSON.stringify(d))), 'une base ancienne se charge encore');
  const b = depot.lireBase(), dev = b.devices[0];
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [changer('devices', dev, { notes: 'modification sans rapport' })] }));
  const autrePrise = b.outlets.find(x => x.id !== o.id && x.roomId !== r.id); assert.doesNotThrow(() => depot.appliquerLot({ changements: [changer('outlets', autrePrise, { usage: autrePrise.usage === 'data' ? 'voice' : 'data' })] }));
  // Et l'écart se corrige : remettre la prise à sa place est accepté
  const piece = b.rooms.find(x => x.id === o.roomId), fautive = b.outlets.find(x => x.id === o.id);
  assert.doesNotThrow(() => depot.appliquerLot({ changements: [changer('outlets', fautive, { x: piece.x + 0.5 })] }));
});

/* Messages : ils nomment le vrai fautif (audit par l'usage, constat C12) */
test('Messages : une adresse déjà prise nomme l\'équipement qui la tient ; supprimer une baie pleine dit pourquoi', async t => {
  const { depot, d } = await base(t), tient = d.devices.find(x => x.ip && x.mac), baie = d.racks.find(k => d.devices.some(x => x.rackId === k.id)), autre = d.devices.find(x => x.id !== tient.id);
  assert.throws(() => depot.appliquerLot({ changements: [changer('devices', autre, { ip: tient.ip })] }), e => e.code === 'regle' && e.message.includes(`déjà utilisée par ${tient.hostname}`) && e.message.includes(tient.ip), 'adresse IP : nom de celui qui la tient');
  assert.throws(() => depot.appliquerLot({ changements: [changer('devices', autre, { mac: tient.mac.toUpperCase() })] }), e => e.code === 'regle' && e.message.includes(`déjà utilisée par ${tient.hostname}`), 'adresse MAC, sans tenir compte des majuscules');
  assert.throws(() => depot.appliquerLot({ changements: [{ collection: 'racks', op: 'supprimer', cle: baie.id, avant: baie }] }), e => e.code === 'regle' && /Suppression refusée/.test(e.message) && /baie/.test(e.message) && /équipement/.test(e.message) && !/Référence invalide/.test(e.message));
  // Une référence vers un élément qui n'existe pas garde son message
  assert.throws(() => depot.appliquerLot({ changements: [changer('devices', autre, { rackId: 'rack-nexiste-pas', u: 1, roomId: null, x: null, y: null })] }), e => e.code === 'regle' && /Référence invalide/.test(e.message));
});

/* L'exemple du guide de l'API (README.md, « Remplir NetCarto depuis un script ou un agent ») : il doit pouvoir être envoyé tel quel */
test('Modèle dont deux groupes donnent les mêmes noms de ports : refusé à la création, pas au premier équipement posé', async t => {
  // Relecture du 31 décembre : un panneau de deux groupes « 1 à 24 » se créait ; tout équipement de ce modèle était ensuite refusé, sans que l'on comprenne pourquoi
  const { depart, lotDeModeles } = require('./aide');
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'n.sqlite'), depart: await depart() }); t.after(() => depot.fermer());
  const fourni = (await lotDeModeles(['cat-pp24'])).changements[0].apres, groupe = fourni.ports[0];
  const creer = (id, ports) => ({ type: 'catalog', changements: [{ collection: 'catalog', op: 'creer', cle: id, apres: { ...fourni, id, model: 'Panneau ' + id, ports } }, { collection: 'stock', op: 'creer', cle: id, apres: { catalogId: id, available: 0, threshold: 0, location: '', roomId: null } }] });
  const sansNoms = ({ names, ...g }) => g;
  assert.throws(() => depot.appliquerLot(creer('cat-double', [{ ...sansNoms(groupe), count: 24, prefix: '', start: 1 }, { ...sansNoms(groupe), count: 24, prefix: '', start: 1 }])), /porteraient le même nom \(« 1 »\)/);
  assert.throws(() => depot.appliquerLot(creer('cat-casse', [{ ...sansNoms(groupe), count: 2, prefix: 'Gi', start: 1 }, { ...sansNoms(groupe), count: 2, prefix: 'GI', start: 2 }])), /porteraient le même nom \(« GI2 »\)/);
  assert.throws(() => depot.appliquerLot(creer('cat-noms', [{ ...sansNoms(groupe), count: 2, names: ['A', 'B'] }, { ...sansNoms(groupe), count: 1, names: ['a'] }])), /porteraient le même nom/);
  // Deux groupes qui se suivent sont acceptés
  assert.doesNotThrow(() => depot.appliquerLot(creer('cat-suite', [{ ...sansNoms(groupe), count: 24, prefix: '', start: 1 }, { ...sansNoms(groupe), count: 24, prefix: '', start: 25 }])));
  // Et tous les modèles fournis avec NetCarto passent cette règle
  const tous = await lotDeModeles();
  assert.doesNotThrow(() => depot.appliquerLot(tous));
  assert.strictEqual(depot.lireBase().catalog.length, tous.changements.length / 2 + 1, 'tous les modèles fournis, plus le panneau de l\'essai');
});

test('Guide de l\'API : sur une base neuve, les modèles se prennent dans la bibliothèque, puis l\'exemple de lot s\'applique tel quel, prise et câble compris', async t => {
  const fs = require('fs'), { depart, lotDeModeles, RACINE } = require('./aide');
  const guide = fs.readFileSync(path.join(RACINE, 'serveur', 'README.md'), 'utf8'), bloc = /```json\n(\{ "type": "add", "changements": \[[\s\S]*?\n\] \})\n```/.exec(guide);
  assert.ok(bloc, 'exemple trouvé dans le guide');
  const lot = JSON.parse(bloc[1].replace('<identifiant d\'un modèle de baie>', 'cat-rack42'));
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'g.sqlite'), depart: await depart() }); t.after(() => depot.fermer());
  // Une base neuve n'a aucun modèle : sans eux, le lot est refusé, et le refus nomme le modèle
  assert.throws(() => depot.appliquerLot(lot), /catalogue|modèle|catalog/i);
  // Le guide dit de les prendre d'abord dans la bibliothèque : son exemple de lot « catalog » est celui-ci
  assert.match(guide, /GET \/bibliotheque/); assert.match(guide, /"collection": "catalog", "op": "creer"/);
  // … et il nomme les deux modèles dont le lot a besoin : l'exemple se suit de haut en bas, sans rien deviner
  for (const id of ['cat-rack42', 'cat-u6-pro']) assert.match(guide, new RegExp(`"collection": "catalog", "op": "creer", "cle": "${id}"`));
  assert.doesNotMatch(guide, /<identifiant d'un modèle de baie>/);
  depot.appliquerLot(await lotDeModeles(['cat-rack42', 'cat-u6-pro']));
  assert.doesNotThrow(() => depot.appliquerLot(lot));
  const b = depot.lireBase();
  assert.deepStrictEqual([b.sites.length, b.racks.length, b.devices.length, b.ports.length, b.outlets.length, b.cables.length], [1, 1, 1, 1, 1, 1]);
  assert.match(guide, /ne modifie pas le stock/);
  // Manques relevés par l'essai sous Windows : un équipement est en baie ou dans une pièce ; les types de pièce ; du catalogue aux noms des ports
  assert.match(guide, /soit en baie, soit dans une pièce/); assert.match(guide, /"rackId": "rack-pilote", "u": 40, "roomId": null, "x": null, "y": null/);
  const { ROOM_TYPES } = await import(require('url').pathToFileURL(path.join(RACINE, 'js', 'config.js')).href);
  for (const type of Object.keys(ROOM_TYPES)) assert.ok(guide.includes(`\`${type}\``), `type de pièce ${type} cité dans le guide`);
  for (const mot of ['`prefix`', '`start`', '`count`', '`names`']) assert.ok(guide.includes(mot), `le guide explique ${mot}`);
});
