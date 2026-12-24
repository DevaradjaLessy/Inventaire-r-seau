/* Relais de supervision NetCarto.
   Interroge les sources configurées (PRTG, SNMP…) à intervalle régulier et expose leur
   état fusionné, en lecture seule, au format du contrat (lib/contrat.js).

   GET /api/etat   → { version: 1, source, ts, devices: […] }   (lu par NetCarto)
   GET /api/sante  → état de chaque source, pour le diagnostic
   GET /…          → fichiers de NetCarto, si l'option « webRoot » est renseignée

   Usage : node serveur.js [chemin/vers/config.json]
   Les identifiants restent ici : ils ne sont jamais envoyés au navigateur. */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { secret } = require('./lib/contrat');
const { creerReleveur } = require('./lib/releveur');

function demarrer(cfg, journal = console.log) {
  const releveur = creerReleveur(cfg.sources || [], journal);
  const jeton = cfg.token ? secret(cfg.token) : '';
  const origines = cfg.corsOrigins || [];
  // Comparaison en temps constant, pour ne rien laisser deviner du jeton
  const jetonValide = recu => { const a = Buffer.from(String(recu || '')), b = Buffer.from('Bearer ' + jeton); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  /* En-têtes de protection, les mêmes que ceux du serveur NetCarto (serveur/api/statique.js) */
  const ENTETES = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
  const serveur = http.createServer((req, res) => {
    // Aucune requête, même mal formée, ne doit arrêter le relais : une exception ici était fatale au processus
    try { traiter(req, res); }
    catch { try { if (!res.headersSent) res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', ...ENTETES }); res.end('Requête refusée'); } catch { /* liaison déjà fermée */ } }
  });
  function traiter(req, res) {
    const origine = req.headers.origin;
    if (origine && (origines.includes('*') || origines.includes(origine))) { res.setHeader('Access-Control-Allow-Origin', origine); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Headers', 'Authorization'); }
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    if (req.method !== 'GET') return json(405, { erreur: 'Lecture seule : seule la méthode GET est acceptée.' });
    // Une adresse que « new URL » refuse (« // », « //[ ») reçoit un refus. Ce contrôle passe avant celui du jeton : il doit tenir sans jeton.
    let chemin;
    try { chemin = new URL(req.url, 'http://x').pathname; } catch { return json(400, { erreur: 'Adresse illisible.' }); }
    if (jeton && chemin.startsWith('/api/') && !jetonValide(req.headers.authorization)) return json(401, { erreur: 'Jeton absent ou invalide.' });
    if (chemin === '/api/etat') return json(200, releveur.etat());
    if (chemin === '/api/sante') return json(200, releveur.sante());
    if (chemin.startsWith('/api/')) return json(404, { erreur: 'Chemin inconnu. Disponibles : /api/etat, /api/sante' });
    return fichier(chemin, res);
  }
  /* Sert aussi les fichiers de NetCarto (option « webRoot ») : la page et le relais ont alors la même
     adresse, ce qui évite les blocages du navigateur entre une page publique et un service interne. */
  const racine = cfg.webRoot ? path.resolve(cfg.webRoot) : null;
  const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };
  /* Politique de sécurité du contenu de la page, la même que celle du serveur NetCarto : tout vient de l'adresse du relais.
     Les scripts écrits dans la page sont autorisés par leur empreinte ; un script ajouté par une injection ne s'exécute pas. */
  const politique = html => {
    const empreintes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
    return ["default-src 'self'", `script-src 'self' ${empreintes.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "connect-src 'self'", "font-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
  };
  function fichier(chemin, res) {
    const refus = code => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', ...ENTETES }); res.end(code === 404 ? 'Introuvable' : 'Interdit'); };
    if (!racine) return refus(404);
    let rel;
    try { rel = decodeURIComponent(chemin); } catch { return refus(404); }
    if (rel.endsWith('/')) rel += 'index.html';
    const segments = rel.split('/').filter(Boolean), ext = path.extname(rel).toLowerCase();
    // Seuls les fichiers de l'application sont servis : ni fichiers cachés, ni configuration, ni dossier du relais.
    // Un octet nul ou un antislash dans un nom est refusé ici : passé à la lecture du disque, l'octet nul levait une exception.
    if (segments.some(s => s.startsWith('.') || s === '..' || s.includes('\\') || s.includes('\0')) || ['connecteurs', 'tests', 'node_modules'].includes(segments[0]) || !MIME[ext]) return refus(403);
    const cible = path.join(racine, ...segments);
    if (!cible.startsWith(racine + path.sep)) return refus(403);
    fs.readFile(cible, (err, data) => {
      if (err) return refus(404);
      const tete = { 'Content-Type': MIME[ext], 'Cache-Control': 'no-cache', ...ENTETES };
      if (ext === '.html') tete['Content-Security-Policy'] = politique(data.toString('utf8'));
      res.writeHead(200, tete); res.end(data);
    });
  }
  const pret = releveur.demarrer(cfg.intervalSeconds || 30).then(() => new Promise(ok => serveur.listen(cfg.port || 8787, cfg.host || '127.0.0.1', ok)));
  return { serveur, pret, relever: releveur.relever, arreter: () => { releveur.arreter(); return new Promise(ok => serveur.close(ok)); } };
}

if (require.main === module) {
  const fichier = path.resolve(process.argv[2] || path.join(__dirname, 'config.json'));
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(fichier, 'utf8')); }
  catch (e) { console.error(`Configuration illisible (${fichier}) : ${e.message}\nCopiez config.exemple.json en config.json, puis adaptez-le.`); process.exit(1); }
  try {
    const r = demarrer(cfg);
    r.pret.then(() => console.log(`Relais NetCarto à l'écoute sur http://${cfg.host || '127.0.0.1'}:${cfg.port || 8787} — ${(cfg.sources || []).length} source(s), relevé toutes les ${Math.max(5, cfg.intervalSeconds || 30)} s`));
  } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = { demarrer };
