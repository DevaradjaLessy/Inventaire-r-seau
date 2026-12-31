/* Onglet Matériel disponible : catalogue, fiche technique, aperçu 3D, stock. */
import { CATEGORIES, COL, PORT_KIND, sansHeritage } from '../../config.js';
import { $, csvCell, download, esc, fmtSpeed, norm, plural, today } from '../../utils.js';
import { ico } from '../../icones.js';
import { Store } from '../../store.js';
import { locLabel } from '../../services/requetes.js';
import { installedCount, stockMove, stockOf } from '../../services/installation.js';
import { bilanRangement, nonRange, pieceDe, piecesDeRangement, rangeDans, ranger, rangementDe, reperesDe } from '../../services/rangement.js';
import { ajouterAuMateriel, aPrendre, bibliotheque, fourni, inutilises, parCategorie, rangerInutilises } from '../../services/bibliotheque.js';
import { ajouterExemplaire, exemplairesDe, modifierExemplaire, rangementDeLExemplaire, retirerExemplaire, sansNumero } from '../../services/exemplaires.js';
import { openAdd } from '../carto/structure.js';
import { placeLibre } from '../../services/structure.js';
import { Viewer3D } from '../../3d/viewer.js';
import { Actions, Changes, Inputs, isMobile, lectureSeule, Modal, toast, undoAction, Views } from '../socle.js';
import { Views3D } from '../carto/carto.js';
import { dHead, kv, li, sec } from '../carto/fiches.js';

/* Montage d'un modèle → libellé. Le montage est un texte libre de la base : sans libellé connu, il est affiché tel quel. */
const MONTAGES = { rack: 'Baie 19"', ceiling: 'Plafond', desk: 'Bureau', wall: 'Mural', floor: 'Au sol', none: 'Consommable' };
sansHeritage(MONTAGES);

/* rang : filtre de la colonne de gauche — '' (tout), l'identifiant d'une pièce, 'aucun' (en stock, rangé nulle part) ou 'bas' (stock sous son seuil) */
/* vue : « materiel » (mon matériel : ce que j'ai choisi ou créé) ou « biblio » (la bibliothèque : les modèles fournis avec NetCarto).
   bibSel : le modèle de la bibliothèque dont la fiche est montrée ; bibOuvertes : les catégories dépliées de la bibliothèque. */
