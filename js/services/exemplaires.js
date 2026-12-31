/* Exemplaires en réserve : sous le compteur du stock d'un modèle, les exemplaires dont on connaît le numéro de série.
   Le stock reste UN nombre par modèle (services/installation.js) ; il n'y a jamais plus d'exemplaires identifiés que ce nombre.
   Un exemplaire a son rangement (pièce de la carte et repère) et une note. Un numéro de série désigne un seul appareil,
   en réserve comme en service. Le serveur refait ces règles (serveur/donnees/regles.js). */
import { retirer, Store } from '../store.js';
import { fmtDate, nextId, today } from '../utils.js';

const SEP = ' › ';
/* Met un repère au propre : « armoire 1>étagère 2 » devient « armoire 1 › étagère 2 ». Les niveaux se séparent par « > » ou « › ». */
const repereNet = t => String(t ?? '').split(/\s*[>›]\s*/).map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean).join(SEP).slice(0, 120);
const serieNette = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 64);
const cle = s => serieNette(s).toLowerCase();

const exemplairesDe = catId => Store.idx.unitsByCat.get(catId) || [];
const stockDe = catId => Store.idx.stock.get(catId)?.available || 0;
/* Exemplaires en stock qui n'ont pas encore de numéro de série */
const sansNumero = catId => Math.max(0, stockDe(catId) - exemplairesDe(catId).length);
/* Rangement d'un exemplaire, en clair : « Local stock IT · Armoire 1 › Étagère 2 » */
const rangementDeLExemplaire = u => [u.roomId ? Store.db.rooms.find(r => r.id === u.roomId)?.name : '', u.location].filter(Boolean).join(' · ');

/* Refuse un numéro de série vide, ou déjà porté par un autre exemplaire en réserve, par un équipement ou par une baie */
function verifierSerie(serial, ignoreId = null) {
  const k = cle(serial), d = Store.db;
  if (!k) throw new Error('Le numéro de série est obligatoire : c\'est lui qui identifie l\'exemplaire.');
  const autre = d.units.find(u => u.id !== ignoreId && cle(u.serial) === k);
  if (autre) throw new Error(`Numéro de série déjà porté par un autre exemplaire en réserve : ${autre.serial}.`);
  const pris = d.devices.find(x => cle(x.serial) === k) || d.racks.find(x => cle(x.serial) === k);
  if (pris) throw new Error(`Numéro de série déjà porté par ${pris.hostname || pris.name}, en service : ${serieNette(serial)}. Un numéro de série désigne un seul appareil.`);
}
/* Un numéro saisi pour un équipement en service est-il celui d'un exemplaire en réserve ? */
const enReserve = serial => { const k = cle(serial); return k ? Store.db.units.find(u => cle(u.serial) === k) || null : null; };
const pieceValide = id => { if (!id) return null; if (!Store.db.rooms.some(r => r.id === id)) throw new Error('Cette pièce n\'existe plus.'); return id; };
const modele = catId => { const c = Store.idx.cat.get(catId); if (!c) throw new Error('Modèle introuvable.'); return c; };

