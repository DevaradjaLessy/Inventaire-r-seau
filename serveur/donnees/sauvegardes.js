/* Sauvegardes de la base : copies complètes et cohérentes, faites pendant que le serveur tourne.
   Un fichier par sauvegarde : netcarto-AAAA-MM-JJ_HHMMSS-motif.sqlite
   Motifs : auto (planifiée), manuelle, avant-migration-NNN, avant-restauration, avant-remplacement.
   Les sauvegardes « auto » sont purgées d'office, et seules les dernières « avant-remplacement » sont gardées ;
   les autres restent jusqu'à ce qu'un administrateur les supprime. */
'use strict';
const fs = require('fs'), path = require('path');
const { ErreurMetier } = require('./erreurs');

const NOM = /^netcarto-(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})-([a-z0-9-]+)\.sqlite$/;
const PARTIEL = '.partiel', RESTE = /^netcarto-[\w-]+\.sqlite\.partiel(-journal)?$/;
const REMPLACEMENTS_GARDES = 5;   // copies « avant-remplacement » conservées : des imports répétés ne remplissent pas le disque
const deux = n => String(n).padStart(2, '0');
const horodatage = d => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}_${deux(d.getHours())}${deux(d.getMinutes())}${deux(d.getSeconds())}`;

/* Liste des sauvegardes d'un dossier, de la plus récente à la plus ancienne */
function listerDossier(dossier) {
  if (!fs.existsSync(dossier)) return [];
  return fs.readdirSync(dossier).map(nom => {
    const m = NOM.exec(nom);
    if (!m) return null;
    let taille = 0; try { taille = fs.statSync(path.join(dossier, nom)).size; } catch { return null; }
    return { nom, date: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime(), taille, motif: m[7].replace(/-\d+$/, x => (/^-\d{3}$/.test(x) ? x : '')) };
  }).filter(Boolean).sort((a, b) => b.date - a.date || b.nom.localeCompare(a.nom));
}
/* Chemin d'une sauvegarde désignée par son nom : jamais un chemin fourni par l'appelant */
function cheminDans(dossier, nom) {
  if (typeof nom !== 'string' || !NOM.test(nom) || !fs.existsSync(path.join(dossier, nom))) throw new ErreurMetier('introuvable', 'Sauvegarde introuvable.');
  return path.join(dossier, nom);
}

/* options : { pilote, controler, dossier, reglages: { actif, heure, conserver }, horloge } */
function creerSauvegardes({ pilote, controler, dossier, reglages, horloge = () => Date.now() }) {
  let depot = null, lireSauvegarde = null;
  /* Copie la base en service dans un nouveau fichier, puis vérifie la copie */
  function creer(motif = 'manuelle') {
    fs.mkdirSync(dossier, { recursive: true, mode: 0o700 });
    const base = `netcarto-${horodatage(new Date(horloge()))}-${motif}`;
    let nom = `${base}.sqlite`;
    for (let i = 2; fs.existsSync(path.join(dossier, nom)); i++) nom = `${base}-${i}.sqlite`;
    // La copie s'écrit sous un nom provisoire, qui n'est pas un nom de sauvegarde : tant qu'elle n'est pas contrôlée, elle n'est ni listée,
    // ni comptée parmi les sauvegardes gardées, ni prise pour « la sauvegarde du jour ». Disque plein ou arrêt brutal ne laissent donc rien de trompeur.
    const fichier = path.join(dossier, nom), provisoire = fichier + PARTIEL;
    const abandon = () => { for (const f of [provisoire, provisoire + '-journal']) fs.rmSync(f, { force: true }); };
    try { pilote.sauvegarder(provisoire); } catch (e) { abandon(); throw e; }
    const etat = controler(provisoire);
    if (!etat.ok) { abandon(); throw new Error(`Sauvegarde abandonnée : la copie n'est pas lisible (${etat.erreur}).`); }
    try { fs.chmodSync(provisoire, 0o600); } catch { /* droits non gérés sur ce système */ }
    fs.renameSync(provisoire, fichier);
    return listerDossier(dossier).find(s => s.nom === nom);
  }
  const lister = () => listerDossier(dossier);
  const chemin = nom => cheminDans(dossier, nom);
  /* Retire les copies partielles laissées par un arrêt brutal pendant une sauvegarde */
  function balayer() { if (fs.existsSync(dossier)) for (const f of fs.readdirSync(dossier)) if (RESTE.test(f)) fs.rmSync(path.join(dossier, f), { force: true }); }
  function supprimer(nom) { fs.rmSync(chemin(nom)); return { ok: true }; }
  /* Ne garde que les sauvegardes automatiques les plus récentes */
  function purger() {
    const autos = lister().filter(s => s.motif === 'auto');
    for (const s of autos.slice(reglages.conserver)) fs.rmSync(path.join(dossier, s.nom), { force: true });
  }
  /* Planification : fait la sauvegarde du jour si l'heure est passée et qu'elle n'existe pas encore.
     Un serveur resté arrêté rattrape donc à son retour. Renvoie la sauvegarde créée, ou null. */
  function echeance() {
    if (!reglages.actif) return null;
    const [h, m] = reglages.heure.split(':').map(Number), t = horloge(), due = new Date(t);
    due.setHours(h, m, 0, 0);
    if (due.getTime() > t) due.setDate(due.getDate() - 1);
    // L'échéance faite est notée dans la base, en temps absolu. La déduire du nom du dernier fichier (heure locale) trompait dans deux cas :
    // une horloge avancée puis corrigée (fichier « du futur » : plus aucune sauvegarde), et l'heure rejouée du passage à l'heure d'hiver.
    let faite = +(depot?.repere('sauvegarde_auto') || 0);
    if (!faite) { const derniere = lister().find(s => s.motif === 'auto' && s.date <= t); faite = derniere ? derniere.date : 0; }   // base d'avant ce repère
    if (faite > t) faite = 0;   // repère posé sous une horloge en avance : il ne dispense de rien
    if (faite >= due.getTime()) return null;
    const s = creer('auto');
    depot?.poserRepere('sauvegarde_auto', t);
    purger();
    return s;
  }
  /* Restauration à chaud : les données d'inventaire de la sauvegarde remplacent celles en service, en une transaction.
     Les comptes, les sessions et le journal d'audit en service sont gardés. L'état d'avant est sauvegardé. */
  function restaurer(nom, ctx = null) {
    const fichier = chemin(nom), etat = controler(fichier);
    if (!etat.ok) throw new ErreurMetier('regle', `Sauvegarde illisible ou abîmée : elle ne peut pas être restaurée (${etat.erreur}).`);
    const doc = lireSauvegarde(fichier);
    const avant = creer('avant-restauration');
    const r = depot.remplacerBase(doc, ctx, { action: 'restauration', libelle: `Restauration de la sauvegarde ${nom}` }, { anciens: true });
    return { ...r, avant: avant.nom };
  }
  /* Remplacement de toute la base (import d'un fichier, réinitialisation) : l'état en service est copié juste avant.
     Une base sans aucun site n'a rien à garder. Si le document est refusé, la copie devenue inutile est retirée. */
  function remplacer(doc, ctx = null) {
    const avant = depot.estVide() ? null : creer('avant-remplacement');
    let r;
    try { r = depot.remplacerBase(doc, ctx); }
    catch (e) { if (avant) fs.rmSync(path.join(dossier, avant.nom), { force: true }); throw e; }
    for (const s of lister().filter(x => x.motif === 'avant-remplacement').slice(REMPLACEMENTS_GARDES)) fs.rmSync(path.join(dossier, s.nom), { force: true });
    return { ...r, avant: avant ? avant.nom : null };
  }
  return { creer, lister, chemin, supprimer, purger, balayer, echeance, restaurer, remplacer, dossier, reglages: () => ({ actif: reglages.actif, heure: reglages.heure, conserver: reglages.conserver }),
    attacher(d, lire) { depot = d; lireSauvegarde = lire; } };
}
module.exports = { creerSauvegardes, listerDossier, cheminDans, NOM };