const Mat = { cat: '', rang: '', sel: null, q: '', built: false, shown: '', vue: 'materiel', bibSel: null, bibOuvertes: new Set() };
const stockChip = c => { const s = stockOf(c.id), low = s.threshold > 0 && s.available <= s.threshold; return `<span class="chip" style="${low ? `border-color:${s.available ? COL.warn : COL.serious}` : ''}" data-tip="${low ? (s.available ? 'Stock bas' : 'Stock épuisé') : 'Stock disponible'}|Seuil d'alerte : ${s.threshold}">${low ? `<span style="color:${s.available ? COL.warn : COL.serious};display:flex">${ico('alert')}</span>` : ''}${s.available} en stock</span>`; };
Views.mat = {
  render() {
    const host = $('#tab-mat'), d = Store.db;
    if (!Mat.built) {
      host.innerHTML = `<div class="mat"><aside class="mat-cats" id="mat-cats"></aside>
        <div class="mat-main"><div class="onglet-titre mat-titre"><b>Matériel</b><small>Le stock : le matériel non utilisé qui nous reste, par modèle du catalogue. Le matériel déployé est dans l'onglet Inventaire.</small></div><div class="inv-bar"><div class="gsearch" style="margin:0;max-width:320px">${ico('search')}<input type="search" data-inp="mat-q" placeholder="Filtrer les modèles…" style="width:100%;padding-left:30px"></div><span class="grow"></span><span class="muted" id="mat-count"></span><button class="btn" data-act="mat-csv" data-tip="Feuille de stock|Télécharger la liste affichée : stock, seuil et rangement de chaque modèle (CSV, compatible Excel)">${ico('download')}<span class="lb">CSV</span></button><button class="btn pri" data-act="model-new">${ico('plus')}Nouveau modèle</button></div><div class="mat-grid" id="mat-grid"></div></div>
        <aside class="mat-side"><div class="mat-prev"><div id="mat-3d"></div></div><div id="mat-info"></div></aside></div>`;
      Mat.built = true;
      Views3D.preview = new Viewer3D($('#mat-3d'));
    }
    if (!Mat.sel || !Store.idx.cat.has(Mat.sel)) Mat.sel = d.catalog[0]?.id || null;
    if (Mat.bibSel && !fourni(Mat.bibSel)) Mat.bibSel = null;
    // Les catégories suivent mon matériel : seules celles qui ont au moins un modèle chez moi s'affichent
    const n = k => d.catalog.filter(c => c.category === k).length, mien = Mat.vue === 'materiel';
    if (Mat.cat && !n(Mat.cat)) Mat.cat = '';
    // Une base d'avant la bibliothèque affiche des modèles fournis dont on ne se sert pas : on propose de les y ranger (pas dans la démonstration)
    // À partir de cinq : quelques modèles que l'on vient de prendre ne sont pas « à ranger »
    const nonUtilises = d.meta.demo ? 0 : inutilises().length, aRanger = nonUtilises >= 5 ? nonUtilises : 0;
    $('#mat-cats').innerHTML = `<div class="sec-t" style="padding:12px 12px 6px">Mon matériel</div>
      <div class="li ${mien && Mat.cat === '' ? 'on' : ''}" data-act="mat-cat" data-c="">${ico('box')}<span>Tout mon matériel</span><small>${d.catalog.length}</small></div>
      ${Object.entries(CATEGORIES).filter(([k]) => n(k)).map(([k, v]) => `<div class="li ${mien && Mat.cat === k ? 'on' : ''}" data-act="mat-cat" data-c="${k}">${ico(v.icon)}<span>${v.label}</span><small>${n(k)}</small></div>`).join('')}${rangements()}
      <div class="sec-t" style="padding:16px 12px 6px">Bibliothèque</div>
      <div class="li ${mien ? '' : 'on'}" data-act="mat-biblio" data-tip="Bibliothèque|Les modèles fournis avec NetCarto, rangés par catégorie. Prenez ceux dont vous avez besoin : ils entrent dans votre matériel.">${ico('cube')}<span>Modèles fournis</span><small>${aPrendre().length}</small></div>
      ${aRanger ? `<div class="li" data-act="bib-ranger" data-tip="Ranger dans la bibliothèque|${plural(aRanger, 'modèle fourni')} de votre matériel ${aRanger > 1 ? 'ne servent' : 'ne sert'} à rien : ni stock, ni équipement. Les ranger allège la liste ; ils restent disponibles dans la bibliothèque.">${ico('undo')}<span>Ranger ${aRanger} non utilisé${aRanger > 1 ? 's' : ''}</span></div>` : ''}`;
    renderMatGrid(); renderMatInfo();
  },
};
/* Liste « Rangement » de la colonne de gauche : les pièces qui contiennent du stock, et ce qui n'est rangé nulle part */
/* Un stock est bas quand il a un seuil et qu'il l'a atteint : même définition que l'alerte du tableau de bord */
const stockBas = catId => { const s = stockOf(catId); return s.threshold > 0 && s.available <= s.threshold; };
function rangements() {
  const b = bilanRangement(), bas = Store.db.catalog.filter(c => stockBas(c.id)).length;
  if (Mat.rang && !['aucun', 'bas'].includes(Mat.rang) && !b.pieces.some(p => p.id === Mat.rang)) Mat.rang = '';
  if (Mat.rang === 'bas' && !bas) Mat.rang = '';
  const ligne = (r, icone, nom, n, bulle) => `<div class="li ${Mat.rang === r ? 'on' : ''}" data-act="mat-rang" data-r="${r}" data-tip="${bulle}">${ico(icone)}<span>${esc(nom)}</span><small>${n}</small></div>`;
  return (b.pieces.length || b.nonRange ? `<div class="sec-t" style="padding:16px 12px 6px">Rangement</div>
    ${b.pieces.map(p => ligne(p.id, 'room', p.nom, p.n, `${esc(p.nom)}|Voir le stock rangé dans cette pièce`)).join('')}
    ${b.nonRange ? ligne('aucun', 'locate', 'Non rangé', b.nonRange, 'Non rangé|Modèles en stock dont la pièce de rangement n\'est pas indiquée') : ''}` : '')
    + (bas ? `<div class="sec-t" style="padding:16px 12px 6px">À réapprovisionner</div>${ligne('bas', 'alert', 'Stock bas', bas, 'Stock bas|Modèles dont le stock a atteint son seuil d\'alerte, épuisés compris')}` : '');
}
const carte = c => { const cc = CATEGORIES[c.category], inst = installedCount(c.id), ou = rangementDe(c.id);
  return `<div class="mcard ${Mat.sel === c.id ? 'on' : ''}" data-act="mat-sel" data-id="${c.id}">
      <div class="row"><div class="dico" style="color:${cc.color}">${ico(cc.icon)}</div><div style="min-width:0"><div class="muted" style="font-size:11.5px">${esc(c.brand)} · ${cc.one}</div><b>${esc(c.model)}</b></div></div>
      <div class="muted" style="font-size:12px;min-height:34px">${esc(c.description)}</div>
      <div class="row wrap" style="gap:5px">${stockChip(c)}${c.mount !== 'none' ? `<span class="chip">${inst} installé${inst > 1 ? 's' : ''}</span>` : ''}${c.heightU && c.mount === 'rack' ? `<span class="chip">${c.heightU} U</span>` : ''}</div>
      ${ou ? `<div class="rangement" data-tip="Rangé ici|${esc(ou)}">${ico('room')}<span>${esc(ou)}</span></div>` : ''}</div>`; };
