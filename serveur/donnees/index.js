/* Couche d'accès aux données : point d'entrée. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { ouvrir, controler, annexes } = require('./pilote-sqlite');
const { migrer } = require('./migrations');
const { creerDepot } = require('./depot');
const { ErreurMetier } = require('./erreurs');
const { RESSOURCES, COLLECTIONS } = require('./schema');
const { creerSauvegardes, listerDossier, cheminDans } = require('./sauvegardes');

const REGLAGES_SAUVEGARDES = { actif: true, heure: '02:30', conserver: 14, dossier: '' };
const dossierSauvegardes = (fichier, reglages) => reglages.dossier || path.join(path.dirname(fichier), 'sauvegardes');
const sansAnnexes = fichier => { for (const f of annexes(fichier)) fs.rmSync(f, { force: true }); };

/* Lit une sauvegarde comme un document JSON, sans toucher au fichier d'origine :
   une copie de travail est ouverte, mise au niveau du schéma actuel, lue, puis supprimée. */
function lireSauvegarde(fichier, dossierTravail) {
  const copie = path.join(dossierTravail, `lecture-${crypto.randomBytes(6).toString('hex')}.sqlite`);
  fs.copyFileSync(fichier, copie);
  let pilote = null;
  try {
    pilote = ouvrir(copie);
    const { version } = migrer(pilote);
    return creerDepot(pilote, version).lireBase();
  } finally { try { pilote?.fermer(); } catch { /* déjà fermée */ } fs.rmSync(copie, { force: true }); sansAnnexes(copie); }
}

/* Ouvre (ou crée) la base, applique les migrations manquantes, puis pose le modèle de départ si la base est neuve.
   Une base existante est sauvegardée juste avant sa première migration en attente.
   options : { fichier, depart: { vlans, catalog }, sauvegardes: { actif, heure, conserver, dossier }, horloge } */
function ouvrirBase({ fichier, depart = null, sauvegardes = null, horloge = () => Date.now() }) {
  const reglages = { ...REGLAGES_SAUVEGARDES, ...sauvegardes }, memoire = fichier === ':memory:';
  const dossierS = memoire ? '' : dossierSauvegardes(fichier, reglages), existantes = memoire ? [] : listerDossier(dossierS);
  // Ce qu'il faut dire à l'exploitant quand la base ne peut pas servir : le fichier, la dernière sauvegarde, la commande
  const remede = () => (existantes.length ? ` Dernière sauvegarde : ${existantes[0].nom} (dossier ${dossierS}). Pour la remettre : netcarto restaurer ${existantes[0].nom}` : ' Aucune sauvegarde dans ' + dossierS + '.');
  const presente = !memoire && fs.existsSync(fichier) && fs.statSync(fichier).size > 0;
  // Base absente ou vide alors que des sauvegardes existent : ce n'est pas une installation neuve, c'est un dossier de données non monté
  // ou un fichier perdu. Créer une base neuve par-dessus ferait croire que tout a disparu.
  if (!memoire && !presente && existantes.length) throw new Error(`La base est absente ou vide (${fichier}), alors que des sauvegardes existent : le dossier de données est-il bien monté ?${remede()} Pour repartir d'une base neuve, écartez d'abord le dossier des sauvegardes.`);
  let pilote;
  try { pilote = ouvrir(fichier); }
  catch (e) { throw new Error(`Le fichier ${fichier} n'est pas une base NetCarto lisible, ou elle est abîmée (${e.message}).${remede()}`); }
  try {
    if (presente) { const etat = pilote.verifier(); if (etat !== 'ok') throw new Error(`La base ${fichier} est abîmée (${String(etat).slice(0, 200)}). Le serveur ne démarre pas dessus.${remede()}`); }
    // Restes d'un arrêt brutal : copies de travail d'une restauration interrompue (les sauvegardes partielles sont balayées plus bas)
    if (!memoire) for (const f of fs.readdirSync(path.dirname(fichier))) if (/^lecture-[0-9a-f]{12}\.sqlite(-wal|-shm|-journal)?$/.test(f) || f === path.basename(fichier) + '.restauration') fs.rmSync(path.join(path.dirname(fichier), f), { force: true });
    const sv = memoire ? null : creerSauvegardes({ pilote, controler, dossier: dossierS, reglages, horloge });
    sv?.balayer();
    let sauvee = false, version;
    try { ({ version } = migrer(pilote, { avant: v => { if (sv && !sauvee) { sauvee = true; sv.creer(`avant-migration-${String(v).padStart(3, '0')}`); } } })); }
    catch (e) {
      if (!e.schemaPlusRecent) throw e;
      const avant = existantes.find(s => s.nom.includes(`avant-migration-${String(e.schemaPlusRecent).padStart(3, '0')}`));
      throw new Error(`Cette base a été ouverte par une version plus récente de NetCarto (${e.message}). Ce programme ne la servira pas : remettez la version récente${avant ? `, ou revenez à l'état d'avant sa mise à jour : netcarto restaurer ${avant.nom}` : ''}.`);
    }
    const depot = creerDepot(pilote, version);
    depot.initialiser(depart);
    if (sv) sv.attacher(depot, f => lireSauvegarde(f, path.dirname(fichier)));
    depot.sauvegardes = sv;
    return depot;
  } catch (e) { pilote.fermer(); throw e; }
}

