/* Services — installation, déplacement, retrait et mouvements de stock. */
import { sansHeritage } from '../config.js';
import { fmtDate, nextId, pad2, plural, today } from '../utils.js';
import { mkDevice } from '../demo.js';
import { retirer, Store } from '../store.js';
import { fourni, prendre } from './bibliotheque.js';
import { byId, cablesOf, catOf, locLabel, locOf, portsOf, rackMap } from './requetes.js';
import { farEnd, outletInfo } from './cablage.js';
import { canAccept } from './connexion.js';
import { ipValide, verifierUnicite } from './doublons.js';
import { enReserve, exemplaireASortir, exemplaireRendu, exemplairesDe } from './exemplaires.js';

/* --- Installation, déplacement et retrait --- */
const HOST_PREFIX = { switch: 'SW', router: 'RTR', firewall: 'FW', ap: 'AP', ups: 'OND', server: 'SRV', phone: 'TEL', camera: 'CAM', printer: 'IMP', rack: 'BAIE' }, PREFIXE_PASSIF = { patch: 'PP', fiber: 'FO', cablemgr: 'PC' };
sansHeritage(HOST_PREFIX, PREFIXE_PASSIF);
const stockOf = catId => Store.idx.stock.get(catId) || { catalogId: catId, available: 0, threshold: 0, location: '', roomId: null };
const installedCount = catId => (Store.idx.devByCat.get(catId) || []).length + (catId === 'cat-outlet' ? Store.db.outlets.length : 0);
/* Propose un nom libre : préfixe du type + bâtiment et niveau + numéro */
function suggestName(cat, roomId) {
  const l = locOf(roomId), zone = l.floor ? `${l.building.code}${l.floor.level}` : 'X0';
  const pre = cat.category === 'passive' ? (PREFIXE_PASSIF[cat.template] || 'PAS') : cat.template === 'wallrack' ? 'COFFRET' : HOST_PREFIX[cat.category] || 'EQ';
  // La comparaison ignore la casse, comme le contrôle d'unicité : sinon un nom proposé (« SW-A0-01 ») serait refusé parce que « sw-a0-01 » existe
  const used = new Set([...Store.db.devices.map(x => x.hostname), ...Store.db.racks.map(x => x.name), ...Store.db.outlets.map(x => x.label)].map(x => String(x ?? '').toLowerCase()));
  if (cat.template === 'outlet') { for (let i = 1; ; i++) { const s = `${zone}-${String(i).padStart(3, '0')}`; if (!used.has(s.toLowerCase())) return s; } }
  for (let i = 1; ; i++) { const s = `${pre}-${zone}-${pad2(i)}`; if (!used.has(s.toLowerCase())) return s; }
}
/* U libres où un équipement de hauteur hU peut être posé (U la plus basse), de haut en bas */
function freeSlots(rackId, hU, ignoreDevId = null) {
  const rack = byId(rackId), map = rackMap(rackId, ignoreDevId), out = [];
  for (let u = rack.heightU - hU + 1; u >= 1; u--) { let ok = true; for (let k = u; k < u + hU; k++) if (map[k]) ok = false; if (ok) out.push(u); }
  return out;
}
/* Où va un équipement. o.ou le dit : « baie » ({ rackId, u }), « piece » ({ roomId }, avec ou sans position x, y), « aucun ».
   Sans o.ou, on garde l'ancienne lecture : en baie pour un modèle qui s'y monte, dans une pièce sinon. */
const lieuDe = (cat, o) => o.ou || (cat.mount === 'rack' ? 'baie' : 'piece');
const positionDe = o => (o.x == null || o.x === '' || o.y == null || o.y === '' ? null : [+o.x, +o.y]);
/* Une baie et une prise murale sont dessinées sur le plan : il leur faut une pièce et une position */
const seDessine = cat => cat.category === 'rack' || cat.template === 'outlet';
/* Contrôle l'emplacement demandé. « Sans emplacement » et « pièce seule » ne sont pas refusés : l'écran avertit,
   l'inventaire les signale (décision du 30 décembre 2026 : avertir, ne pas bloquer). */
