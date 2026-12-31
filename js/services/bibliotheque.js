/* Services — bibliothèque de modèles.
   Les modèles fournis avec NetCarto (catalogue.js) ne sont plus posés d'office dans une base neuve : ils forment une bibliothèque,
   dans l'application, où l'on prend ce dont on a besoin. « Mon matériel » (db.catalog) ne contient que ce que l'on a choisi ou créé.
   La bibliothèque grandit avec les versions de NetCarto ; un modèle déjà pris est une copie, qu'une mise à jour ne modifie pas.
   Décision de l'utilisateur, 31 décembre 2026 : « regrouper tout dans un genre de shop, dispo dans l'app ». */
import { CATEGORIES } from '../config.js';
import { defaultCatalog } from '../catalogue.js';
import { Store } from '../store.js';

let fournis = null;
/* Tous les modèles fournis avec cette version. La liste est lue une fois ; elle ne se modifie pas : on en prend des copies. */
const bibliotheque = () => (fournis ||= defaultCatalog());
const fourni = id => bibliotheque().find(c => c.id === id) || null;
/* Le modèle, qu'il soit déjà dans mon matériel ou seulement dans la bibliothèque (pour l'afficher avant de le prendre) */
const modeleConnu = id => Store.idx.cat.get(id) || fourni(id);
/* Les modèles de la bibliothèque qui ne sont pas encore dans mon matériel */
const aPrendre = (db = Store.db) => { const miens = new Set(db.catalog.map(c => c.id)); return bibliotheque().filter(c => !miens.has(c.id)); };
/* La bibliothèque rangée par catégorie, dans l'ordre des catégories : [[clé, [modèles]], …]. dejaPris : inclure ceux qui sont dans mon matériel. */
function parCategorie(liste = bibliotheque()) {
  return Object.keys(CATEGORIES).map(k => [k, liste.filter(c => c.category === k).sort((a, b) => `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`, 'fr', { numeric: true }))]).filter(([, l]) => l.length);
}
const ligneDeStock = id => ({ catalogId: id, available: 0, threshold: 0, location: '', roomId: null });
/* Dans une modification en cours : le modèle de la base, pris dans la bibliothèque s'il n'y est pas encore (avec sa ligne de stock, à zéro).
   Renvoie null si le modèle n'existe nulle part. */
function prendre(db, id) {
  let c = db.catalog.find(x => x.id === id);
  if (c) return c;
  const f = fourni(id);
  if (!f) return null;
  c = JSON.parse(JSON.stringify(f)); db.catalog.push(c);
  if (!db.stock.some(s => s.catalogId === id)) db.stock.push(ligneDeStock(id));
  return c;
}
/* Ajoute des modèles de la bibliothèque à mon matériel (une seule modification, annulable). Renvoie les identifiants réellement ajoutés. */
function ajouterAuMateriel(ids) {
  const nouveaux = [...new Set(ids)].filter(id => fourni(id) && !Store.idx.cat.has(id));
  if (!nouveaux.length) return [];
  const noms = nouveaux.map(id => { const c = fourni(id); return `${c.brand} ${c.model}`; });
  Store.commit('catalog', nouveaux.length === 1 ? `Modèle pris dans la bibliothèque : ${noms[0]}` : `${nouveaux.length} modèles pris dans la bibliothèque : ${noms.slice(0, 4).join(', ')}${noms.length > 4 ? '…' : ''}`, db => { for (const id of nouveaux) prendre(db, id); }, nouveaux[0]);
  return nouveaux;
}
/* S'assure qu'un modèle est dans mon matériel avant de s'en servir (installer, entrer en stock). Renvoie le modèle, ou null. */
function assurer(id) { if (!Store.idx.cat.has(id)) ajouterAuMateriel([id]); return Store.idx.cat.get(id) || null; }

/* Modèles de mon matériel venus de la bibliothèque, restés tels quels, et dont on ne se sert pas : ni stock, ni seuil, ni rangement,
   ni exemplaire, ni équipement, ni baie de ce modèle. Ce sont eux qu'une base d'avant la bibliothèque affiche « à zéro ». */
/* Le même modèle, quel que soit l'ordre de ses propriétés : relu du serveur, un modèle revient avec ses propriétés dans un autre ordre.
   Une comparaison de textes bruts ne reconnaissait alors plus aucun modèle « tel que fourni » en mode serveur. */
const range = v => (Array.isArray(v) ? v.map(range) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, range(v[k])])) : v);
const telQueFourni = (c, f) => JSON.stringify(range(c)) === JSON.stringify(range(f));
function inutilises(db = Store.db) {
  const utilises = new Set([...db.devices, ...db.racks, ...(db.units || [])].map(x => x.catalogId));
  if (db.outlets.length) utilises.add('cat-outlet');
  const stock = new Map(db.stock.map(s => [s.catalogId, s]));
  return db.catalog.filter(c => { const f = fourni(c.id), s = stock.get(c.id);
    return f && !utilises.has(c.id) && (!s || (!s.available && !s.threshold && !s.location && !s.roomId)) && telQueFourni(c, f); });
}
/* Rend ces modèles à la bibliothèque : ils quittent mon matériel, et restent disponibles. Renvoie leur nombre. */
function rangerInutilises() {
  const ids = new Set(inutilises().map(c => c.id));
  if (!ids.size) return 0;
  Store.commit('catalog', `${ids.size} modèle${ids.size > 1 ? 's' : ''} non utilisé${ids.size > 1 ? 's' : ''} rendu${ids.size > 1 ? 's' : ''} à la bibliothèque`, db => {
    db.catalog = db.catalog.filter(c => !ids.has(c.id)); db.stock = db.stock.filter(s => !ids.has(s.catalogId));
  });
  return ids.size;
}

export { ajouterAuMateriel, aPrendre, assurer, bibliotheque, fourni, inutilises, modeleConnu, parCategorie, prendre, rangerInutilises };
