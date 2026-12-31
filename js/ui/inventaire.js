/* Onglet Inventaire : tableau, filtres, tri, pagination, exports. */
import { CATEGORIES, COL, DEVICE_STATUS } from '../config.js';
import { $, clamp, csvCell, download, esc, fmtDate, norm, plural, today, typeOf } from '../utils.js';
import { ico } from '../icones.js';
import { Cache, Store } from '../store.js';
import { batLabel, catOf, locLabel, locOf } from '../services/requetes.js';
import { NET_CATS } from '../services/cablage.js';
import { search } from '../services/recherche.js';
import { Actions, Changes, Inputs, showTab, toast, UI, Views } from './socle.js';
import { goto } from './carto/carto.js';
import { opt } from './carto/fiches.js';
import { Mat } from './materiel/catalogue.js';

/* model : filtre sur un modèle du catalogue, posé depuis l'onglet Matériel (« Voir dans l'Inventaire ») */
const Inv = { q: '', group: '', type: '', bld: '', status: '', brand: '', model: '', sort: 'hostname', dir: 1, page: 0, built: false, PAGE: 100, filtres: false };
/* Colonnes, dans l'ordre d'affichage : le statut suit le nom, pour rester visible dans une fenêtre étroite.
   Chaque colonne porte la classe « c-<clé> » : css/style.css fixe sa largeur et retire les moins utiles quand la place manque. */
