/* Matériel — installation, déplacement et retrait (fenêtre en cascade). */
import { CATEGORIES, OUTLET_USAGE } from '../../config.js';
import { $, esc, plural } from '../../utils.js';
import { Store } from '../../store.js';
import { byId, cablesOf, catOf, locOf, portsOf, rackUsage } from '../../services/requetes.js';
import { isPassiveNode, otherEnd, outletInfo, STATE_LABEL } from '../../services/cablage.js';
import { exemplairesDe, rangementDeLExemplaire, sansNumero } from '../../services/exemplaires.js';
import { cablesOfDevice, freeSlots, installFromStock, moveDevice, removeDevice, removeRack, seDessine, stockOf, suggestName } from '../../services/installation.js';
import { aPrendre, modeleConnu } from '../../services/bibliotheque.js';
import { Actions, Changes, Inputs, Modal, showTab, toast, UI, undoAction } from '../socle.js';
import { Carto, select } from '../carto/carto.js';
import { opt } from '../carto/fiches.js';
import { openAdd } from '../carto/structure.js';
import { placeLibre } from '../../services/structure.js';

/* ---------- Ajout, installation et déplacement (fenêtre en cascade) ----------
   Une seule fenêtre pour trois gestes : installer un modèle du stock (onglet Matériel), ajouter un équipement déjà en place
   (onglet Inventaire), déplacer un équipement. L'emplacement se choisit parmi ce qui existe sur la carte : une baie, une pièce
   (avec ou sans position précise), ou aucun. « Sans emplacement » n'est pas refusé : un avertissement le précède, et
   l'Inventaire compte ces équipements pour qu'on les complète plus tard. */
let Inst = null;
const MODES = { baie: 'Dans une baie', piece: 'Dans une pièce', aucun: 'Sans emplacement' };
/* Modèles que l'on peut ajouter à l'inventaire : tout sauf les consommables */
/* Mon matériel d'abord, puis la bibliothèque : un modèle qui n'est pas encore chez moi y entre quand l'équipement est ajouté */
const modelesAjoutables = () => [...Store.db.catalog, ...aPrendre()].filter(c => c.mount !== 'none');
/* Emplacements possibles pour un modèle : une baie s'il s'y monte ; une pièce ; aucun, sauf pour ce qui se dessine sur le plan */
const modesDe = cat => (seDessine(cat) ? ['piece'] : [...(cat.mount === 'rack' ? ['baie'] : []), 'piece', 'aucun']);
/* Emplacement proposé d'abord : un vrai lieu tant que la carte en a un */
const modeParDefaut = cat => (!Store.db.floors.length ? 'aucun' : modesDe(cat)[0]);
/* Ouvre la fenêtre. o : { catId } pour installer, { moveId } pour déplacer, { ajout: true } depuis l'Inventaire ;
   préréglages possibles : rackId, u, roomId, x, y. memo : saisie à reprendre après la création d'une pièce. */
