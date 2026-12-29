/* Cartographie — import et téléchargement d'un câblage décrit dans un fichier (voir services/cablage-fichier.js).
   La fenêtre d'import affiche la règle du fichier et la donne à télécharger en Markdown : c'est ce texte qu'on remet à une IA
   pour obtenir un fichier que NetCarto accepte. Rien n'est importé avant l'aperçu. */
import { CABLE_TYPES } from '../config.js';
import { $, download, esc, plural } from '../utils.js';
import { ico } from '../icones.js';
import { Store } from '../store.js';
import { byId } from '../services/requetes.js';
import { ecrireCablage, exporterCablage, lireCablage, resumeCablage } from '../services/cablage-fichier.js';
import { regleCablage, texteExempleCablage } from '../services/regle-import.js';
import { Actions, Changes, isMobile, Modal, run, toast, undoAction } from './socle.js';

const VISIBLES = 120;   // lignes affichées au plus dans l'aperçu
const Cablage = { texte: null, nom: '', lu: null, lieu: null };
const LIBELLE = { creer: 'Créée', modifier: 'Modifiée', inchangee: 'Inchangée' };

function rapport() {
  const ok = $('#modal-root [data-act=modal-ok]'), hote = $('#cablage-rapport'), lu = Cablage.lu;
  ok.disabled = true;
  if (!lu) { hote.innerHTML = ''; return; }
  if (lu.erreur) { hote.innerHTML = `<div class="avert"><b>Fichier refusé : rien ne sera importé.</b><span>${esc(lu.erreur)}</span><span class="muted">${esc(Cablage.nom)}</span></div>`; return; }
  const p = lu.plan, r = resumeCablage(p), puce = (n, texte, couleur = 'var(--up)') => (n ? `<span class="chip"><span class="dot" style="background:${couleur}"></span>${n} ${texte}</span>` : '');
  ok.disabled = r.rien;
  const s = n => (n > 1 ? 's' : '');
  const ligne = x => `<div class="csv-l large ${x.action === 'inchangee' ? 'egal' : 'ok'}"><span class="n">Liaison</span><b data-tip="${esc(x.de)} ↔ ${esc(x.vers)}">${esc(x.de)} ↔ ${esc(x.vers)}</b><span class="m">${esc(CABLE_TYPES[x.type].label)} · ${x.length} m — ${LIBELLE[x.action]}</span></div>`;
  const lignes = [...p.liaisons].sort((a, b) => (a.action === 'inchangee') - (b.action === 'inchangee'));
  hote.innerHTML = `<div class="csv-bilan">${puce(r.creees, `liaison${s(r.creees)} créée${s(r.creees)}`)}${puce(r.modifiees, `liaison${s(r.modifiees)} modifiée${s(r.modifiees)}`, 'var(--warn)')}
      ${r.inchangees ? `<span class="chip">${r.inchangees} déjà en place</span>` : ''}</div>
    ${r.rien ? '<p class="muted">Ce fichier décrit un câblage qui est déjà en place : il n\'y a rien à importer.</p>' : ''}
    ${lignes.slice(0, VISIBLES).map(ligne).join('')}${lignes.length > VISIBLES ? `<div class="muted">… et ${lignes.length - VISIBLES} autres</div>` : ''}`;
}
const analyser = () => { Cablage.lu = Cablage.texte === null ? null : lireCablage(Cablage.texte, Store.db); rapport(); };

Actions['cablage-import'] = el => {
  Store.autoriser();
  Object.assign(Cablage, { texte: null, nom: '', lu: null, lieu: el?.dataset.id || null });
  Modal.open({
    title: 'Importer un câblage', wide: true, ok: 'Importer',
    body: `<div class="form-grid"><label class="f full"><span>Fichier de câblage (.json)</span><input type="file" id="cablage-file" data-chg="cablage-file" accept=".json,application/json"></label></div>
      <p class="muted" style="margin:10px 0">Le fichier décrit des liaisons : quelle prise arrive sur quel port de panneau, quel cordon va vers quel port de switch, quel appareil est branché sur quelle prise.
        Il s'importe après l'étage et les équipements, et suit les mêmes règles que la fenêtre « Connecter ». Tout est vérifié avant l'import ; un fichier refusé n'est jamais importé à moitié.
        L'import ne débranche rien et s'annule avec Ctrl+Z.</p>
      <div class="btns"><button class="btn sm" data-act="cablage-regle" data-tip="Règle du fichier|Le texte à donner à une IA, avec la liste des prises et des équipements, pour obtenir un fichier que NetCarto accepte">${ico('download')}Télécharger la règle (.md)</button>
        <button class="btn sm" data-act="cablage-exemple">${ico('download')}Télécharger un exemple</button>
        <button class="btn sm" data-act="cablage-export" data-tip="Télécharger le câblage|Le câblage en place, au même format que l'import : à compléter, ou à faire compléter, puis à réimporter">${ico('download')}Télécharger le câblage</button></div>
      <div id="cablage-rapport"></div>
      <details class="regle" ${isMobile() ? '' : 'open'}><summary>La règle du fichier</summary><pre id="cablage-regle-texte" tabindex="0">${esc(regleCablage())}</pre></details>`,
    onOpen: () => rapport(),
    onOk() {
      // La base a pu changer depuis l'aperçu (un collègue, en mode serveur) : le fichier est relu contre la base du moment
      const lu = lireCablage(Cablage.texte, Store.db);
      if (lu.erreur) throw new Error(lu.erreur);
      const r = resumeCablage(lu.plan), s = n => (n > 1 ? 's' : '');
      Store.commit('import', `Import d'un câblage : ${plural(r.creees + r.modifiees, 'liaison')}`, db => ecrireCablage(db, lu.plan));
      toast([r.creees ? `${r.creees} liaison${s(r.creees)} créée${s(r.creees)}` : '', r.modifiees ? `${r.modifiees} liaison${s(r.modifiees)} modifiée${s(r.modifiees)}` : ''].filter(Boolean).join(', '), 'ok', undoAction);
      return true;
    },
  });
};
Changes['cablage-file'] = el => {
  const f = el.files[0];
  if (!f) return;
  if (f.size > 2e6) throw new Error('Fichier trop volumineux (2 Mo au plus).');
  f.text().then(t => run(() => { Cablage.texte = t; Cablage.nom = f.name; analyser(); }));
};
Actions['cablage-regle'] = () => { download('netcarto-regle-cablage.md', regleCablage(), 'text/markdown'); toast('Règle téléchargée'); };
Actions['cablage-exemple'] = () => download('netcarto-cablage-exemple.json', texteExempleCablage());
/* Télécharge le câblage en place là où la fenêtre a été ouverte (bâtiment ou étage), au format du fichier de câblage */
Actions['cablage-export'] = () => {
  const e = Cablage.lieu ? byId(Cablage.lieu) : null, b = e && (e.buildingId ? byId(e.buildingId) : e);
  const nom = `netcarto-cablage-${b ? b.code : 'base'}${e && e.buildingId ? `-${e.level}` : ''}`.replace(/[^A-Za-z0-9_-]+/g, '-');
  download(`${nom}.json`, JSON.stringify(exporterCablage(Store.db, e ? e.id : null), null, 2));
  toast('Câblage téléchargé');
};
