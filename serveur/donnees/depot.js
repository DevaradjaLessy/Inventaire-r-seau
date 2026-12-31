/* Dépôt : toutes les lectures et écritures de la base passent par ici.
   Le reste du serveur ne connaît ni le SQL ni le moteur. */
'use strict';
const { isDeepStrictEqual } = require('util');
const { ErreurMetier, traduire } = require('./erreurs');
const { COLLECTIONS, ORDRE, FACULTATIVES, GROUPE, PREFIXES, ID, versLigne, versObjet, colonnes, colonneCle } = require('./schema');
const { verifier, grandeursDeLaBase } = require('./regles');
const { creerComptes } = require('./comptes');

const APP = 'NetCarto', SCHEMA_JSON = 1, MAX_CHANGEMENTS = 50000, HISTORIQUE_MAX = 400;   // même borne que l'interface (Store.MAX_HISTORY)
const LIBELLE = { vlans: 'VLAN', sites: 'site', batiments: 'bâtiment', etages: 'étage', pieces: 'pièce', catalogue: 'modèle du catalogue', catalogue_ports: 'groupe de ports', stock: 'ligne de stock', exemplaires: 'exemplaire en réserve', interventions: 'intervention', baies: 'baie', equipements: 'équipement', ports: 'port', prises: 'prise murale', cables: 'câble', journal: 'entrée du journal' };