function checkPlace(cat, o, ignoreDevId = null) {
  const ou = lieuDe(cat, o);
  if (ou === 'baie') {
    if (cat.mount !== 'rack') throw new Error('Ce modèle ne se monte pas en baie.');
    const rack = byId(o.rackId);
    if (!rack) throw new Error('Choisissez une baie.');
    if (!freeSlots(o.rackId, cat.heightU || 1, ignoreDevId).includes(+o.u)) throw new Error(`Emplacement U${o.u} indisponible dans ${rack.name} (${cat.heightU || 1} U nécessaires).`);
  } else if (ou === 'piece') {
    const room = byId(o.roomId), pos = positionDe(o);
    if (!room) throw new Error('Choisissez une pièce.');
    if (!pos && seDessine(cat)) throw new Error('Donnez sa position dans la pièce : elle est dessinée sur le plan.');
    if (pos && !(pos[0] >= room.x && pos[0] <= room.x + room.w && pos[1] >= room.y && pos[1] <= room.y + room.h)) throw new Error(`Position hors de la pièce ${room.name}.`);
  } else if (seDessine(cat)) throw new Error('Choisissez une pièce : une baie ou une prise ne peut pas rester sans emplacement.');
}
/* Champs d'emplacement d'un équipement, et son lieu en clair pour le journal */
function placeDe(cat, o) {
  const ou = lieuDe(cat, o), pos = positionDe(o);
  if (ou === 'baie') return { champs: { rackId: o.rackId, u: +o.u, roomId: null, x: null, y: null }, clair: `${byId(o.rackId).name}, U${o.u}`, piece: byId(o.rackId).roomId };
  if (ou === 'piece') return { champs: { roomId: o.roomId, x: pos ? pos[0] : null, y: pos ? pos[1] : null, rackId: null, u: null }, clair: byId(o.roomId).name, piece: o.roomId };
  return { champs: { rackId: null, u: null, roomId: null, x: null, y: null }, clair: 'sans emplacement', piece: null };
}
/* Ajoute un équipement à l'inventaire. o : son emplacement (voir lieuDe), plus name, ip, serial, outletId.
   Par défaut il sort du stock ; o.horsStock : il est déjà en place, le stock ne bouge pas. */