/* Les modèles affichés : catégorie, filtre de gauche et recherche. La feuille de stock exporte cette même liste. */
function listeAffichee() {
  const q = norm(Mat.q);
  return Store.db.catalog.filter(c => (!Mat.cat || c.category === Mat.cat) && (!Mat.rang || (Mat.rang === 'aucun' ? nonRange(c.id) : Mat.rang === 'bas' ? stockBas(c.id) : rangeDans(c.id, Mat.rang)))
    && (!q || norm(`${c.brand} ${c.model} ${c.ref} ${CATEGORIES[c.category].label} ${rangementDe(c.id)} ${exemplairesDe(c.id).map(u => `${u.serial} ${rangementDeLExemplaire(u)}`).join(' ')}`).includes(q)));
}
/* --- La bibliothèque : les modèles fournis avec NetCarto, par catégorie, à déplier comme une arborescence --- */
const texteDuModele = c => norm(`${c.brand} ${c.model} ${c.ref} ${CATEGORIES[c.category].label} ${c.description}`);
function renderBiblio() {
  const q = norm(Mat.q), miens = new Set(Store.db.catalog.map(c => c.id));
  const groupes = parCategorie(bibliotheque().filter(c => !q || texteDuModele(c).includes(q)));
  $('#mat-count').textContent = `${plural(groupes.reduce((s, [, l]) => s + l.length, 0), 'modèle')} dans la bibliothèque`;
  const carteBib = c => { const cc = CATEGORIES[c.category];
    return `<div class="mcard bib ${Mat.bibSel === c.id ? 'on' : ''}" data-act="bib-sel" data-id="${c.id}">
      <div class="row"><div class="dico" style="color:${cc.color}">${ico(cc.icon)}</div><div style="min-width:0"><div class="muted" style="font-size:11.5px">${esc(c.brand)} · ${cc.one}</div><b>${esc(c.model)}</b></div></div>
      <div class="muted" style="font-size:12px;min-height:34px">${esc(c.description)}</div>
      <div class="row wrap" style="gap:5px">${miens.has(c.id) ? `<span class="chip pris">${ico('check')}Dans mon matériel</span>`
        : `<button class="btn sm pri" data-act="bib-ajouter" data-id="${c.id}" data-tip="Ajouter à mon matériel|Le modèle entre dans votre matériel, avec un stock à zéro">${ico('plus')}Ajouter</button>`}${c.heightU && c.mount === 'rack' ? `<span class="chip">${c.heightU} U</span>` : ''}</div></div>`; };
  $('#mat-grid').innerHTML = `<div class="bib-intro">Les modèles fournis avec NetCarto. Ouvrez une catégorie, puis ajoutez à votre matériel ceux dont vous avez besoin. Un modèle qui n'est pas ici se crée par « Nouveau modèle ».</div>`
    + (groupes.map(([k, l]) => { const ouvert = !!q || Mat.bibOuvertes.has(k), restants = l.filter(c => !miens.has(c.id)).length, pris = l.length - restants;
      return `<div class="bib-cat ${ouvert ? 'ouvert' : ''}" data-act="bib-cat" data-c="${k}">${ico(ouvert ? 'chevd' : 'chevr')}<span class="bib-ico" style="color:${CATEGORIES[k].color}">${ico(CATEGORIES[k].icon)}</span><b>${CATEGORIES[k].label}</b><small>${plural(l.length, 'modèle')}${pris ? ` · ${pris} dans mon matériel` : ''}</small><span class="grow"></span>${restants && ouvert ? `<button class="btn sm" data-act="bib-tout" data-c="${k}" data-tip="Tout ajouter|Ajouter à mon matériel les ${restants} modèles de cette catégorie qui n'y sont pas">${ico('plus')}Tout ajouter</button>` : ''}</div>${ouvert ? l.map(carteBib).join('') : ''}`; }).join('')
      || '<div class="empty">Aucun modèle de la bibliothèque ne correspond.</div>');
}
function renderMatGrid() {
  if (Mat.vue === 'biblio') { renderBiblio(); return; }
  const list = listeAffichee();
  $('#mat-count').textContent = plural(list.length, 'modèle');
  // Dans une pièce : les modèles se regroupent par repère, comme sur les étagères
  const groupes = new Map();
  if (Mat.rang && !['aucun', 'bas'].includes(Mat.rang)) for (const c of list) { const k = stockOf(c.id).location || ''; if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(c); }
  const parRepere = [...groupes].sort((a, b) => (!a[0]) - (!b[0]) || a[0].localeCompare(b[0], 'fr', { numeric: true, sensitivity: 'base' }));
  $('#mat-grid').innerHTML = (parRepere.length ? parRepere.map(([k, l]) => `<div class="mat-groupe">${ico('box')}<b>${esc(k || 'Sans repère')}</b><small>${plural(l.length, 'modèle')}</small></div>${l.map(carte).join('')}`).join('') : list.map(carte).join(''))
    || (Store.db.catalog.length ? `<div class="empty">${Mat.rang === 'aucun' ? 'Tout le stock est rangé.' : 'Aucun modèle'}</div>`
      // Mon matériel est vide : on y met ce dont on a besoin, depuis la bibliothèque ou par un modèle à soi
      : `<div class="empty mat-vide"><b>Votre matériel est vide.</b><span>Prenez dans la bibliothèque les modèles dont vous avez besoin : switchs, bornes, baies, prises… Ils s'ajoutent ici, avec leur stock.</span>
          <div class="btns"><button class="btn pri" data-act="mat-biblio">${ico('cube')}Ouvrir la bibliothèque</button></div></div>`);
}
/* Exemplaires identifiés d'un modèle : sous le compteur du stock, ceux dont on connaît le numéro de série.
   Chacun a son rangement et sa note ; il n'y en a jamais plus que le stock. Les consommables n'en ont pas. */
