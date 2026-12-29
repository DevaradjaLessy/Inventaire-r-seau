/* Témoin « serveur en marche » : un seul serveur par dossier de données, et jamais de restauration complète sous un serveur actif.
   Audit du 30 novembre 2026 (P02) : le témoin était réécrit sans contrôle à chaque lancement. Un second lancement raté (port déjà pris,
   faute de frappe dans une commande) y laissait un numéro de processus mort ; la restauration croyait alors le serveur arrêté, remplaçait
   la base sous lui, et tout ce qui était saisi ensuite disparaissait au redémarrage.
   Règle retenue : seul l'horodatage du témoin fait foi. Le numéro de processus et le nom de machine ne prouvent rien sous Docker
   (chaque conteneur a son processus n° 1, deux conteneurs peuvent porter le même nom). */
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const { RACINE, dossierTemporaire, requete } = require('./aide');
const { demarrer, serveurEnMarche } = require('../app');

const NETCARTO = path.join(__dirname, '..', 'netcarto.js'), APP = path.join(__dirname, '..', 'app.js'), TEMOIN = 'netcarto.verrou';
const node = args => ['--disable-warning=ExperimentalWarning', NETCARTO, ...args];
const attendre = async (cond, ms = 40000) => { const fin = Date.now() + ms; for (;;) { if (await cond()) return true; if (Date.now() > fin) throw new Error('délai dépassé'); await new Promise(r => setTimeout(r, 150)); } };
const sante = port => requete('GET', `http://127.0.0.1:${port}/api/v1/sante`).then(r => r.code, () => 0);
const portLibre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const lireTemoin = d => JSON.parse(fs.readFileSync(path.join(d, TEMOIN), 'utf8'));
/* Le serveur tourne-t-il ? Vu par un AUTRE processus, comme la commande de restauration */
const vuParUnAutre = d => spawnSync(process.execPath, ['-e', `process.stdout.write(String(require(${JSON.stringify(APP)}).serveurEnMarche(${JSON.stringify(d)})))`], { encoding: 'utf8' }).stdout === 'true';
/* Windows n'a pas de signal d'arrêt : « SIGTERM » y coupe le processus net, comme une panne. L'arrêt propre y passe par un message,
   que le lanceur du service envoie au serveur (installation/windows/arret-doux.js). Les essais lancent donc le serveur comme lui. */
const WINDOWS = process.platform === 'win32', ARRET_DOUX = path.join(RACINE, 'installation', 'windows', 'arret-doux.js');
const lancer = (t, args, sortie = 'ignore') => { const p = spawn(process.execPath, [...(WINDOWS ? ['--require', ARRET_DOUX] : []), ...node(args)], { stdio: ['ignore', sortie, 'ignore', ...(WINDOWS ? ['ipc'] : [])] }); t.after(() => { try { p.kill('SIGKILL'); } catch { /* déjà arrêté */ } }); return p; };
const arreterProprement = p => { if (WINDOWS) p.send('arret'); else p.kill('SIGTERM'); };
const fin = p => new Promise(ok => (p.exitCode !== null || p.signalCode ? ok() : p.once('exit', ok)));

