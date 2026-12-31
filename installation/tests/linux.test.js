/* Essai réel de l'installation Linux, dans un conteneur Debian 12 où tourne un vrai systemd :
   installation, service, droits, mise à jour, retour arrière, désinstallation et garde-fou de suppression.
   Ignoré si Docker n'est pas disponible ou ne permet pas les conteneurs privilégiés.
   L'installation se fait hors ligne (options --node et --hors-ligne) ; l'archive Node.js est téléchargée et
   vérifiée par la fonction du script d'installation elle-même.    Un autre système s'essaie en donnant son image : NETCARTO_TEST_IMAGE=jrei/systemd-ubuntu:24.04 (image avec systemd). */
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const RACINE = path.join(__dirname, '..', '..'), IMAGE = process.env.NETCARTO_TEST_IMAGE || 'jrei/systemd-debian:12@sha256:b7a3c619de739e611f19c6b6079e07fd8c1049189ba9a37a3a6c72d671997dc6', NOM = 'netcarto-essai-linux-' + process.pid, MDP = 'Mot-de-passe-de-test-1';   // mot de passe fictif
const disponible = process.platform === 'linux' && spawnSync('docker', ['info'], { stdio: 'ignore', timeout: 15000 }).status === 0;
/* Commande dans le conteneur : renvoie { code, sortie (stdout + stderr) } */
const dans = (cmd, entree) => { const r = spawnSync('docker', ['exec', ...(entree !== undefined ? ['-i'] : []), NOM, 'bash', '-c', cmd], { encoding: 'utf8', input: entree }); return { code: r.status, sortie: (r.stdout || '') + (r.stderr || '') }; };
const ok = (cmd, entree) => { const r = dans(cmd, entree); assert.strictEqual(r.code, 0, `${cmd}\n${r.sortie}`); return r.sortie.trim(); };

test('Garde-fou : la fonction de suppression refuse tout ce qui n\'est pas un dossier de NetCarto', { skip: process.platform === 'win32' && 'bash nécessaire' }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-garde-')), temoin = path.join(d, 'a-garder.txt');
  fs.writeFileSync(temoin, 'x');
  for (const cible of ['', '/', '/home', '/etc', '/var/lib', '/opt', d, d + '/', '/opt/netcarto/../..', '/var/lib/netcarto/..', '/opt/netcarto/', '/opt/netcarto/serveur', '*', '.']) {
    const r = spawnSync('bash', ['-c', `. "${RACINE}/installation/linux/commun.sh"; supprimer_dossier "$1" a-garder.txt`, 'bash', cible], { encoding: 'utf8' });
    assert.strictEqual(r.status, 1, `« ${cible} » aurait dû être refusé`); assert.match(r.stderr, /Refus/);
  }
  // Sans fichier témoin indiqué, même un chemin de la liste est refusé
  assert.strictEqual(spawnSync('bash', ['-c', `. "${RACINE}/installation/linux/commun.sh"; supprimer_dossier /opt/netcarto ""`], { encoding: 'utf8' }).status, 1);
  assert.ok(fs.existsSync(temoin)); fs.rmSync(d, { recursive: true });
});

/* La version minimale de Node.js est celle de la dernière version de sécurité connue de la branche 22 : une version plus ancienne
   fonctionnerait, mais avec des failles corrigées depuis. Le script d'installation, package.json et la documentation disent la même chose. */