function exemplaires(c, s) {
  const liste = exemplairesDe(c.id), reste = sansNumero(c.id);
  const ligne = u => `<div class="exemplaire"><div class="ex-id"><b class="mono">${esc(u.serial)}</b>
      <span class="acts"><button class="btn sm icon ghost" data-act="ex-modifier" data-id="${u.id}" data-tip="Modifier|Numéro de série, rangement et note de cet exemplaire">${ico('edit')}</button><button class="btn sm icon ghost" data-act="ex-retirer" data-id="${u.id}" data-tip="Retirer|Cet exemplaire sort du stock, ou seul son numéro est retiré">${ico('x')}</button></span></div>
      <div class="ex-ou">${rangementDeLExemplaire(u) ? `${ico('room')}<span>${esc(rangementDeLExemplaire(u))}</span>` : '<span class="a-completer">Non rangé</span>'}</div>${u.note ? `<div class="ex-note">${esc(u.note)}</div>` : ''}</div>`;
  return sec(`Exemplaires identifiés (${liste.length} sur ${s.available})`, `<p class="muted" style="margin:0 0 8px">${liste.length
      ? `${s.available} en stock, dont ${liste.length} identifié${liste.length > 1 ? 's' : ''} par ${liste.length > 1 ? 'leur' : 'son'} numéro de série${reste ? ` et ${reste} sans numéro` : ''}.`
      : 'Aucun numéro de série noté. Un exemplaire identifié garde son numéro quand il est installé, et quand il revient en stock.'}</p>
    ${liste.map(ligne).join('')}
    <div class="btns" style="margin-top:8px"><button class="btn sm" data-act="ex-ajouter" data-id="${c.id}" data-tip="Ajouter un exemplaire|Noter le numéro de série d'un exemplaire de réserve, et où il est rangé">${ico('plus')}Ajouter un exemplaire</button></div>`);
}
/* Fenêtre d'un exemplaire : son numéro de série, son rangement, sa note */
function fenetreExemplaire(c, u) {
  const s = stockOf(c.id), p = piecesDeRangement(), reste = sansNumero(c.id), piece = u ? u.roomId : s.roomId, opt = x => `<option value="${x.id}" ${piece === x.id ? 'selected' : ''}>${esc(x.chemin)}</option>`;
  Modal.open({ title: u ? `Exemplaire ${esc(u.serial)}` : `Ajouter un exemplaire — ${esc(c.model)}`, ok: u ? 'Enregistrer' : 'Ajouter',
    body: `<div class="form-grid">
      <label class="f full"><span>N° de série</span><input type="text" class="mono" name="serial" maxlength="64" value="${esc(u?.serial || '')}" autofocus></label>
      <label class="f full"><span>Rangé dans</span><select name="roomId"><option value="">— Non rangé —</option>${p.stockage.length ? `<optgroup label="Pièces de stockage">${p.stockage.map(opt).join('')}</optgroup>` : ''}${p.autres.length ? `<optgroup label="Autres pièces">${p.autres.map(opt).join('')}</optgroup>` : ''}</select></label>
      <label class="f full"><span>Repère</span><input type="text" name="location" maxlength="120" list="reperes-exemplaire" value="${esc(u ? u.location : s.location)}" placeholder="Armoire 1 › Étagère 2"><datalist id="reperes-exemplaire">${reperesDe(piece).map(r => `<option value="${esc(r)}"></option>`).join('')}</datalist></label>
      <label class="f full"><span>Note (facultatif)</span><input type="text" name="note" maxlength="300" value="${esc(u?.note || '')}" placeholder="Garantie, provenance, état…"></label></div>
      ${u ? '' : `<div style="margin-top:12px"><label class="row" style="margin-bottom:8px"><input type="radio" name="mode" value="nouveau" ${reste ? '' : 'checked'}> <span><b>C'est un nouvel exemplaire</b> — le stock passe de ${s.available} à ${s.available + 1}</span></label>
        <label class="row"><input type="radio" name="mode" value="deja" ${reste ? 'checked' : 'disabled'}> <span><b>Il est déjà compté dans le stock</b> — ${reste ? `${reste} exemplaire${reste > 1 ? 's' : ''} sans numéro : le stock reste à ${s.available}` : 'tous les exemplaires en stock ont déjà leur numéro'}</span></label></div>`}`,
    onOk(v) {
      const champs = { serial: v.serial, roomId: v.roomId || null, location: v.location, note: v.note };
      if (u) { modifierExemplaire(u.id, champs); toast('Exemplaire mis à jour', 'ok', undoAction); return true; }
      const nouveau = $('#modal-root input[name=mode]:checked')?.value !== 'deja';
      ajouterExemplaire(c.id, champs, nouveau); toast(nouveau ? 'Exemplaire ajouté au stock' : 'Exemplaire identifié', 'ok', undoAction); return true;
    } });
}
Actions['ex-ajouter'] = el => fenetreExemplaire(Store.idx.cat.get(el.dataset.id), null);
Actions['ex-modifier'] = el => { const u = Store.db.units.find(x => x.id === el.dataset.id); if (u) fenetreExemplaire(Store.idx.cat.get(u.catalogId), u); };
Actions['ex-retirer'] = el => {
  const u = Store.db.units.find(x => x.id === el.dataset.id); if (!u) return;
  Modal.open({ title: `Retirer l'exemplaire ${esc(u.serial)}`, ok: 'Retirer', okClass: 'danger',
    body: `<label class="row" style="margin-bottom:8px"><input type="radio" name="mode" value="sortir" checked> <span><b>Il sort du stock</b> — vendu, rendu, perdu : le stock baisse de 1</span></label>
      <label class="row"><input type="radio" name="mode" value="oublier"> <span><b>Retirer seulement son numéro</b> — il reste en stock, sans numéro de série</span></label>
      <p class="muted" style="margin:12px 0 0">Dans les deux cas, le journal garde son numéro de série. Pour l'installer, utilisez « Installer ».</p>`,
    onOk() { const mode = $('#modal-root input[name=mode]:checked').value; retirerExemplaire(u.id, mode); toast(mode === 'sortir' ? 'Exemplaire sorti du stock' : 'Numéro de série retiré', 'ok', undoAction); return true; } });
};
/* Champs « Rangé dans » et « Repère » de la fiche d'un modèle */
function champsRangement(c, s) {
  const p = piecesDeRangement(), piece = pieceDe(s), opt = x => `<option value="${x.id}" ${piece?.id === x.id ? 'selected' : ''}>${esc(x.chemin)}</option>`;
  return `<label>Rangé dans</label><div class="rangement-choix"><select data-chg="stock-piece" data-id="${c.id}" ${p.stockage.length + p.autres.length && !lectureSeule() ? '' : 'disabled'}><option value="">${p.stockage.length + p.autres.length ? '— Non rangé —' : 'Aucune pièce sur la carte'}</option>
      ${p.stockage.length ? `<optgroup label="Pièces de stockage">${p.stockage.map(opt).join('')}</optgroup>` : ''}${p.autres.length ? `<optgroup label="Autres pièces">${p.autres.map(opt).join('')}</optgroup>` : ''}</select>
      ${piece ? `<button class="btn sm icon ghost" data-act="go" data-id="${piece.id}" data-tip="Voir la pièce|L'ouvrir dans la Cartographie">${ico('locate')}</button>` : `<button class="btn sm icon ghost" data-act="stock-creer-piece" data-id="${c.id}" data-tip="Créer la pièce|Si la pièce de rangement n'est pas encore sur la carte">${ico('plus')}</button>`}</div>
    <label>Repère</label><input type="text" maxlength="120" list="reperes-connus" data-chg="stock-repere" data-id="${c.id}" value="${esc(s.location)}" ${lectureSeule() ? 'disabled' : ''} placeholder="${lectureSeule() ? '' : 'Armoire 1 › Étagère 2'}" data-tip="Repère de rangement|Armoire, étagère, boîte… Séparez les niveaux par « > ». Facultatif.">
    <datalist id="reperes-connus">${reperesDe(piece?.id).map(r => `<option value="${esc(r)}"></option>`).join('')}</datalist>`;
}
const portSummary = c => (c.ports || []).map(g => `${g.names ? g.names.length : g.count} × ${PORT_KIND[g.kind]} ${fmtSpeed(g.speed)}${g.poe ? ' PoE' : ''}`).join(', ');
const ficheTechnique = c => sec('Fiche technique', kv([c.ports?.length ? ['Ports', esc(portSummary(c))] : null, c.poeBudgetW ? ['Budget PoE', `${c.poeBudgetW} W`] : null, c.poeDrawW ? ['Consommation PoE', `${c.poeDrawW} W`] : null,
  c.heightU ? ['Hauteur', `${c.heightU} U`] : null, c.powerW ? ['Puissance', `${c.powerW} W`] : null, c.firmware ? ['Firmware', esc(c.firmware)] : null, ['Montage', MONTAGES[c.mount] || esc(c.mount)],
  ...Object.entries(c.specs || {}).map(([k, v]) => [esc(k), esc(v)])]) + (c.description ? `<p class="muted" style="margin:10px 0 0">${esc(c.description)}</p>` : ''));
