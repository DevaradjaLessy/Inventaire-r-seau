/* Cartographie — import et téléchargement d'un étage décrit dans un fichier (voir services/etage-fichier.js).
   La fenêtre d'import affiche la règle du fichier et la donne à télécharger en Markdown : c'est ce texte qu'on remet à une IA
   avec un plan pour obtenir un fichier que NetCarto accepte. Rien n'est importé avant l'aperçu. */
import { $, download, esc, plural } from '../utils.js';
import { ico } from '../icones.js';
import { Store } from '../store.js';
import { byId } from '../services/requetes.js';
import { ecrireEtage, exporterEtage, lireEtage, resumeEtage } from '../services/etage-fichier.js';
import { regleImport, texteExemple } from '../services/regle-import.js';
import { Actions, Changes, isMobile, Modal, run, toast, undoAction } from './socle.js';
import { select } from './carto/carto.js';

const VISIBLES = 120;   // lignes affichées au plus dans l'aperçu
const Etage = { texte: null, nom: '', lu: null };
const LIBELLE = { creer: 'Créée', modifier: 'Modifiée', deplacer: 'Déplacée', inchangee: 'Inchangée' };

function rapport() {
  const ok = $('#modal-root [data-act=modal-ok]'), hote = $('#etage-rapport'), lu = Etage.lu;
  ok.disabled = true;
  if (!lu) { hote.innerHTML = ''; return; }
  if (lu.erreur) { hote.innerHTML = `<div class="avert"><b>Fichier refusé : rien ne sera importé.</b><span>${esc(lu.erreur)}</span><span class="muted">${esc(Etage.nom)}</span></div>`; return; }
  const p = lu.plan, r = resumeEtage(p), puce = (n, texte, couleur = 'var(--up)') => (n ? `<span class="chip"><span class="dot" style="background:${couleur}"></span>${n} ${texte}</span>` : '');
  ok.disabled = r.rien;
  const ligne = (quoi, x, nom) => `<div class="csv-l ${x.action === 'inchangee' ? 'egal' : 'ok'}"><span class="n">${quoi}</span><b>${esc(nom)}</b><span class="m">${LIBELLE[x.action]}</span></div>`;
  const lignes = [...p.pieces.map(x => ['Pièce', x, x.nom]), ...p.prises.map(x => ['Prise', x, `${x.repere} — ${x.piece}`]), ...p.baies.map(x => ['Baie', x, `${x.nom} — ${x.piece}`])].sort((a, b) => (a[1].action === 'inchangee') - (b[1].action === 'inchangee'));
  hote.innerHTML = `<div class="csv-bilan"><span class="chip"><b>${esc(p.batiment.name)} — ${esc(p.etage.name)}</b></span>
      <span class="chip">${r.nouvelEtage ? 'Étage créé' : r.etageModifie ? 'Étage mis à jour' : 'Étage existant'} · ${p.etage.width} × ${p.etage.height} m</span>
      ${puce(r.pieces.creees, `pièce${r.pieces.creees > 1 ? 's' : ''} créée${r.pieces.creees > 1 ? 's' : ''}`)}${puce(r.pieces.modifiees, `pièce${r.pieces.modifiees > 1 ? 's' : ''} modifiée${r.pieces.modifiees > 1 ? 's' : ''}`, 'var(--warn)')}
      ${puce(r.prises.creees, `prise${r.prises.creees > 1 ? 's' : ''} créée${r.prises.creees > 1 ? 's' : ''}`)}${puce(r.prises.modifiees, `prise${r.prises.modifiees > 1 ? 's' : ''} déplacée${r.prises.modifiees > 1 ? 's' : ''}`, 'var(--warn)')}
      ${puce(r.baies.creees, `baie${r.baies.creees > 1 ? 's' : ''} créée${r.baies.creees > 1 ? 's' : ''}`)}${puce(r.baies.deplacees, `baie${r.baies.deplacees > 1 ? 's' : ''} déplacée${r.baies.deplacees > 1 ? 's' : ''}`, 'var(--warn)')}</div>
    ${r.rien ? '<p class="muted">Ce fichier décrit l\'étage tel qu\'il est déjà : il n\'y a rien à importer.</p>' : ''}
    ${r.pieces.gardees ? `<p class="muted">${plural(r.pieces.gardees, 'pièce')} de l'étage ${r.pieces.gardees > 1 ? 'sont absentes' : 'est absente'} du fichier : ${r.pieces.gardees > 1 ? 'elles sont conservées' : 'elle est conservée'} (${esc(p.gardees.slice(0, 6).join(', '))}${p.gardees.length > 6 ? '…' : ''}). L'import ne supprime jamais rien.</p>` : ''}
    ${r.suivis ? `<p class="muted">${plural(r.suivis, 'élément')} ${r.suivis > 1 ? 'suivent' : 'suit'} le déplacement de ${r.suivis > 1 ? 'leur' : 'sa'} pièce.</p>` : ''}
    ${lignes.slice(0, VISIBLES).map(l => ligne(...l)).join('')}${lignes.length > VISIBLES ? `<div class="muted">… et ${lignes.length - VISIBLES} autres</div>` : ''}`;
}
const analyser = () => { Etage.lu = Etage.texte === null ? null : lireEtage(Etage.texte, Store.db); rapport(); };