/* Ajoute un exemplaire identifié. nouveau : il arrive en stock (le compteur monte de 1) ; sinon il était déjà compté, on lui donne son numéro. */
function ajouterExemplaire(catId, v, nouveau = true) {
  const c = modele(catId), serial = serieNette(v.serial), s = Store.idx.stock.get(catId);
  verifierSerie(serial);
  if (!nouveau && sansNumero(catId) < 1) throw new Error('Tous les exemplaires en stock de ce modèle sont déjà identifiés : ajoutez celui-ci comme un nouvel exemplaire.');
  const u = { catalogId: catId, serial, roomId: pieceValide(v.roomId === undefined ? s?.roomId : v.roomId), location: repereNet(v.location === undefined ? s?.location : v.location), note: String(v.note ?? '').trim().slice(0, 300), date: today() };
  return Store.commit('stock', nouveau ? `Entrée en stock : 1 × ${c.brand} ${c.model}, n° de série ${serial}` : `Exemplaire identifié : ${c.brand} ${c.model}, n° de série ${serial}`, db => {
    if (nouveau) { let l = db.stock.find(x => x.catalogId === catId); if (!l) { l = { catalogId: catId, available: 0, threshold: 0, location: '', roomId: null }; db.stock.push(l); } l.available++; }
    u.id = nextId(db, 'ex'); db.units.push(u); return u.id;
  }, catId);
}
function modifierExemplaire(id, v) {
  const u = Store.db.units.find(x => x.id === id); if (!u) throw new Error('Cet exemplaire n\'est plus en réserve.');
  const c = modele(u.catalogId), serial = serieNette(v.serial);
  verifierSerie(serial, id);
  const n = { serial, roomId: pieceValide(v.roomId), location: repereNet(v.location), note: String(v.note ?? '').trim().slice(0, 300) };
  Store.commit('stock', `Exemplaire ${serial} (${c.model}) : rangement et note mis à jour`, () => { Object.assign(u, n); }, u.catalogId);
}
/* Retire un exemplaire de la réserve. « sortir » : il quitte le stock (le compteur baisse de 1) ; « oublier » : seul son numéro est retiré,
   il reste compté. Dans les deux cas, le journal garde le numéro de série. */
function retirerExemplaire(id, mode, motif = '') {
  const u = Store.db.units.find(x => x.id === id); if (!u) throw new Error('Cet exemplaire n\'est plus en réserve.');
  const c = modele(u.catalogId);
  Store.commit('stock', mode === 'sortir' ? `Sortie de stock : 1 × ${c.brand} ${c.model}, n° de série ${u.serial}${motif ? ` (${motif})` : ''}` : `Numéro de série retiré de la réserve : ${c.brand} ${c.model}, ${u.serial} (le stock ne change pas)`, db => {
    retirer(db.units, u);
    if (mode === 'sortir') { const l = db.stock.find(x => x.catalogId === u.catalogId); if (l && l.available > 0) l.available--; }
  }, u.catalogId);
}

/* --- À appeler depuis les opérations du stock (installation, retrait, remplacement) --- */
/* L'exemplaire qui sort du stock pour être installé. Sans choix : un exemplaire sans numéro, s'il en reste ; sinon il faut choisir. */
function exemplaireASortir(catId, unitId) {
  const c = modele(catId), liste = exemplairesDe(catId);
  if (unitId) { const u = liste.find(x => x.id === unitId); if (!u) throw new Error('Cet exemplaire n\'est plus en réserve.'); return u; }
  if (liste.length && sansNumero(catId) < 1) throw new Error(`Tous les exemplaires en stock de ${c.brand} ${c.model} sont identifiés : choisissez lequel est installé, depuis le bouton « Installer » de l'onglet Matériel.`);
  return null;
}
/* Un équipement ou une baie revient en stock avec son numéro de série : il redevient un exemplaire identifié (dans l'opération en cours).
   Si ce numéro est encore porté ailleurs (un doublon ancien), l'unité est comptée sans être identifiée. */
function exemplaireRendu(db, catId, serial, origine) {
  const k = cle(serial);
  if (!k || db.units.some(u => cle(u.serial) === k) || db.devices.some(x => cle(x.serial) === k) || db.racks.some(x => cle(x.serial) === k)) return;
  const l = db.stock.find(x => x.catalogId === catId);
  db.units.push({ id: nextId(db, 'ex'), catalogId: catId, serial: serieNette(serial), roomId: l?.roomId ?? null, location: l?.location || '', note: `Revenu de ${origine} le ${fmtDate(today())}`, date: today() });
}

export { ajouterExemplaire, enReserve, exemplaireASortir, exemplaireRendu, exemplairesDe, modifierExemplaire, rangementDeLExemplaire, repereNet, retirerExemplaire, sansNumero };
