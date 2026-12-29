/* Cartographie — « Dossier pour une IA » : le fichier qu'un collègue remet à son IA pour lui faire décrire un étage complet
   (voir services/dossier-ia.js). Il se télécharge depuis la fiche d'un bâtiment ou d'un étage.
   Les adresses IP, les adresses MAC et les numéros de série n'y figurent que si on coche la case : le logiciel laisse le choix. */
import { APP } from '../config.js';
import { download, esc } from '../utils.js';
import { Store } from '../store.js';
import { byId } from '../services/requetes.js';
import { dossierIA } from '../services/dossier-ia.js';
import { Actions, Modal, toast } from './socle.js';

Actions['dossier-ia'] = el => {
  const e = byId(el.dataset.id), b = e.buildingId ? byId(e.buildingId) : e;
  Modal.open({
    title: `Dossier pour une IA — ${esc(b.name)}`, ok: 'Télécharger',
    body: `<p>Un seul fichier à remettre à votre IA (Cowork, Claude Code…) pour lui faire décrire un étage de ce bâtiment : pièces, prises, baies, équipements et câblage.</p>
      <ul class="muted" style="margin:8px 0 12px 18px">
        <li><b>La consigne</b> : dans quel ordre travailler, et les questions à vous poser avant d'écrire.</li>
        <li><b>L'état de ce bâtiment</b> : étages, pièces, baies, équipements, ports libres, prises, modèles du catalogue.</li>
        <li><b>Les règles</b> des fichiers que NetCarto importe, avec leurs exemples.</li></ul>
      <p class="muted" style="margin-bottom:12px">L'IA n'accède pas à NetCarto : elle écrit des fichiers, vous les importez, et chaque import vous montre un aperçu avant d'écrire. Téléchargez un nouveau dossier quand le bâtiment a changé.</p>
      <label class="row"><input type="checkbox" name="adresses"> <span><b>Inclure les adresses IP, les adresses MAC et les numéros de série</b> — à cocher seulement si l'IA en a besoin, et si votre entreprise l'autorise. Sans la case, vous les ajouterez ensuite à la main.</span></label>`,
    onOk(v) {
      download(`netcarto-dossier-ia-${b.code}.md`.replace(/[^A-Za-z0-9_.-]+/g, '-'), dossierIA(Store.db, e.id, { adresses: !!v.adresses, version: APP.version }), 'text/markdown');
      toast(`Dossier téléchargé${v.adresses ? ', avec les adresses' : ', sans les adresses'}`);
      return true;
    },
  });
};
