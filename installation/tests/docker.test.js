/* Essai réel de l'image Docker : construction, démarrage, compte du service, persistance, commandes d'exploitation.
   Ignoré si Docker n'est pas disponible sur la machine.
   Derrière un proxy qui inspecte le HTTPS, indiquer son certificat : NETCARTO_TEST_CA=/chemin/ca.crt (et HTTPS_PROXY). */
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), https = require('https');
const { execFileSync, spawnSync } = require('child_process');

const RACINE = path.join(__dirname, '..', '..'), IMAGE = 'netcarto:essai', NOM = 'netcarto-essai-' + process.pid, MDP = 'Mot-de-passe-de-test-1';   // mot de passe fictif
const docker = (args, opts = {}) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const disponible = spawnSync('docker', ['info'], { stdio: 'ignore', timeout: 15000 }).status === 0;
const composeDispo = spawnSync('docker', ['compose', 'version'], { stdio: 'ignore', timeout: 15000 }).status === 0;   // lire un fichier Compose ne demande pas le moteur
const attendre = async (cond, ms = 60000) => { const fin = Date.now() + ms; for (;;) { try { const r = await cond(); if (r) return r; } catch { /* pas encore prêt */ } if (Date.now() > fin) throw new Error('délai dépassé'); await new Promise(r => setTimeout(r, 1000)); } };
const get = (port, chemin) => new Promise((ok, ko) => https.get({ host: '127.0.0.1', port, path: chemin, rejectUnauthorized: false }, res => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => ok({ code: res.statusCode, texte: b })); }).on('error', ko));

test('docker-compose.yml : fichier valide, dossiers convenus, conteneur durci', { skip: !disponible && 'Docker indisponible' }, () => {
  const c = JSON.parse(docker(['compose', '-f', path.join(RACINE, 'docker-compose.yml'), 'config', '--format', 'json'])), s = c.services.netcarto;
  assert.deepStrictEqual(s.volumes.map(v => `${v.source}:${v.target}`).sort(), ['/etc/netcarto:/etc/netcarto', '/var/lib/netcarto:/var/lib/netcarto']);
  assert.deepStrictEqual(s.ports.map(p => `${p.published}:${p.target}`), ['8443:8443']);
  assert.strictEqual(s.read_only, true); assert.deepStrictEqual(s.cap_drop, ['ALL']); assert.ok(s.security_opt.includes('no-new-privileges:true'));
  assert.strictEqual(s.restart, 'unless-stopped');
  // Bornes : une fuite de mémoire, une avalanche de processus ou un journal qui grossit ne doivent pas emporter la machine
  assert.ok(+s.mem_limit >= 1024 ** 3 && +s.mem_limit <= 4 * 1024 ** 3, `mémoire bornée (${s.mem_limit})`); assert.ok(s.pids_limit >= 64 && s.pids_limit <= 1024, `processus bornés (${s.pids_limit})`);
  assert.strictEqual(s.logging.driver, 'json-file'); assert.match(s.logging.options['max-size'], /^\d+m$/); assert.ok(+s.logging.options['max-file'] >= 2, 'journaux tournants');
  assert.doesNotMatch(JSON.stringify(s.environment || {}), /token|secret|mot.?de.?passe|password/i, 'aucun secret dans le fichier');
});

/* Le fichier d'essai sert à lancer NetCarto sur un poste (Windows, macOS, Linux) : mêmes protections, mais des volumes de Docker
   à la place des dossiers /var/lib et /etc, qui n'existent pas sur un poste Windows et ne sont pas partagés sous macOS. */
test('docker-compose.essai.yml : pour essayer sur son poste — mêmes protections, volumes de Docker, aucun dossier de la machine', { skip: !composeDispo && 'Docker Compose indisponible' }, () => {
  const lire = f => JSON.parse(docker(['compose', '-f', path.join(RACINE, f), 'config', '--format', 'json']));
  const ref = lire('docker-compose.yml').services.netcarto, c = lire('docker-compose.essai.yml'), s = c.services.netcarto;
  assert.deepStrictEqual(s.volumes.map(v => `${v.type}:${v.source}:${v.target}`).sort(), ['volume:netcarto-donnees:/var/lib/netcarto', 'volume:netcarto-reglages:/etc/netcarto']);
  assert.deepStrictEqual(Object.keys(c.volumes).sort(), ['netcarto-donnees', 'netcarto-reglages']);
  assert.notStrictEqual(c.name, lire('docker-compose.yml').name, 'un essai ne se mélange pas avec une installation');
  assert.deepStrictEqual(s.command, ['--demo'], 'un essai démarre sur le jeu de démonstration fictif');
  // Un essai n'est ouvert qu'au poste lui-même : sur un réseau d'entreprise, les voisins ne doivent pas pouvoir l'atteindre (audit du 28 décembre 2026)
  assert.deepStrictEqual(s.ports.map(p => `${p.host_ip}:${p.published}:${p.target}`), ['127.0.0.1:8443:8443']);
  // Les protections sont écrites dans les deux fichiers (le port diffère, et un fichier qui se lit seul marche avec tout Docker Compose) : elles ne doivent pas diverger
  for (const k of ['image', 'read_only', 'cap_drop', 'cap_add', 'security_opt', 'tmpfs', 'restart', 'build', 'mem_limit', 'pids_limit', 'logging']) assert.deepStrictEqual(s[k], ref[k], `même réglage « ${k} » que docker-compose.yml`);
});

