/* Cartographie — vue « Pièce 3D » : la pièce en volume, avec ses baies, ses prises et ses équipements à leur place,
   et le fichier 3D qui l'habille (import, téléchargement, retrait). La règle de ce fichier est affichée dans la fenêtre d'import. */
import { $, download, esc, plural } from '../../utils.js';
import { ico } from '../../icones.js';
import { Store } from '../../store.js';
import { byId, labelOf, locOf } from '../../services/requetes.js';
import { lireObj } from '../../services/modele-obj.js';
import { exempleModele, regleModele } from '../../services/regle-import.js';
import { Viewer3D } from '../../3d/viewer.js';
import { HAUTEUR } from '../../3d/piece.js';
import { Actions, Changes, isMobile, Modal, run, tactile, toast, undoAction } from '../socle.js';
import { Carto, renderCarto, select, Views3D } from './carto.js';
import { opt } from './fiches.js';

const VuePiece = { cle: '', roomId: null, vouloir360: false };
const Fichier = { texte: null, nom: '', lu: null, roomId: null };
/* Dimensions dans lesquelles le fichier 3D d'une pièce doit tenir */
const gabaritDe = room => { const f = byId(room.floorId); return { w: room.w, h: room.h, hauteur: Number.isFinite(f.ceiling) ? f.ceiling : HAUTEUR }; };
const metres = n => (Math.round(n * 100) / 100).toString().replace('.', ',');

function renderPieceView() {
  const host = $('#v-piece');
  if (!host.dataset.built) {
    host.dataset.built = '1';
    host.innerHTML = '<div class="pieceview"><div class="r3d"><div id="p3d-canvas"></div><div class="overlay tl wrap" id="p3d-tools"></div><div class="overlay bl legend" id="p3d-legend"></div></div></div>';
    Views3D.piece = new Viewer3D($('#p3d-canvas'), { onObject: id => select(id, { keep: true }) });
    // Le thème change les couleurs des matières : la scène est reconstruite
    document.addEventListener('netcarto:theme', () => { VuePiece.cle = VuePiece.roomId ? `${VuePiece.roomId}|theme` : ''; if (Carto.view === 'piece') renderPieceView(); });
  }
  const v = Views3D.piece, l = locOf(Carto.sel || ''), pieces = Store.idx.roomsByFloor.get(l.floor?.id || Carto.floorId) || [];
  const room = l.room || pieces.find(r => r.id === VuePiece.roomId) || pieces[0] || null;
  if (!room) {
    VuePiece.cle = ''; VuePiece.roomId = null;
    $('#p3d-tools').innerHTML = ''; $('#p3d-legend').innerHTML = '<b>Aucune pièce à cet étage</b><span>Ajoutez une pièce, ou importez un étage depuis la fiche du bâtiment.</span>';
    if (v.ok) { v.clear(); v.kind = null; v.finishScene(); }
    return;
  }
  const cle = `${room.id}|${Store.rev}`, meme = VuePiece.cle.startsWith(room.id + '|');
  if (VuePiece.cle !== cle) { VuePiece.cle = cle; VuePiece.roomId = room.id; v.showRoom(room.id, meme); }
  // Tant que la 3D n'est pas chargée, la scène attend ; la légende (nombre de triangles) est refaite quand elle est prête
  if (!v.ok) { const suite = v.queue; v.queue = () => { suite?.(); if (Carto.view === 'piece') renderPieceView(); }; }
  // Demandée depuis la fiche de la pièce : la vue 360 s'ouvre dès que la scène est prête
  if (VuePiece.vouloir360 && v.ok && v.kind === 'room') { VuePiece.vouloir360 = false; if (!v.interieur) v.entrerInterieur(); }
  v.setSelected(Carto.sel);
  const dedans = !!v.interieur, freres = Store.idx.roomsByFloor.get(room.floorId) || [];
  $('#p3d-tools').classList.toggle('ouvert', Carto.outils);
  $('#p3d-tools').innerHTML = `<select data-chg="piece-pick" data-tip="Changer de pièce" aria-label="Pièce affichée">${freres.map(r => opt(r.id, r.name, room.id)).join('')}</select>
    <button class="btn m-only tl-plus ${Carto.outils ? 'on' : ''}" data-act="tl-plus" data-tip="Outils|Afficher ou replier les outils de la vue">${ico('list')}Outils</button>
    <button class="btn ${v.coupe ? 'on' : ''}" data-act="piece-coupe" aria-pressed="${v.coupe}" ${dedans ? 'disabled' : ''} data-tip="Vue en coupe|Coupe les murs et le mobilier à 1,20 m pour voir dans la pièce. Désactivée, la pièce s'affiche en entier.${dedans ? ' Sans objet dans la vue 360.' : ''}">${ico('rack')}Coupe</button>
    <button class="btn ${dedans ? 'on' : ''}" data-act="piece-360" aria-pressed="${dedans}" data-tip="Vue 360|Se placer au milieu de la pièce, à hauteur d'yeux, et regarder tout autour. Un clic sur le sol : s'y rendre. Un nouveau clic sur ce bouton : revenir à la vue d'ensemble.">${ico('eye')}Vue 360</button>
    <button class="btn icon" data-act="piece-fit" data-tip="${dedans ? 'Recentrer|Revenir au milieu de la pièce' : 'Recentrer|Recadrer la vue sur toute la pièce'}" aria-label="Recentrer la vue">${ico('fit')}</button>
    <button class="btn" data-act="piece-modele" data-id="${room.id}" data-tip="Fichier 3D de la pièce|Un fichier OBJ qui habille la pièce : cloisons, mobilier. La fenêtre donne la règle du fichier.">${ico('upload')}${room.model3d ? 'Remplacer le fichier 3D' : 'Importer un fichier 3D'}</button>`;
  const m = v.modele;
  $('#p3d-legend').innerHTML = `<b>${esc(room.name)}</b><span>${metres(room.w)} × ${metres(room.h)} m · ${metres(gabaritDe(room).hauteur)} m sous plafond</span>
    <span>${room.model3d ? (m ? `Fichier 3D : ${plural(m.triangles, 'triangle')}` : 'Fichier 3D') : 'Murs simples : aucun fichier 3D'}</span><span>${dedans ? (tactile() ? 'Vue 360 · glisser pour regarder autour · toucher le sol pour avancer · toucher un objet : fiche' : 'Vue 360 · glisser pour regarder autour · clic sur le sol pour avancer · clic sur un objet : fiche · flèches du clavier')
      : tactile() ? 'Glisser pour tourner · écarter deux doigts pour zoomer · toucher : fiche' : 'Glisser pour tourner · molette pour zoomer · clic : fiche'}</span>`;
}

