/* Application NetCarto : assemble la base, le module de supervision, l'API et le service des fichiers.
   Ce fichier ne lit ni la ligne de commande ni l'environnement : il reçoit sa configuration (voir config.js). */
'use strict';
const crypto = require('crypto'), fs = require('fs'), http = require('http'), https = require('https'), os = require('os'), path = require('path');
const { ouvrirBase } = require('./donnees');
const { modeleDeDepart, jeuDeDemonstration, bibliotheque } = require('./depart');
const { creerApi, VERSION } = require('./api/routes');
const { creerStatique } = require('./api/statique');
const { creerReleveur } = require('../connecteurs/lib/releveur');
const { DEFAUTS, controlerSauvegardes, controlerCourriel } = require('./config');
const { creerCourrier } = require('./courrier');
const { creerSecurite } = require('./securite');
const { preparerHttps } = require('./securite/certificat');

const PREFIXE = '/api/v1', VERROU = 'netcarto.verrou';
/* Témoin « serveur en marche », posé dans le dossier de données : { jeton, pid, machine, demarre, vu, periode }.
   « vu » est rafraîchi par le serveur tant qu'il tourne. Il sert à deux choses : refuser un second serveur sur la même base,
   et refuser une restauration complète sous un serveur actif.
   L'horodatage fait foi. Le numéro de processus et le nom de machine ne prouvent rien à eux seuls : sous Docker, chaque conteneur a son
   processus n° 1, et deux conteneurs peuvent porter le même nom. Ils sont notés pour aider au diagnostic.

   Une seule exception, la « marque de voisinage » : un fichier vide que le serveur pose dans le dossier temporaire du système, au nom du
   jeton de son témoin. Qui voit cette marque partage le système du serveur, donc ses numéros de processus : si le processus noté n'existe
   plus, le serveur est arrêté, à coup sûr. Un service relancé après une chute, ou Windows après un redémarrage, reprend alors sans attendre.
   Un autre conteneur ne voit pas la marque (il a son propre dossier temporaire) : pour lui, rien ne change. */