/* Restauration complète, serveur arrêté : le fichier de la base est remplacé par la sauvegarde (comptes et journal d'audit compris).
   source : nom d'une sauvegarde du dossier, ou chemin d'un fichier. L'état d'avant est gardé dans le dossier des sauvegardes.
   Renvoie { source, avant, version, revision }. */
function restaurerFichier({ fichier, source, sauvegardes = null, horloge = () => Date.now() }) {
  const reglages = { ...REGLAGES_SAUVEGARDES, ...sauvegardes }, dossier = dossierSauvegardes(fichier, reglages);
  let origine;
  try { origine = cheminDans(dossier, source); } catch { origine = path.resolve(String(source)); }
  if (!fs.existsSync(origine) || !fs.statSync(origine).isFile()) throw new Error(`Sauvegarde introuvable : ${source}`);
  const etat = controler(origine);
  if (!etat.ok) throw new Error(`Sauvegarde illisible ou abîmée : rien n'a été modifié (${etat.erreur}).`);
  // L'état actuel est mis de côté : copie propre si la base se lit encore, copie brute du fichier sinon
  let avant = null;
  if (fs.existsSync(fichier)) {
    let pilote = null;
    try { pilote = ouvrir(fichier); avant = creerSauvegardes({ pilote, controler, dossier, reglages, horloge }).creer('avant-restauration').nom; }
    catch { fs.mkdirSync(dossier, { recursive: true }); avant = `base-abimee-${Date.now()}.sqlite`; fs.copyFileSync(fichier, path.join(dossier, avant)); }
    finally { try { pilote?.fermer(); } catch { /* déjà fermée */ } }
  }
  // Remplacement : la copie est écrite à côté, puis renommée d'un coup à la place de la base
  const provisoire = fichier + '.restauration';
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  fs.copyFileSync(origine, provisoire);
  sansAnnexes(fichier);
  fs.renameSync(provisoire, fichier);
  // Ouverture de contrôle : applique les migrations si la sauvegarde date d'une version plus ancienne
  const depot = ouvrirBase({ fichier, sauvegardes: reglages, horloge });
  try { return { source: origine, avant, version: depot.versionSchema(), revision: depot.revision() }; } finally { depot.fermer(); }
}
module.exports = { ouvrirBase, restaurerFichier, listerDossier, dossierSauvegardes, REGLAGES_SAUVEGARDES, ErreurMetier, RESSOURCES, COLLECTIONS };