/* Récupéré sous Windows, le dépôt ne doit pas changer les fins de ligne des scripts : un script en CRLF ne démarre pas dans le conteneur */
test('Fins de ligne : les scripts et les fichiers lus sous Linux restent en LF, même récupérés sous Windows', { skip: !fs.existsSync(path.join(RACINE, '.git')) && 'pas un dépôt git' }, () => {
  const fichiers = ['installation/docker/entree.sh', 'installation/docker/Dockerfile', 'installation/netcarto', 'installation/netcarto.toml', 'installation/linux/installer.sh', 'installation/linux/commun.sh',
    'installation/linux/netcarto.service', 'docker-compose.yml', 'docker-compose.essai.yml'];
  for (const f of fichiers) assert.ok(fs.existsSync(path.join(RACINE, f)), `${f} existe`);
  const sortie = execFileSync('git', ['check-attr', 'eol', '--', ...fichiers], { cwd: RACINE, encoding: 'utf8' });
  for (const f of fichiers) assert.match(sortie, new RegExp(`^${f.replace(/[.]/g, '\\.')}: eol: lf$`, 'm'), `${f} : fin de ligne LF imposée`);
});

test('Image Docker : démarre sans réglage, tourne sous un compte sans privilège, garde ses données', { skip: !disponible && 'Docker indisponible', timeout: 600000 }, async t => {
  const ca = process.env.NETCARTO_TEST_CA, vol = [NOM + '-donnees', NOM + '-reglages'];
  // En cas d'échec, la fin de la sortie de Docker est donnée : sans elle, on ne sait pas si c'est le réseau, le proxy ou le Dockerfile
  try { docker(['build', '-t', IMAGE, '-f', path.join(RACINE, 'installation', 'docker', 'Dockerfile'), ...(ca ? ['--network', 'host', '--secret', `id=ca,src=${ca}`, '--build-arg', `HTTPS_PROXY=${process.env.HTTPS_PROXY || ''}`] : []), RACINE], { timeout: 540000, maxBuffer: 64 * 1048576 }); }
  catch (e) { throw new Error(`construction de l'image impossible :\n${String(e.stderr || e.message).slice(-2000)}`); }
  t.after(() => { spawnSync('docker', ['rm', '-f', NOM]); for (const v of vol) spawnSync('docker', ['volume', 'rm', '-f', v]); });
  // Mêmes protections que dans docker-compose.yml : système de fichiers en lecture seule, privilèges réduits au strict nécessaire
  const lancer = () => docker(['run', '-d', '--name', NOM, '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--cap-add', 'SETUID', '--cap-add', 'SETGID', '--cap-add', 'DAC_OVERRIDE',
    '--security-opt', 'no-new-privileges:true', '-p', '127.0.0.1::8443', '-v', `${vol[0]}:/var/lib/netcarto`, '-v', `${vol[1]}:/etc/netcarto`, IMAGE]);
  const port = () => +docker(['port', NOM, '8443']).trim().split(':').pop();
  lancer();
  const sante = await attendre(async () => { const r = await get(port(), '/api/v1/sante'); return r.code === 200 && r; });
  assert.match(sante.texte, /"ok":true/);
  assert.match((await get(port(), '/')).texte, /netcarto-api/, 'la page est servie en mode serveur');
  // Le code d'initialisation est dans le journal du conteneur
  assert.match(docker(['logs', NOM]), /Aucun compte n'existe encore[\s\S]*[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
  // Le serveur tourne sous le compte « netcarto », pas sous root, et ses fichiers lui appartiennent
  assert.strictEqual(docker(['exec', NOM, 'sh', '-c', 'for p in /proc/[0-9]*; do if tr "\\0" " " < $p/cmdline 2>/dev/null | grep -q "serveur/[n]etcarto\\.js"; then stat -c %u $p; fi; done | sort -u']).trim(), '10001');
  assert.strictEqual(docker(['exec', NOM, 'stat', '-c', '%u', '/var/lib/netcarto/netcarto.sqlite']).trim(), '10001');
  assert.match(docker(['exec', NOM, 'cat', '/etc/netcarto/netcarto.toml']), /dossier = "\/var\/lib\/netcarto"/);
  // Commandes d'exploitation : compte, sauvegarde, contrôle de santé ; elles n'écrivent jamais en root
  assert.match(docker(['exec', '-e', `NETCARTO_MOT_DE_PASSE=${MDP}`, NOM, 'netcarto', 'compte', 'admin']), /Compte « admin » créé/);
  assert.match(docker(['exec', NOM, 'netcarto', 'sauvegarde']), /Sauvegarde faite/);
  assert.match(docker(['exec', NOM, 'netcarto', 'sante']), /en marche/i);
  assert.strictEqual(docker(['exec', NOM, 'sh', '-c', 'find /var/lib/netcarto ! -user netcarto | wc -l']).trim(), '0', 'aucun fichier de données ne doit appartenir à root');
  await attendre(() => /healthy/.test(docker(['inspect', '-f', '{{.State.Health.Status}}', NOM])) && !/unhealthy/.test(docker(['inspect', '-f', '{{.State.Health.Status}}', NOM])), 90000);
  // Arrêt propre, puis nouveau conteneur sur les mêmes volumes : le compte est toujours là
  docker(['stop', '-t', '20', NOM]);
  assert.strictEqual(docker(['inspect', '-f', '{{.State.ExitCode}}', NOM]).trim(), '0', 'arrêt propre');
  docker(['rm', NOM]); lancer();
  await attendre(async () => (await get(port(), '/api/v1/sante')).code === 200);
  assert.doesNotMatch(docker(['logs', NOM]), /Aucun compte n'existe encore/);
  // Restauration complète refusée tant que le serveur tourne : depuis son conteneur, et depuis un autre conteneur sur les mêmes volumes
  // (c'est ainsi que le guide la lance : « docker compose run --rm netcarto restaurer … »)
  const sauvegarde = /netcarto-[\w-]+\.sqlite/.exec(docker(['exec', NOM, 'netcarto', 'sauvegardes']))[0];
  const autre = (args, extra = []) => spawnSync('docker', ['run', '--rm', '--read-only', '--tmpfs', '/tmp', ...extra, '-v', `${vol[0]}:/var/lib/netcarto`, '-v', `${vol[1]}:/etc/netcarto`, IMAGE, ...args], { encoding: 'utf8', timeout: 120000 });
  // Même nom de machine que le serveur : ni ce nom ni le numéro de processus (1 dans chaque conteneur) ne doivent faire croire le serveur arrêté
  const memeNom = ['--hostname', docker(['exec', NOM, 'hostname']).trim()];
  for (const r of [spawnSync('docker', ['exec', NOM, 'netcarto', 'restaurer', sauvegarde], { encoding: 'utf8' }), autre(['restaurer', sauvegarde]), autre(['restaurer', sauvegarde], memeNom)]) {
    assert.strictEqual(r.status, 1, r.stdout + r.stderr); assert.match(r.stderr, /serveur NetCarto est en marche/);
  }
  // Un second serveur sur les mêmes volumes est refusé, et le premier n'en est pas dérangé
  for (const extra of [[], memeNom]) { const second = autre([], extra); assert.strictEqual(second.status, 1, second.stdout + second.stderr); assert.match(second.stderr, /déjà en marche/); }
  assert.strictEqual((await get(port(), '/api/v1/sante')).code, 200);
  // Arrêt brutal : le témoin reste. La restauration est refusée, sauf avec --forcer
  docker(['kill', NOM]);
  let r = autre(['restaurer', sauvegarde]); assert.strictEqual(r.status, 1, r.stdout + r.stderr); assert.match(r.stderr, /--forcer/);
  r = autre(['restaurer', sauvegarde, '--forcer']); assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /Base restaurée/);
  // Le même conteneur redémarre seul malgré le témoin laissé, après l'avoir regardé quelques secondes
  docker(['start', NOM]);
  await attendre(async () => (await get(port(), '/api/v1/sante')).code === 200);
  assert.match(docker(['logs', '--tail', '30', NOM]), /vérification qu'aucun autre serveur ne tourne/);
  assert.doesNotMatch(docker(['logs', NOM]), /Aucun compte n'existe encore/, 'la base restaurée garde le compte');
  // Arrêt propre : le témoin est retiré, la restauration passe sans --forcer
  docker(['stop', '-t', '20', NOM]);
  r = autre(['restaurer', sauvegarde]); assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /Base restaurée/);
});