const INV_COLS = [
  ['type', 'Type'], ['hostname', 'Nom'], ['status', 'Statut'], ['brand', 'Marque'], ['model', 'Modèle'], ['loc', 'Emplacement'],
  ['ip', 'Adresse IP'], ['serial', 'N° de série'], ['firmware', 'Firmware'], ['installDate', 'Installé le'],
];
/* Nombre de filtres actifs, affiché sur le bouton « Filtres » du téléphone */
const invNbFiltres = () => [Inv.group, Inv.type, Inv.bld, Inv.status, Inv.brand, Inv.model].filter(Boolean).length;
/* Lignes de l'inventaire : équipements et baies */
function invRows() {
  return Cache.get('inv', () => {
    const row = (e, kind) => {
      const c = catOf(e), l = locOf(e.id);
      // Sans emplacement : un équipement qui n'est ni dans une baie ni dans une pièce (un équipement hors service n'en a plus : il n'est pas compté)
      return { id: e.id, kind, catId: c.id, cat: c.category, type: CATEGORIES[c.category].one, hostname: e.hostname || e.name, brand: c.brand, model: c.model, loc: locLabel(e.id), bld: l.building?.id || '', sansLieu: kind === 'device' && !l.room && e.status !== 'retired',
        serial: e.serial || '', ip: e.ip || '', mac: e.mac || '', firmware: e.firmware || '', installDate: e.installDate || '', status: e.status,
        text: norm([e.hostname || e.name, c.brand, c.model, c.ref, locLabel(e.id), e.serial, e.ip, e.mac, e.firmware, CATEGORIES[c.category].one, DEVICE_STATUS[e.status].label, e.notes].join(' ')) };
    };
    return [...Store.db.devices.filter(catOf).map(d => row(d, 'device')), ...Store.db.racks.filter(catOf).map(r => row(r, 'rack'))];
  });
}
const ipKey = ip => ip.split('.').map(n => n.padStart(3, '0')).join('.');
/* Groupes des compteurs du haut : plusieurs catégories ou plusieurs statuts à la fois */
const INV_GROUPS = {
  net: { label: 'Équipements réseau', test: r => NET_CATS.includes(r.cat) },
  watch: { label: 'À surveiller', test: r => r.status === 'fault' || r.status === 'maintenance' },
  sanslieu: { label: 'Sans emplacement', test: r => r.sansLieu },
};
function invFiltered() {
  const q = norm(Inv.q.trim()), grp = INV_GROUPS[Inv.group];
  const rows = invRows().filter(r => (!grp || grp.test(r)) && (!Inv.type || r.cat === Inv.type) && (!Inv.bld || r.bld === Inv.bld) && (!Inv.status || r.status === Inv.status) && (!Inv.brand || r.brand === Inv.brand) && (!Inv.model || r.catId === Inv.model) && (!q || r.text.includes(q)));
  const k = Inv.sort, vide = r => k !== 'status' && !r[k], val = r => k === 'ip' ? ipKey(r.ip) : k === 'status' ? DEVICE_STATUS[r.status].label : String(r[k]);
  // Une valeur absente (équipement sans adresse, sans numéro de série…) va en fin de liste, quel que soit le sens du tri
  return rows.sort((a, b) => (vide(a) - vide(b)) || (vide(a) ? 0 : val(a).localeCompare(val(b), 'fr', { numeric: true }) * Inv.dir) || a.hostname.localeCompare(b.hostname));
}
/* Compteurs de la vue d'ensemble. Un clic applique le filtre correspondant. */
function renderInvKpi() {
  const all = invRows(), n = f => all.filter(f).length;
  const noFilter = !Inv.group && !Inv.type && !Inv.status && !Inv.model;
  const cards = [
    // Le mot « Équipements » ne compte pas les baies, ici comme au tableau de bord : cette tuile-ci réunit les deux, et le dit
    { label: 'Tout l\'inventaire', v: all.length, tip: `${plural(Store.db.devices.length, 'équipement')} et ${plural(Store.db.racks.length, 'baie')}`, set: {}, on: noFilter },
    { label: 'Équipements réseau', v: n(INV_GROUPS.net.test), tip: 'Switchs, routeurs et pare-feu', set: { group: 'net' }, on: Inv.group === 'net' },
    { label: 'Switchs', v: n(r => r.cat === 'switch'), set: { type: 'switch' }, on: Inv.type === 'switch' },
    { label: 'Bornes Wi-Fi', v: n(r => r.cat === 'ap'), set: { type: 'ap' }, on: Inv.type === 'ap' },
    { label: 'Serveurs', v: n(r => r.cat === 'server'), set: { type: 'server' }, on: Inv.type === 'server' },
    { label: 'En service', v: n(r => r.status === 'active'), set: { status: 'active' }, on: Inv.status === 'active', color: COL.up },
    { label: 'À surveiller', v: n(INV_GROUPS.watch.test), tip: 'Équipements en panne ou en maintenance', set: { group: 'watch' }, on: Inv.group === 'watch', color: n(INV_GROUPS.watch.test) ? COL.serious : null },
    { label: 'Sans emplacement', v: n(INV_GROUPS.sanslieu.test), tip: 'Équipements dont l\'emplacement n\'est pas renseigné. Clic : les lister, pour les compléter.', set: { group: 'sanslieu' }, on: Inv.group === 'sanslieu', color: n(INV_GROUPS.sanslieu.test) ? COL.warn : null },
  ];
  $('#inv-kpi').innerHTML = cards.map(c => `<button class="ikpi ${c.on ? 'on' : ''}" data-act="inv-kpi" data-set='${JSON.stringify(c.set)}' data-tip="${esc(c.label)}|${esc(c.tip || 'Clic : filtrer la liste')}">
    <span class="l">${c.label}${c.color ? `<i style="background:${c.color}"></i>` : ''}</span><span class="v">${c.v}</span></button>`).join('');
}
Views.inv = {
  render() {
    const host = $('#tab-inv'), d = Store.db;
    const brands = [...new Set(invRows().map(r => r.brand))].sort(), cats = [...new Set(invRows().map(r => r.cat))];
    const sel = (name, label, opts) => `<select class="f" data-chg="inv-f" data-f="${name}" data-tip="Filtrer par ${label}"><option value="">${label} : tous</option>${opts}</select>`;
    if (!Inv.built) {
      // Import et exports concernent toute la liste : ils sont sur la ligne du titre, la barre du tableau reste aux filtres
      host.innerHTML = `<div class="inv"><div class="inv-over"><div class="inv-h inv-tete"><div class="onglet-titre"><b>Inventaire</b><small>Le matériel déployé, avec son statut : en service, à surveiller, hors service. Le stock est dans l'onglet Matériel.</small></div><span class="grow"></span>
        <button class="btn sm pri" data-act="inv-ajouter" data-tip="Ajouter un équipement|Choisir son modèle, puis son emplacement parmi les pièces et les baies de la carte">${ico('plus')}<span class="lb">Ajouter un équipement</span></button>
        <button class="btn sm" data-act="csv-import" data-tip="Import CSV|Ajouter des équipements ou des prises murales depuis un fichier, avec contrôle ligne par ligne">${ico('upload')}<span class="lb">Importer</span></button>
        <button class="btn sm" data-act="inv-csv" data-tip="Export CSV|Télécharger la vue filtrée (séparateur point-virgule, compatible Excel)">${ico('download')}<span class="lb">CSV</span></button>
        <button class="btn sm" data-act="inv-json" data-tip="Export JSON|Télécharger la vue filtrée">${ico('download')}<span class="lb">JSON</span></button></div><div class="inv-kpi" id="inv-kpi"></div></div>
        <div class="inv-card"><div class="inv-tools" id="inv-bar"></div><div id="inv-other"></div><div class="inv-table" id="inv-table"></div></div></div>`;
      Inv.built = true;
    }
    // Sur téléphone, les filtres, le tri et les exports (classe « f ») sont repliés derrière le bouton « Filtres »
    $('#inv-bar').classList.toggle('plie', !Inv.filtres);
    $('#inv-bar').innerHTML = `<div class="inv-h" style="margin:0">Liste des équipements</div>
      <div class="gsearch" style="margin:0">${ico('search')}<input type="search" id="inv-q" data-inp="inv-q" placeholder="Nom, IP, MAC, série, pièce…" value="${esc(Inv.q)}" style="width:100%;padding-left:30px" data-tip="Rechercher|Nom, adresse IP ou MAC, numéro de série, pièce, modèle, note"></div>
      <button class="btn seul-tel" data-act="inv-filtres" aria-expanded="${Inv.filtres}">${ico('filter')}Filtres<span id="inv-nf"></span></button>
      <select class="f seul-tel" data-chg="inv-tri" aria-label="Trier la liste">${INV_COLS.map(([k, l]) => `<option value="${k}" ${Inv.sort === k ? 'selected' : ''}>Trier : ${l}</option>`).join('')}</select>
      ${sel('type', 'Type', Object.keys(CATEGORIES).filter(k => cats.includes(k)).map(k => opt(k, CATEGORIES[k].one, Inv.type)).join(''))}
      ${sel('bld', 'Bâtiment', d.buildings.map(b => opt(b.id, batLabel(b), Inv.bld)).join(''))}
      ${sel('status', 'Statut', Object.entries(DEVICE_STATUS).map(([k, v]) => opt(k, v.label, Inv.status)).join(''))}
      ${sel('brand', 'Marque', brands.map(b => opt(b, b, Inv.brand)).join(''))}
      ${Inv.model && Store.idx.cat.has(Inv.model) ? `<button class="btn sm filtre-actif" data-act="inv-sans-modele" data-tip="Filtre : ce modèle seulement|Clic : retirer ce filtre">Modèle : ${esc(Store.idx.cat.get(Inv.model).model)}${ico('x')}</button>` : ''}
      <button class="btn ghost f" data-act="inv-reset" data-tip="Effacer tous les filtres">${ico('x')}<span class="lb">Effacer</span></button>
      <span class="grow"></span><span id="inv-pager" class="row"></span>`;
    renderInvTable();
  },
};
function renderInvTable() {
  const rows = invFiltered(), pages = Math.max(1, Math.ceil(rows.length / Inv.PAGE));
  Inv.page = clamp(Inv.page, 0, pages - 1);
  const from = Inv.page * Inv.PAGE, page = rows.slice(from, from + Inv.PAGE);
  renderInvKpi();
  $('#inv-pager').innerHTML = `<span class="muted" id="inv-count">${rows.length ? `${from + 1} – ${from + page.length} sur ${rows.length}` : '0 élément'}${INV_GROUPS[Inv.group] ? ` · ${INV_GROUPS[Inv.group].label}` : ''}</span>
    <button class="btn icon" data-act="inv-page" data-d="-1" ${Inv.page ? '' : 'disabled'} data-tip="Page précédente">${ico('chevr', 'flip')}</button><button class="btn icon" data-act="inv-page" data-d="1" ${Inv.page < pages - 1 ? '' : 'disabled'} data-tip="Page suivante">${ico('chevr')}</button>`;
  const nf = $('#inv-nf'); if (nf) nf.textContent = invNbFiltres() ? ` · ${invNbFiltres()}` : '';
  // Un texte trop long pour sa colonne est coupé (classe « tronc ») ; la bulle de la cellule le donne en entier
  const coupe = (cle, titre, texte, cls = '') => `<td class="c-${cle} ${cls}" data-tip="${titre}|${esc(texte) || '—'}"><span class="tronc">${esc(texte) || '—'}</span></td>`;
  // Aucun équipement du tout : l'écran le dit et propose de commencer, au lieu de parler de filtres
  const vide = invRows().length ? '<div class="empty">Aucun équipement ne correspond aux filtres.</div>'
    : `<div class="empty inv-vide"><b>L'inventaire est vide.</b><span>Ajoutez un premier équipement, ou importez une liste depuis un fichier.</span>
        <span class="btns"><button class="btn sm pri" data-act="inv-ajouter">${ico('plus')}Ajouter un équipement</button><button class="btn sm" data-act="csv-import">${ico('upload')}Importer</button></span></div>`;
  $('#inv-table').innerHTML = rows.length ? `<table class="it"><thead><tr>${INV_COLS.map(([k, l]) => `<th data-act="inv-sort" data-k="${k}" class="c-${k} ${Inv.sort === k ? 'on' : ''}">${l}<span class="so">${Inv.sort === k ? (Inv.dir > 0 ? '▲' : '▼') : '↕'}</span></th>`).join('')}<th class="c-acts"></th></tr></thead><tbody>
    ${page.map(r => `<tr tabindex="0" data-act="inv-go" data-id="${r.id}" data-tip="${esc(r.hostname)}|Clic : ouvrir dans la Cartographie">
      ${coupe('type', 'Type', r.type, 'muted')}
      <td class="c-hostname"><div class="nm"><span class="tile" style="color:${CATEGORIES[r.cat].color}">${ico(CATEGORIES[r.cat].icon)}</span><b>${esc(r.hostname)}</b></div></td>
      <td class="c-status"><span class="st2"><i style="background:${DEVICE_STATUS[r.status].color}"></i>${DEVICE_STATUS[r.status].label}</span></td>
      ${coupe('brand', 'Marque', r.brand)}${coupe('model', 'Modèle', r.model)}${coupe('loc', 'Emplacement', r.sansLieu ? 'Sans emplacement' : r.loc, r.sansLieu ? 'a-completer' : 'muted')}
      <td class="c-ip mono">${esc(r.ip) || '—'}</td>${coupe('serial', 'N° de série', r.serial, 'mono')}${coupe('firmware', 'Firmware', r.firmware)}<td class="c-installDate">${fmtDate(r.installDate)}</td>
      <td class="c-acts"><div class="acts"><button class="btn sm icon ghost" data-act="${r.kind === 'rack' ? 'rack-edit' : 'dev-edit'}" data-id="${r.id}" data-tip="Modifier">${ico('edit')}</button><button class="btn sm icon ghost" data-act="${r.kind === 'rack' ? 'rack-del' : r.status === 'retired' ? 'dev-restock' : 'dev-remove'}" data-id="${r.id}" data-tip="${r.status === 'retired' ? 'Remettre en stock' : 'Retirer'}">${ico(r.status === 'retired' ? 'box' : 'out')}</button></div></td></tr>`).join('')}</tbody></table>` : vide;
  // Autres résultats de la recherche : prises, ports, pièces
  const other = Inv.q.trim().length >= 2 ? search(Inv.q, 8).filter(g => !['Équipements', 'Baies', 'Catalogue'].includes(g.name)) : [];
  $('#inv-other').innerHTML = other.length ? `<div class="inv-other"><span class="sec-t">Autres résultats</span>${other.map(g => `<span class="muted">${g.name} (${g.total}) :</span>${g.items.map(i => `<span class="chip" style="cursor:pointer" data-act="go" data-id="${i.id}" data-tip="${esc(i.label)}|${esc(i.sub)}">${ico(i.icon)}${esc(i.label)}</span>`).join('')}`).join('')}</div>` : '';
}
Actions['inv-kpi'] = el => { Object.assign(Inv, { group: '', type: '', status: '', model: '', page: 0 }, JSON.parse(el.dataset.set)); Views.inv.render(); };
Inputs['inv-q'] = el => { Inv.q = el.value; Inv.page = 0; renderInvTable(); };
Changes['inv-f'] = el => { Inv[el.dataset.f] = el.value; if (el.dataset.f !== 'bld' && el.dataset.f !== 'brand') Inv.group = ''; Inv.page = 0; renderInvTable(); };
Actions['inv-reset'] = () => { Object.assign(Inv, { q: '', group: '', type: '', bld: '', status: '', brand: '', model: '', page: 0 }); Views.inv.render(); };
Actions['inv-sort'] = el => { const k = el.dataset.k; if (Inv.sort === k) Inv.dir = -Inv.dir; else { Inv.sort = k; Inv.dir = 1; } renderInvTable(); };
/* Téléphone : les titres de colonnes ne sont pas affichés, le tri se choisit dans une liste ; les filtres se déplient à la demande */
Changes['inv-tri'] = el => { Inv.sort = el.value; Inv.dir = 1; renderInvTable(); };
Actions['inv-filtres'] = () => { Inv.filtres = !Inv.filtres; Views.inv.render(); };
Actions['inv-page'] = el => { Inv.page += +el.dataset.d; renderInvTable(); $('#inv-table').scrollTop = 0; };
Actions['inv-go'] = el => goto(el.dataset.id);
/* Depuis la fiche d'un modèle, dans l'onglet Matériel : la liste de ses équipements */
Actions['mat-vers-inv'] = el => { Object.assign(Inv, { q: '', group: '', type: '', bld: '', status: '', brand: '', model: el.dataset.id, page: 0 }); UI.dirty.add('inv'); showTab('inv'); };
Actions['inv-sans-modele'] = () => { Inv.model = ''; Inv.page = 0; Views.inv.render(); };
/* Depuis une alerte du tableau de bord : la liste des équipements sans emplacement */
Actions['inv-sans-lieu'] = () => { Object.assign(Inv, { q: '', group: 'sanslieu', type: '', bld: '', status: '', brand: '', model: '', page: 0 }); UI.dirty.add('inv'); showTab('inv'); };
/* Ouvre un objet quelconque : Cartographie, ou onglet Matériel pour un modèle du catalogue */
Actions.go = el => { const id = el.dataset.id; if (typeOf(id) === 'catalog') { Mat.vue = 'materiel'; Mat.sel = id; Mat.cat = ''; Mat.rang = ''; UI.dirty.add('mat'); showTab('mat'); } else goto(id); };
const invExportRows = () => invFiltered().map(r => ({ type: r.type, nom: r.hostname, marque: r.brand, modele: r.model, emplacement: r.loc, numero_serie: r.serial, ip: r.ip, mac: r.mac, firmware: r.firmware, date_installation: r.installDate, statut: DEVICE_STATUS[r.status].label }));
Actions['inv-csv'] = () => {
  const rows = invExportRows(), cols = Object.keys(rows[0] || { type: '' }), q = csvCell;
  download(`netcarto-inventaire-${today()}.csv`, '﻿' + [cols.join(';'), ...rows.map(r => cols.map(c => q(r[c])).join(';'))].join('\r\n'), 'text/csv');
  toast(`${plural(rows.length, 'ligne')} exportée(s) en CSV`);
};
Actions['inv-json'] = () => { const rows = invExportRows(); download(`netcarto-inventaire-${today()}.json`, JSON.stringify(rows, null, 1)); toast(`${plural(rows.length, 'ligne')} exportée(s) en JSON`); };

export { Inv };