test('Version de Node.js : le minimum exigé est une version corrigée de la branche 26, et il est le même partout', { skip: process.platform === 'win32' && 'bash nécessaire' }, () => {
  const commun = `. "${RACINE}/installation/linux/commun.sh"`, lire = f => fs.readFileSync(path.join(RACINE, f), 'utf8');
  const minimum = spawnSync('bash', ['-c', `${commun}; printf %s "$NODE_MINIMUM"`], { encoding: 'utf8' }).stdout;
  // Branche 26 : maintenue jusqu'en avril 2029. La branche 22 s'arrêtait le 30 avril 2027 (audit d'exploitation, C04).
  assert.match(minimum, /^26\.\d+\.\d+$/, 'NODE_MINIMUM est une version complète de la branche 26');
  const [, mineure, correctif] = minimum.split('.').map(Number);
  const suffit = v => spawnSync('bash', ['-c', `${commun}; version_node_suffisante "$1"`, 'bash', v], { encoding: 'utf8' }).status === 0;
  for (const v of [minimum, `26.${mineure}.${correctif + 1}`, `26.${mineure + 1}.0`, '27.0.0', '28.1.0']) assert.ok(suffit(v), `${v} doit convenir`);
  for (const v of ['26.0.0', `26.${mineure - 1}.99`, ...(correctif > 0 ? [`26.${mineure}.${correctif - 1}`] : []), '24.22.3', '22.23.5', '18.20.4', '', 'v26', 'abc', '26.x.1']) assert.ok(!suffit(v), `« ${v} » doit être refusé`);
  assert.strictEqual(spawnSync('bash', ['-c', `${commun}; printf %s "$NODE_BRANCHE"`], { encoding: 'utf8' }).stdout, 'latest-v26.x', 'le script télécharge la branche 26');
  for (const f of ['serveur/package.json', 'connecteurs/package.json']) assert.strictEqual(JSON.parse(lire(f)).engines.node, `>=${minimum}`, `${f} exige la même version`);
  for (const f of ['serveur/package-lock.json', 'connecteurs/package-lock.json']) assert.strictEqual(JSON.parse(lire(f)).packages[''].engines.node, `>=${minimum}`, `${f} suit`);
  for (const f of ['serveur/README.md', 'installation/README.md', 'connecteurs/README.md']) assert.ok(lire(f).includes(`Node.js ${minimum}`), `${f} annonce la même version`);
  // L'image Docker et les tests lancés par GitHub tournent sur la même branche
  const images = lire('installation/docker/Dockerfile').match(/^FROM node:\S+/gm);
  assert.ok(images.length === 2 && images.every(l => /^FROM node:26-[a-z]+-slim@sha256:[0-9a-f]{64}$/.test(l)), `image de base : ${images.join(' ; ')}`);
  const versionsCi = [...(lire('.github/workflows/tests.yml') + lire('.github/workflows/windows.yml')).matchAll(/node-version: (\S+)/g)].map(m => m[1]);
  assert.ok(versionsCi.length >= 3 && versionsCi.every(v => v === '26'), `tests GitHub : ${versionsCi.join(', ')}`);
  // Sur la branche 26, le module de base de données n'émet plus d'avertissement : aucun lanceur de production ne masque les avertissements
  for (const f of ['installation/linux/netcarto.service', 'installation/netcarto', 'serveur/package.json']) assert.doesNotMatch(lire(f), /disable-warning/, `${f} ne masque plus les avertissements`);
  for (const ancien of ['Node.js 22', 'node-v22', 'latest-v22', 'node:22']) for (const f of ['README.md', 'serveur/README.md', 'connecteurs/README.md', 'installation/README.md', 'installation/linux/installer.sh', 'installation/linux/commun.sh', '.github/dependabot.yml']) assert.ok(!lire(f).includes(ancien), `${f} cite encore « ${ancien} »`);
});