function openInstall(o, memo = null) {
  const dev = o.moveId ? byId(o.moveId) : null;
  const cat = dev ? catOf(dev) : Store.idx.cat.get(o.catId) || (o.ajout ? modelesAjoutables()[0] : null);
  if (!cat) return;
  if (!Store.db.floors.length && seDessine(cat) && !o.ajout) throw new Error('Aucun étage dans la base : créez d\'abord un bâtiment et un étage.');
  if (!dev && !o.ajout && stockOf(cat.id).available < 1) throw new Error(`Stock épuisé pour ${cat.brand} ${cat.model}.`);
  const premier = Store.db.floors[0]?.id;
  const start = o.rackId ? locOf(o.rackId) : o.roomId ? locOf(o.roomId) : dev && (dev.rackId || dev.roomId) ? locOf(dev.id) : locOf(Carto.rackId && cat.mount === 'rack' ? Carto.rackId : Carto.floorId || premier || '');
  // Un équipement en place garde son genre d'emplacement ; sinon, celui que le modèle appelle
  const ou = o.roomId ? 'piece' : dev?.rackId ? 'baie' : dev?.roomId ? 'piece' : modeParDefaut(cat);
  Inst = { o, cat, dev, ajout: !!o.ajout, ou, precis: dev ? dev.x != null && !dev.rackId : ou === 'piece' && cat.mount !== 'rack',
    bld: start.building?.id || Store.db.buildings[0]?.id || '', floor: start.floor?.id || '', room: (ou === 'baie' ? start.rack && start.room?.id : start.room?.id) || '', rack: start.rack?.id || '', u: o.u || '', x: o.x ?? '', y: o.y ?? '',
    outlet: '', name: dev ? dev.hostname : '', ip: dev ? dev.ip : '', serial: '', unit: '', usage: 'data', duStock: false, auto: !dev, debrancher: false, debTouche: false };
  if (memo) Object.assign(Inst, { name: memo.name, ip: memo.ip, serial: memo.serial, usage: memo.usage, duStock: memo.duStock, auto: memo.auto, precis: memo.precis });
  if (seDessine(cat)) Inst.precis = true;
  Modal.open({
    title: Inst.ajout ? 'Ajouter un équipement' : dev ? (dev.rackId || dev.roomId ? `Déplacer ${esc(dev.hostname)}` : `Donner un emplacement — ${esc(dev.hostname)}`) : `Installer — ${esc(cat.brand)} ${esc(cat.model)}`,
    ok: libelleOk(), body: `<div id="inst-body">${instBody()}</div>`,
    onOk() {
      const I = Inst, c = I.cat;
      const place = I.ou === 'baie' ? { ou: 'baie', rackId: I.rack, u: +I.u } : I.ou === 'piece' ? { ou: 'piece', roomId: I.room, x: I.precis ? +I.x : null, y: I.precis ? +I.y : null } : { ou: 'aucun' };
      if (dev) {
        const n = I.debrancher ? cablesOfDevice(dev.id).length : 0;
        moveDevice(dev.id, place, { debrancher: I.debrancher });
        toast((I.ou === 'aucun' ? 'Emplacement retiré' : 'Équipement déplacé') + (n ? `, ${plural(n, 'câble')} débranché${n > 1 ? 's' : ''}` : ''), 'ok', undoAction); select(dev.id); return true;
      }
      const horsStock = I.ajout && !I.duStock;
      // Depuis le stock, quand des exemplaires sont identifiés : on dit lequel part (ou « sans numéro », s'il en reste)
      const identifies = !horsStock && !seDessine(c) ? exemplairesDe(c.id) : [];
      if (identifies.length && !I.unit) throw new Error('Choisissez l\'exemplaire installé : son numéro de série le suivra dans l\'Inventaire.');
      const unitId = identifies.length && I.unit !== 'sans' ? I.unit : null;
      const id = installFromStock(c.id, { ...place, name: I.name, ip: I.ip, serial: unitId ? '' : I.serial, unitId, outletId: I.ou === 'piece' ? I.outlet || null : null, usage: I.usage, horsStock });
      if (I.ajout) { toast(`${labelDe(id)} ajouté à l'inventaire${I.ou === 'aucun' ? ', sans emplacement' : ''}${horsStock ? '' : ' : le stock a été décrémenté'}`, 'ok', undoAction); return true; }   // on reste dans l'Inventaire
      toast('Équipement installé : le stock a été décrémenté', 'ok', undoAction);
      select(id);
      return true;
    },
  });
}
const labelDe = id => { const e = byId(id); return e.hostname || e.name || e.label; };
/* Le bouton de validation dit ce qu'il fait : sans emplacement, il le rappelle */
const libelleOk = () => (Inst.ou === 'aucun' ? 'Continuer sans emplacement' : Inst.ajout ? 'Ajouter' : Inst.dev ? (Inst.dev.rackId || Inst.dev.roomId ? 'Déplacer' : 'Enregistrer') : 'Installer');
function redessiner() { $('#inst-body').innerHTML = instBody(); const ok = $('#modal-root [data-act=modal-ok]'); if (ok) ok.textContent = libelleOk(); }
function instBody() {
  const I = Inst, X = Store.idx, cat = I.cat, isRack = cat.category === 'rack', isOutlet = cat.template === 'outlet', modes = modesDe(cat);
  if (!modes.includes(I.ou)) I.ou = modeParDefaut(cat);
  const enBaie = I.ou === 'baie', enPiece = I.ou === 'piece', carteVide = !Store.db.floors.length;
  const floors = X.floorsByBld.get(I.bld) || [];
  if (!floors.some(f => f.id === I.floor)) I.floor = floors[0]?.id || '';
  let rooms = X.roomsByFloor.get(I.floor) || [];
  if (enBaie) rooms = rooms.filter(r => (X.racksByRoom.get(r.id) || []).length);
  if (!rooms.some(r => r.id === I.room)) { I.room = rooms[0]?.id || ''; I.x = I.y = ''; }
  const room = I.ou === 'aucun' ? null : byId(I.room), racks = enBaie && room ? X.racksByRoom.get(room.id) || [] : [];
  if (enBaie && !racks.some(r => r.id === I.rack)) I.rack = racks[0]?.id || '';
  const slots = enBaie && I.rack ? freeSlots(I.rack, cat.heightU || 1, I.dev?.id) : [];
  if (enBaie && !slots.includes(+I.u)) I.u = slots[0] || '';
  if (enPiece && room && (I.x === '' || I.y === '')) { I.x = +(room.x + room.w / 2).toFixed(2); I.y = +(room.y + room.h / 2).toFixed(2); }
  if (I.auto && (room || I.ou === 'aucun')) I.name = suggestName(cat, room?.id || null);
  const outs = enPiece && cat.mount !== 'rack' && !isRack && !isOutlet && room ? (X.outByRoom.get(room.id) || []).filter(o => !cablesOf(o.id).some(c => !isPassiveNode(otherEnd(c, o.id)))) : [];
  const s = (name, label, options, full) => `<label class="f ${full ? 'full' : ''}"><span>${label}</span><select data-chg="inst" name="${name}">${options}</select></label>`;
  const hU = cat.heightU || 1, stock = stockOf(cat.id).available;
  // L'équipement sort-il du stock ? Toujours depuis l'onglet Matériel ; depuis l'Inventaire, si la case est cochée
  const duStock = !I.dev && (!I.ajout || (I.duStock && stock > 0)), identifies = duStock && !seDessine(cat) ? exemplairesDe(cat.id) : [];
  // Depuis l'Inventaire : le modèle se choisit ici, rangé par catégorie
  const tries = miens => Object.keys(CATEGORIES).map(k => [k, modelesAjoutables().filter(c => c.category === k && X.cat.has(c.id) === miens).sort((a, b) => `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`, 'fr'))]).filter(([, l]) => l.length);
  const groupes = (liste, prefixe) => liste.map(([k, l]) => `<optgroup label="${prefixe}${esc(CATEGORIES[k].label)}">${l.map(c => opt(c.id, `${c.brand} ${c.model}`, cat.id)).join('')}</optgroup>`).join('');
  const modele = I.ajout ? s('modele', 'Modèle', groupes(tries(true), '') + groupes(tries(false), 'Bibliothèque — '), true)
    + (X.cat.has(cat.id) ? '' : `<p class="muted full" style="margin:-4px 0 0">Ce modèle vient de la bibliothèque : il sera ajouté à votre matériel.</p>`) : '';
  const choixLieu = modes.length > 1 ? s('ou', 'Emplacement', modes.map(k => opt(k, k === 'piece' && cat.mount === 'rack' ? 'Dans une pièce, hors baie' : MODES[k], I.ou)).join(''), true) : '';
  const lieu = I.ou === 'aucun'
    ? `<div class="avert sans-lieu full"><b>Cet équipement n'aura pas d'emplacement.</b><span>Il sera plus difficile à retrouver. Il apparaîtra dans la liste « Sans emplacement » de l'Inventaire, pour le compléter plus tard.</span><span>Matériel de réserve ? Ajoutez-le plutôt au stock, dans l'onglet Matériel : il n'a pas besoin d'emplacement.</span>
        ${carteVide ? `<span>La carte n'a encore aucun étage : créez un site, un bâtiment et un étage dans la Cartographie pour pouvoir choisir un lieu.</span><div class="btns"><button class="btn sm" data-act="inst-vers-carto">Ouvrir la Cartographie</button></div>`
          : `<div class="btns"><button class="btn sm pri" data-act="inst-renseigner">Renseigner l'emplacement</button></div>`}</div>`
    : `${s('bld', 'Bâtiment', Store.db.buildings.map(b => opt(b.id, b.name, I.bld)).join(''))}
    ${s('floor', 'Étage', floors.map(f => opt(f.id, f.name, I.floor)).join(''))}
    ${s('room', enBaie ? 'Pièce (avec baie)' : 'Pièce', rooms.map(r => opt(r.id, r.name, I.room)).join('') || `<option value="">${enBaie ? 'Aucune pièce avec baie à cet étage' : 'Aucune pièce à cet étage'}</option>`, !enBaie)}
    ${enBaie ? s('rack', 'Baie', racks.map(r => opt(r.id, `${r.name} (${rackUsage(r.id).used}/${r.heightU} U)`, I.rack)).join('')) +
      s('u', `Emplacement (${hU} U nécessaire${hU > 1 ? 's' : ''})`, slots.map(u => opt(u, hU > 1 ? `U${u} à U${u + hU - 1}` : `U${u}`, I.u)).join('') || '<option value="">Aucun emplacement libre</option>', true)
      : `${I.floor ? `<div class="full lien-creer"><span class="muted">La pièce n'existe pas encore ?</span> <button class="btn sm ghost" data-act="inst-creer-piece" data-tip="Créer la pièce|Ouvre la création d'une pièce à cet étage, puis reprend ici avec elle">La créer sur la carte</button></div>` : ''}
        ${seDessine(cat) ? '' : `<label class="row full"><input type="checkbox" data-chg="inst" name="precis" ${I.precis ? 'checked' : ''}> <span>Position précise sur le plan <span class="muted">— sans elle, l'équipement est rattaché à la pièce, sans point sur le plan</span></span></label>`}
        ${I.precis ? `<label class="f"><span>Position X (m)${room ? ` — de ${room.x} à ${room.x + room.w}` : ''}</span><input type="number" step="0.1" data-inp="inst" name="x" value="${I.x}"></label>
         <label class="f"><span>Position Y (m)${room ? ` — de ${room.y} à ${room.y + room.h}` : ''}</span><input type="number" step="0.1" data-inp="inst" name="y" value="${I.y}"></label>` : ''}`}`;
  const brassage = I.dev ? instCables() : '';
  return `<div class="form-grid">
    ${modele}${choixLieu}${lieu}
    ${I.dev ? '' : `<label class="f"><span>${isOutlet ? 'Repère de la prise' : isRack ? 'Nom de la baie' : 'Nom d\'hôte'}</span><input type="text" data-inp="inst" name="name" value="${esc(I.name)}"></label>
      ${isOutlet ? s('usage', 'Usage', Object.entries(OUTLET_USAGE).map(([k, v]) => opt(k, v, I.usage)).join('')) : isRack ? '<span></span>' : `<label class="f"><span>Adresse IP (facultatif)</span><input type="text" class="mono" data-inp="inst" name="ip" value="${esc(I.ip)}" placeholder="10.10.x.x"></label>`}
      ${duStock && identifies.length ? s('unit', 'Exemplaire installé', `<option value="">— Choisir l'exemplaire installé —</option>` + identifies.map(u => opt(u.id, `${u.serial} — ${rangementDeLExemplaire(u) || 'non rangé'}`, I.unit)).join('') + (sansNumero(cat.id) ? opt('sans', `Un exemplaire sans numéro (${sansNumero(cat.id)} en stock)`, I.unit) : ''), true) : ''}
      ${I.ajout && !isOutlet && !isRack && !(duStock && identifies.length && I.unit && I.unit !== 'sans') ? `<label class="f full"><span>N° de série (facultatif)</span><input type="text" class="mono" data-inp="inst" name="serial" value="${esc(I.serial)}"></label>` : ''}
      ${outs.length ? s('outlet', 'Brancher sur la prise', `<option value="">Ne pas brancher</option>` + outs.map(o => opt(o.id, `Prise ${o.label} — ${STATE_LABEL[outletInfo(o.id).status]}`, I.outlet)).join(''), true) : ''}`}
    </div>${I.dev ? brassage : I.ajout
      ? `<label class="row" style="margin:12px 0 0"><input type="checkbox" data-chg="inst" name="duStock" ${I.duStock && stock > 0 ? 'checked' : ''} ${stock > 0 ? '' : 'disabled'}> <span>Cet équipement sort du stock <span class="muted">— stock de ce modèle : ${stock}. Décoché : il est déjà en place, le stock ne bouge pas.</span></span></label>`
      : `<p class="muted" style="margin:12px 0 0">Stock disponible : ${stock}. L'installation décrémente le stock et ajoute l'équipement à l'Inventaire.</p>`}`;
}
/* Déplacement : rappel du brassage en place, et choix de le débrancher (proposé d'office si la baie ou la pièce change) */
function instCables() {
  const I = Inst, n = cablesOfDevice(I.dev.id).length, rackMount = I.ou === 'baie';
  if (!n) return '<p class="muted" style="margin:12px 0 0">Aucun câble n\'est branché sur cet équipement.</p>';
  const change = I.ou === 'aucun' ? true : rackMount ? I.rack !== I.dev.rackId : I.room !== I.dev.roomId || !!I.dev.rackId;
  if (!I.debTouche) I.debrancher = change;
  return `<div class="avert"><b>${plural(n, 'câble')} ${n > 1 ? 'sont branchés' : 'est branché'} sur cet équipement.</b>
    <span>${change ? `Il change de ${rackMount ? 'baie' : 'pièce'} : les cordons enregistrés ne correspondront plus au brassage réel.` : `Il reste dans la même ${rackMount ? 'baie' : 'pièce'} : les cordons peuvent suivre.`}</span>
    <label class="row"><input type="checkbox" data-chg="inst" name="debrancher" ${I.debrancher ? 'checked' : ''}> <span>Débrancher ${n > 1 ? 'ces câbles' : 'ce câble'} lors du déplacement (les ports d'en face retombent)</span></label></div>`;
}
Changes.inst = el => {
  if (el.name === 'debrancher') { Inst.debrancher = el.checked; Inst.debTouche = true; return; }
  if (el.name === 'duStock') { Inst.duStock = el.checked; Inst.unit = ''; redessiner(); return; }   // le choix de l'exemplaire apparaît quand l'équipement sort du stock
  if (el.name === 'precis') { Inst.precis = el.checked; redessiner(); return; }
  // Un autre modèle : l'emplacement et le nom proposés repartent de ce que ce modèle appelle
  if (el.name === 'modele') { const c = modeleConnu(el.value); if (!c) return; Object.assign(Inst, { cat: c, ou: modeParDefaut(c), precis: seDessine(c) || c.mount !== 'rack', duStock: false, unit: '', x: '', y: '', outlet: '' }); redessiner(); return; }
  if (el.name === 'ou') { Inst.ou = el.value; Inst.precis = seDessine(Inst.cat) || (el.value === 'piece' && Inst.cat.mount !== 'rack'); Inst.x = Inst.y = ''; Inst.outlet = ''; redessiner(); return; }
  Inst[el.name] = el.value; if (el.name === 'room' || el.name === 'floor' || el.name === 'bld') { Inst.x = Inst.y = ''; Inst.outlet = ''; } redessiner(); };