test('Deux lancements sur le même dossier : le second est refusé sans toucher au témoin du premier ; la restauration reste refusée', async t => {
  const d = dossierTemporaire(t), port = await portLibre(), autre = await portLibre();
  const a = lancer(t, ['--donnees', d, '--port', String(port), '--http', '--demo']);
  await attendre(async () => await sante(port) === 200);
  const avant = lireTemoin(d);
  assert.deepStrictEqual([avant.pid, avant.machine], [a.pid, os.hostname()]);
  assert.ok(avant.jeton && avant.periode > 0, 'le témoin porte un jeton propre à ce lancement, et sa période de rafraîchissement');
  // Second lancement, même port : il regarde le témoin, le voit rafraîchi, et refuse à cause du dossier, avant même d'essayer d'écouter
  let b = spawnSync(process.execPath, node(['--donnees', d, '--port', String(port), '--http']), { encoding: 'utf8' });
  assert.strictEqual(b.status, 1); assert.match(b.stderr, /déjà en marche/); assert.match(b.stdout, /vérification qu'aucun autre serveur ne tourne/);
  // Second lancement sur un autre port : refusé aussi — deux serveurs ne partagent pas une base
  b = spawnSync(process.execPath, node(['--donnees', d, '--port', String(autre), '--http']), { encoding: 'utf8' });
  assert.strictEqual(b.status, 1); assert.match(b.stderr, /déjà en marche/);
  assert.strictEqual(await sante(autre), 0, 'aucun second serveur n\'écoute');
  assert.strictEqual(lireTemoin(d).jeton, avant.jeton, 'le témoin est toujours celui du serveur en marche');
  assert.strictEqual(vuParUnAutre(d), true);
  // La restauration complète est donc refusée
  const s = spawnSync(process.execPath, node(['sauvegarde', '--donnees', d]), { encoding: 'utf8' }), nom = /netcarto-[\w-]+\.sqlite/.exec(s.stdout)[0];
  const r = spawnSync(process.execPath, node(['restaurer', nom, '--donnees', d]), { encoding: 'utf8' });
  assert.strictEqual(r.status, 1); assert.match(r.stderr, /en marche/); assert.match(r.stderr, /--forcer/, 'le message dit comment passer outre en connaissance de cause');
  // Arrêt propre : le témoin est retiré, la restauration passe
  arreterProprement(a); await fin(a);
  assert.ok(!fs.existsSync(path.join(d, TEMOIN)));
  assert.match(spawnSync(process.execPath, node(['restaurer', nom, '--donnees', d]), { encoding: 'utf8' }).stdout, /restaurée/i);
});

test('Une commande inconnue est refusée, au lieu de lancer un serveur', t => {
  const d = dossierTemporaire(t);
  for (const faute of ['restauer', 'sauvegarder', 'demarrer', 'compte-admin']) {
    const r = spawnSync(process.execPath, node([faute, 'x', '--donnees', d, '--http', '--port', '0']), { encoding: 'utf8', timeout: 15000 });
    assert.strictEqual(r.status, 2, `« ${faute} » : code de retour`); assert.match(r.stderr, /Commande inconnue/); assert.match(r.stderr, /restaurer/, 'les commandes existantes sont rappelées');
  }
  assert.deepStrictEqual(fs.readdirSync(d), [], 'rien n\'a été créé : ni base, ni témoin');
});

test('Témoin : seul son horodatage fait foi — ni le numéro de processus ni le nom de machine ne suffisent à dire qu\'un serveur est arrêté', async t => {
  const d = dossierTemporaire(t), f = path.join(d, TEMOIN), poser = o => fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)), vieillir = () => fs.utimesSync(f, new Date(Date.now() - 600000), new Date(Date.now() - 600000));
  assert.strictEqual(serveurEnMarche(d), false, 'pas de témoin');
  const frais = { jeton: 'a', demarre: Date.now(), vu: Date.now(), periode: 10000 }, ancien = { jeton: 'a', demarre: Date.now() - 3600000, vu: Date.now() - 600000, periode: 10000 };
  // Témoin frais : un serveur tourne, quel que soit ce qu'on croit savoir de son processus
  for (const [quoi, ident] of [
    ['processus n° 1 d\'un autre conteneur', { pid: 1, machine: 'conteneur-du-serveur' }],
    ['même nom de machine, numéro de processus qui n\'existe pas ici (autre conteneur au même nom)', { pid: 4000000, machine: os.hostname() }],
    ['même nom de machine et même numéro de processus que la commande qui regarde (chaque conteneur a son n° 1)', { pid: process.pid, machine: os.hostname() }]]) {
    poser({ ...frais, ...ident }); assert.strictEqual(serveurEnMarche(d), true, quoi);
    poser({ ...ancien, ...ident }); assert.strictEqual(serveurEnMarche(d), false, `${quoi} — témoin plus rafraîchi depuis dix minutes`);
  }
  // Seule exception : la marque de voisinage. Qui la voit partage le système du serveur ; un processus disparu y prouve l'arrêt.
  const jeton = 'ab12'.repeat(6), laMarque = path.join(os.tmpdir(), `netcarto-temoin-${jeton}`); t.after(() => fs.rmSync(laMarque, { force: true }));
  poser({ ...frais, jeton, pid: 4000000, machine: os.hostname() }); assert.strictEqual(serveurEnMarche(d), true, 'sans marque : toujours « en marche »');
  fs.writeFileSync(laMarque, '');
  assert.strictEqual(serveurEnMarche(d), false, 'marque présente et processus disparu : arrêté, à coup sûr');
  poser({ ...frais, jeton, pid: process.ppid, machine: os.hostname() }); assert.strictEqual(serveurEnMarche(d), true, 'marque présente, mais ce numéro de processus existe : un serveur tourne peut-être');
  poser({ ...frais, jeton, pid: process.pid, machine: os.hostname() }); assert.strictEqual(serveurEnMarche(d), true, 'le numéro de processus de celui qui regarde ne prouve rien (chaque conteneur a son n° 1)');
  poser({ ...frais, jeton: '../../etc/x', pid: 4000000 }); assert.strictEqual(serveurEnMarche(d), true, 'un jeton qui n\'a pas la forme attendue ne sert jamais de nom de fichier');
  // Témoin d'une version précédente (numéro de processus seul, jamais rafraîchi) : c'est la date du fichier qui renseigne
  poser('12345'); assert.strictEqual(serveurEnMarche(d), true);
  vieillir(); assert.strictEqual(serveurEnMarche(d), false);
  // Contenu illisible : compte seulement s'il vient d'être écrit (un serveur est en train de le poser)
  for (const illisible of ['', '{', 'n\'importe quoi', '{"pid":"x"}', '[]']) { poser(illisible); assert.strictEqual(serveurEnMarche(d), true, `tout juste écrit : ${illisible}`); vieillir(); assert.strictEqual(serveurEnMarche(d), false, `ancien : ${illisible}`); }
});