const TEMOIN_MS = 10000, TEMOIN_FRAIS_MS = 90000;
const marqueTemoin = jeton => path.join(os.tmpdir(), `netcarto-temoin-${jeton}`);
function arreteACoupSur(t) {
  if (!t || !/^[0-9a-f]{24}$/.test(t.jeton || '') || !Number.isInteger(t.pid) || t.pid <= 0 || t.pid === process.pid) return false;
  if (!fs.existsSync(marqueTemoin(t.jeton))) return false;
  try { process.kill(t.pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }   // signal 0 : le processus existe-t-il ?
}
function lireTemoin(dossier) {
  const f = path.join(dossier, VERROU);
  let texte, ecrit;
  try { texte = fs.readFileSync(f, 'utf8').trim(); ecrit = fs.statSync(f).mtimeMs; } catch { return null; }
  // Témoin d'une version précédente : le numéro de processus seul, jamais rafraîchi
  if (/^\d+$/.test(texte)) return { jeton: '', pid: +texte, machine: '', vu: ecrit };
  try { const o = JSON.parse(texte); if (o && !Array.isArray(o) && Number.isInteger(o.pid) && typeof o.machine === 'string') return o; } catch { /* contenu illisible */ }
  // Illisible mais tout juste écrit : un serveur est en train de le poser
  return Date.now() - ecrit < 5000 ? { jeton: '', pid: 0, machine: '', vu: ecrit } : null;
}
/* Un serveur NetCarto tourne-t-il sur ce dossier de données ? Oui tant que le témoin est frais.
   Réponse prudente : après un arrêt brutal, elle reste « oui » pendant 90 secondes au plus. */
function serveurEnMarche(dossier, maintenant = Date.now()) {
  const t = lireTemoin(dossier);
  return !!t && maintenant - (+t.vu || 0) < TEMOIN_FRAIS_MS && !arreteACoupSur(t);
}
const pause = ms => new Promise(ok => setTimeout(ok, ms));
/* Pose le témoin de ce processus. Refuse si un serveur tourne déjà ; un témoin périmé est remplacé. Renvoie de quoi le tenir à jour.
   Un témoin frais ne dit pas si son serveur vit encore (arrêt brutal il y a un instant ?) : on le regarde le temps d'un rafraîchissement.
   S'il bouge, un serveur tourne ; s'il reste immobile, il a été laissé par un arrêt brutal et on le remplace. */
async function poserTemoin(dossier, periode, journal) {
  const f = path.join(dossier, VERROU), jeton = crypto.randomBytes(12).toString('hex'), demarre = Date.now();
  const refus = () => new Error(`un serveur NetCarto est déjà en marche sur ce dossier de données (${dossier}). Arrêtez-le d'abord.`);
  const contenu = () => JSON.stringify({ jeton, pid: process.pid, machine: os.hostname(), demarre, vu: Date.now(), periode });
  // Témoin laissé par un serveur de ce système dont le processus a disparu : sa marque est retirée, et l'on n'attend pas
  const ancien = lireTemoin(dossier);
  if (arreteACoupSur(ancien)) {
    journal(`Le serveur précédent (processus ${ancien.pid}) s'est arrêté sans rendre son témoin : reprise sans attendre.`);
    fs.rmSync(path.join(dossier, VERROU), { force: true }); fs.rmSync(marqueTemoin(ancien.jeton), { force: true });
  }
  if (serveurEnMarche(dossier)) {
    const vu0 = lireTemoin(dossier), attente = Math.min(45000, (+vu0?.periode || TEMOIN_MS) * 1.5 + 1000), fin = Date.now() + attente;
    journal(`Un témoin récent existe dans ${dossier} : vérification qu'aucun autre serveur ne tourne (${Math.ceil(attente / 1000)} s au plus)…`);
    for (;;) {
      await pause(Math.min(250, attente / 8));
      const t = lireTemoin(dossier);
      if (!t) break;                                                  // retiré : l'autre serveur vient de s'arrêter
      if (t.vu !== vu0.vu || t.jeton !== vu0.jeton) throw refus();    // il bouge : un serveur tourne
      if (Date.now() >= fin) break;                                   // immobile : laissé par un arrêt brutal
    }
  }
  fs.mkdirSync(dossier, { recursive: true });
  // Création exclusive : si deux serveurs se lancent en même temps, un seul obtient le témoin
  for (let essai = 0; ; essai++) {
    try { fs.writeFileSync(f, contenu(), { flag: 'wx', mode: 0o600 }); break; }
    catch (e) { if (e.code !== 'EEXIST') throw e; if (essai > 0) throw refus(); const laisse = lireTemoin(dossier); if (laisse?.jeton) fs.rmSync(marqueTemoin(laisse.jeton), { force: true }); fs.rmSync(f, { force: true }); }
  }
  try { fs.writeFileSync(marqueTemoin(jeton), '', { mode: 0o600 }); } catch { /* dossier temporaire fermé à l'écriture : pas de marque, donc l'attente habituelle */ }
  const ecrire = () => { const tmp = `${f}.${jeton}`; try { fs.writeFileSync(tmp, contenu(), { mode: 0o600 }); fs.renameSync(tmp, f); } catch { fs.rmSync(tmp, { force: true }); } };
  return {
    /* Renvoie false si un autre serveur a pris le témoin : celui-ci doit alors s'arrêter.
       Écrit à côté puis renommé : un lecteur ne voit jamais un témoin à moitié écrit. Un témoin effacé par erreur est reposé. */
    rafraichir() { const t = lireTemoin(dossier); if (t && t.jeton !== jeton) return false; ecrire(); return true; },
    /* Retiré seulement par celui qui l'a posé */
    retirer() { try { if (lireTemoin(dossier)?.jeton === jeton) fs.rmSync(f, { force: true }); } catch { /* dossier déjà supprimé */ } fs.rmSync(marqueTemoin(jeton), { force: true }); },
  };
}

/* Démarre le serveur. Renvoie { port, protocole, depot, securite, arreter }.
   options : { journal, horloge, temoinMs (période de rafraîchissement du témoin), surPerte (appelée après l'arrêt si un autre serveur a pris le témoin) } */
async function demarrer(config, { journal = console.log, horloge = () => Date.now(), temoinMs = TEMOIN_MS, surPerte = null } = {}) {
  // Les fichiers créés par le serveur (base, journal d'écriture, sauvegardes, clé) ne sont lisibles que par son compte
  try { process.umask(0o077); } catch { /* sans effet sur ce système */ }
  const cfg = { serveur: { ...DEFAUTS.serveur, ...config.serveur }, donnees: { ...config.donnees }, web: { ...config.web }, supervision: { ...DEFAUTS.supervision, ...config.supervision }, limites: { ...DEFAUTS.limites, ...config.limites }, https: { ...DEFAUTS.https, ...config.https }, securite: { ...DEFAUTS.securite, ...config.securite }, sauvegardes: { ...DEFAUTS.sauvegardes, ...config.sauvegardes }, courriel: { ...DEFAUTS.courriel, ...config.courriel }, demo: !!config.demo, journal };
  controlerSauvegardes(cfg.sauvegardes); controlerCourriel(cfg.courriel);
  if (typeof cfg.https.hsts !== 'boolean') throw new Error('Réglage « https.hsts » invalide : true ou false attendu.');
  // Un seul serveur par dossier de données : le témoin est pris avant d'ouvrir la base, et rendu si la suite échoue
  const periode = Math.max(20, temoinMs), temoin = await poserTemoin(cfg.donnees.dossier, periode, journal), aDefaire = [() => temoin.retirer()];
  let app = null;
  try {
  // Si un autre serveur a pris le témoin malgré tout, celui-ci s'arrête : deux serveurs sur une même base se détruiraient le travail
  const battement = setInterval(() => { if (temoin.rafraichir()) return; clearInterval(battement); journal('Un autre serveur NetCarto a pris ce dossier de données : arrêt de celui-ci.'); Promise.resolve(app?.arreter()).then(() => surPerte?.()); }, periode);
  battement.unref(); aDefaire.push(() => clearInterval(battement));
  const depot = ouvrirBase({ fichier: path.join(cfg.donnees.dossier, 'netcarto.sqlite'), depart: await modeleDeDepart(cfg.web.dossier), sauvegardes: cfg.sauvegardes, horloge });
  aDefaire.push(() => depot.fermer());
  // Objets créés avant la règle des préfixes : ils restent utilisables, mais l'exploitant doit savoir qu'il y en a
  const horsNorme = depot.identifiantsHorsNorme();
  if (horsNorme.length) journal(`Note : ${horsNorme.length} identifiant(s) sans le préfixe de leur famille, créés par une version précédente (${horsNorme.slice(0, 5).map(x => `${x.collection} « ${x.id} »`).join(', ')}${horsNorme.length > 5 ? '…' : ''}). Ils restent utilisables ; tout nouvel objet doit porter son préfixe.`);
  // Option « démonstration » : une base sans aucun site reçoit le jeu de données fictif
  if (cfg.demo && depot.estVide()) { depot.remplacerBase(await jeuDeDemonstration(cfg.web.dossier)); journal('Jeu de démonstration chargé.'); }
  // Sauvegardes planifiées : contrôle au démarrage (rattrapage), puis chaque minute
  const sauvegardes = depot.sauvegardes;
  const echeance = () => { try { const s = sauvegardes.echeance(); if (s) journal(`Sauvegarde automatique : ${s.nom}`); return s; } catch (e) { journal(`Sauvegarde automatique impossible : ${e.message}`); return null; } };
  echeance();
  const minuterie = setInterval(echeance, 60000); minuterie.unref(); aDefaire.push(() => clearInterval(minuterie));
  const releveur = creerReleveur(cfg.supervision.sources, journal); aDefaire.push(() => releveur.arreter());
  // Le premier relevé est attendu trois secondes au plus : une source qui traîne ne doit pas retarder l'ouverture du service.
  // Un intervalle mal écrit, lui, arrête le démarrage tout de suite (demarrer le contrôle avant de lancer quoi que ce soit).
  const premier = releveur.demarrer(cfg.supervision.intervalle); premier.catch(() => {});
  await Promise.race([premier, new Promise(ok => setTimeout(ok, 3000).unref())]);
  const courrier = creerCourrier(cfg.courriel, journal);
  const securite = creerSecurite({ depot, config: cfg.securite, horloge, courrier, journal });
  // HTTPS par défaut : certificat fourni, ou certificat auto-signé créé dans le dossier de données
  const tls = preparerHttps(cfg.https, cfg.donnees.dossier, { hote: cfg.serveur.hote });
  const hsts = !!tls && cfg.https.hsts;   // sans HTTPS, l'en-tête n'a pas de sens
  const api = creerApi({ depot, sauvegardes, releveur, securite, config: cfg, https: !!tls, hsts, certificat: tls, bibliotheque: await bibliotheque(cfg.web.dossier), horloge }), statique = creerStatique(cfg.web.dossier, PREFIXE, { hsts });
  // connectionsCheckingInterval : fréquence à laquelle les liaisons trop lentes sont repérées et coupées
  const serveur = (tls ? https.createServer.bind(https, { cert: tls.cert, key: tls.key, minVersion: 'TLSv1.2', connectionsCheckingInterval: 2000 }) : http.createServer.bind(http, { connectionsCheckingInterval: 2000 }))((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
    if (url.pathname === PREFIXE || url.pathname.startsWith(PREFIXE + '/')) return api(req, res, url.pathname.slice(PREFIXE.length), url.searchParams);
    if (url.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ erreur: `Adresse inconnue. L'API est sous ${PREFIXE}.`, code: 'http' })); }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    statique(url.pathname, res, req.headers['accept-encoding'] || '');
  });
  // Délais : une liaison qui tarde à envoyer ses en-têtes ou sa requête est coupée (attaque par connexions lentes)
  const delais = { enTetes: 10000, requete: 60000, repos: 5000, connexions: 1000 };
  serveur.maxConnections = delais.connexions;   // au-delà, les nouvelles liaisons sont refusées : le serveur ne s'épuise pas
  serveur.headersTimeout = delais.enTetes; serveur.requestTimeout = delais.requete; serveur.keepAliveTimeout = delais.repos;
  await new Promise((ok, ko) => { serveur.once('error', ko); serveur.listen(cfg.serveur.port, cfg.serveur.hote, ok); });
  let arrete = false;
  app = {
    port: serveur.address().port, hote: cfg.serveur.hote, protocole: tls ? 'https' : 'http', certificat: tls, depot, securite, sauvegardes, delais, version: VERSION,
    get codeInitialisation() { return securite.codeInitialisation; },
    async arreter() { if (arrete) return; arrete = true; clearInterval(minuterie); clearInterval(battement); releveur.arreter(); serveur.closeAllConnections?.(); await new Promise(ok => serveur.close(ok)); depot.fermer(); temoin.retirer(); },
    /* Arrêt sur erreur non prévue : rend le témoin sans attendre, pour que le redémarrage ne soit pas retardé */
    libererTemoin() { temoin.retirer(); },
  };
  return app;
  } catch (e) {
    // Démarrage impossible (port pris, réglage refusé, base illisible) : tout ce qui a été ouvert est refermé, dans l'ordre inverse
    for (const defaire of aDefaire.reverse()) { try { defaire(); } catch { /* déjà refermé */ } }
    throw e;
  }
}
module.exports = { demarrer, serveurEnMarche, PREFIXE };
