/* Store : état, index, historique, annulation, sauvegarde locale. Toute modification passe par Store.commit(type, texte, mutation). */
import { APP } from './config.js';
import { declarerGenres, nextId, setRandomIds } from './utils.js';
import { buildDemo, emptyDb } from './demo.js';
import { completer, controlerContenu, defautSaisie, horsPrefixe, GENRE } from './forme.js';
import { incoherence } from './coherence.js';
import { CLES, defaire, diff, ecartEntre, lotInverse } from './ecarts.js';
import { Sync } from './sync.js';
import { Stockage } from './stockage.js';

const Store = {
  db: null, idx: null, undoStack: [], subs: new Set(), saveTimer: 0, saveError: false,
  onSaveError: null,   // appelé une fois si la sauvegarde locale échoue (branché par l'interface)
  MAX_UNDO: 25, MAX_HISTORY: 400,

  mode: 'local',        // local : démonstration dans le navigateur ; serveur : base sur le serveur NetCarto
  onSyncError: null,    // appelé quand le serveur refuse une modification (branché par l'interface)
  onExternalChange: null,
  /* Compte les fois où les objets de la base ont été remplacés par d'autres (base relue sur le serveur, import, retour arrière complet).
     Une fenêtre ouverte avant un tel remplacement tient des objets périmés : elle compare ce nombre avant de valider. */
  generation: 0,
  /* L'interface dit si la base peut être relue maintenant (non, tant qu'une fenêtre de saisie est ouverte) */
  rechargementPermis: () => true,
  rechargementAttendu: false,

  /* Mode serveur : la base vient de l'API, et chaque modification y est envoyée */
  async initServeur(api) {
    this.mode = 'serveur'; Sync.api = api; setRandomIds(true);
    await this.recharger(false);
    // Un autre poste a écrit : la base est relue, sauf sous une fenêtre ouverte, où la relecture attend sa fermeture (voir rattraper)
    Sync.surChangementExterne = async () => {
      if (!this.rechargementPermis()) { this.rechargementAttendu = true; return; }
      this.rechargementAttendu = false;
      // Serveur momentanément injoignable : nouvel essai au prochain passage. Base refusée par le contrôle : l'utilisateur doit le savoir,
      // sinon sa page reste figée sur un état ancien sans rien dire
      try { await this.recharger(); this.onExternalChange?.(); } catch (e) { if (/^Base reçue du serveur invalide/.test(e.message)) this.onBaseInvalide?.(e.message); }
    };
    Sync.surveiller();
  },
  /* Relit toute la base sur le serveur. L'historique d'annulation, devenu périmé, est vidé. */
  async recharger(prevenir = true) {
    // Base déjà en service : un identifiant créé avant la règle des préfixes y est admis (le serveur n'en accepte plus de nouveaux)
    const d = await Sync.charger(), err = this.validate(d, { anciens: true });
    if (err) throw new Error('Base reçue du serveur invalide : ' + err);
    this.db = d; this.undoStack = []; this.generation++;
    this.reindex();
    if (prevenir) this.emit();
  },
  /* Fait la relecture qui attendait la fermeture d'une fenêtre */
  rattraper() {
    if (!this.rechargementAttendu || !this.rechargementPermis()) return;
    // Des envois sont en cours (la fenêtre vient d'être validée) : la relecture se fera quand le serveur les aura confirmés
    if (Sync.enAttente) Sync.aRelire = true; else Sync.surChangementExterne?.();
  },
  /* Envoie au serveur l'écart entre deux états. En cas de refus, l'écran revient en arrière. */
  pousser(avant, type, text, jeton) {
    const changements = diff(avant, this.db);
    if (!changements.length) return;
    Sync.envoyerLot({ type, texte: text || '', changements }).catch(e => this.surRefus(e, jeton));
  },
  /* Refuse une modification que le rôle du compte ne permet pas (le serveur la refuserait de toute façon) */
  autoriser(admin = false) {
    if (this.mode !== 'serveur') return;
    const role = Sync.utilisateur?.role;
    if (role === 'lecture') throw new Error('Votre compte est en lecture seule : aucune modification n\'est possible.');
    if (admin && role !== 'administrateur') throw new Error('Remplacer toute la base est réservé aux administrateurs.');
  },
  get utilisateur() { return Sync.utilisateur; },
  async surRefus(e, jeton) {
    if (e.code === 'abandon') return;
    const i = this.undoStack.findIndex(u => u.jeton === jeton);
    if (e.code === 'conflit' || i < 0) {
      // Quelqu'un d'autre a modifié la base, ou l'état local n'est plus sûr : on repart de la base du serveur
      try { await this.recharger(); } catch { /* serveur injoignable : l'état local est gardé, le prochain envoi le signalera */ }
    } else {
      // Retour à l'état d'avant la modification refusée ; les modifications suivantes, bâties dessus, sont abandonnées
      while (this.undoStack.length > i) this.revenir(this.undoStack.pop());
      this.reindex(); this.emit();
    }
    if (e.code === 'reseau') Sync.poser('horsligne');
    if (e.code !== 'acces') this.onSyncError?.(e);   // session expirée : l'écran de connexion s'affiche déjà
  },

  /* Mode démonstration : la base vient du stockage du navigateur, ou du jeu de démonstration.
     La base retrouvée est gardée en copie de secours avant toute nouvelle modification. */
  async init() {
    let d = null;
    try { d = await Stockage.lire(); } catch { /* stockage illisible */ }
    const refus = d ? this.validate(d, { anciens: true }) : null, retrouvee = d && !refus;
    this.db = retrouvee ? d : buildDemo();
    this.reindex();
    if (retrouvee) { await Stockage.copier(this.db); this.enregistrer(); }
    // Base enregistrée mais refusée par le contrôle : elle n'est pas jetée. Gardée en copie de secours, et l'interface prévient (baseRefusee).
    else if (d) { await Stockage.copier(d, true); this.baseRefusee = refus; }
    // Une modification en attente est écrite avant que la page soit quittée ou mise en arrière-plan
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.saveTimer) this.enregistrer(); });
  },
  /* Vérifie qu'un objet ressemble à une base NetCarto. Renvoie le premier défaut, en clair, ou null.
     anciens : la base est déjà la nôtre (relue du serveur ou du navigateur) ; ses identifiants sans préfixe sont admis.
     Sinon (fichier importé), seuls ceux que la base en cours contient déjà le sont. */
  validate(d, { anciens = false } = {}) {
    if (!d || typeof d !== 'object' || !d.meta || d.meta.app !== APP.name) return 'Ce fichier n\'est pas un export NetCarto.';
    if (d.meta.schemaVersion > APP.schemaVersion) return 'Ce fichier vient d\'une version plus récente de NetCarto.';
    // Compteur d'identifiants : un nombre entier positif. Absent (fichier ancien, base du serveur), il repart de zéro. D'une autre forme,
    // le fichier est refusé : un compteur qui n'est pas un nombre donnait des identifiants « …-NaN » à tout ce qui était créé ensuite.
    // Dans une base déjà enregistrée, un compteur abîmé est réparé (il repart de l'heure courante, au-dessus de tout compteur réel) plutôt que de faire refuser la base.
    if (d.meta.seq === undefined || d.meta.seq === null) d.meta.seq = 0;
    else if (!Number.isSafeInteger(d.meta.seq) || d.meta.seq < 0 || d.meta.seq > 1e15) { if (!anciens) return 'Ce fichier a un compteur d\'identifiants invalide (« meta.seq »).'; d.meta.seq = Date.now(); }
    // Sections ajoutées après la première version : un fichier plus ancien, qui ne les a pas, reste accepté
    if (d.interventions === undefined) d.interventions = [];
    if (d.units === undefined) d.units = [];   // exemplaires en réserve : section ajoutée en version 0.29.0
    for (const k of Object.keys(emptyDb())) if (k !== 'meta' && !Array.isArray(d[k])) return `Section « ${k} » absente ou invalide.`;
    // Contrôle du contenu : types, listes fermées, références, unicité (voir forme.js, pendant du schéma du serveur)
    const connus = !anciens && this.db ? new Set(Object.keys(GENRE).flatMap(k => (this.db[k] || []).filter(e => horsPrefixe(k, e.id)).map(e => k + ' ' + e.id))) : null;
    // Champs omis : complétés par leur valeur vide, comme le serveur les attend (un fichier accepté ici l'est alors aussi par lui)
    completer(d);
    const forme = controlerContenu(d, Object.keys(emptyDb()).filter(k => k !== 'meta'), anciens ? () => true : (k, id) => connus?.has(k + ' ' + id), anciens);
    // Un fichier qui entre respecte aussi les règles que le serveur fait tenir par sa base (coherence.js). Une base déjà enregistrée s'ouvre toujours.
    return forme || (anciens ? null : incoherence(d));
  },
  /* Sauvegarde locale (IndexedDB), avec un court délai pour regrouper les modifications */
  save() {
    if (this.mode === 'serveur') return;   // en mode serveur, rien n'est gardé dans le navigateur
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.enregistrer(), 300);
  },
  enregistrer() {
    clearTimeout(this.saveTimer); this.saveTimer = 0;
    return Stockage.ecrire(this.db).then(() => { this.saveError = false; }, () => { if (!this.saveError) this.onSaveError?.(); this.saveError = true; });
  },
  /* Reconstruit tous les index de recherche rapide */
  reindex() {
    const d = this.db;
    const I = { id: new Map(), cat: new Map(), stock: new Map(), vlan: new Map(), portsByDev: new Map(), cabByEnd: new Map(), devByRack: new Map(), devByRoom: new Map(), outByRoom: new Map(), racksByRoom: new Map(), roomsByFloor: new Map(), floorsByBld: new Map(), bldBySite: new Map(), devByCat: new Map(), unitsByCat: new Map() };
    const push = (m, k, v) => { if (k == null) return; const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
    for (const k of ['sites', 'buildings', 'floors', 'rooms', 'racks', 'devices', 'ports', 'outlets', 'cables']) for (const e of d[k]) I.id.set(e.id, e);
    for (const c of d.catalog) { I.cat.set(c.id, c); I.id.set(c.id, c); }
    for (const s of d.stock) I.stock.set(s.catalogId, s);
    for (const u of d.units || []) push(I.unitsByCat, u.catalogId, u);
    for (const v of d.vlans) I.vlan.set(v.id, v);
    for (const b of d.buildings) push(I.bldBySite, b.siteId, b);
    for (const f of d.floors) push(I.floorsByBld, f.buildingId, f);
    for (const r of d.rooms) push(I.roomsByFloor, r.floorId, r);
    for (const r of d.racks) { push(I.racksByRoom, r.roomId, r); push(I.devByCat, r.catalogId, r); }
    for (const x of d.devices) { push(I.devByRack, x.rackId, x); push(I.devByRoom, x.roomId, x); if (x.status !== 'retired') push(I.devByCat, x.catalogId, x); }
    for (const p of d.ports) push(I.portsByDev, p.deviceId, p);
    for (const o of d.outlets) push(I.outByRoom, o.roomId, o);
    for (const c of d.cables) { push(I.cabByEnd, c.a, c); push(I.cabByEnd, c.b, c); }
    for (const a of I.floorsByBld.values()) a.sort((x, y) => x.level - y.level);
    for (const a of I.devByRack.values()) a.sort((x, y) => y.u - x.u);
    this.idx = I;
    // Objets créés avant la règle des préfixes : leur genre ne se lit pas dans leur identifiant, on le déclare d'après leur section
    const hors = new Map();
    for (const [k, genre] of Object.entries(GENRE)) for (const e of d[k] || []) if (horsPrefixe(k, e.id)) hors.set(e.id, genre);
    declarerGenres(hors);
    Cache.clear();
  },
  /* Applique une modification : instantané pour l'annulation, mutation, historique, index, sauvegarde, notification */
  commit(type, text, fn, ref = null) {
    this.autoriser();
    const snap = JSON.stringify(this.db);
    let res;
    try { res = fn(this.db); }
    catch (e) { this.db = JSON.parse(snap); this.generation++; this.reindex(); throw e; }
    const jeton = ++this.jetons;
    let hid = null;   // entrée de l'historique liée à cette modification (pour « revenir avant »)
    if (text) {
      hid = nextId(this.db, 'h');
      this.db.history.unshift({ id: hid, ts: Date.now(), type, text, ref });
      if (this.db.history.length > this.MAX_HISTORY) this.db.history.length = this.MAX_HISTORY;
    }
    this.db.meta.updatedAt = Date.now();
    this.reindex();
    // L'annulation garde l'écart avec l'état d'avant, pas une copie de toute la base
    const avant = JSON.parse(snap), { changements, retour } = ecartEntre(avant, this.db);
    // Aucune saisie ne doit laisser une base que le contrôle refuserait à l'ouverture suivante : ce qui vient d'être créé ou modifié est contrôlé ici
    const refus = this.defautDe(avant, changements);
    if (refus) { this.db = avant; this.generation++; this.reindex(); throw new Error(`Saisie refusée — ${refus} Rien n'a été modifié.`); }
    this.undoStack.push({ retour, text, jeton, hid });
    if (this.undoStack.length > this.MAX_UNDO) this.undoStack.shift();
    this.save(); this.emit();
    if (this.mode === 'serveur' && changements.length) Sync.envoyerLot({ type, texte: text || '', changements }).catch(e => this.surRefus(e, jeton));
    return res;
  },
  /* Premier défaut des éléments qu'une modification vient de créer ou de changer, ou '' */
  defautDe(avant, changements) {
    const I = this.idx, existe = (collections, id) => collections.some(c => (c === 'catalog' ? I.cat.has(id) : I.id.has(id)));
    const solde = {};
    for (const ch of changements) {
      if (ch.op !== 'modifier') solde[ch.collection] = (solde[ch.collection] || 0) + (ch.op === 'creer' ? 1 : -1);
      if (ch.op === 'supprimer' || ch.collection === 'history') continue;
      const m = defautSaisie(ch.collection, ch.apres, existe, ch.op === 'creer');
      if (m) return m;
    }
    // Un élément ajouté avec l'identifiant d'un autre échappe au calcul d'écarts : le nombre de lignes le trahit
    for (const c of Object.keys(CLES)) if (c !== 'history' && this.db[c].length !== (avant[c] || []).length + (solde[c] || 0)) return `section « ${c} » : identifiant en double.`;
    return '';
  },
  /* Annule la dernière modification */
  undo() {
    if (!this.undoStack.length) return null;
    this.autoriser();
    const u = this.undoStack.pop(), avant = this.db, texte = `Annulation : ${u.text || 'modification'}`;
    const lot = this.mode === 'serveur' && u.retour ? lotInverse(this.db, u.retour) : null;
    this.revenir(u);
    this.reindex(); this.save(); this.emit();
    if (lot && lot.length) Sync.envoyerLot({ type: 'annulation', texte, changements: lot }).catch(e => this.surRefus(e, -1));
    else if (this.mode === 'serveur' && u.snap) this.pousser(avant, 'annulation', texte, -1);
    return u.text || 'modification';
  },
  /* Remet la base dans l'état d'avant une entrée de la pile d'annulation : écart (cas courant) ou copie complète (remplacement de la base) */
  revenir(u) { this.generation++; if (u.snap) this.db = JSON.parse(u.snap); else defaire(this.db, u.retour); },
  /* Remplace toute la base (import, réinitialisation). L'ancienne base reste annulable. */
  replace(db, text) {
    this.autoriser(true);
    this.undoStack.push({ snap: JSON.stringify(this.db), text });
    if (this.undoStack.length > this.MAX_UNDO) this.undoStack.shift();
    this.db = db; this.generation++;
    this.db.history.unshift({ id: nextId(this.db, 'h'), ts: Date.now(), type: 'import', text, ref: null });
    this.reindex(); this.save(); this.emit();
    if (this.mode === 'serveur') Sync.remplacer(this.db).catch(e => this.surRefus(e, -1));
  },
  jetons: 0,
  rev: 0,   // numéro de version, augmenté à chaque modification
  on(fn) { this.subs.add(fn); },
  emit() { this.rev++; for (const fn of this.subs) fn(); },
};
/* Cache des calculs coûteux, vidé à chaque modification de la base */
const Cache = {
  m: new Map(),
  get(key, fn) { if (!this.m.has(key)) this.m.set(key, fn()); return this.m.get(key); },
  clear() { this.m.clear(); },
};

/* Retire un objet d'une liste de la base, en le cherchant par son identifiant. S'il n'y est plus, rien n'est retiré et
   l'opération est refusée : « liste.splice(liste.indexOf(objet), 1) » retirait alors le DERNIER élément de la liste. */
function retirer(liste, objet) {
  const i = liste.findIndex(x => x === objet || (objet && objet.id !== undefined && x.id === objet.id));
  if (i < 0) throw new Error('Cet élément n\'existe plus : la base a changé entre-temps. Rien n\'a été modifié.');
  return liste.splice(i, 1)[0];
}

export { Cache, retirer, Store };
