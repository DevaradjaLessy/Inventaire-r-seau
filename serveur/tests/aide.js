/* Outils communs aux tests du serveur : dossier temporaire, jeu de démonstration, requêtes HTTP. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { pathToFileURL } = require('url');

const RACINE = path.join(__dirname, '..', '..');
/* Dossier de données jetable, supprimé à la fin du test.
   Sous Windows, un dossier ne se supprime pas tant qu'un de ses fichiers est ouvert : si le serveur du test n'est pas encore arrêté
   (il l'est par un nettoyage enregistré après celui-ci), la suppression est remise à la fin du processus. */
const restes = [];
process.on('exit', () => { for (const d of restes) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* dossier temporaire laissé au système */ } } });
function dossierTemporaire(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-test-'));
  t.after(() => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY', 'EACCES'].includes(e.code)) throw e; restes.push(d); } });
  return d;
}
/* Le jeu de démonstration et le modèle de départ viennent des modules de l'interface (une seule source de vérité) */
const module_ = f => import(pathToFileURL(path.join(RACINE, 'js', f)).href);
async function demo() { return JSON.parse(JSON.stringify((await module_('demo.js')).buildDemo())); }
async function depart() { const { modeleDeDepart } = require('../depart'); return modeleDeDepart(RACINE); }
/* Une base neuve n'a aucun modèle : ils se prennent dans la bibliothèque. Lot qui crée ces modèles (tous, sans liste), avec leur ligne de stock à zéro. */
async function lotDeModeles(ids = null) {
  const fournis = await require('../depart').bibliotheque(RACINE), choisis = ids ? ids.map(id => fournis.find(c => c.id === id)) : fournis;
  if (choisis.some(c => !c)) throw new Error('modèle absent de la bibliothèque : ' + ids.join(', '));
  return { type: 'catalog', changements: choisis.flatMap(c => [{ collection: 'catalog', op: 'creer', cle: c.id, apres: c }, { collection: 'stock', op: 'creer', cle: c.id, apres: { catalogId: c.id, available: 0, threshold: 0, location: '', roomId: null } }]) };
}
/* Requête HTTP ou HTTPS : renvoie { code, entetes, json, texte }. options : { ca } pour un certificat auto-signé */
function requete(methode, url, corps, entetes = {}, options = {}) {
  return new Promise((ok, ko) => {
    const data = corps === undefined ? null : typeof corps === 'string' ? corps : JSON.stringify(corps);
    const lib = url.startsWith('https:') ? require('https') : http;
    const req = lib.request(url, { method: methode, ...options, headers: { ...(data !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...entetes } }, res => {
      let b = ''; res.setEncoding('utf8'); res.on('data', c => { b += c; });
      res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch { /* réponse non JSON */ } ok({ code: res.statusCode, entetes: res.headers, json, texte: b }); });
    });
    req.on('error', ko); if (data !== null) req.write(data); req.end();
  });
}
/* Cookie de session renvoyé par une réponse de connexion, prêt à être renvoyé */
const cookieDe = rep => ({ Cookie: (rep.entetes['set-cookie'] || []).map(c => c.split(';')[0]).join('; ') });
const MDP = 'Mot-de-passe-de-test-1';   // mot de passe des comptes créés pour les tests (fictif)
/* Démarre un serveur de test (HTTP, dossier jetable) avec trois comptes : admin, tech, lecteur.
   Renvoie leurs en-têtes de session : { admin, tech, lecteur }. */
async function serveurDeTest(t, { dossier = null, config = {}, comptes = true, options = {} } = {}) {
  const { demarrer } = require('../app');
  dossier = dossier || dossierTemporaire(t);
  const app = await demarrer({ serveur: { hote: '127.0.0.1', port: 0 }, donnees: { dossier }, web: { dossier: RACINE }, https: { actif: false }, ...config, securite: { coutMotDePasse: 14, ...(config.securite || {}) } }, { journal: () => {}, ...options });   // coût réduit : les tests créent des dizaines de comptes
  t.after(() => app.arreter());
  const base = `http://127.0.0.1:${app.port}`, api = base + '/api/v1', r = { app, base, api, dossier };
  if (comptes) {
    for (const [identifiant, role] of [['admin', 'administrateur'], ['tech', 'technicien'], ['lecteur', 'lecture']]) {
      if (!app.securite.trouver(identifiant)) await app.securite.creerUtilisateur({ identifiant, nom: identifiant, role, motDePasse: MDP });
      r[identifiant] = cookieDe(await requete('POST', api + '/session', { identifiant, motDePasse: MDP }));
    }
  }
  return r;
}
const parCle = (liste, cle = 'id') => [...liste].sort((a, b) => String(a[cle]).localeCompare(String(b[cle])));
/* Les ports d'un équipement, un par port de son modèle, comme l'interface les crée : un équipement se crée avec tous ses ports */
function portsDuModele(modele, deviceId, prefixe, regler = {}) {
  const ports = []; let idx = 0;
  for (const g of modele.ports || []) for (let i = 0; i < g.count; i++) { ports.push({ id: `${prefixe}${idx}`, deviceId, idx, name: g.names ? g.names[i] : (g.prefix || '') + ((g.start ?? 1) + i), kind: g.kind, role: g.role, speed: g.speed, status: 'down', vlan: g.role === 'access' ? 1 : null, poe: { capable: !!g.poe, watts: 0 }, mac: '', connected: '', description: '', ...regler }); idx++; }
  return ports;
}
module.exports = { RACINE, MDP, dossierTemporaire, demo, depart, lotDeModeles, requete, cookieDe, serveurDeTest, parCle, portsDuModele };
