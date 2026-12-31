#!/usr/bin/env node
/* Lanceur du service NetCarto sous Windows : c'est lui que la tâche planifiée démarre avec Windows.
   Usage : node service.js --reglages <netcarto.toml> --journal <dossier> [--secrets <netcarto.env>]

   Il fait ce que systemd fait sous Linux :
     - il lance le serveur et écrit tout ce qu'il dit dans <journal>/netcarto.log, chaque ligne datée ;
     - le journal tourne quand il atteint 5 Mo ; cinq anciens fichiers sont gardés (netcarto.1.log … netcarto.5.log) ;
     - les secrets du fichier --secrets (une ligne NOM=valeur par secret) sont donnés au serveur, qui les lit par "env:NOM" ;
     - un serveur qui tombe est relancé cinq secondes plus tard ; cinq chutes de suite, et le service renonce (la raison est au journal) ;
     - l'arrêt se demande en posant le fichier <journal>/arret.demande (commande « netcarto arreter ») : le serveur s'arrête proprement.
   Écrit en Node.js sans rien de propre à Windows : il s'essaie sur toute machine (installation/tests/windows.test.js). */
'use strict';
const fs = require('fs'), path = require('path'), { fork } = require('child_process');

const arg = (nom, defaut = '') => { const i = process.argv.indexOf('--' + nom); return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : defaut; };
const REGLAGES = arg('reglages'), JOURNAL = arg('journal'), SECRETS = arg('secrets');
if (!REGLAGES || !JOURNAL) { console.error('Usage : node service.js --reglages <netcarto.toml> --journal <dossier> [--secrets <netcarto.env>]'); process.exit(2); }
// Réglages internes, changés seulement par les essais
const PROGRAMME = arg('programme', path.join(__dirname, '..', '..', 'serveur', 'netcarto.js'));
const RELANCE_MS = +arg('relance-ms', '5000'), STABLE_MS = +arg('stable-ms', '30000'), TAILLE_MAX = +arg('taille-max', String(5 * 1048576));
const ANCIENS = 5, CHUTES_MAX = 5, DELAI_ARRET_MS = 15000, ATTENTE_ROTATION = +arg('attente-rotation-ms', '60000');