function installFromStock(catId, o) {
  // Un équipement déjà en place peut être d'un modèle qui n'est encore que dans la bibliothèque : le modèle entre alors dans mon matériel, dans la même opération
  const cat = Store.idx.cat.get(catId) || (o.horsStock ? fourni(catId) : null), st = stockOf(catId);
  if (!cat) throw new Error('Modèle inconnu.');
  if (cat.mount === 'none') throw new Error('Ce modèle est un consommable : utilisez « Sortie de stock ».');
  if (!o.horsStock && st.available < 1) throw new Error(`Stock épuisé pour ${cat.brand} ${cat.model}.`);
  checkPlace(cat, o);
  const place = placeDe(cat, o);
  const name = (o.name || '').trim() || suggestName(cat, place.piece);
  const ip = (o.ip || '').trim();
  if (ip && !ipValide(ip)) throw new Error('Adresse IP invalide.');
  verifierUnicite(cat.category === 'rack' ? { rackName: name } : cat.template === 'outlet' ? { label: name } : { hostname: name, ip });
  // Depuis le stock : l'exemplaire identifié qui part, s'il y en a (o.unitId). Son numéro de série le suit dans l'Inventaire.
  const exemplaire = o.horsStock || cat.template === 'outlet' ? null : exemplaireASortir(catId, o.unitId);
  const serial = exemplaire ? exemplaire.serial : (o.serial || '').trim();
  if (!exemplaire && enReserve(serial)) throw new Error(`Le numéro de série ${serial} est celui d'un exemplaire en réserve : installez cet exemplaire depuis le stock, il gardera son numéro.`);
  return Store.commit('add', `${o.horsStock ? 'Ajout à l\'inventaire' : 'Installation'} de ${name} — ${cat.brand} ${cat.model} (${place.clair})${exemplaire ? `, n° de série ${serial}` : ''}`, db => {
    const modele = prendre(db, catId);
    if (!o.horsStock) db.stock.find(s => s.catalogId === catId).available--;
    if (exemplaire) retirer(db.units, exemplaire);
    if (cat.category === 'rack') { const r = { id: nextId(db, 'rack'), roomId: o.roomId, catalogId: catId, name, heightU: cat.heightU, x: o.x, y: o.y, serial: exemplaire ? serial : '', installDate: today(), status: 'active' }; db.racks.push(r); return r.id; }
    if (cat.template === 'outlet') { const ot = { id: nextId(db, 'o'), roomId: o.roomId, label: name, x: o.x, y: o.y, usage: o.usage || 'data' }; db.outlets.push(ot); return ot.id; }
    const { dev, ports } = mkDevice(db, modele, { hostname: name, ip, serial, ...place.champs });
    if (o.outletId && place.champs.roomId && ports[0] && canAccept(o.outletId, ports[0].id)) {
      db.cables.push({ id: nextId(db, 'cab'), a: ports[0].id, b: o.outletId, type: 'patch', length: 2, color: '#8b9bb0', label: '' });
      const net = outletInfo(o.outletId).net;
      if (net && net.status !== 'disabled') { net.status = 'up'; ports[0].status = 'up'; ports[0].vlan = net.vlan; if (net.poe.capable && cat.poeDrawW) net.poe.watts = cat.poeDrawW; }
    }
    return dev.id;
  });
}
/* Câbles branchés sur les ports d'un équipement */
function cablesOfDevice(id) {
  const pids = new Set(portsOf(id).map(p => p.id));
  return Store.db.cables.filter(c => pids.has(c.a) || pids.has(c.b));
}
/* Débranche tous les câbles d'un équipement : les ports d'en face retombent (à appeler dans une opération) */
function unplugAll(db, id) {
  const pids = new Set(portsOf(id).map(p => p.id));
  for (const p of portsOf(id)) {
    const far = p.role !== 'pp' ? farEnd(p.id) : null;
    if (far && far.status === 'up') { far.status = 'down'; far.poe.watts = 0; }
    if (p.role !== 'pp' && cablesOf(p.id).length) { if (p.status === 'up') p.status = 'down'; p.poe.watts = 0; }
  }
  db.cables = db.cables.filter(c => !pids.has(c.a) && !pids.has(c.b));
}
/* Déplace un équipement. opt.debrancher : retire aussi ses câbles, qui ne correspondent plus au brassage réel */
function moveDevice(id, o, opt = {}) {
  const dev = byId(id), cat = catOf(dev);
  checkPlace(cat, o, id);
  const place = placeDe(cat, o), n = opt.debrancher ? cablesOfDevice(id).length : 0, suite = n ? ` (${plural(n, 'câble')} débranché${n > 1 ? 's' : ''})` : '';
  Store.commit('move', lieuDe(cat, o) === 'aucun' ? `${dev.hostname} n'a plus d'emplacement${suite}` : `Déplacement de ${dev.hostname} vers ${place.clair}${suite}`, db => {
    if (n) unplugAll(db, id);
    Object.assign(dev, place.champs);
  }, id);
}
/* Retire un équipement : mode « stock » (retour en stock) ou « retire » (hors service, reste à l'inventaire) */
/* Retire un équipement. Trois sorties :
   - « stock »  : la fiche est supprimée, le stock du modèle augmente de 1 ;
   - « retire » : la fiche reste, avec le statut « Hors service » ; elle libère son nom, son adresse et sa place,
                  exactement comme lors d'un remplacement (services/remplacement.js) — sans quoi le matériel qui lui succède ne pourrait les reprendre ;
   - « rebut »  : la fiche est supprimée et le stock ne change pas (matériel détruit, vendu, rendu).
   Quand la fiche disparaît, le journal garde le modèle et le numéro de série. */