Changes['piece-pick'] = el => { if (el.value) { VuePiece.roomId = el.value; select(el.value, { view: 'piece' }); } };
Actions['piece-coupe'] = () => { const v = Views3D.piece; v.setCoupe(!v.coupe); renderPieceView(); };
Actions['piece-fit'] = () => Views3D.piece.frameAll();
/* Vue 360 : entrer dans la pièce ou en ressortir. Depuis la fiche d'une pièce (data-id), la vue Pièce 3D s'ouvre d'abord. */
Actions['piece-360'] = el => {
  const id = el.dataset.id, v = Views3D.piece;
  if (id) { VuePiece.vouloir360 = true; VuePiece.roomId = id; select(id, { view: 'piece' }); return; }
  if (!v?.ok || v.kind !== 'room') return;
  if (v.interieur) v.sortirInterieur(); else v.entrerInterieur();
  renderPieceView();
};

/* --- Fichier 3D d'une pièce : import, téléchargement, retrait --- */
function rapport() {
  const ok = $('#modal-root [data-act=modal-ok]'), hote = $('#modele-rapport'), lu = Fichier.lu;
  ok.disabled = !lu || !!lu.erreur;
  if (!lu) { hote.innerHTML = ''; return; }
  if (lu.erreur) { hote.innerHTML = `<div class="avert"><b>Fichier refusé : rien ne sera importé.</b><span>${esc(lu.erreur)}</span><span class="muted">${esc(Fichier.nom)}</span></div>`; return; }
  const m = lu.modele, d = [0, 1, 2].map(a => metres(m.boite.max[a] - m.boite.min[a]));
  hote.innerHTML = `<div class="csv-bilan"><span class="chip"><span class="dot" style="background:var(--up)"></span>Fichier accepté</span><span class="chip">${plural(m.triangles, 'triangle')}</span>
      <span class="chip">${plural(m.objets.length, 'objet')}</span><span class="chip">Encombrement : ${d[0]} × ${d[2]} m, ${d[1]} m de haut</span></div>
    <p class="muted">Matières : ${m.matieres.map(esc).join(', ')}.${m.objets.length ? ` Objets : ${m.objets.slice(0, 12).map(esc).join(', ')}${m.objets.length > 12 ? '…' : ''}.` : ''}</p>`;
}
Actions['piece-modele'] = el => {
  Store.autoriser();
  const room = byId(el.dataset.id), g = gabaritDe(room);
  Object.assign(Fichier, { texte: null, nom: '', lu: null, roomId: room.id });
  Modal.open({
    title: `Fichier 3D — ${esc(room.name)}`, wide: true, ok: 'Importer',
    body: `<div class="form-grid"><label class="f full"><span>Fichier 3D de la pièce (.obj)</span><input type="file" id="modele-file" data-chg="modele-file" accept=".obj,text/plain"></label></div>
      <p class="muted" style="margin:10px 0">Le fichier habille la vue 3D de la pièce : cloisons, mobilier fixe. NetCarto y pose lui-même les baies, les prises et les équipements.
        Cette pièce fait <b>${metres(g.w)} m de large, ${metres(g.h)} m de profondeur et ${metres(g.hauteur)} m sous plafond</b> : le modèle doit y tenir. Il s'écrit à la main, sort d'un logiciel 3D, ou se fait écrire par une IA en suivant la règle ci-dessous.</p>
      <div class="btns"><button class="btn sm" data-act="modele-regle" data-tip="Règle du fichier|Le texte à donner à une IA, avec les dimensions de la pièce, pour obtenir un fichier que NetCarto accepte">${ico('download')}Télécharger la règle (.md)</button>
        <button class="btn sm" data-act="modele-exemple">${ico('download')}Télécharger un exemple</button>
        ${room.model3d ? `<button class="btn sm" data-act="modele-dl" data-id="${room.id}" data-tip="Télécharger le fichier actuel|Pour le modifier, ou le faire améliorer, puis le réimporter">${ico('download')}Fichier actuel</button><button class="btn sm danger" data-act="modele-del" data-id="${room.id}">${ico('trash')}Retirer</button>` : ''}</div>
      <div id="modele-rapport"></div>
      <details class="regle" ${isMobile() ? '' : 'open'}><summary>La règle du fichier</summary><pre id="modele-regle-texte" tabindex="0">${esc(regleModele())}</pre></details>`,
    onOpen: () => rapport(),
    onOk() {
      const piece = byId(Fichier.roomId), lu = lireObj(Fichier.texte, gabaritDe(piece));
      if (lu.erreur) throw new Error(lu.erreur);
      const texte = Fichier.texte.replace(/\r\n?/g, '\n');
      Store.commit('edit', `Fichier 3D de la pièce ${labelOf(piece.id)}`, () => { piece.model3d = texte; }, piece.id);
      toast(`${piece.name} : fichier 3D importé, ${plural(lu.modele.triangles, 'triangle')}`, 'ok', undoAction);
      select(piece.id, { view: 'piece' });
      return true;
    },
  });
};
Changes['modele-file'] = el => {
  const f = el.files[0];
  if (!f) return;
  if (f.size > 600000) throw new Error('Fichier trop volumineux (512 Ko au plus).');
  f.text().then(t => run(() => { Fichier.texte = t; Fichier.nom = f.name; Fichier.lu = lireObj(t.replace(/\r\n?/g, '\n'), gabaritDe(byId(Fichier.roomId))); rapport(); }));
};
Actions['modele-regle'] = () => { download('netcarto-regle-fichier-3d.md', regleModele(), 'text/markdown'); toast('Règle téléchargée'); };
Actions['modele-exemple'] = () => download('netcarto-piece-exemple.obj', exempleModele().texte, 'text/plain');
Actions['modele-dl'] = el => { const r = byId(el.dataset.id); download(`netcarto-piece-${r.name}`.replace(/[^A-Za-z0-9_-]+/g, '-') + '.obj', r.model3d, 'text/plain'); };
Actions['modele-del'] = el => {
  const r = byId(el.dataset.id);
  Store.commit('edit', `Fichier 3D retiré de la pièce ${labelOf(r.id)}`, () => { delete r.model3d; }, r.id);
  Modal.close(); toast(`${r.name} : fichier 3D retiré`, 'ok', undoAction); renderCarto();
};

export { renderPieceView };