test('Le témoin est rafraîchi tant que le serveur tourne ; s\'il est effacé il est reposé ; si un autre serveur le prend, celui-ci s\'arrête sans le retirer', async t => {
  const d = dossierTemporaire(t), lignes = [];
  const app = await demarrer({ serveur: { hote: '127.0.0.1', port: 0 }, donnees: { dossier: d }, web: { dossier: RACINE }, https: { actif: false }, securite: { coutMotDePasse: 14 } }, { journal: l => lignes.push(String(l)), temoinMs: 60 });
  t.after(() => app.arreter());
  const t1 = lireTemoin(d);
  assert.deepStrictEqual([t1.pid, t1.machine, t1.periode], [process.pid, os.hostname(), 60]);
  await attendre(() => lireTemoin(d).vu > t1.vu, 5000);
  assert.strictEqual(lireTemoin(d).jeton, t1.jeton);
  assert.strictEqual(vuParUnAutre(d), true);
  // Effacé par erreur : reposé au battement suivant
  fs.rmSync(path.join(d, TEMOIN));
  await attendre(() => fs.existsSync(path.join(d, TEMOIN)) && lireTemoin(d).jeton === t1.jeton, 5000);
  // Un second serveur dans le même dossier, lancé par programme : refusé, et vite (il voit le témoin bouger)
  await assert.rejects(demarrer({ serveur: { hote: '127.0.0.1', port: 0 }, donnees: { dossier: d }, web: { dossier: RACINE }, https: { actif: false }, securite: { coutMotDePasse: 14 } }, { journal: () => {}, temoinMs: 60 }), /déjà en marche/);
  assert.strictEqual(await sante(app.port), 200, 'le premier serveur n\'a pas été dérangé');
  // Cas d'école : un autre serveur a pris le témoin (les deux se sont lancés au même instant sur un témoin périmé).
  // Le premier le constate au battement suivant, s'arrête de lui-même, et ne retire pas le témoin de l'autre.
  const port = app.port;
  fs.writeFileSync(path.join(d, TEMOIN), JSON.stringify({ jeton: 'autre', pid: 1, machine: 'ailleurs', demarre: Date.now(), vu: Date.now(), periode: 60 }));
  await attendre(async () => await sante(port) === 0, 5000);
  assert.strictEqual(lireTemoin(d).jeton, 'autre');
  assert.ok(lignes.some(l => /Un autre serveur NetCarto a pris ce dossier/.test(l)), 'l\'arrêt est expliqué au journal');
});

/* La marque de voisinage : un fichier vide que le serveur pose dans le dossier temporaire du système, au nom du jeton de son témoin.
   Qui la voit partage le système du serveur, donc ses numéros de processus : là, et là seulement, un processus disparu prouve l'arrêt. */