/* Fiche d'un modèle de la bibliothèque : son aperçu, sa fiche technique, et le bouton qui le fait entrer dans mon matériel */
function infoBiblio() {
  const c = fourni(Mat.bibSel), host = $('#mat-info');
  if (!c) { host.innerHTML = '<div class="empty">Ouvrez une catégorie, puis choisissez un modèle pour voir sa fiche.</div>'; return; }
  const key = JSON.stringify(['bib', c.id]);
  if (Mat.shown !== key) { Mat.shown = key; Views3D.preview.showObject(c); }
  const cc = CATEGORIES[c.category], pris = Store.idx.cat.has(c.id);
  host.innerHTML = dHead(cc.icon, c.model, `${esc(c.brand)} · ${cc.one} · réf. ${esc(c.ref)}`)
    + sec('', pris ? `<p class="muted" style="margin:0 0 8px">Ce modèle est déjà dans votre matériel.</p><div class="btns"><button class="btn sm" data-act="bib-voir" data-id="${c.id}">${ico('box')}Voir dans mon matériel</button></div>`
      : `<div class="btns"><button class="btn sm pri" data-act="bib-ajouter" data-id="${c.id}" data-tip="Ajouter à mon matériel|Le modèle entre dans votre matériel, avec un stock à zéro">${ico('plus')}Ajouter à mon matériel</button></div>`)
    + ficheTechnique(c);
}
function renderMatInfo() {
  if (Mat.vue === 'biblio') { infoBiblio(); return; }
  const c = Store.idx.cat.get(Mat.sel), host = $('#mat-info');
  if (!c) { host.innerHTML = `<div class="empty">${Store.db.catalog.length ? 'Sélectionnez un modèle.' : 'Aucun modèle pour l\'instant.'}</div>`; return; }
  const key = JSON.stringify([c.id, c.template, c.heightU, c.ports, c.visual]);
  if (Mat.shown !== key) { Mat.shown = key; Views3D.preview.showObject(c); }
  const s = stockOf(c.id), cc = CATEGORIES[c.category], inst = Store.idx.devByCat.get(c.id) || [], consumable = c.mount === 'none';
  host.innerHTML = dHead(cc.icon, c.model, `${esc(c.brand)} · ${cc.one} · réf. ${esc(c.ref)}`) +
    sec('', `<div class="btns">${consumable ? `<button class="btn sm pri" data-act="stock-out" data-id="${c.id}" ${s.available ? '' : 'disabled'}>${ico('out')}Sortie de stock</button>` : `<button class="btn sm pri" data-act="install" data-cat="${c.id}" ${s.available ? '' : 'disabled'} data-tip="Installer|${s.available ? 'Choisir l\'emplacement dans la Cartographie' : 'Stock épuisé'}">${ico('plus')}Installer</button>`}
      <button class="btn sm" data-act="model-edit" data-id="${c.id}">${ico('edit')}Modifier</button><button class="btn sm danger" data-act="model-del" data-id="${c.id}">${ico('trash')}Supprimer</button></div>`) +
    sec('Stock', `<div class="fld"><label>Disponible</label><div class="row"><button class="btn sm icon" data-act="stock-adj" data-id="${c.id}" data-d="-1" data-tip="Retirer une unité du stock" ${s.available ? '' : 'disabled'}>${ico('minus')}</button><b style="min-width:34px;text-align:center;font-size:15px">${s.available}</b><button class="btn sm icon" data-act="stock-adj" data-id="${c.id}" data-d="1" data-tip="Ajouter une unité au stock">${ico('plus')}</button>${s.threshold > 0 && s.available <= s.threshold ? `<span class="st"><span style="color:${COL.warn};display:flex">${ico('alert')}</span>Stock bas</span>` : ''}</div>
      <label>Installé</label><div class="ro"><b>${installedCount(c.id)}</b></div>
      <label>Seuil d'alerte</label><input type="number" min="0" data-chg="stock-f" data-id="${c.id}" data-f="threshold" value="${s.threshold}" ${lectureSeule() ? 'disabled' : ''}>
      ${champsRangement(c, s)}</div>`) +
    (consumable ? '' : exemplaires(c, s)) +
    ficheTechnique(c) +
    (inst.length ? sec(`Installés (${inst.length})`, inst.slice(0, 12).map(x => li(x.id, x.hostname || x.name, esc(locLabel(x.id, { short: true })))).join('') + (inst.length > 12 ? `<div class="dim" style="padding:4px 7px">… et ${inst.length - 12} autres</div>` : '')
      + `<div class="btns" style="margin-top:8px"><button class="btn sm" data-act="mat-vers-inv" data-id="${c.id}" data-tip="Voir dans l'Inventaire|La liste des équipements de ce modèle, avec leurs filtres et leurs exports">${ico('list')}Voir dans l'Inventaire</button></div>`) : '');
}
Inputs['mat-q'] = el => { Mat.q = el.value; renderMatGrid(); };
Actions['mat-cat'] = el => { Mat.vue = 'materiel'; Mat.cat = el.dataset.c; Views.mat.render(); };
/* --- Bibliothèque --- */
Actions['mat-biblio'] = () => { Mat.vue = 'biblio'; Views.mat.render(); };
Actions['bib-cat'] = el => { const k = el.dataset.c; if (Mat.bibOuvertes.has(k)) Mat.bibOuvertes.delete(k); else Mat.bibOuvertes.add(k); renderMatGrid(); };
Actions['bib-sel'] = el => { Mat.bibSel = el.dataset.id; renderMatGrid(); renderMatInfo(); if (isMobile()) $('.mat-side').scrollIntoView({ behavior: 'smooth' }); };
Actions['bib-ajouter'] = el => { const c = fourni(el.dataset.id); if (!c || !ajouterAuMateriel([c.id]).length) return; Mat.bibSel = c.id; Mat.sel = c.id; toast(`${c.brand} ${c.model} ajouté à votre matériel`, 'ok', undoAction); };
Actions['bib-tout'] = el => { const k = el.dataset.c, q = norm(Mat.q), n = ajouterAuMateriel(bibliotheque().filter(c => c.category === k && (!q || texteDuModele(c).includes(q))).map(c => c.id)).length; if (n) toast(`${plural(n, 'modèle')} ajouté${n > 1 ? 's' : ''} à votre matériel`, 'ok', undoAction); };
Actions['bib-voir'] = el => { Mat.vue = 'materiel'; Mat.cat = ''; Mat.rang = ''; Mat.q = ''; const q = $('[data-inp=mat-q]'); if (q) q.value = ''; Mat.sel = el.dataset.id; Views.mat.render(); };
Actions['bib-ranger'] = () => { const l = inutilises(); if (!l.length) return;
  Modal.confirm('Ranger les modèles non utilisés', `${plural(l.length, 'modèle fourni')} de votre matériel ${l.length > 1 ? 'n\'ont' : 'n\'a'} ni stock, ni équipement, ni rangement, et ${l.length > 1 ? 'sont restés tels' : 'est resté tel'} que NetCarto ${l.length > 1 ? 'les' : 'le'} fournit.<br><span class="muted">${l.length > 1 ? 'Ils quittent' : 'Il quitte'} votre matériel et ${l.length > 1 ? 'restent disponibles' : 'reste disponible'} dans la bibliothèque. Rien d'autre ne change, et l'opération s'annule.</span>`,
    () => { const n = rangerInutilises(); toast(`${plural(n, 'modèle')} rangé${n > 1 ? 's' : ''} dans la bibliothèque`, 'ok', undoAction); return true; }, 'Ranger'); };
