/* Rangement du stock : la pièce de la carte où une ligne de stock est rangée, et son repère (armoire, étagère, boîte).
   Les deux sont facultatifs : ajouter au stock reste un geste rapide, le rangement se précise quand on veut. */
import { Store } from '../store.js';
import { stockOf } from './installation.js';
import { labelOf, locLabel } from './requetes.js';
import { exemplairesDe, repereNet } from './exemplaires.js';

/* Ordre des repères : « Étagère 2 » avant « Étagère 10 » ; sans repère en dernier */
const ordre = (a, b) => (!a) - (!b) || a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' });

/* Pièce de rangement d'une ligne de stock, si elle existe encore */
const pieceDe = s => (s.roomId && Store.db.rooms.find(r => r.id === s.roomId)) || null;
/* Libellé court du rangement d'un modèle : « Local stock IT · Armoire 1 › Étagère 2 », ou chaîne vide s'il n'est pas rangé */
function rangementDe(catId) { const s = stockOf(catId), p = pieceDe(s); return [p?.name, s.location].filter(Boolean).join(' · '); }
/* Ce qui est rangé dans une pièce, regroupé par repère : [[repère, [{ c: modèle, serie: numéro de série ou '' }…]], …].
   Un modèle y figure par sa ligne de stock (sans numéro), et par chacun de ses exemplaires identifiés rangés là. */
function stockDeLaPiece(roomId) {
  const groupes = new Map(), poser = (k, v) => { if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(v); };
  for (const s of Store.db.stock) { const c = Store.idx.cat.get(s.catalogId); if (!c) continue;
    const ici = exemplairesDe(c.id).filter(u => u.roomId === roomId);
    for (const u of ici) poser(u.location || '', { c, serie: u.serial });
    // La ligne du modèle : seulement s'il reste ici des exemplaires sans numéro
    if (s.roomId === roomId && s.available > exemplairesDe(c.id).length) poser(s.location || '', { c, serie: '' }); }
  for (const l of groupes.values()) l.sort((a, b) => `${a.c.brand} ${a.c.model} ${a.serie}`.localeCompare(`${b.c.brand} ${b.c.model} ${b.serie}`, 'fr', { numeric: true }));
  return [...groupes].sort((a, b) => ordre(a[0], b[0]));
}
/* Le stock d'un modèle est-il, en tout ou en partie, rangé dans cette pièce ? */
const rangeDans = (catId, roomId) => stockOf(catId).roomId === roomId || exemplairesDe(catId).some(u => u.roomId === roomId);
/* Repères déjà utilisés dans une pièce (dans toute la base si aucune pièce n'est choisie) : ils sont proposés à la saisie */
const reperesDe = roomId => [...new Set(Store.db.stock.filter(s => s.location && (!roomId || s.roomId === roomId)).map(s => s.location))].sort(ordre);
/* Pièces où l'on peut ranger : les pièces de stockage d'abord, puis les autres, chacune avec son emplacement */
function piecesDeRangement() {
  const tri = (a, b) => a.chemin.localeCompare(b.chemin, 'fr', { numeric: true });
  const toutes = Store.db.rooms.map(r => ({ id: r.id, nom: r.name, chemin: locLabel(r.id), stockage: r.type === 'storage' }));
  return { stockage: toutes.filter(p => p.stockage).sort(tri), autres: toutes.filter(p => !p.stockage).sort(tri) };
}
/* Pièces qui contiennent du stock, avec le nombre de modèles rangés ; et le nombre de modèles en stock qui ne sont rangés nulle part */
function bilanRangement() {
  const parPiece = new Map(); let aRanger = 0;
  const pieces = new Set(Store.db.rooms.map(r => r.id));
  for (const s of Store.db.stock) { if (!Store.idx.cat.has(s.catalogId)) continue;
    const ou = new Set([pieceDe(s)?.id, ...exemplairesDe(s.catalogId).map(u => u.roomId)].filter(x => x && pieces.has(x)));
    for (const id of ou) parPiece.set(id, (parPiece.get(id) || 0) + 1);
    if (!ou.size && s.available > 0) aRanger++; }
  return { pieces: [...parPiece].map(([id, n]) => ({ id, nom: labelOf(id), n })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })), nonRange: aRanger };
}
/* Un modèle est « non rangé » quand il a du stock et aucune pièce */
const nonRange = catId => { const s = stockOf(catId); return s.available > 0 && !pieceDe(s) && !exemplairesDe(catId).some(u => u.roomId); };

/* Enregistre la pièce ou le repère d'une ligne de stock. `v` : { roomId } ou { location }. */
function ranger(catId, v) {
  const c = Store.idx.cat.get(catId); if (!c) throw new Error('Modèle introuvable.');
  const piece = 'roomId' in v ? (v.roomId ? Store.db.rooms.find(r => r.id === v.roomId) : null) : undefined;
  if ('roomId' in v && v.roomId && !piece) throw new Error('Cette pièce n\'existe plus.');
  const repere = 'location' in v ? repereNet(v.location) : undefined;
  const texte = piece !== undefined ? (piece ? `Stock de ${c.model} : rangé dans ${piece.name}` : `Stock de ${c.model} : n'est plus rangé dans une pièce`) : `Stock de ${c.model} : repère → ${repere || 'aucun'}`;
  Store.commit('stock', texte, db => {
    let s = db.stock.find(x => x.catalogId === catId); if (!s) { s = { catalogId: catId, available: 0, threshold: 0, location: '', roomId: null }; db.stock.push(s); }
    if (piece !== undefined) s.roomId = piece ? piece.id : null;
    if (repere !== undefined) s.location = repere;
  }, catId);
}
export { bilanRangement, nonRange, pieceDe, piecesDeRangement, rangeDans, rangementDe, ranger, repereNet, reperesDe, stockDeLaPiece };
