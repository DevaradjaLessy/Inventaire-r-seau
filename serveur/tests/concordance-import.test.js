/* Un fichier importé reçoit le même verdict en démonstration et avec le serveur.
   L'interface contrôle le fichier (Store.validate) ; avec le serveur, la base entière lui est ensuite envoyée (PUT /base), et lui aussi
   la contrôle. Si les deux ne s'accordent pas, un fichier accepté en démonstration est refusé en service réel — ou l'inverse.
   Relecture du 30 décembre 2026 : 23 écarts sur 53 cas, notés sans être corrigés. Cet essai les tient à zéro.

   Une différence voulue reste : l'en-tête du fichier (meta.seq, meta.schemaVersion) n'est jugé que par la page, qui est la porte d'entrée d'un fichier.

   Ce que l'interface fait d'un fichier avant de le juger, et que cet essai reproduit : elle complète les textes, les listes et les
   cases absents par leur valeur vide (rien n'est inventé). Un nombre absent, lui, est refusé : un nombre ne se devine pas. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { pathToFileURL } = require('url');
const { ouvrirBase } = require('../donnees');
const { RACINE, dossierTemporaire, demo } = require('./aide');

const interface_ = f => import(pathToFileURL(path.join(RACINE, 'js', f)).href);
const copie = o => JSON.parse(JSON.stringify(o));
function poser(o, chemin, v) { const ks = chemin.split('.'); let x = o; for (const k of ks.slice(0, -1)) { if (x[k] == null) return false; x = x[k]; } if (v === undefined) delete x[ks.at(-1)]; else x[ks.at(-1)] = v; return true; }

/* Prépare une base sur le serveur et le contrôle de l'interface ; renvoie juger(modification) → { page, serveur } (message de refus, ou null) */
async function banc(t) {
  const { Store } = await interface_('store.js');
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'c.sqlite') }); t.after(() => depot.fermer());
  depot.remplacerBase(await demo()); const d = depot.lireBase();
  const juger = modifier => {
    const b = copie(d); modifier(b);
    Store.db = copie(d); Store.reindex();
    const page = Store.validate(b);          // complète le fichier, puis le juge
    let serveur = null;
    try { depot.remplacerBase(copie(b)); } catch (e) { serveur = e.message; }
    depot.remplacerBase(copie(d));
    return { page, serveur };
  };
  return { d, juger };
}
const ecarts = (cas, juger) => cas.map(([nom, modifier]) => { const { page, serveur } = juger(modifier); return !page !== !serveur ? `${nom}\n      interface : ${page || 'accepté'}\n      serveur   : ${serveur || 'accepté'}` : null; }).filter(Boolean);