/* Avertissement « sans emplacement », premier choix : revenir au choix d'un lieu */
Actions['inst-renseigner'] = () => { Inst.ou = modesDe(Inst.cat)[0]; Inst.precis = seDessine(Inst.cat) || (Inst.ou === 'piece' && Inst.cat.mount !== 'rack'); redessiner(); };
/* La pièce manque : on la crée sur la carte, puis la saisie reprend avec elle */
Actions['inst-creer-piece'] = () => {
  const memo = { ...Inst }, etage = Inst.floor;
  if (!etage) return;
  openAdd('room', etage, { ...placeLibre(etage) }, id => openInstall({ ...memo.o, catId: memo.cat.id, roomId: id }, memo));
};
Actions['inst-vers-carto'] = () => { Modal.close(); showTab('carto'); };
/* Depuis l'Inventaire : ajouter un équipement, en choisissant son modèle et son emplacement */
Actions['inv-ajouter'] = () => { Store.autoriser(); openInstall({ ajout: true }); };
Inputs.inst = el => { Inst[el.name] = el.value; if (el.name === 'name') Inst.auto = false; };
Actions.install = el => openInstall({ catId: el.dataset.cat });
Actions['dev-move'] = el => openInstall({ moveId: el.dataset.id });
Actions['dev-remove'] = el => {
  const d = byId(el.dataset.id), n = portsOf(d.id).filter(p => cablesOf(p.id).length).length;
  Modal.open({ title: `Retirer ${esc(d.hostname)}`, ok: 'Retirer', okClass: 'danger',
    body: `<p style="margin:0 0 12px">${n ? `${plural(n, 'câble')} branché${n > 1 ? 's' : ''} sur cet équipement ${n > 1 ? 'seront débranchés' : 'sera débranché'}.` : 'Aucun câble n\'est branché sur cet équipement.'}</p>
      <label class="row" style="margin-bottom:8px"><input type="radio" name="mode" value="stock" checked> <span><b>Retour en stock</b> — l'équipement quitte l'inventaire, le stock augmente de 1</span></label>
      <label class="row" style="margin-bottom:8px"><input type="radio" name="mode" value="retire"> <span><b>Hors service</b> — l'équipement reste à l'inventaire avec le statut « Hors service » ; son nom et son adresse sont libérés pour son remplaçant</span></label>
      <label class="row"><input type="radio" name="mode" value="rebut"> <span><b>Supprimer de l'inventaire</b> — matériel détruit, vendu ou rendu : la fiche est supprimée, le stock ne change pas</span></label>
      <p class="muted" style="margin:12px 0 0">Si la fiche est supprimée, le journal garde le modèle et le numéro de série.</p>`,
    onOk() { const mode = $('#modal-root input[name=mode]:checked').value, l = locOf(d.id), back = l.rack?.id || l.room?.id; removeDevice(d.id, mode); toast('Équipement retiré', 'ok', undoAction); if (UI.tab === 'carto' && back) select(back, { keep: true }); return true; } });
};
/* Les deux sorties d'un équipement hors service : il repart au stock, ou il quitte le parc. La Cartographie revient d'elle-même au site quand la fiche affichée disparaît. */
Actions['dev-restock'] = el => {
  const d = byId(el.dataset.id);
  Modal.confirm(`Remettre ${esc(d.hostname)} en stock`, 'L\'équipement hors service quitte l\'inventaire et le stock du modèle augmente de 1. Le journal garde son modèle et son numéro de série.', () => { removeDevice(d.id, 'stock'); toast('Équipement remis en stock', 'ok', undoAction); return true; }, 'Remettre en stock');
};
Actions['dev-rebut'] = el => {
  const d = byId(el.dataset.id);
  Modal.confirm(`Supprimer ${esc(d.hostname)} de l'inventaire`, 'Matériel détruit, vendu ou rendu : la fiche est supprimée et le stock ne change pas. Le journal garde son modèle et son numéro de série.', () => { removeDevice(d.id, 'rebut'); toast('Équipement supprimé de l\'inventaire', 'ok', undoAction); return true; }, 'Supprimer', 'danger');
};
Actions['rack-del'] = el => { const r = byId(el.dataset.id); Modal.confirm(`Retirer ${esc(r.name)}`, 'La baie doit être vide. Elle retourne en stock.', () => { const room = r.roomId; removeRack(r.id); toast('Baie retirée', 'ok', undoAction); if (UI.tab === 'carto') select(room, { view: 'plan' }); return true; }, 'Retirer', 'danger'); };

export { openInstall };