function creerDepot(pilote, versionSchema) {
  const p = pilote;
  const meta = cle => p.un('SELECT valeur FROM meta WHERE cle = ?', [cle])?.valeur ?? null;
  const poserMeta = (cle, valeur) => p.lancer('INSERT INTO meta (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur', [cle, String(valeur)]);
  const revision = () => +(meta('revision') || 0);
  // Object.hasOwn : « constructor » ou « toString » existent sur tout objet du langage sans être des collections
  const spec = c => { if (typeof c !== 'string' || !Object.hasOwn(COLLECTIONS, c)) throw new ErreurMetier('invalide', `Collection inconnue : « ${typeof c === 'string' ? c.slice(0, 40) : typeof c} ».`); return COLLECTIONS[c]; };
  const cleValide = (c, cle) => { if (c === 'vlans' ? !Number.isSafeInteger(cle) : typeof cle !== 'string' || !ID.test(cle)) throw new ErreurMetier('invalide', `${c} : identifiant invalide.`); return cle; };
  const comptes = creerComptes(p);
  /* Ligne d'audit d'un changement. ctx : { utilisateur: { id, identifiant }, ip } */
  const tracer = (ctx, action, collection, cle, libelle, avant, apres, lot) => comptes.ajouterAudit({ date: Date.now(), utilisateur_id: ctx?.utilisateur?.id || null, identifiant: ctx?.utilisateur?.identifiant || '', action, collection, cle: String(cle), libelle, avant, apres, lot, ip: ctx?.ip || '' });
  const filles = id => p.tous('SELECT * FROM catalogue_ports WHERE catalogue_id = ? ORDER BY ordre', [id]);

  function lire(c, cle) {
    const s = spec(c), l = p.un(`SELECT * FROM ${s.table} WHERE ${colonneCle(c)} = ?`, [cle]);
    return l ? versObjet(c, l, s.enfants ? filles(l.id) : null) : null;
  }
  function lister(c, filtres = {}) {
    const s = spec(c), ou = [], params = [];
    for (const [prop, v] of Object.entries(filtres)) {
      const champ = s.champs.find(x => x[0] === prop);
      if (!champ) throw new ErreurMetier('invalide', `${c} : filtre inconnu « ${prop} ».`);
      ou.push(`${champ[1]} = ?`); params.push(/^(int|num|bool)/.test(champ[2]) ? +v : String(v));
    }
    const lignes = p.tous(`SELECT * FROM ${s.table}${ou.length ? ' WHERE ' + ou.join(' AND ') : ''} ORDER BY ${s.ordre || 'rowid'}`, params);
    if (!s.enfants) return lignes.map(l => versObjet(c, l));
    const parModele = new Map();
    for (const f of p.tous('SELECT * FROM catalogue_ports ORDER BY catalogue_id, ordre')) (parModele.get(f.catalogue_id) || parModele.set(f.catalogue_id, []).get(f.catalogue_id)).push(f);
    return lignes.map(l => versObjet(c, l, parModele.get(l.id) || []));
  }
  /* Toute la base, au format JSON de l'interface et des exports */
  function lireBase() {
    const b = { meta: { app: APP, schemaVersion: SCHEMA_JSON, updatedAt: +(meta('maj') || 0), demo: meta('demo') === '1', seq: +(meta('seq') || 0) } };
    for (const c of ORDRE) b[c] = lister(c);
    return b;
  }
  /* existant : l'objet était déjà en base (restauration, remplacement par son propre export) ; son identifiant n'est pas rejugé */
  function inserer(c, o, existant = false) {
    const { ligne, filles: fl } = versLigne(c, o, existant), cols = colonnes(c), s = COLLECTIONS[c];
    p.lancer(`INSERT INTO ${s.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map(k => ligne[k]));
    if (fl) ecrireFilles(ligne.id, fl);
  }
  function ecrireFilles(id, fl) {
    p.lancer('DELETE FROM catalogue_ports WHERE catalogue_id = ?', [id]);
    const cols = ['catalogue_id', 'ordre', ...GROUPE.map(g => g[1])];
    for (const f of fl) p.lancer(`INSERT INTO catalogue_ports (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, [id, f.ordre, ...GROUPE.map(g => f[g[1]])]);
  }
  function modifier(c, cle, o) {
    // L'objet existe et sa clé ne change pas : un identifiant créé par une version précédente reste modifiable
    const { ligne, filles: fl } = versLigne(c, o, true), s = COLLECTIONS[c], k = colonneCle(c), cols = colonnes(c).filter(x => x !== k);
    p.lancer(`UPDATE ${s.table} SET ${cols.map(x => x + ' = ?').join(', ')} WHERE ${k} = ?`, [...cols.map(x => ligne[x]), cle]);
    if (fl) ecrireFilles(cle, fl);
  }
  /* Contrôles communs avant validation : clés étrangères, puis règles métier */
  function controler(touchees, lot = null) {
    const v = p.violationsCles()[0];
    // Suppression d'un élément dont d'autres dépendent encore : le dire en clair, plutôt que « référence invalide »
    if (v && lot && Object.entries(COLLECTIONS).some(([c, s]) => s.table === v.parent && lot.get(c)?.supprimes.size))
      throw new ErreurMetier('regle', `Suppression refusée : cet élément « ${LIBELLE[v.parent] || v.parent} » est encore utilisé par un élément « ${LIBELLE[v.table] || v.table} ». Retirez ou déplacez d'abord ce qui en dépend.`);
    if (v) throw new ErreurMetier('regle', `Référence invalide : ${LIBELLE[v.table] ? 'un élément « ' + LIBELLE[v.table] + ' »' : v.table} pointe vers un élément « ${LIBELLE[v.parent] || v.parent} » absent (référence introuvable, ou élément encore référencé).`);
    const m = verifier(p, touchees, lot);
    if (m) throw new ErreurMetier('regle', m);
  }
  const nomDe = (c, o) => (o && (o.hostname || o.name || o.label || o.model || o.title || o.id || o.catalogId)) || c;
  /* Exécute une écriture en traduisant les refus de la base en messages clairs */
  function ecrire(fn, contexte, c = null, o = null) { try { fn(); } catch (e) { if (e instanceof ErreurMetier) throw e; throw occupant(e, c, o) || traduire(e, contexte) || e; } }
  /* Adresse IP ou MAC déjà prise : le message nomme l'équipement qui la tient, pas celui qu'on écrit */
  function occupant(e, c, o) {
    const m = String(e && e.message || '');
    if (c !== 'devices' || !o || !/UNIQUE constraint failed/.test(m)) return null;
    for (const [re, colonne, champ, libelle] of [[/ux_equipements_ip|equipements\.ip/, 'ip', 'ip', 'Adresse IP'], [/ux_equipements_mac|equipements\.mac/, 'mac', 'mac', 'Adresse MAC']]) {
      if (!re.test(m)) continue;
      const autre = p.un(`SELECT nom_hote FROM equipements WHERE ${colonne} = ? COLLATE NOCASE AND id <> ?`, [String(o[champ] || ''), String(o.id || '')]);
      if (autre) return new ErreurMetier('regle', `${libelle} déjà utilisée par ${autre.nom_hote} : ${o[champ]} (refusée pour ${o.hostname || o.id}).`);
    }
    return null;
  }

  /* Applique un lot de modifications, tout ou rien.
     Chaque changement : { collection, op: creer | modifier | supprimer, cle, avant, apres }.
     « avant » est la valeur que l'auteur avait sous les yeux : si la base ne lui correspond plus,
     le lot entier est refusé (conflit) au lieu d'écraser le travail de quelqu'un d'autre. */
  function appliquerLot(lot, ctx = null) {
    if (!lot || typeof lot !== 'object' || !Array.isArray(lot.changements)) throw new ErreurMetier('invalide', 'Lot mal formé : « changements » doit être une liste.');
    if (lot.changements.length > MAX_CHANGEMENTS) throw new ErreurMetier('invalide', `Lot trop volumineux (${MAX_CHANGEMENTS} changements au plus).`);
    return p.transaction(() => {
      const touchees = new Set(), r = revision() + 1;
      // Ce que le lot écrit et supprime, par collection : les règles propres aux lots ne jugent que cela (regles.js)
      const ecritures = new Map(), note = c => ecritures.get(c) || ecritures.set(c, { ecrits: new Map(), supprimes: new Set() }).get(c);
      for (const ch of lot.changements) {
        if (!ch || typeof ch !== 'object') throw new ErreurMetier('invalide', 'Changement mal formé.');
        const c = ch.collection, s = spec(c), cle = cleValide(c, ch.cle), qui = `${LIBELLE[s.table]} ${nomDe(c, ch.apres || ch.avant)}`;
        const courant = lire(c, cle);
        touchees.add(c);
        // Historique affiché dans l'interface : chaque poste y ajoute sa ligne et retirait la plus ancienne. Deux postes partis du même état
        // envoient donc les mêmes retraits : une ligne déjà partie, ou déjà là, n'est pas un conflit — sans quoi la saisie entière serait refusée.
        if (c === 'history' && ((ch.op === 'supprimer' && !courant) || (ch.op === 'creer' && courant))) continue;
        if (ch.op === 'creer') {
          if (courant) throw new ErreurMetier('conflit', `Cet élément existe déjà : ${qui}.`);
          if (!ch.apres || ch.apres[s.cle] !== cle) throw new ErreurMetier('invalide', `${c} : la clé ne correspond pas à l'objet à créer.`);
          ecrire(() => inserer(c, ch.apres), qui, c, ch.apres); note(c).ecrits.set(cle, { avant: note(c).ecrits.get(cle)?.avant || null, apres: ch.apres });
        } else if (ch.op === 'modifier' || ch.op === 'supprimer') {
          if (!courant) throw new ErreurMetier('conflit', `Élément introuvable, il a peut-être été supprimé entre-temps : ${qui}.`);
          if (!ch.avant) throw new ErreurMetier('invalide', `${c} : la valeur « avant » est obligatoire pour ${ch.op}.`);
          const { ligne, filles: fl } = versLigne(c, ch.avant, true);
          if (!isDeepStrictEqual(versObjet(c, ligne, fl), courant)) { const auteur = comptes.dernierAuteur(c, cle); throw new ErreurMetier('conflit', `${qui} a été modifié entre-temps${auteur ? ' par ' + auteur : ' par quelqu\'un d\'autre'}. Les données ont été rechargées : vérifiez, puis recommencez.`); }
          if (ch.op === 'supprimer') { ecrire(() => p.lancer(`DELETE FROM ${s.table} WHERE ${colonneCle(c)} = ?`, [cle]), qui); note(c).ecrits.delete(cle); note(c).supprimes.add(cle); }
          else { if (!ch.apres || ch.apres[s.cle] !== cle) throw new ErreurMetier('invalide', `${c} : la clé d'un élément ne se modifie pas.`); ecrire(() => modifier(c, cle, ch.apres), qui, c, ch.apres); const deja = note(c).ecrits.get(cle); note(c).ecrits.set(cle, { avant: deja ? deja.avant : courant, apres: ch.apres }); }
        } else throw new ErreurMetier('invalide', `Opération inconnue : « ${ch.op} » (attendu : creer, modifier ou supprimer).`);
        // Journal d'audit : valeur avant et après (l'historique affiché dans l'interface n'y est pas recopié)
        if (c !== 'history') tracer(ctx, ch.op, c, cle, String(nomDe(c, ch.apres || ch.avant)), ch.op === 'creer' ? null : courant, ch.op === 'supprimer' ? null : ch.apres, r);
      }
      if (touchees.has('history')) elaguerHistorique();
      ecrire(() => controler(touchees, ecritures));
      // Ligne de synthèse : le libellé que l'interface donne à l'opération (« Remplacement de… »), écrite en dernier pour être lue en premier
      const titre = lot.changements.find(ch => ch.collection === 'history' && ch.op === 'creer')?.apres?.text, n = lot.changements.filter(ch => ch.collection !== 'history').length;
      if (typeof titre === 'string' && titre && n) tracer(ctx, 'operation', '', '', titre.slice(0, 300), null, { changements: n }, r);
      poserMeta('revision', r); poserMeta('maj', Date.now());
      return { revision: r, changements: lot.changements.length };
    });
  }
  /* Remplace toute la base par un document JSON (import, réinitialisation), tout ou rien */
  /* Le serveur borne lui-même l'historique affiché : les postes n'ont pas à s'accorder sur la ligne à retirer */
  function elaguerHistorique() { p.lancer('DELETE FROM journal WHERE rowid NOT IN (SELECT rowid FROM journal ORDER BY date DESC, rowid DESC LIMIT ?)', [HISTORIQUE_MAX]); }
  /* Identifiants qui ne portent pas le préfixe de leur collection : créés avant que la règle existe. Ils restent utilisables. */
  function identifiantsHorsNorme() {
    const liste = [];
    for (const c of ORDRE) if (PREFIXES[c]) for (const l of p.tous(`SELECT id FROM ${COLLECTIONS[c].table} WHERE substr(id, 1, ?) <> ? ORDER BY rowid`, [PREFIXES[c].length + 1, PREFIXES[c] + '-'])) liste.push({ collection: c, id: l.id });
    return liste;
  }
  /* options.anciens : le document vient d'une sauvegarde de cette base ; aucun identifiant n'est rejugé.
     Sinon, seuls les identifiants déjà en base avant le remplacement sont admis sans préfixe. */
  function remplacerBase(doc, ctx = null, trace = { action: 'remplacement', libelle: 'Remplacement de toute la base' }, { anciens = false } = {}) {
    if (!doc || typeof doc !== 'object' || !doc.meta || doc.meta.app !== APP) throw new ErreurMetier('invalide', 'Ce document n\'est pas une base NetCarto.');
    // Un export plus ancien n'a pas les sections ajoutées depuis : elles valent une liste vide
    for (const c of FACULTATIVES) if (doc[c] === undefined) doc = { ...doc, [c]: [] };
    for (const c of ORDRE) if (!Array.isArray(doc[c])) throw new ErreurMetier('invalide', `Section « ${c} » absente ou invalide.`);
    return p.transaction(() => {
      const connus = new Set(anciens ? [] : identifiantsHorsNorme().map(x => x.collection + ' ' + x.id));
      for (const c of [...ORDRE].reverse()) p.lancer(`DELETE FROM ${COLLECTIONS[c].table}`);
      for (const c of ORDRE) {
        // Le journal est fourni du plus récent au plus ancien : on l'écrit dans l'ordre chronologique
        const liste = c === 'history' ? [...doc[c]].reverse() : doc[c];
        liste.forEach((o, i) => ecrire(() => inserer(c, o, anciens || connus.has(c + ' ' + o?.id)), `${LIBELLE[COLLECTIONS[c].table]} n° ${i + 1} : ${nomDe(c, o)}`));
      }
      ecrire(() => controler(null));
      // Un fichier importé respecte les mêmes bornes qu'une saisie ; une sauvegarde de cette base se restaure telle qu'elle est
      if (!anciens) { const m = grandeursDeLaBase(p); if (m) throw new ErreurMetier('regle', m); }
      const r = revision() + 1;
      tracer(ctx, trace.action, '', '', trace.libelle, null, Object.fromEntries(ORDRE.map(c => [c, doc[c].length])), r);
      poserMeta('revision', r); poserMeta('maj', Date.now()); poserMeta('demo', doc.meta.demo ? 1 : 0); poserMeta('seq', +doc.meta.seq || 0); poserMeta('initialisee', 1);
      return { revision: r };
    });
  }
  /* Première ouverture : la base reçoit le modèle de départ (VLAN usuels, catalogue, stock à zéro), sans aucun site */
  function initialiser(depart) {
    if (meta('initialisee')) return false;
    p.transaction(() => {
      for (const v of depart?.vlans || []) inserer('vlans', v);
      for (const c of depart?.catalog || []) { inserer('catalog', c); inserer('stock', { catalogId: c.id, available: 0, threshold: 0, location: '', roomId: null }); }
      poserMeta('initialisee', 1); poserMeta('demo', 0); poserMeta('maj', Date.now()); if (!meta('revision')) poserMeta('revision', 0);
    });
    return true;
  }
  /* La base est-elle vide, au sens « rien à perdre » ? Ni site, ni équipement, ni baie, ni stock saisi.
     Depuis la version 0.27.0, une base sans aucun site peut contenir du stock et des équipements sans emplacement :
     « aucun site » ne suffit plus, sans quoi un import l'écraserait sans la sauvegarder. */
  const estVide = () => !p.un('SELECT 1 AS x FROM sites LIMIT 1') && !p.un('SELECT 1 AS x FROM equipements LIMIT 1') && !p.un('SELECT 1 AS x FROM baies LIMIT 1') && !p.un('SELECT 1 AS x FROM stock WHERE disponible > 0 LIMIT 1');
  return { comptes, tracer, lire, lister, lireBase, appliquerLot, remplacerBase, identifiantsHorsNorme, initialiser, revision, versionSchema: () => versionSchema, estVide, fermer: () => p.fermer(),
    /* La base se lit-elle ET s'écrit-elle ? Renvoie '' si oui, sinon la cause. Une simple lecture réussit encore disque plein ou en lecture seule. */
    defautEcriture() { try { poserMeta('sante', Date.now()); return ''; } catch (e) { return e.message; } },
    /* Repères gardés par le serveur lui-même (dernière sauvegarde planifiée…) */
    repere: cle => meta('repere_' + cle), poserRepere: (cle, valeur) => poserMeta('repere_' + cle, valeur) };
}
module.exports = { creerDepot };