Actions['etage-import'] = () => {
  Store.autoriser();
  Object.assign(Etage, { texte: null, nom: '', lu: null });
  Modal.open({
    title: 'Importer un étage', wide: true, ok: 'Importer',
    body: `<div class="form-grid"><label class="f full"><span>Fichier d'étage (.json)</span><input type="file" id="etage-file" data-chg="etage-file" accept=".json,application/json"></label></div>
      <p class="muted" style="margin:10px 0">Le fichier décrit un étage : ses pièces, ses prises, ses baies. Il s'écrit à la main ou se fait écrire par une IA à partir d'un plan, en suivant la règle ci-dessous.
        Tout est vérifié avant l'import ; un fichier refusé n'est jamais importé à moitié. L'import ne supprime rien et s'annule avec Ctrl+Z.</p>
      <div class="btns"><button class="btn sm" data-act="etage-regle" data-tip="Règle du fichier|Le texte à donner à une IA, avec le plan, pour obtenir un fichier que NetCarto accepte">${ico('download')}Télécharger la règle (.md)</button>
        <button class="btn sm" data-act="etage-exemple">${ico('download')}Télécharger un exemple</button></div>
      <div id="etage-rapport"></div>
      <details class="regle" ${isMobile() ? '' : 'open'}><summary>La règle du fichier</summary><pre id="etage-regle-texte" tabindex="0">${esc(regleImport())}</pre></details>`,
    onOpen: () => rapport(),
    onOk() {
      // La base a pu changer depuis l'aperçu (un collègue, en mode serveur) : le fichier est relu contre la base du moment
      const lu = lireEtage(Etage.texte, Store.db);
      if (lu.erreur) throw new Error(lu.erreur);
      const p = lu.plan, r = resumeEtage(p);
      const id = Store.commit('import', `Import de l'étage ${p.etage.name} (${p.batiment.name})`, db => ecrireEtage(db, p));
      toast(`${p.etage.name} : ${r.nouvelEtage ? 'étage créé' : 'étage mis à jour'}, ${plural(p.pieces.length, 'pièce')}`, 'ok', undoAction);
      select(id, { view: 'plan' });
      return true;
    },
  });
};
Changes['etage-file'] = el => {
  const f = el.files[0];
  if (!f) return;
  if (f.size > 2e6) throw new Error('Fichier trop volumineux (2 Mo au plus).');
  f.text().then(t => run(() => { Etage.texte = t; Etage.nom = f.name; analyser(); }));
};
Actions['etage-regle'] = () => { download('netcarto-regle-etage.md', regleImport(), 'text/markdown'); toast('Règle téléchargée'); };
Actions['etage-exemple'] = () => download('netcarto-etage-exemple.json', texteExemple());
/* Télécharge un étage existant, au format du fichier d'étage : à modifier (ou à faire modifier), puis à réimporter */
Actions['etage-export'] = el => {
  const e = byId(el.dataset.id), b = byId(e.buildingId), nom = `netcarto-etage-${b.code}-${e.level}`.replace(/[^A-Za-z0-9_-]+/g, '-');
  download(`${nom}.json`, JSON.stringify(exporterEtage(Store.db, e.id), null, 2));
  toast('Étage téléchargé');
};