/* Feuille de stock : une ligne par modèle affiché. Chaque valeur passe par csvCell (un tableur ne doit pas l'exécuter comme une formule). */
Actions['mat-csv'] = () => {
  const lignes = listeAffichee().map(c => { const s = stockOf(c.id), p = pieceDe(s);
    return [CATEGORIES[c.category].one, c.brand, c.model, c.ref, s.available, c.mount === 'none' ? '' : installedCount(c.id), s.threshold, p ? locLabel(p.id) : '', s.location, exemplairesDe(c.id).map(u => u.serial).join(', ')]; });
  download(`netcarto-stock-${today()}.csv`, '\uFEFF' + ['categorie;marque;modele;reference;en_stock;installes;seuil;piece;repere;numeros_de_serie', ...lignes.map(l => l.map(csvCell).join(';'))].join('\r\n'), 'text/csv');
  toast(`${plural(lignes.length, 'modèle')} exporté(s) en CSV`);
};
Actions['mat-rang'] = el => { Mat.vue = 'materiel'; Mat.rang = Mat.rang === el.dataset.r ? '' : el.dataset.r; Views.mat.render(); };
Changes['stock-piece'] = el => ranger(el.dataset.id, { roomId: el.value || null });
Changes['stock-repere'] = el => ranger(el.dataset.id, { location: el.value });
/* La pièce de rangement n'est pas encore sur la carte : on la crée d'ici (type Stockage), et le stock y est rangé aussitôt */
Actions['stock-creer-piece'] = el => {
  const catId = el.dataset.id, creer = etage => openAdd('room', etage, { type: 'storage', ...placeLibre(etage) }, id => { ranger(catId, { roomId: id }); toast('Pièce créée, stock rangé', 'ok'); });
  if (!Store.db.floors.length) throw new Error('Aucun étage sur la carte : créez d\'abord un site, un bâtiment et un étage dans la Cartographie.');
  // Seuls les étages où il reste de la place sont proposés : la fenêtre s'ouvre avec une position qui convient
  const etages = Store.db.floors.filter(f => placeLibre(f.id));
  if (!etages.length) throw new Error('Aucun étage n\'a de place libre pour une nouvelle pièce. Agrandissez un étage ou réduisez une pièce dans la Cartographie, puis recommencez.');
  if (etages.length === 1) return creer(etages[0].id);
  Modal.open({ title: 'Créer la pièce de rangement', ok: 'Continuer', body: `<label class="f"><span>Étage de la pièce</span><select name="etage" autofocus>${etages.map(f => `<option value="${f.id}">${esc(locLabel(f.id))}</option>`).join('')}</select></label>
      ${etages.length < Store.db.floors.length ? '<p class="muted" style="margin:8px 0 0">Les étages entièrement occupés ne sont pas proposés.</p>' : ''}`,
    onOk(v) { setTimeout(() => creer(v.etage), 0); } });
};
Actions['mat-sel'] = el => { Mat.vue = 'materiel'; Mat.sel = el.dataset.id; renderMatGrid(); renderMatInfo(); if (isMobile()) $('.mat-side').scrollIntoView({ behavior: 'smooth' }); };
Actions['stock-adj'] = el => stockMove(el.dataset.id, +el.dataset.d, 'ajustement manuel');
Changes['stock-f'] = el => {
  // La valeur n'est pas arrondie : un seuil à virgule est refusé par le contrôle des données, avec un message (audit d'exploitation, M08)
  const c = Store.idx.cat.get(el.dataset.id), v = Math.max(0, +el.value || 0);
  Store.commit('stock', `Stock de ${c.model} : seuil d'alerte → ${v}`, db => { let s = db.stock.find(x => x.catalogId === c.id); if (!s) { s = { catalogId: c.id, available: 0, threshold: 0, location: '', roomId: null }; db.stock.push(s); } s.threshold = v; }, c.id);
};
Actions['stock-out'] = el => {
  const c = Store.idx.cat.get(el.dataset.id), s = stockOf(c.id);
  Modal.open({ title: `Sortie de stock — ${esc(c.model)}`, ok: 'Sortir du stock',
    body: `<div class="form-grid"><label class="f"><span>Quantité (disponible : ${s.available})</span><input type="number" name="qty" min="1" max="${s.available}" value="1" autofocus></label><label class="f"><span>Motif</span><input type="text" name="reason" placeholder="Ex. : brassage baie A1"></label></div>`,
    onOk(v) { if (!(v.qty >= 1)) throw new Error('Quantité invalide.'); stockMove(c.id, -Math.floor(v.qty), v.reason); toast('Sortie de stock enregistrée', 'ok', undoAction); return true; } });
};

export { Mat, portSummary };