/* --- Journal : un seul fichier ouvert, des lignes entières et datées, rotation à la taille --- */
const FICHIER = path.join(JOURNAL, 'netcarto.log'), DEMANDE = path.join(JOURNAL, 'arret.demande');
fs.mkdirSync(JOURNAL, { recursive: true });
let descripteur = fs.openSync(FICHIER, 'a'), taille = fs.fstatSync(descripteur).size;
const deux = n => String(n).padStart(2, '0');
const date = () => { const d = new Date(); return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())} ${deux(d.getHours())}:${deux(d.getMinutes())}:${deux(d.getSeconds())}`; };
/* Rotation. Le journal courant est mis de côté EN PREMIER, sous un nom d'attente : s'il est tenu par un autre programme (antivirus, éditeur
   ouvert dessus), rien d'autre n'est touché et l'on continue d'y écrire. Dans l'ordre inverse, chaque tentative décalait les archives sans
   pouvoir renommer le courant : cinq tentatives effaçaient les cinq archives. Une tentative manquée n'est reprise qu'une minute plus tard. */
const ATTENTE = path.join(JOURNAL, 'netcarto.rotation.log'), archive = i => path.join(JOURNAL, `netcarto.${i}.log`);
let prochaineRotation = 0;
/* Range le journal mis de côté parmi les archives. Chaque archive n'est remplacée qu'au moment où celle d'avant prend sa place :
   une archive tenue par un autre programme arrête le décalage sans rien effacer. */
function ranger() {
  if (!fs.existsSync(ATTENTE)) return;
  for (let i = ANCIENS - 1; i >= 1; i--) { if (!fs.existsSync(archive(i))) continue; fs.rmSync(archive(i + 1), { force: true }); fs.renameSync(archive(i), archive(i + 1)); }
  fs.renameSync(ATTENTE, archive(1));
}
function tourner() {
  if (Date.now() < prochaineRotation) return;
  fs.closeSync(descripteur);
  try { ranger(); fs.renameSync(FICHIER, ATTENTE); ranger(); }
  catch { prochaineRotation = Date.now() + ATTENTE_ROTATION; }
  descripteur = fs.openSync(FICHIER, 'a'); taille = fs.fstatSync(descripteur).size;
}
function ecrire(ligne) {
  const octets = Buffer.from(`${date()} ${ligne}\r\n`);
  if (taille > 0 && taille + octets.length > TAILLE_MAX) tourner();
  try { fs.writeSync(descripteur, octets); taille += octets.length; } catch { /* disque plein : le serveur continue, sans journal */ }
}
const dire = texte => ecrire(`[service] ${texte}`);
/* Découpe un flux en lignes entières : une ligne n'est écrite qu'une fois terminée */
function parLignes(flux) {
  let reste = '';
  flux.setEncoding('utf8');
  flux.on('data', morceau => { const lignes = (reste + morceau).split(/\r?\n/); reste = lignes.pop(); for (const l of lignes) ecrire(l); });
  flux.on('end', () => { if (reste) ecrire(reste); reste = ''; });
}

/* --- Secrets : NOM=valeur, une ligne par secret ; lignes vides et commentaires (#) ignorés. Jamais écrits au journal. --- */
function lireSecrets() {
  const env = {};
  if (!SECRETS) return env;
  let texte = '';
  try { texte = fs.readFileSync(SECRETS, 'utf8'); } catch { return env; }
  for (const ligne of texte.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(ligne);
    if (!m || ligne.trim().startsWith('#')) continue;
    let v = m[2].trim();
    if (v.length >= 2 && (v.startsWith('"') && v.endsWith('"') || v.startsWith('\'') && v.endsWith('\''))) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

/* L'environnement donné au serveur : celui du service, sans les variables qu'un autre produit a pu poser pour toute la machine à
   l'intention de son propre Node.js (code chargé d'office dans tout Node.js, contrôle des certificats coupé). */
const ECARTEES = ['NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED'];
const environnementPropre = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !ECARTEES.includes(k.toUpperCase())));

/* --- Serveur : lancé, surveillé, relancé --- */
let serveur = null, arretDemande = false, chutes = 0, minuterieArret = null;
function lancer() {
  const depuis = Date.now();
  serveur = fork(PROGRAMME, [], { silent: true, execArgv: ['--require', path.join(__dirname, 'arret-doux.js')], env: { ...environnementPropre(), ...lireSecrets(), NETCARTO_CONFIG: path.resolve(REGLAGES) }, windowsHide: true });
  parLignes(serveur.stdout); parLignes(serveur.stderr);
  dire(`Serveur lancé (processus ${serveur.pid}).`);
  serveur.on('error', e => dire(`Lancement impossible : ${e.message}`));
  serveur.on('exit', (code, signal) => {
    serveur = null; clearTimeout(minuterieArret);
    // Le temps que les dernières lignes du serveur arrivent au journal
    setTimeout(() => {
      if (arretDemande) { dire('Serveur arrêté.'); return finir(0); }
      dire(`Le serveur s'est arrêté (${signal ? `signal ${signal}` : `code ${code}`}).`);
      chutes = Date.now() - depuis >= STABLE_MS ? 1 : chutes + 1;
      if (chutes >= CHUTES_MAX) { dire('Cinq arrêts de suite : abandon. Corrigez d\'après les lignes ci-dessus, puis relancez le service (netcarto demarrer).'); return finir(1); }
      dire(`Relance dans ${Math.ceil(RELANCE_MS / 1000)} s.`);
      setTimeout(() => { if (!arretDemande) lancer(); else finir(0); }, RELANCE_MS);
    }, 100);
  });
}
function finir(code) { clearInterval(veille); try { fs.closeSync(descripteur); } catch { /* déjà fermé */ } process.exit(code); }
function arreter(raison) {
  if (arretDemande) return;
  arretDemande = true; dire(`Arrêt demandé (${raison}).`);
  if (!serveur) return finir(0);
  try { serveur.send('arret'); } catch { serveur.kill(); }
  minuterieArret = setTimeout(() => { dire('Le serveur ne s\'arrête pas : arrêt forcé.'); try { serveur.kill('SIGKILL'); } catch { /* déjà arrêté */ } }, DELAI_ARRET_MS);
}

// Une demande d'arrêt restée d'une fois précédente ne concerne pas ce lancement
fs.rmSync(DEMANDE, { force: true });
const veille = setInterval(() => { if (fs.existsSync(DEMANDE)) { fs.rmSync(DEMANDE, { force: true }); arreter('commande'); } }, 300);
process.on('SIGINT', () => arreter('interruption')); process.on('SIGTERM', () => arreter('signal'));
dire(`Service NetCarto démarré — réglages : ${path.resolve(REGLAGES)}`);
{ const vues = Object.keys(process.env).filter(k => ECARTEES.includes(k.toUpperCase())); if (vues.length) dire(`Variables de la machine écartées de l'environnement du serveur : ${vues.join(', ')}.`); }
lancer();