const marque = jeton => path.join(os.tmpdir(), `netcarto-temoin-${jeton}`);
test('Arrêt brutal sur le même système : le serveur reprend tout de suite, et la restauration passe, car le processus disparu est une preuve', async t => {
  const d = dossierTemporaire(t), port = await portLibre();
  const a = lancer(t, ['--donnees', d, '--port', String(port), '--http', '--demo']);
  await attendre(async () => await sante(port) === 200);
  const nom = /netcarto-[\w-]+\.sqlite/.exec(spawnSync(process.execPath, node(['sauvegarde', '--donnees', d]), { encoding: 'utf8' }).stdout)[0], jeton = lireTemoin(d).jeton;
  assert.match(jeton, /^[0-9a-f]{24}$/); assert.ok(fs.existsSync(marque(jeton)), 'le serveur a posé sa marque de voisinage');
  a.kill('SIGKILL'); await fin(a);
  assert.ok(fs.existsSync(path.join(d, TEMOIN)), 'tué net : le témoin est resté'); assert.ok(fs.existsSync(marque(jeton)), 'sa marque aussi');
  // Vu d'un autre processus du même système : le serveur est arrêté, sans attendre 90 secondes
  assert.strictEqual(vuParUnAutre(d), false);
  const r = spawnSync(process.execPath, node(['restaurer', nom, '--donnees', d]), { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /restaurée/i);
  // Le serveur redémarre sans attendre : c'est ce que fait le service après une chute, ou Windows après un redémarrage
  const debut = Date.now(), b = lancer(t, ['--donnees', d, '--port', String(port), '--http'], 'pipe');
  let sortie = ''; b.stdout.on('data', c => { sortie += c; });
  await attendre(async () => await sante(port) === 200);
  assert.ok(Date.now() - debut < 8000, `redémarrage en ${Date.now() - debut} ms : pas d'attente du témoin`);
  assert.doesNotMatch(sortie, /vérification qu'aucun autre serveur ne tourne/); assert.match(sortie, /s'est arrêté sans rendre son témoin.*reprise sans attendre/);
  const neuf = lireTemoin(d).jeton;
  assert.notStrictEqual(neuf, jeton); assert.ok(!fs.existsSync(marque(jeton)), 'l\'ancienne marque est retirée'); assert.ok(fs.existsSync(marque(neuf)));
  arreterProprement(b); await fin(b);
  assert.ok(!fs.existsSync(path.join(d, TEMOIN))); assert.ok(!fs.existsSync(marque(neuf)), 'arrêt propre : ni témoin ni marque');
});

test('Arrêt brutal vu d\'un autre système (autre conteneur) : sans marque de voisinage, la restauration reste refusée (sauf --forcer) et le serveur vérifie que le témoin ne bouge plus', async t => {
  const d = dossierTemporaire(t), port = await portLibre();
  const a = lancer(t, ['--donnees', d, '--port', String(port), '--http', '--demo']);
  await attendre(async () => await sante(port) === 200);
  const nom = /netcarto-[\w-]+\.sqlite/.exec(spawnSync(process.execPath, node(['sauvegarde', '--donnees', d]), { encoding: 'utf8' }).stdout)[0], jeton = lireTemoin(d).jeton;
  a.kill('SIGKILL'); await fin(a);
  assert.ok(fs.existsSync(path.join(d, TEMOIN)), 'tué net : le témoin est resté');
  // Un autre conteneur ne partage pas le dossier temporaire du serveur : il ne voit pas sa marque
  fs.rmSync(marque(jeton));
  // Rien ne permet alors de savoir que ce serveur est mort : la restauration attend, ou se force
  let r = spawnSync(process.execPath, node(['restaurer', nom, '--donnees', d]), { encoding: 'utf8' });
  assert.strictEqual(r.status, 1); assert.match(r.stderr, /90 secondes/); assert.match(r.stderr, /--forcer/);
  r = spawnSync(process.execPath, node(['restaurer', nom, '--donnees', d, '--forcer']), { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /restaurée/i);
  // Le serveur redémarre seul : il regarde le témoin le temps d'un rafraîchissement, ne le voit pas bouger, le remplace
  const debut = Date.now(), b = lancer(t, ['--donnees', d, '--port', String(port), '--http'], 'pipe');
  let sortie = ''; b.stdout.on('data', c => { sortie += c; });
  await attendre(async () => await sante(port) === 200);
  assert.ok(Date.now() - debut < 30000, 'redémarrage en moins de trente secondes');
  assert.match(sortie, /vérification qu'aucun autre serveur ne tourne/);
  assert.notStrictEqual(lireTemoin(d).jeton, jeton);
  arreterProprement(b); await fin(b);
  assert.ok(!fs.existsSync(path.join(d, TEMOIN)));
});

test('Démarrage impossible (port pris par un autre programme) : ni témoin ni base ouverte ne restent', async t => {
  const d = dossierTemporaire(t), occupant = net.createServer();
  await new Promise(ok => occupant.listen(0, '127.0.0.1', ok)); t.after(() => occupant.close());
  const config = port => ({ serveur: { hote: '127.0.0.1', port }, donnees: { dossier: d }, web: { dossier: RACINE }, https: { actif: false }, securite: { coutMotDePasse: 14 } });
  await assert.rejects(demarrer(config(occupant.address().port), { journal: () => {} }), /EADDRINUSE/);
  assert.ok(!fs.existsSync(path.join(d, TEMOIN)), 'le témoin d\'un serveur qui n\'a jamais écouté est retiré');
  // Le même dossier sert aussitôt à un vrai démarrage
  const app = await demarrer(config(0), { journal: () => {} }); t.after(() => app.arreter());
  assert.strictEqual(await sante(app.port), 200);
});
