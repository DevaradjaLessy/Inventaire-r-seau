/* Rangement du stock : la pièce de la carte où une ligne de stock est rangée, et son repère (armoire, étagère, boîte).
   Les deux sont facultatifs : ajouter au stock reste un geste rapide, le rangement se précise quand on veut. */
import { Store } from '../store.js';
import { stockOf } from './installation.js';
import { labelOf, locLabel } from './requetes.js';

const SEP = ' › ';
/* Met un repère au propre : « armoire 1>étagère 2 » devient « armoire 1 › étagère 2 ». Les niveaux se séparent par « > » ou « › ». */
const repereNet = t => String(t ?? '').split(/\s*[>›]\s*/).map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean).join(SEP).slice(0, 120);
/* Ordre des repères : « Étagère 2 » avant « Étagère 10 » ; sans repère en dernier */
const ordre = (a, b) => (!a) - (!b) || a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' });

/* Pièce de rangement d'une ligne de stock, si elle existe encore */
const pieceDe = s => (s.roomId && Store.db.rooms.find(r => r.id === s.roomId)) || null;
/* Libellé court du rangement d'un modèle : « Local stock IT · Armoire 1 › Étagère 2 », ou chaîne vide s'il n'est pas rangé */
function rangementDe(catId) { const s = stockOf(catId), p = pieceDe(s); return [p?.name, s.location].filter(Boolean).join(' · '); }
/* Lignes de stock rangées dans une pièce, regroupées par repère : [[repère, [modèle…]], …] */
function stockDeLaPiece(roomId) {
  const groupes = new Map();
  for (const s of Store.db.stock) { if (s.roomId !== roomId) continue; const c = Store.idx.cat.get(s.catalogId); if (!c) continue; const k = s.location || ''; if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(c); }
  for (const l of groupes.values()) l.sort((a, b) => `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`, 'fr'));
  return [...groupes].sort((a, b) => ordre(a[0], b[0]));
}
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
  for (const s of Store.db.stock) { if (!Store.idx.cat.has(s.catalogId)) continue; const p = pieceDe(s); if (p) parPiece.set(p.id, (parPiece.get(p.id) || 0) + 1); else if (s.available > 0) aRanger++; }
  return { pieces: [...parPiece].map(([id, n]) => ({ id, nom: labelOf(id), n })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })), nonRange: aRanger };
}
/* Un modèle est « non rangé » quand il a du stock et aucune pièce */
const nonRange = catId => { const s = stockOf(catId); return s.available > 0 && !pieceDe(s); };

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
export { bilanRangement, nonRange, pieceDe, piecesDeRangement, ranger, rangementDe, repereNet, reperesDe, stockDeLaPiece };