test('Installation Linux : service systemd, compte sans privilège, mise à jour, retour arrière, désinstallation', { skip: !disponible && 'Docker indisponible', timeout: 900000 }, async t => {
  // --- Préparation, sur la machine de test : copie du dépôt avec ses dépendances, archive Node.js vérifiée ---
  const prep = fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-linux-')), depot = path.join(prep, 'depot');
  t.after(() => { spawnSync('docker', ['rm', '-f', NOM]); fs.rmSync(prep, { recursive: true, force: true }); });
  fs.mkdirSync(depot);
  execFileSync('bash', ['-c', `cd "${RACINE}" && tar -cf - --exclude=node_modules --exclude=tests --exclude=donnees-locales index.html css js serveur connecteurs installation | tar -xf - -C "${depot}"`]);
  for (const partie of ['serveur', 'connecteurs']) execFileSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: path.join(depot, partie), stdio: 'ignore' });
  const archive = execFileSync('bash', ['-c', `. "${RACINE}/installation/linux/commun.sh"; telecharger_node "${prep}" x64`], { encoding: 'utf8' }).trim();
  assert.match(archive, /^node-v26\.\d+\.\d+-linux-x64\.tar\.gz$/, 'archive Node.js téléchargée et vérifiée par le script');
  // La bibliothèque que l'exploitant installerait par son paquet (libatomic1), prise dans l'image Debian de même génération que le Dockerfile
  const imageNode = /^FROM (node:\S+)/m.exec(fs.readFileSync(path.join(RACINE, 'installation', 'docker', 'Dockerfile'), 'utf8'))[1];
  fs.writeFileSync(path.join(prep, 'libatomic.so.1'), execFileSync('docker', ['run', '--rm', imageNode, 'sh', '-c', 'cat /usr/lib/*-linux-gnu/libatomic.so.1'], { maxBuffer: 16 * 1048576 }));
  execFileSync('chmod', ['-R', 'a+rX', prep]);
  if (spawnSync('docker', ['run', '-d', '--name', NOM, '--privileged', '--cgroupns=host', '-v', '/sys/fs/cgroup:/sys/fs/cgroup:rw', '--tmpfs', '/run', '--tmpfs', '/run/lock', '--tmpfs', '/tmp:exec', '-v', `${prep}:/src:ro`, IMAGE], { stdio: 'ignore' }).status !== 0) return t.skip('conteneur privilégié refusé');
  for (let i = 0; i < 30 && !/running|degraded/.test(dans('systemctl is-system-running').sortie); i++) await new Promise(r => setTimeout(r, 1000));
  const installer = `bash /src/depot/installation/linux/installer.sh --hors-ligne --node /src/${archive}`;

  await t.test('archive Node.js apportée à la main : une somme de contrôle fausse arrête tout avant la moindre écriture', () => {
    const r = dans(`${installer} --somme ${'0'.repeat(64)}`);
    assert.notStrictEqual(r.code, 0); assert.match(r.sortie, /ne correspond pas à la somme de contrôle/);
    assert.strictEqual(ok('ls -d /opt/netcarto* /etc/netcarto /var/lib/netcarto 2>/dev/null | wc -l'), '0', 'aucun dossier créé');
    assert.match(dans(`${installer} --somme pas-une-somme`).sortie, /ne correspond pas à la somme de contrôle/);
    assert.match(dans('bash /src/depot/installation/linux/installer.sh --somme ' + 'a'.repeat(64)).sortie, /accompagne l'option --node/);
  });

  await t.test('bibliothèque système absente (libatomic1) : l\'installation hors ligne s\'arrête avant d\'écrire, et dit quel paquet installer', () => {
    // Le binaire officiel de Node.js 26 a besoin de libatomic.so.1, qu'une Debian ou une Ubuntu minimale n'a pas (Node.js 22 s'en passait).
    // Sans ce contrôle, l'installation échouait plus loin sur « ce Node.js ne convient pas », qui ne disait rien de la cause.
    if (dans('ldconfig -p | grep -q "libatomic\\.so\\.1"').code === 0) return;   // déjà présente sur cette image : rien à vérifier
    const somme = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(prep, archive))).digest('hex');
    const r = dans(`${installer} --somme ${somme}`);
    assert.notStrictEqual(r.code, 0); assert.match(r.sortie, /libatomic1/); assert.match(r.sortie, /apt-get install libatomic1/); assert.match(r.sortie, /dpkg -i/, 'le cas sans Internet est expliqué');
    assert.strictEqual(ok('ls -d /opt/netcarto* /etc/netcarto /var/lib/netcarto 2>/dev/null | wc -l'), '0', 'aucun dossier créé');
    // L'exploitant installe le paquet (ici, la bibliothèque est apportée telle quelle : la machine d'essai n'a pas accès aux dépôts de paquets)
    ok('cp /src/libatomic.so.1 "/usr/lib/$(uname -m)-linux-gnu/libatomic.so.1" && ldconfig');
  });

  await t.test('port déjà pris par un autre programme : l\'installation s\'arrête avant la moindre écriture, et le dit', () => {
    // Même règle que sous Windows : le port est contrôlé avant toute modification. Un autre programme (ici, un Node.js de passage) écoute sur 8443.
    ok(`mkdir -p /tmp/passage && tar -xzf /src/${archive} -C /tmp/passage --strip-components=1`);
    ok(`systemd-run --quiet --unit=occupant /tmp/passage/bin/node -e "require('net').createServer().listen(8443, '0.0.0.0'); setInterval(() => {}, 1000)"`);
    try {
      for (let i = 0; i < 20 && dans('(exec 3<>/dev/tcp/127.0.0.1/8443) 2>/dev/null').code !== 0; i++) spawnSync('sleep', ['0.5']);
      const r = dans(installer);
      assert.notStrictEqual(r.code, 0, r.sortie); assert.match(r.sortie, /le port 8443 est déjà utilisé sur cette machine/); assert.match(r.sortie, /installer\.sh --port 9443/); assert.match(r.sortie, /Rien n'a été modifié/);
      // Le nom du programme est donné quand le système a la commande « ss » ; une image minimale ne l'a pas
      if (dans('command -v ss').code === 0) assert.match(r.sortie, /\(programme : node\)/); else assert.doesNotMatch(r.sortie, /programme :/);
      assert.strictEqual(ok('ls -d /opt/netcarto* /etc/netcarto /var/lib/netcarto 2>/dev/null | wc -l'), '0', 'aucun dossier créé');
      assert.strictEqual(dans('id netcarto').code, 1, 'aucun compte créé');
      // Un port qui n'en est pas un est refusé de la même façon
      for (const port of ['abc', '0', '70000']) { const p = dans(`${installer} --port ${port}`); assert.notStrictEqual(p.code, 0); assert.match(p.sortie, /port invalide/); }
      // Un port inférieur à 1024 : le service ne pourrait pas l'ouvrir ; refusé avant toute modification, et non une fois tout installé
      for (const port of ['443', '0443']) { const p = dans(`${installer} --port ${port}`); assert.notStrictEqual(p.code, 0); assert.match(p.sortie, /le port 443 est réservé à l'administrateur/); assert.match(p.sortie, /Rien n'a été modifié/); }
    } finally { dans('systemctl stop occupant; rm -rf /tmp/passage'); }
    for (let i = 0; i < 20 && dans('(exec 3<>/dev/tcp/127.0.0.1/8443) 2>/dev/null').code === 0; i++) spawnSync('sleep', ['0.5']);
  });

  await t.test('première installation', () => {
    // La bonne somme est acceptée, en majuscules comme en minuscules
    const somme = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(prep, archive))).digest('hex').toUpperCase();
    const s = ok(`${installer} --somme ${somme}`); assert.match(s, /somme de contrôle vérifiée/);
    assert.match(s, /NetCarto \d+\.\d+\.\d+ est en service/); assert.match(s, /créez le compte administrateur avec ce code[\s\S]*[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    assert.strictEqual(ok('systemctl is-active netcarto'), 'active'); assert.strictEqual(ok('systemctl is-enabled netcarto'), 'enabled');
    assert.strictEqual(ok('for p in /proc/[0-9]*; do if tr "\\0" " " < $p/cmdline 2>/dev/null | grep -q "serveur/[n]etcarto\\.js"; then stat -c %U $p; fi; done | sort -u'), 'netcarto', 'le serveur tourne sous le compte du service');
    assert.strictEqual(ok('stat -c "%U:%G %a" /etc/netcarto/netcarto.toml'), 'root:netcarto 640');
    assert.strictEqual(ok('stat -c "%U:%G %a" /etc/netcarto/netcarto.env'), 'root:root 600');
    assert.strictEqual(ok('stat -c "%U:%G %a" /var/lib/netcarto'), 'netcarto:netcarto 750');
    assert.strictEqual(ok('find /var/lib/netcarto ! -user netcarto | wc -l'), '0');
    assert.strictEqual(ok('find /opt/netcarto \\( ! -user root -o -perm -o+w \\) ! -type l | wc -l'), '0', 'le programme n\'est modifiable que par root');
    assert.strictEqual(ok('getent passwd netcarto | cut -d: -f7'), '/usr/sbin/nologin');
    assert.match(ok('netcarto sante'), /en marche/);
    assert.ok(!fs.existsSync('/opt/netcarto.nouveau'));
  });
  await t.test('fichier du service : accepté par systemd, bien cloisonné', () => {
    const v = dans('systemd-analyze verify /etc/systemd/system/netcarto.service 2>&1 | grep -i "netcarto.service" || true').sortie.trim();
    assert.strictEqual(v, '', 'systemd ne doit rien reprocher au fichier du service');
    const niveau = parseFloat(/Overall exposure level for netcarto\.service: ([\d.]+)/.exec(ok('systemd-analyze security netcarto --no-pager | tail -n 2'))[1]);
    assert.ok(niveau < 2.5, `niveau d'exposition ${niveau} (0 = cloisonné, 10 = ouvert)`);
    // Le service ne peut écrire que dans son dossier de données
    assert.match(ok('systemctl show netcarto -p ProtectSystem -p ReadWritePaths -p NoNewPrivileges -p User'), /ProtectSystem=strict[\s\S]*ReadWritePaths=\/var\/lib\/netcarto[\s\S]*NoNewPrivileges=yes|User=netcarto/);
  });
  await t.test('exploitation : compte, sauvegarde, réglages modifiés', () => {
    assert.match(ok(`NETCARTO_MOT_DE_PASSE=${MDP} netcarto compte admin`), /Compte « admin » créé/);
    assert.match(ok('netcarto sauvegarde'), /Sauvegarde faite/);
    assert.strictEqual(ok('find /var/lib/netcarto ! -user netcarto | wc -l'), '0', 'les commandes lancées en root n\'écrivent jamais en root');
    ok('sed -i "s/^port = 8443/port = 8444/" /etc/netcarto/netcarto.toml && systemctl restart netcarto');
    ok('for i in $(seq 1 20); do netcarto sante >/dev/null 2>&1 && exit 0; sleep 1; done; exit 1');
    assert.match(ok('netcarto sante'), /:8444/);
  });
  await t.test('mise à jour : réglages et données gardés, sauvegarde faite avant', () => {
    const avant = ok('netcarto sauvegardes | grep -c manuelle');
    const s = ok(`bash /src/depot/installation/linux/mettre-a-jour.sh --hors-ligne --node /src/${archive}`);
    assert.match(s, /Mise à jour de l'installation existante/); assert.match(s, /Réglages existants gardés/); assert.doesNotMatch(s, /créez le compte administrateur/);
    assert.match(ok('grep "^port" /etc/netcarto/netcarto.toml'), /8444/);
    assert.strictEqual(+ok('netcarto sauvegardes | grep -c manuelle'), +avant + 1);
    assert.match(ok(`NETCARTO_MOT_DE_PASSE=${MDP} netcarto compte admin`), /Mot de passe de « admin » changé/, 'le compte existe toujours');
    assert.strictEqual(ok('ls -d /opt/netcarto.* 2>/dev/null | wc -l'), '0', 'aucun dossier provisoire ne reste');
    assert.strictEqual(dans('bash /src/depot/installation/linux/installer.sh --option-inconnue').code, 1);
  });
  await t.test('mise à jour vers une version qui ne démarre pas : retour automatique à la précédente', () => {
    ok('rm -rf /tmp/casse && cp -a /src/depot /tmp/casse && sed -i "1i throw new Error(\\"version cassée pour l\'essai\\");" /tmp/casse/serveur/app.js');
    const r = dans(`bash /tmp/casse/installation/linux/mettre-a-jour.sh --hors-ligne --node /src/${archive}`);
    assert.strictEqual(r.code, 1); assert.match(r.sortie, /version précédente a été remise en service/);
    assert.match(ok('netcarto sante'), /en marche/); assert.strictEqual(ok('grep -c "version cassée" /opt/netcarto/serveur/app.js || true'), '0');
    assert.strictEqual(ok('ls -d /opt/netcarto.* 2>/dev/null | wc -l'), '0');
  });
  await t.test('désinstallation simple : programme et service retirés, données et réglages gardés', () => {
    const s = ok('bash /src/depot/installation/linux/desinstaller.sh');
    assert.match(s, /Les données et les réglages sont gardés/);
    assert.strictEqual(ok('ls -d /opt/netcarto /etc/systemd/system/netcarto.service /usr/local/bin/netcarto 2>/dev/null | wc -l'), '0');
    assert.strictEqual(dans('systemctl is-active netcarto').sortie.trim(), 'inactive');
    assert.strictEqual(ok('ls /var/lib/netcarto/netcarto.sqlite /etc/netcarto/netcarto.toml | wc -l'), '2'); ok('id netcarto');
  });
  await t.test('garde-fou : un dossier qui n\'est pas celui de NetCarto n\'est jamais supprimé', () => {
    // Un /opt/netcarto étranger (sans fichier témoin) : ni l'installation ni la désinstallation n'y touchent
    ok('mkdir -p /opt/netcarto && echo precieux > /opt/netcarto/document.txt');
    const i = dans(installer); assert.strictEqual(i.code, 1); assert.match(i.sortie, /existe déjà et n'a pas été créé par ce script/);
    const d = dans('bash /src/depot/installation/linux/desinstaller.sh'); assert.strictEqual(d.code, 1); assert.match(d.sortie, /Refus de supprimer « \/opt\/netcarto »/);
    assert.strictEqual(ok('cat /opt/netcarto/document.txt'), 'precieux'); ok('rm -r /opt/netcarto');
    // Un lien vers un autre dossier, même s'il contient un fichier témoin : refusé, la cible reste intacte
    ok('mkdir -p /srv/ailleurs && touch /srv/ailleurs/.installation-netcarto /srv/ailleurs/important && ln -s /srv/ailleurs /opt/netcarto');
    const l = dans('bash /src/depot/installation/linux/desinstaller.sh'); assert.strictEqual(l.code, 1); assert.match(l.sortie, /lien vers un autre emplacement/);
    ok('test -f /srv/ailleurs/important && rm /opt/netcarto');
    // Dossier de données remplacé par un lien : --tout refuse aussi
    ok('mv /var/lib/netcarto /var/lib/netcarto.vrai && ln -s /srv/ailleurs /var/lib/netcarto && touch /srv/ailleurs/netcarto.sqlite');
    const t2 = dans('bash /src/depot/installation/linux/desinstaller.sh --tout --oui'); assert.strictEqual(t2.code, 1); assert.match(t2.sortie, /Refus de supprimer « \/var\/lib\/netcarto »/);
    ok('test -f /srv/ailleurs/important && rm /var/lib/netcarto && mv /var/lib/netcarto.vrai /var/lib/netcarto');
    // Les réglages ont été supprimés par --tout (dossier légitime) : on les remet pour la suite
    assert.strictEqual(dans('test -e /etc/netcarto').code, 1);
  });
  await t.test('réinstallation sur des données existantes, puis désinstallation complète après confirmation', () => {
    const s = ok(installer);
    assert.doesNotMatch(s, /créez le compte administrateur/, 'les comptes existants sont retrouvés'); assert.match(s, /Réglages par défaut posés/);
    assert.match(ok('netcarto sante'), /:8443/);
    const non = dans('bash /src/depot/installation/linux/desinstaller.sh --tout', 'non\n'); assert.strictEqual(non.code, 1); assert.match(non.sortie, /annulée : rien n'a été modifié/);
    assert.strictEqual(ok('systemctl is-active netcarto'), 'active');
    const oui = ok('bash /src/depot/installation/linux/desinstaller.sh --tout', 'SUPPRIMER\n'); assert.match(oui, /NetCarto est désinstallé/);
    assert.strictEqual(ok('ls -d /opt/netcarto /var/lib/netcarto /etc/netcarto /etc/systemd/system/netcarto.service /usr/local/bin/netcarto 2>/dev/null | wc -l'), '0');
    assert.strictEqual(dans('id netcarto').code, 1, 'le compte système est retiré');
  });

  await t.test('option --port : le port choisi est écrit dans les réglages neufs ; ensuite, ce sont les réglages qui comptent', () => {
    // Écrit avec des zéros en tête : le port est celui que l'utilisateur veut dire, et les réglages restent lisibles
    const s = ok(`${installer} --port 09443`);
    assert.match(s, /https:\/\/[^ ]+:9443/); assert.match(ok('netcarto sante'), /:9443/);
    assert.strictEqual(ok(`sed -n '/^\\[serveur\\]/,/^\\[/ s/^port *= *\\([0-9]*\\).*/\\1/p' /etc/netcarto/netcarto.toml`), '9443');
    // Relancé avec un autre port : les réglages existent, l'option est ignorée, et le script le dit
    const m = ok(`${installer} --port 9555`); assert.match(m, /L'option --port 9555 est ignorée/); assert.match(ok('netcarto sante'), /:9443/);
    ok('bash /src/depot/installation/linux/desinstaller.sh --tout --oui');
  });
});