function removeDevice(id, mode) {
  const dev = byId(id), cat = catOf(dev), was = locLabel(id), nom = dev.hostname;
  const trace = `${cat.brand} ${cat.model}${dev.serial ? `, n° de série ${dev.serial}` : ''}`;
  const texte = mode === 'stock' ? `Retrait de ${nom} (retour en stock) — ${trace}` : mode === 'rebut' ? `Suppression de ${nom} de l'inventaire, sans retour en stock — ${trace}` : `Retrait de ${nom} (hors service)`;
  Store.commit('remove', texte, db => {
    const pids = new Set(portsOf(id).map(p => p.id));
    // Les ports reliés à l'équipement retiré retombent
    for (const p of portsOf(id)) { const far = p.role !== 'pp' ? farEnd(p.id) : null; if (far && far.status === 'up') { far.status = 'down'; far.poe.watts = 0; } }
    db.cables = db.cables.filter(c => !pids.has(c.a) && !pids.has(c.b));
    if (mode === 'stock' || mode === 'rebut') {
      db.ports = db.ports.filter(p => !pids.has(p.id));
      retirer(db.devices, dev);
      if (mode === 'stock') rendreAuStock(db, cat.id, dev.serial, nom);
    } else {
      let libre = `${nom}-ANCIEN`; for (let i = 2; db.devices.some(d => d.hostname === libre); i++) libre = `${nom}-ANCIEN-${i}`;
      const avant = [`Ancien nom : ${nom}`, dev.ip ? `ancienne adresse : ${dev.ip}` : '', dev.rackId || dev.roomId ? `ancien emplacement : ${was}` : ''].filter(Boolean).join(' ; ');
      Object.assign(dev, { status: 'retired', hostname: libre, ip: '', rackId: null, u: null, roomId: null, x: null, y: null, notes: `${dev.notes ? dev.notes + ' — ' : ''}Retiré le ${fmtDate(today())}. ${avant}.` });
      for (const p of portsOf(id)) { if (p.role !== 'pp') p.status = 'down'; p.poe.watts = 0; }
    }
  });
}
/* Rend une unité au stock d'un modèle ; la ligne de stock est créée si elle n'existe pas.
   Avec un numéro de série, l'unité redevient un exemplaire identifié de la réserve (services/exemplaires.js). */
function rendreAuStock(db, catId, serial = '', origine = '') {
  const s = db.stock.find(x => x.catalogId === catId); if (s) s.available++; else db.stock.push({ catalogId: catId, available: 1, threshold: 0, location: '', roomId: null });
  if (serial) exemplaireRendu(db, catId, serial, origine);
}
function removeRack(id) {
  const rack = byId(id);
  if ((Store.idx.devByRack.get(id) || []).length) throw new Error('La baie contient encore des équipements : retirez-les d\'abord.');
  Store.commit('remove', `Retrait de la baie ${rack.name} (retour en stock)`, db => { retirer(db.racks, rack); rendreAuStock(db, rack.catalogId, rack.serial, rack.name); });
}
/* Mouvement de stock : entrée (qty > 0) ou sortie (qty < 0) */
function stockMove(catId, qty, reason = '') {
  // Un modèle qui n'est encore que dans la bibliothèque entre dans mon matériel avec sa première entrée en stock, dans la même opération
  const cat = Store.idx.cat.get(catId) || (qty > 0 ? fourni(catId) : null), st = stockOf(catId);
  if (!cat) throw new Error('Modèle inconnu.');
  if (st.available + qty < 0) throw new Error(`Stock insuffisant : ${st.available} disponible(s).`);
  // Le stock ne descend pas sous le nombre d'exemplaires identifiés : il faut dire lequel sort
  const identifies = exemplairesDe(catId).length;
  if (qty < 0 && st.available + qty < identifies) throw new Error(`Les ${identifies} exemplaires qui restent sont identifiés par leur numéro de série : dites lequel sort, dans la liste des exemplaires.`);
  Store.commit('stock', `${qty > 0 ? 'Entrée en' : 'Sortie de'} stock : ${Math.abs(qty)} × ${cat.brand} ${cat.model}${reason ? ` (${reason})` : ''}`, db => {
    prendre(db, catId);
    let s = db.stock.find(x => x.catalogId === catId); if (!s) { s = { catalogId: catId, available: 0, threshold: 0, location: '', roomId: null }; db.stock.push(s); }
    s.available += qty;
  }, catId);
}

export { cablesOfDevice, freeSlots, installedCount, installFromStock, moveDevice, removeDevice, removeRack, seDessine, stockMove, stockOf, suggestName, rendreAuStock };