test('Import d\'une base : valeurs hors règle — la démonstration refuse ce que le serveur refuse', async t => {
  const { d, juger } = await banc(t);
  const piece = d.rooms[0], baie = d.racks[0], tel = d.catalog.find(c => c.category === 'phone'), sw = d.catalog.find(c => c.category === 'switch');
  const enPiece = d.devices.find(x => x.roomId), enBaie = d.devices.find(x => x.rackId), deuxEnBaie = d.devices.filter(x => x.rackId === enBaie.rackId);
  const eq = (b, id) => b.devices.find(x => x.id === id), modele = (b, id) => b.catalog.find(c => c.id === id);
  const portDe = (b, role) => b.ports.find(p => p.role === role && !b.cables.some(c => c.a === p.id || c.b === p.id));
  const CAS = [
    // --- Le stock ---
    ['stock.available = -1', b => { b.stock[0].available = -1; }], ['stock.available = 1.5', b => { b.stock[0].available = 1.5; }], ['stock.threshold = -2', b => { b.stock[0].threshold = -2; }],
    ['stock.location de 25 000 caractères', b => { b.stock[0].location = 'x'.repeat(25000); }], ['stock.roomId = pièce absente', b => { b.stock[0].roomId = 'room-absente'; }],
    ['stock.roomId = identifiant d\'une baie', b => { b.stock[0].roomId = baie.id; }], ['stock.roomId = pièce existante', b => { b.stock[0].roomId = piece.id; }],
    ['stock : deux lignes pour le même modèle', b => { b.stock.push(copie(b.stock[0])); }], ['stock : ligne absente pour un modèle sans exemplaire', b => { const i = b.stock.findIndex(s => !b.units.some(u => u.catalogId === s.catalogId)); b.stock.splice(i, 1); }],
    // --- Les exemplaires en réserve ---
    ['units : plus d\'exemplaires identifiés que de stock', b => { const u = b.units[0]; b.stock.find(s => s.catalogId === u.catalogId).available = 0; }],
    ['units : ligne de stock absente pour un modèle qui a des exemplaires', b => { const u = b.units[0]; b.stock = b.stock.filter(s => s.catalogId !== u.catalogId); }],
    ['units : deux fois le même numéro de série, à la casse près', b => { b.units[1].serial = ` ${b.units[0].serial.toLowerCase()} `; }],
    ['units.serial de 25 000 caractères', b => { b.units[0].serial = 'x'.repeat(25000); }],
    // --- Les équipements ---
    ['devices : en baie ET dans une pièce', b => { eq(b, enBaie.id).roomId = piece.id; }], ['devices : en baie, sans position en U', b => { eq(b, enBaie.id).u = null; }],
    ['devices : une position en U, sans baie', b => { eq(b, enPiece.id).u = 3; }], ['devices : U0 en baie', b => { eq(b, enBaie.id).u = 0; }], ['devices : au-dessus de la baie', b => { eq(b, enBaie.id).u = 400; }],
    ['devices : U décimale', b => { eq(b, enBaie.id).u = 2.5; }], ['devices : deux équipements dans la même U', b => { eq(b, deuxEnBaie[1].id).u = eq(b, deuxEnBaie[0].id).u; }],
    ['devices : ni baie ni pièce, avec x et y', b => { eq(b, enPiece.id).roomId = null; }], ['devices : ni baie ni pièce', b => { Object.assign(eq(b, enPiece.id), { roomId: null, x: null, y: null }); }],
    ['devices : pièce, x seul', b => { eq(b, enPiece.id).y = null; }], ['devices.status inconnu', b => { b.devices[0].status = 'stocke'; }],
    ['devices : nom en double, deux en service', b => { b.devices[1].hostname = b.devices[0].hostname; }], ['devices : nom en double, à la casse près', b => { b.devices[1].hostname = b.devices[0].hostname.toLowerCase(); }],
    ['devices : nom en double, l\'un hors service', b => { b.devices[1].hostname = b.devices[0].hostname; b.devices[1].status = 'retired'; }],
    ['devices : noms qui ne diffèrent que par un accent en majuscule', b => { b.devices[0].hostname = 'ÉTAGE-SW'; b.devices[1].hostname = 'étage-sw'; }],
    ['devices : IP en double, deux en service', b => { const [a, c] = b.devices.filter(x => x.ip); c.ip = a.ip; }], ['devices : IP en double, l\'un hors service', b => { const [a, c] = b.devices.filter(x => x.ip); c.ip = a.ip; c.status = 'retired'; }],
    ['devices : MAC en double', b => { const [a, c] = b.devices.filter(x => x.mac); c.mac = a.mac; }], ['devices : MAC en double, à la casse près, l\'un hors service', b => { const [a, c] = b.devices.filter(x => x.mac); c.mac = a.mac.toUpperCase(); a.mac = a.mac.toLowerCase(); c.status = 'retired'; }],
    ['devices : deux sans IP ni MAC', b => { b.devices[0].ip = ''; b.devices[1].ip = ''; b.devices[0].mac = ''; b.devices[1].mac = ''; }],
    // --- Les baies, les prises, les pièces, les étages, les bâtiments ---
    ['racks : nom en double', b => { b.racks[1].name = b.racks[0].name; }], ['racks : nom en double, à la casse près', b => { b.racks[1].name = b.racks[0].name.toLowerCase(); }], ['racks.heightU = 0', b => { b.racks[0].heightU = 0; }],
    ['racks.status = retired', b => { b.racks[0].status = 'retired'; }], ['outlets : repère en double', b => { b.outlets[1].label = b.outlets[0].label; }], ['outlets.usage inconnu', b => { b.outlets[0].usage = 'printer'; }],
    ['rooms.w = 0', b => { b.rooms[0].w = 0; }], ['rooms.h = -1', b => { b.rooms[0].h = -1; }], ['rooms : hors de l\'étage', b => { b.rooms[0].x = 9000; }], ['rooms : x négatif', b => { b.rooms[0].x = -2; }], ['rooms.type inconnu', b => { b.rooms[0].type = 'grenier'; }],
    ['floors.width = 0', b => { b.floors[0].width = 0; }], ['floors.ceiling = 0', b => { b.floors[0].ceiling = 0; }], ['floors.ceiling = -1', b => { b.floors[0].ceiling = -1; }], ['floors.ceiling = 30', b => { b.floors[0].ceiling = 30; }],
    ['floors : deux fois le même niveau dans un bâtiment', b => { const [a, c] = b.floors.filter(f => f.buildingId === b.floors[0].buildingId); c.level = a.level; }],
    ['buildings : deux fois le même code sur un site, à la casse près', b => { const [a, c] = b.buildings.filter(x => x.siteId === b.buildings[0].siteId); c.code = a.code.toLowerCase(); }],
    // --- Le catalogue ---
    ['catalog.category inconnue', b => { modele(b, tel.id).category = 'tablette'; }], ['catalog.category = printer', b => { modele(b, tel.id).category = 'printer'; }], ['catalog.template inconnu', b => { modele(b, tel.id).template = 'gabarit-inconnu'; }],
    ['catalog.heightU = -1', b => { modele(b, tel.id).heightU = -1; }], ['catalog.heightU = 1.5', b => { modele(b, tel.id).heightU = 1.5; }],
    ['catalog : groupe de 0 port', b => { modele(b, sw.id).ports[0].count = 0; }], ['catalog : groupe de -3 ports', b => { modele(b, sw.id).ports[0].count = -3; }], ['catalog : rôle de port inconnu', b => { modele(b, sw.id).ports[0].role = 'console'; }],
    ['catalog : type de port inconnu', b => { modele(b, sw.id).ports[0].kind = 'usb'; }], ['catalog : groupe sans rôle', b => { delete modele(b, sw.id).ports[0].role; }], ['catalog : groupe sans type', b => { delete modele(b, sw.id).ports[0].kind; }],
    ['catalog : groupe sans nombre', b => { delete modele(b, sw.id).ports[0].count; }], ['catalog : groupe sans débit', b => { delete modele(b, sw.id).ports[0].speed; }], ['catalog : groupe sans préfixe', b => { delete modele(b, sw.id).ports[0].prefix; }],
    ['catalog : groupe sans premier numéro', b => { delete modele(b, sw.id).ports[0].start; }], ['catalog : groupe sans « poe »', b => { delete modele(b, sw.id).ports[0].poe; }], ['catalog : groupe, préfixe vide (null)', b => { modele(b, sw.id).ports[0].prefix = null; }],
    ['catalog : sans « visual »', b => { delete modele(b, tel.id).visual; }], ['catalog : « visual » vide', b => { modele(b, tel.id).visual = {}; }],
    // --- Les ports et les câbles ---
    ['ports.poe.watts = -1', b => { b.ports[0].poe.watts = -1; }], ['ports.status inconnu', b => { b.ports[0].status = 'cassé'; }], ['ports.role inconnu', b => { b.ports[0].role = 'console'; }], ['ports.kind inconnu', b => { b.ports[0].kind = 'usb'; }],
    ['ports : deux fois le même rang sur un équipement', b => { const [a, c] = b.ports.filter(p => p.deviceId === b.ports[0].deviceId); c.idx = a.idx; }],
    ['ports : deux fois le même nom sur un équipement, à la casse près', b => { const [a, c] = b.ports.filter(p => p.deviceId === b.ports[0].deviceId); a.name = 'Gi1/0/1'; c.name = 'GI1/0/1'; }],
    ['ports : le même nom sur deux équipements', b => { const a = b.ports[0], c = b.ports.find(p => p.deviceId !== a.deviceId); c.name = a.name; }],
    ['ports.vlan absent du plan', b => { b.ports[0].vlan = 3999; }], ['ports.vlan = 5000', b => { b.ports[0].vlan = 5000; }],
    ['cables.length = -1', b => { b.cables[0].length = -1; }], ['cables.type inconnu', b => { b.cables[0].type = 'coaxial'; }], ['cables : relié à lui-même', b => { b.cables[0].b = b.cables[0].a; }],
    ['cables : deux câbles sur un port actif', b => { const c = b.cables.find(x => b.ports.some(p => p.id === x.a && p.role !== 'pp')); b.cables.push({ ...copie(c), id: 'cab-second', b: portDe(b, 'access').id }); }],
    ['cables : trois câbles sur un port de panneau', b => { const pp = b.ports.find(p => p.role === 'pp' && b.cables.filter(c => c.a === p.id || c.b === p.id).length === 2); if (!pp) throw new Error('aucun port de panneau à deux câbles dans la démonstration'); b.cables.push({ id: 'cab-troisieme', a: pp.id, b: portDe(b, 'access').id, type: 'patch', length: 1, color: '', label: '' }); }],
    ['cables : extrémité absente', b => { b.cables[0].a = 'p-absent'; }],
    // --- Grandeurs démesurées : une baie de 500 millions de U passait des deux côtés, et la page se figeait en la dessinant ---
    ['racks.heightU = 500 000 000', b => { b.racks[0].heightU = 500000000; }], ['racks.heightU = 101', b => { b.racks[0].heightU = 101; }], ['racks.heightU = 100', b => { const r = b.racks.find(x => !b.devices.some(e => e.rackId === x.id)) || b.racks[0]; r.heightU = 100; }],
    ['catalog.heightU = 1 000 000', b => { modele(b, tel.id).heightU = 1000000; }], ['catalog : groupe d\'un milliard de ports', b => { modele(b, tel.id).ports[0].count = 1000000000; }],
    ['catalog : groupe de 1 001 ports', b => { modele(b, tel.id).ports[0].count = 1001; }], ['catalog : cinq groupes de 900 ports', b => { const m = modele(b, tel.id), g = m.ports[0]; m.ports = [0, 1, 2, 3, 4].map(i => ({ ...g, count: 900, prefix: `g${i}/`, names: undefined })); }],
    ['floors.width = 1e12', b => { b.floors[0].width = 1e12; }], ['floors.height = 10 001', b => { b.floors[0].height = 10001; }],
    ['stock.location de 300 caractères (un export ancien peut en porter un long)', b => { b.stock[0].location = 'x'.repeat(300); }],
    // --- Relecture du 31 décembre : formes rares que la page laissait passer et que le serveur refuse ---
    ['propriété inconnue sur un équipement', b => { b.devices[0].commentaire = 'x'; }], ['propriété inconnue sur un site', b => { b.sites[0].pays = 'FR'; }], ['propriété inconnue sur un port (poe.max)', b => { b.ports[0].poe.max = 30; }],
    ['propriété inconnue dans visual', b => { modele(b, tel.id).visual.icone = 'x'; }], ['propriété inconnue dans un groupe de ports', b => { modele(b, sw.id).ports[0].label = 'x'; }], ['propriété inconnue sur une ligne de stock', b => { b.stock[0].note = 'x'; }],
    ['propriété inconnue sur un câble', b => { b.cables[0].chemin = 'x'; }], ['specs : contenu libre', b => { modele(b, tel.id).specs = { 'Écran': '5 pouces', Poids: '1 kg' }; }],
    ['history : deux lignes avec le même identifiant', b => { b.history[1].id = b.history[0].id; }],
    ['interventions.createdAt décimal', b => { b.interventions[0].createdAt = 1.5; }], ['interventions.doneAt décimal', b => { b.interventions[0].doneAt = 2.5; }], ['history.ts décimal', b => { b.history[0].ts = 1.5; }],
    ['catalog : groupe, names = null', b => { modele(b, sw.id).ports[0].names = null; }], ['catalog : groupe, un nom de 101 caractères', b => { const g = modele(b, sw.id).ports[0]; g.names = Array.from({ length: g.count }, (_, i) => (i ? 'p' + i : 'x'.repeat(101))); }],
    ['catalog : groupe, noms de 100 caractères', b => { const g = modele(b, tel.id).ports[0]; g.names = Array.from({ length: g.count }, (_, i) => String(i).padStart(100, 'a')); }],
    ['catalog.visual = []', b => { modele(b, tel.id).visual = []; }], ['catalog.visual = "x"', b => { modele(b, tel.id).visual = 'x'; }], ['catalog.visual = 5', b => { modele(b, tel.id).visual = 5; }],
    ['floors.planImage de 8 Mio + 1', b => { b.floors[0].planImage = 'data:image/png;base64,' + 'A'.repeat(8 * 1048576 + 1 - 22); }], ['floors.planImage de 8 Mio', b => { b.floors[0].planImage = 'data:image/png;base64,' + 'A'.repeat(8 * 1048576 - 22); }],
    // --- Le reste ---
    ['vlans.id = 5000', b => { b.vlans.push({ id: 5000, name: 'X', color: '', subnet: '' }); }], ['interventions.status inconnu', b => { b.interventions[0].status = 'reportee'; }], ['interventions.title vide', b => { b.interventions[0].title = '   '; }],
    ['sections « units » et « interventions » absentes (fichier ancien)', b => { delete b.units; delete b.interventions; }],
  ];
  const constates = ecarts(CAS, juger);
  assert.deepStrictEqual(constates, [], `${constates.length} écart(s) sur ${CAS.length} cas :\n${constates.join('\n')}`);
});

test('Import d\'une base : champ absent ou vide — même verdict des deux côtés, pour chaque champ de chaque section', async t => {
  const { d, juger } = await banc(t);
  const { FORME } = await interface_('forme.js');
  const CAS = [];
  for (const [k, forme] of Object.entries(FORME)) {
    assert.ok(d[k]?.length, `la démonstration a au moins un élément dans « ${k} »`);
    for (const champ of Object.keys(forme)) for (const [nom, v] of [['absent', undefined], ['vide (null)', null], ['texte vide', '']]) {
      if (poser(copie(d)[k][0], champ, v)) CAS.push([`${k}.${champ} ${nom}`, b => { poser(b[k][0], champ, v); }]);
    }
  }
  assert.ok(CAS.length > 300, `${CAS.length} cas`);
  const constates = ecarts(CAS, juger);
  assert.deepStrictEqual(constates, [], `${constates.length} écart(s) sur ${CAS.length} cas :\n${constates.join('\n')}`);
});
