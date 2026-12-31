/* Installation Windows (dossier installation/windows).
   Première partie, sur toute machine : fabrication de l'archive, lanceur du service (journal daté, relance, arrêt propre),
   essai sans installation, forme des scripts (encodage, fins de ligne, syntaxe PowerShell si « pwsh » ou « powershell » existe).
   Deuxième partie, sous Windows seulement et seulement si NETCARTO_TEST_INSTALLATION_WINDOWS=oui : installation réelle
   (dossier « Program Files », tâche planifiée, pare-feu), mise à jour, retour arrière, désinstallation. Elle modifie la machine :
   elle est faite pour les machines jetables de GitHub, pas pour un poste de travail.
   NETCARTO_TEST_NODE_WINDOWS : chemin d'un node.exe (win-x64) déjà téléchargé, pour ne pas le reprendre sur nodejs.org.
   NETCARTO_TEST_ARCHIVE : archive déjà fabriquée, à essayer telle quelle (celle qui sera publiée).
   NETCARTO_TEST_EXE : installateur .exe déjà fabriqué, à essayer tel quel (celui qui sera publié). */
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), https = require('https');
const { spawn, spawnSync } = require('child_process');

const RACINE = path.join(__dirname, '..', '..'), WIN = path.join(RACINE, 'installation', 'windows');
const { fabriquer, ecrireZip, minimumNode } = require(path.join(WIN, 'fabriquer.js'));
const { fabriquerExe, texteSed, nomExe } = require(path.join(WIN, 'fabriquer-exe.js'));
const VERSION = require(path.join(RACINE, 'serveur', 'package.json')).version;
const sousWindows = process.platform === 'win32';
/* Sous Windows, un dossier ne se supprime pas tant qu'un fichier y est ouvert : un reste est laissé au système plutôt que de faire échouer l'essai */
const temp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-win-')); t.after(() => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* fichier encore ouvert */ } }); return d; };
const pause = ms => new Promise(ok => setTimeout(ok, ms));
const attendre = async (fn, ms = 20000, quoi = 'condition') => { const fin = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > fin) throw new Error(`délai dépassé : ${quoi}`); await pause(150); } };
const lire = f => fs.readFileSync(f, 'utf8');
/* Interpréteur PowerShell disponible : celui de Windows (5.1, présent sur Windows 10, 11 et Server) en priorité */
const POWERSHELL = ['powershell.exe', 'pwsh'].find(p => spawnSync(p, ['-NoProfile', '-Command', 'exit 0'], { stdio: 'ignore', timeout: 60000 }).status === 0) || null;
/* Environnement d'une session Windows ordinaire : lancé depuis PowerShell 7 (le cas sur GitHub), le PowerShell 5.1 de Windows hériterait
   de PSModulePath et chargerait des modules qui ne sont pas les siens */
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^psmodulepath$/i.test(k)));
const ps = (args, options = {}) => { const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8', timeout: 600000, env: ENV, ...options }); return { code: r.status, sortie: `${r.stdout || ''}${r.stderr || ''}` }; };
/* Décompresse une archive : outil du système (Expand-Archive sous Windows, celui qu'utilisera l'administrateur ; unzip ailleurs) */
function extraire(zip, cible) {
  fs.mkdirSync(cible, { recursive: true });
  const r = sousWindows ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; try { Expand-Archive -LiteralPath '${zip}' -DestinationPath '${cible}' -Force } catch { Write-Output ('ERREUR : ' + $_.Exception.Message); exit 1 }`], { encoding: 'utf8', env: ENV })
    : spawnSync('unzip', ['-q', zip, '-d', cible], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, `extraction impossible : ${r.stderr || r.stdout || r.error}`);
  assert.ok(fs.readdirSync(cible).length, `rien n'a été extrait de ${zip} : ${r.stdout}${r.stderr}`);
}
const peutExtraire = sousWindows || spawnSync('unzip', ['-v'], { stdio: 'ignore' }).status === 0;
/* L'archive n'est fabriquée qu'une fois pour tout le fichier */
let archive = null;
async function archivePrete() {
  if (archive) return archive;
  if (process.env.NETCARTO_TEST_ARCHIVE) return (archive = { zip: path.resolve(process.env.NETCARTO_TEST_ARCHIVE) });
  const sortie = fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-archive-'));
  process.on('exit', () => fs.rmSync(sortie, { recursive: true, force: true }));
  const node = process.env.NETCARTO_TEST_NODE_WINDOWS || '';
  archive = await fabriquer({ racine: RACINE, sortie, node, versionNode: node ? minimumNode(RACINE).minimum : '' });
  return archive;
}
const fichiers = d => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(d, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort();

test('Archive ZIP : ce que le fabricant écrit se relit avec l\'outil du système, accents et fichier vide compris', { skip: !peutExtraire && 'aucun outil de décompression' }, t => {
  const d = temp(t), zip = path.join(d, 'essai.zip'), gros = crypto.randomBytes(300000).toString('base64').repeat(3);
  ecrireZip([{ nom: 'LISEZ-MOI.txt', contenu: Buffer.from('é à ç — NetCarto\r\n') }, { nom: 'programme/vide.txt', contenu: Buffer.alloc(0) }, { nom: 'programme/sous/dossier/gros.txt', contenu: Buffer.from(gros) }], zip);
  extraire(zip, path.join(d, 'x'));
  assert.deepStrictEqual(fichiers(path.join(d, 'x')), ['LISEZ-MOI.txt', 'programme/sous/dossier/gros.txt', 'programme/vide.txt']);
  assert.strictEqual(lire(path.join(d, 'x', 'LISEZ-MOI.txt')), 'é à ç — NetCarto\r\n'); assert.strictEqual(lire(path.join(d, 'x', 'programme', 'sous', 'dossier', 'gros.txt')), gros);
  assert.strictEqual(fs.statSync(path.join(d, 'x', 'programme', 'vide.txt')).size, 0);
  // Un nom qui sortirait du dossier d'extraction n'est jamais écrit dans une archive
  for (const nom of ['../dehors.txt', '/racine.txt', 'a/../../b.txt', 'C:/x.txt', 'a\\b.txt', '', 'été.txt', 'a/b?.txt', 'a/b\n.txt']) assert.throws(() => ecrireZip([{ nom, contenu: Buffer.from('x') }], path.join(d, 'refus.zip')), /nom de fichier refusé/);
});

test('Archive Windows : tout ce qu\'il faut pour installer sans Internet, rien de local ni de secret', { skip: !peutExtraire && 'aucun outil de décompression' }, async t => {
  const a = await archivePrete(), d = temp(t); extraire(a.zip, d);
  const liste = fichiers(d), a_ = f => liste.includes(f);
  assert.match(path.basename(a.zip), new RegExp(`^NetCarto-windows-${VERSION.replace(/\./g, '\\.')}\\.zip$`));
  // Quatre lanceurs et le mode d'emploi à la racine ; le programme complet dessous, avec son Node.js et ses composants
  for (const f of ['LISEZ-MOI.txt', 'Essayer.cmd', 'Installer.cmd', 'Mettre-a-jour.cmd', 'Desinstaller.cmd', 'programme/index.html', 'programme/css/style.css', 'programme/js/main.js', 'programme/js/vendor/three/build/three.module.min.js',
    'programme/serveur/netcarto.js', 'programme/serveur/package.json', 'programme/serveur/node_modules/smol-toml/package.json', 'programme/connecteurs/node_modules/net-snmp/package.json', 'programme/connecteurs/node_modules/asn1-ber/package.json',
    'programme/noeud/node.exe', 'programme/noeud/LICENCE-NODE.txt', 'programme/netcarto.cmd', 'programme/netcarto.ico', 'programme/SOMMES.txt', 'programme/installation/windows/installer.ps1', 'programme/installation/windows/desinstaller.ps1', 'programme/installation/windows/commun.ps1',
    'programme/installation/windows/netcarto.ps1', 'programme/installation/windows/service.js', 'programme/installation/windows/arret-doux.js', 'programme/installation/windows/port-libre.js', 'programme/installation/windows/essai.js', 'programme/installation/windows/netcarto.toml', 'programme/installation/windows/archive.json']) assert.ok(a_(f), `${f} manque dans l'archive`);
  // Ni essais, ni base, ni réglages locaux, ni clé, ni scripts Linux, ni outil de fabrication
  const interdits = liste.filter(f => /(^|\/)(tests|donnees-locales|\.git|linux|docker)\//.test(f) || /\.(sqlite|sqlite-\w+|key|pem|p12|pfx|env|sh)$/.test(f) || /(^|\/)(\.env.*|config\.json|netcarto\.toml)$/.test(f) && !f.endsWith('installation/windows/netcarto.toml') || /fabriquer\.js$/.test(f));
  assert.deepStrictEqual(interdits, []);
  assert.deepStrictEqual(liste.filter(f => !f.includes('/')).sort(), ['Desinstaller.cmd', 'Essayer.cmd', 'Installer.cmd', 'LISEZ-MOI.txt', 'Mettre-a-jour.cmd'], 'à la racine : les quatre lanceurs et le mode d\'emploi, rien d\'autre');
  assert.ok(!liste.some(f => /lancer-exe\.cmd|fabriquer-exe\.js/.test(f)), 'ni le lanceur de l\'installateur .exe, ni son outil de fabrication');
  // Chemins courts : l'archive s'extrait sans peine dans un dossier profond (limite de 260 caractères de Windows)
  assert.ok(Math.max(...liste.map(f => f.length)) <= 150, `chemin trop long : ${liste.find(f => f.length > 150)}`);
  // node.exe est un programme Windows 64 bits (en-tête « MZ », puis machine x64)
  const exe = fs.readFileSync(path.join(d, 'programme', 'noeud', 'node.exe')), pe = exe.readUInt32LE(0x3c);
  assert.strictEqual(exe.toString('latin1', 0, 2), 'MZ'); assert.strictEqual(exe.toString('latin1', pe, pe + 2), 'PE'); assert.strictEqual(exe.readUInt16LE(pe + 4), 0x8664, 'processeur x64');
  // Fiche de l'archive : version de NetCarto, version de Node.js au moins égale au minimum exigé partout ailleurs
  const fiche = JSON.parse(lire(path.join(d, 'programme', 'installation', 'windows', 'archive.json'))), min = minimumNode(RACINE);
  assert.strictEqual(fiche.version, VERSION); assert.strictEqual(fiche.nodeMinimum, min.minimum); assert.match(fiche.node, /^26\.\d+\.\d+$/);
  const [x, y, z] = fiche.node.split('.').map(Number), [mx, my, mz] = min.minimum.split('.').map(Number);
  assert.ok(x > mx || x === mx && (y > my || y === my && z >= mz), `Node.js ${fiche.node} est plus ancien que le minimum ${min.minimum}`);
  // Sommes de contrôle : chaque fichier du programme y figure, avec la bonne somme (l'installateur refuse une archive abîmée)
  const sommes = new Map(lire(path.join(d, 'programme', 'SOMMES.txt')).trim().split(/\r?\n/).map(l => { const m = /^([0-9a-f]{64})  (.+)$/.exec(l); assert.ok(m, `ligne de somme illisible : ${l}`); return [m[2], m[1]]; }));
  const duProgramme = liste.filter(f => f.startsWith('programme/') && f !== 'programme/SOMMES.txt').map(f => f.slice('programme/'.length));
  assert.deepStrictEqual([...sommes.keys()].sort(), duProgramme.sort());
  for (const f of ['serveur/netcarto.js', 'noeud/node.exe', 'installation/windows/installer.ps1']) assert.strictEqual(sommes.get(f), crypto.createHash('sha256').update(fs.readFileSync(path.join(d, 'programme', f))).digest('hex'), f);
  // La somme de l'archive elle-même est publiée à côté
  if (a.somme) assert.strictEqual(lire(a.zip + '.sha256').split(' ')[0], crypto.createHash('sha256').update(fs.readFileSync(a.zip)).digest('hex'));
  // Forme des fichiers lus par Windows : lanceurs en ASCII et CRLF ; scripts PowerShell et mode d'emploi en UTF-8 avec marque (BOM), en CRLF
  for (const f of liste.filter(f => /\.cmd$/.test(f) && !f.includes('node_modules'))) { const b = fs.readFileSync(path.join(d, f)); assert.ok(b.every(o => o < 128), `${f} : ASCII seulement`); assert.ok(!/[^\r]\n/.test(b.toString('latin1')) && b.includes('\r\n'), `${f} : fins de ligne CRLF`); }
  for (const f of [...liste.filter(f => /installation\/windows\/.*\.ps1$/.test(f)), 'LISEZ-MOI.txt']) { const b = fs.readFileSync(path.join(d, f)); assert.deepStrictEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${f} : marque UTF-8 en tête (sans elle, PowerShell 5.1 abîme les accents)`); assert.ok(!/[^\r]\n/.test(b.toString('latin1')), `${f} : fins de ligne CRLF`); }
  // Les composants sont ceux du fichier de verrouillage, à la même version
  for (const partie of ['serveur', 'connecteurs']) { const verrou = JSON.parse(lire(path.join(RACINE, partie, 'package-lock.json'))).packages; for (const [chemin, p] of Object.entries(verrou)) if (chemin && !p.dev) assert.strictEqual(JSON.parse(lire(path.join(d, 'programme', partie, chemin, 'package.json'))).version, p.version, `${partie}/${chemin}`); }
});

test('Réglages Windows : mêmes rubriques et mêmes clés que les réglages Linux ; mode d\'emploi à la version courante', () => {
  const { parse } = require(path.join(RACINE, 'serveur', 'node_modules', 'smol-toml'));
  const cles = (o, p = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) ? cles(v, `${p}${k}.`) : [`${p}${k}`]).sort();
  const texte = lire(path.join(WIN, 'netcarto.toml')), win = parse(texte.replace('@PORT@', '8443').replace('@PROGRAMME@', 'C:/Program Files/NetCarto')), lin = parse(lire(path.join(RACINE, 'installation', 'netcarto.toml')));
  assert.deepStrictEqual(cles(win), cles(lin));
  // Mêmes valeurs de sécurité, de sauvegarde et de limites ; seuls les dossiers diffèrent
  for (const r of ['securite', 'sauvegardes', 'limites', 'supervision', 'https']) assert.deepStrictEqual(win[r], lin[r], r);
  assert.strictEqual(win.serveur.hote, '0.0.0.0'); assert.strictEqual(win.donnees.dossier, 'donnees', 'dossier des données relatif au fichier de réglages');
  // Les mêmes lignes en commentaire (exemples de certificat, de courriel, de sources) : un réglage documenté pour Linux l'est pour Windows
  const commentees = t => t.split(/\r?\n/).filter(l => /^# *\[*[A-Za-z]/.test(l) && /=|\[\[/.test(l)).map(l => l.replace(/^# */, '').split(/[ =]/)[0]).sort();
  assert.deepStrictEqual(commentees(texte), commentees(lire(path.join(RACINE, 'installation', 'netcarto.toml'))));
  // Les réglages chargés par le serveur : le dossier des données se résout à côté du fichier de réglages
  assert.doesNotMatch(texte, /\/var\/lib|\/etc\/netcarto|\/opt\/netcarto|systemctl/);
  const guide = lire(path.join(WIN, 'LISEZ-MOI.txt')).replace(/^\uFEFF/, '');
  assert.match(guide, /^NetCarto @VERSION@ pour Windows/, 'la version est posée à la fabrication');
  for (const mot of ['Essayer.cmd', 'Installer.cmd', 'Mettre-a-jour.cmd', 'Desinstaller.cmd', 'C:\\ProgramData\\NetCarto', 'https://', '8443', 'netcarto.cmd']) assert.ok(guide.includes(mot), `le mode d'emploi parle de ${mot}`);
  assert.doesNotMatch(guide, /[^\x00-\x7f\u00a0-\u017f\u2010-\u2026«»]/, 'caractères simples seulement, lisibles dans le Bloc-notes');
});

/* --- Lanceur du service : ce que la tâche planifiée de Windows lance. Écrit en Node.js, il s'essaie partout. --- */
function lancerService(t, d, programme, options = [], env = {}) {
  const journal = path.join(d, 'journal'), fichier = path.join(journal, 'netcarto.log');
  const p = spawn(process.execPath, [path.join(WIN, 'service.js'), '--reglages', path.join(d, 'netcarto.toml'), '--journal', journal, '--programme', programme, '--relance-ms', '120', '--stable-ms', '3000', ...options], { stdio: 'ignore', env: { ...process.env, ...env } });
  const fin = new Promise(ok => p.on('exit', code => ok(code)));
  t.after(() => { try { p.kill('SIGKILL'); } catch { /* déjà arrêté */ } });
  return { p, fin, journal, fichier, texte: () => { try { return lire(fichier); } catch { return ''; } }, arret: () => fs.writeFileSync(path.join(journal, 'arret.demande'), '') };
}
const faux = (d, code) => { const f = path.join(d, 'faux-serveur.js'); fs.writeFileSync(f, code); return f; };

test('Service : journal daté, secrets passés au serveur, arrêt propre demandé par fichier', async t => {
  const d = temp(t); fs.writeFileSync(path.join(d, 'netcarto.toml'), ''); fs.writeFileSync(path.join(d, 'netcarto.env'), '# commentaire\nSNMP_COMMUNITY=valeur secrète = avec un signe\n\nPRTG_TOKEN="entre guillemets"\nligne sans signe\n');
  const prog = faux(d, `console.log('NetCarto à l\\'écoute — réglages ' + process.env.NETCARTO_CONFIG); console.error('ligne d\\'erreur\\ndeuxième ligne');
    console.log('secrets ' + JSON.stringify([process.env.SNMP_COMMUNITY, process.env.PRTG_TOKEN]));
    process.on('SIGTERM', () => { console.log('arrêt propre demandé'); setTimeout(() => process.exit(0), 50); }); setInterval(() => {}, 1000);`);
  const s = lancerService(t, d, prog, ['--secrets', path.join(d, 'netcarto.env')]);
  await attendre(() => /secrets/.test(s.texte()), 15000, 'le serveur écrit au journal');
  const lignes = s.texte().trim().split(/\r?\n/);
  for (const l of lignes) assert.match(l, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d /, `ligne sans date : ${l}`);
  assert.ok(lignes.some(l => l.endsWith(`réglages ${path.join(d, 'netcarto.toml')}`))); assert.ok(lignes.some(l => l.endsWith(' ligne d\'erreur')) && lignes.some(l => l.endsWith(' deuxième ligne')));
  assert.ok(lignes.some(l => l.endsWith('secrets ["valeur secrète = avec un signe","entre guillemets"]')), s.texte());
  assert.ok(!s.texte().includes('valeur secrète') || lignes.filter(l => l.includes('valeur secrète')).every(l => l.includes('secrets [')), 'le lanceur n\'écrit pas lui-même les secrets');
  // Arrêt : la commande « netcarto arreter » pose ce fichier ; le serveur s'arrête de lui-même (son gestionnaire d'arrêt s'exécute)
  s.arret();
  assert.strictEqual(await s.fin, 0); assert.match(s.texte(), /arrêt propre demandé/); assert.match(s.texte(), /\[service\] Arrêt demandé/);
  assert.ok(!fs.existsSync(path.join(s.journal, 'arret.demande')), 'la demande d\'arrêt est consommée');
});

test('Service : un serveur qui tombe est relancé ; cinq chutes de suite, et le service renonce en le disant', async t => {
  const d = temp(t), compteur = path.join(d, 'lancements'); fs.writeFileSync(path.join(d, 'netcarto.toml'), '');
  // Tombe deux fois, puis tient
  const prog = faux(d, `const fs = require('fs'), f = ${JSON.stringify(compteur)}; const n = (fs.existsSync(f) ? +fs.readFileSync(f, 'utf8') : 0) + 1; fs.writeFileSync(f, String(n));
    console.log('lancement ' + n); if (n <= 2) { console.error('Erreur interne non prévue'); process.exit(1); } process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000);`);
  const s = lancerService(t, d, prog);
  await attendre(() => /lancement 3/.test(s.texte()), 15000, 'troisième lancement');
  assert.strictEqual((s.texte().match(/\[service\] Le serveur s'est arrêté \(code 1\)/g) || []).length, 2);
  s.arret(); assert.strictEqual(await s.fin, 0);
  // Ne démarre jamais (réglages faux, par exemple) : cinq essais, puis abandon avec un code d'erreur — la raison est au journal
  const d2 = temp(t); fs.writeFileSync(path.join(d2, 'netcarto.toml'), '');
  const s2 = lancerService(t, d2, faux(d2, 'console.error("Démarrage impossible : réglage invalide"); process.exit(1);'));
  assert.strictEqual(await s2.fin, 1);
  assert.strictEqual((s2.texte().match(/Démarrage impossible : réglage invalide/g) || []).length, 5); assert.match(s2.texte(), /\[service\] Cinq arrêts de suite : abandon/);
  // Une demande d'arrêt restée d'une fois précédente n'arrête pas le service à son lancement
  const d3 = temp(t); fs.writeFileSync(path.join(d3, 'netcarto.toml'), ''); fs.mkdirSync(path.join(d3, 'journal')); fs.writeFileSync(path.join(d3, 'journal', 'arret.demande'), '');
  const s3 = lancerService(t, d3, faux(d3, 'console.log("en marche"); process.on("SIGTERM", () => process.exit(0)); setInterval(() => {}, 1000);'));
  await attendre(() => /en marche/.test(s3.texte()), 15000, 'lancement malgré une vieille demande'); await pause(700);
  assert.strictEqual(s3.p.exitCode, null, 'toujours en marche'); s3.arret(); assert.strictEqual(await s3.fin, 0);
});

test('Service : le journal tourne quand il grossit, cinq anciens fichiers au plus', async t => {
  const d = temp(t); fs.writeFileSync(path.join(d, 'netcarto.toml'), '');
  const prog = faux(d, `let n = 0; const i = setInterval(() => { for (let k = 0; k < 40; k++) console.log('ligne ' + (++n) + ' ' + 'x'.repeat(80)); if (n >= 2400) { clearInterval(i); console.log('fini'); } }, 5);
    process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000);`);
  const s = lancerService(t, d, prog, ['--taille-max', '20000']);
  await attendre(() => /fini/.test(s.texte()), 20000, 'toutes les lignes écrites');
  s.arret(); await s.fin;
  const noms = fs.readdirSync(s.journal).filter(f => /^netcarto(\.\d)?\.log$/.test(f)).sort();
  assert.deepStrictEqual(noms, ['netcarto.1.log', 'netcarto.2.log', 'netcarto.3.log', 'netcarto.4.log', 'netcarto.5.log', 'netcarto.log']);
  for (const f of noms) assert.ok(fs.statSync(path.join(s.journal, f)).size < 20000 + 4000, `${f} dépasse la taille prévue`);
  // Aucune ligne coupée par la rotation, et les plus récentes sont gardées, dans l'ordre
  const tout = ['netcarto.5.log', 'netcarto.4.log', 'netcarto.3.log', 'netcarto.2.log', 'netcarto.1.log', 'netcarto.log'].map(f => lire(path.join(s.journal, f))).join('');
  const numeros = tout.split(/\r?\n/).filter(l => / ligne \d+ x+$/.test(l)).map(l => +/ ligne (\d+) /.exec(l)[1]);
  assert.ok(numeros.length > 500); assert.strictEqual(numeros.at(-1), 2400); assert.ok(numeros.every((n, i) => i === 0 || n === numeros[i - 1] + 1), 'lignes consécutives, entières');
});

test('Service : un journal tenu par un autre programme n\'efface aucune archive ; la rotation reprend quand il est rendu', async t => {
  /* Relecture du 31 décembre : les archives étaient décalées avant le renommage du journal courant. Tenu par un éditeur ou un antivirus,
     il ne se renommait pas, et chaque ligne écrite effaçait une archive. Le blocage est imité ici : sous Linux, un fichier ouvert se renomme. */
  const d = temp(t), journal = path.join(d, 'journal'), blocage = path.join(d, 'blocage'), suite = path.join(d, 'suite');
  fs.writeFileSync(path.join(d, 'netcarto.toml'), ''); fs.mkdirSync(journal); fs.writeFileSync(blocage, '');
  for (let i = 1; i <= 5; i++) fs.writeFileSync(path.join(journal, `netcarto.${i}.log`), `archive ${i}\n`);
  const imitation = path.join(d, 'imitation.js');
  fs.writeFileSync(imitation, `const fs = require('fs'), vrai = fs.renameSync;
    fs.renameSync = (de, vers) => { if (/netcarto\\.log$/.test(de) && fs.existsSync(${JSON.stringify(blocage)})) { const e = new Error('EBUSY: fichier tenu par un autre programme'); e.code = 'EBUSY'; throw e; } return vrai(de, vers); };`);
  const prog = faux(d, `const fs = require('fs'); let n = 0;
    const salve = (jusqua, puis) => { const i = setInterval(() => { for (let k = 0; k < 40; k++) console.log('ligne ' + (++n) + ' ' + 'x'.repeat(80)); if (n >= jusqua) { clearInterval(i); puis(); } }, 5); };
    salve(1200, () => { console.log('premiere salve finie'); const a = setInterval(() => { if (fs.existsSync(${JSON.stringify(suite)})) { clearInterval(a); salve(2400, () => console.log('fini')); } }, 50); });
    process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000);`);
  const s = lancerService(t, d, prog, ['--taille-max', '20000', '--attente-rotation-ms', '200'], { NODE_OPTIONS: `--require=${imitation}` });
  await attendre(() => /premiere salve finie/.test(s.texte()), 20000, 'première salve écrite');
  // Journal tenu : les cinq archives sont intactes, et tout est dans le journal courant, qui a grossi faute de mieux
  for (let i = 1; i <= 5; i++) assert.strictEqual(lire(path.join(journal, `netcarto.${i}.log`)), `archive ${i}\n`, `l'archive ${i} a été touchée`);
  assert.ok(fs.statSync(s.fichier).size > 100000, 'les lignes sont toutes dans le journal courant');
  // Le serveur n'a pas reçu la variable posée pour toute la machine : le lanceur le dit
  assert.match(s.texte(), /Variables de la machine écartées de l'environnement du serveur : NODE_OPTIONS/);
  // Le journal est rendu : la rotation reprend, sans rien perdre de ce qui a été écrit pendant le blocage
  fs.rmSync(blocage); fs.writeFileSync(suite, '');
  await attendre(() => /fini/.test(s.texte()), 20000, 'seconde salve écrite');
  s.arret(); await s.fin;
  assert.ok(!fs.existsSync(path.join(journal, 'netcarto.rotation.log')), 'aucun journal laissé en attente');
  assert.ok(fs.statSync(s.fichier).size < 24000, 'le journal courant est revenu à sa taille');
  assert.match(lire(path.join(journal, 'netcarto.1.log')), / ligne \d+ x+/, 'la première archive est maintenant un journal récent');
});

test('Service et vrai serveur : démarrage, santé, arrêt propre (le témoin « serveur en marche » est rendu)', async t => {
  const d = temp(t), port = 20000 + Math.floor(Math.random() * 20000);
  fs.writeFileSync(path.join(d, 'netcarto.toml'), `[serveur]\nhote = "127.0.0.1"\nport = ${port}\n[donnees]\ndossier = "donnees"\n[web]\ndossier = ${JSON.stringify(RACINE.split(path.sep).join('/'))}\n[securite]\ncoutMotDePasse = 14\n[sauvegardes]\nactif = false\n`);
  const s = lancerService(t, d, path.join(RACINE, 'serveur', 'netcarto.js'));
  await attendre(() => /à l'écoute sur https:\/\/127\.0\.0\.1:/.test(s.texte()), 30000, 'serveur à l\'écoute');
  assert.match(s.texte(), /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/, 'le code d\'initialisation est au journal : l\'installateur l\'y lit');
  const sante = () => spawnSync(process.execPath, [path.join(RACINE, 'serveur', 'netcarto.js'), 'sante'], { env: { ...process.env, NETCARTO_CONFIG: path.join(d, 'netcarto.toml') }, encoding: 'utf8' });
  assert.strictEqual(sante().status, 0);
  const { serveurEnMarche } = require(path.join(RACINE, 'serveur', 'app.js'));
  assert.strictEqual(serveurEnMarche(path.join(d, 'donnees')), true);
  s.arret(); assert.strictEqual(await s.fin, 0);
  assert.strictEqual(serveurEnMarche(path.join(d, 'donnees')), false, 'arrêt propre : le témoin est rendu, un redémarrage n\'attend pas');
  assert.strictEqual(sante().status, 1);
});

test('Essai sans installation : réglages créés à côté, écoute sur ce poste seulement, données dans le dossier d\'essai', async t => {
  const d = temp(t), port = 20000 + Math.floor(Math.random() * 20000), essai = path.join(d, 'essai');
  const p = spawn(process.execPath, [path.join(WIN, 'essai.js'), '--dossier', essai], { env: { ...process.env, NETCARTO_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let sortie = ''; p.stdout.on('data', c => { sortie += c; }); p.stderr.on('data', c => { sortie += c; });
  t.after(() => { try { p.kill('SIGKILL'); } catch { /* déjà arrêté */ } });
  await attendre(() => /Aucun compte n'existe encore/.test(sortie), 30000, 'serveur d\'essai prêt');
  assert.match(sortie, /Essai de NetCarto sans installation/); assert.match(sortie, new RegExp(`https://localhost:${port}`)); assert.match(sortie, /fermez cette fenêtre/i);
  const reglages = lire(path.join(essai, 'netcarto.toml'));
  assert.match(reglages, /hote = "127\.0\.0\.1"/); assert.match(reglages, /dossier = "donnees"/);
  assert.ok(fs.existsSync(path.join(essai, 'donnees', 'netcarto.sqlite')), 'la base est dans le dossier d\'essai');
  // La page et l'API répondent
  const page = await new Promise((ok, ko) => https.get({ host: '127.0.0.1', port, path: '/', rejectUnauthorized: false }, r => { let c = ''; r.on('data', x => { c += x; }); r.on('end', () => ok({ code: r.statusCode, c })); }).on('error', ko));
  assert.strictEqual(page.code, 200); assert.match(page.c, /NetCarto/);
  // Fenêtre fermée (Windows envoie alors SIGHUP) ou Ctrl+C : arrêt propre
  const fin = new Promise(ok => p.on('exit', ok)); p.kill(sousWindows ? undefined : 'SIGHUP'); await fin;
  if (!sousWindows) assert.strictEqual(require(path.join(RACINE, 'serveur', 'app.js')).serveurEnMarche(path.join(essai, 'donnees')), false);
  // Relancé : les réglages existants sont gardés tels quels
  fs.appendFileSync(path.join(essai, 'netcarto.toml'), '# modifié à la main\n');
  const r = spawnSync(process.execPath, [path.join(WIN, 'essai.js'), '--dossier', essai, '--aide'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0); assert.match(lire(path.join(essai, 'netcarto.toml')), /# modifié à la main/);
});

test('Scripts PowerShell : syntaxe correcte, marque UTF-8, aucun chemin en dur hors des dossiers de NetCarto', { skip: !POWERSHELL && 'PowerShell absent de cette machine' }, () => {
  const scripts = fs.readdirSync(WIN).filter(f => f.endsWith('.ps1'));
  assert.deepStrictEqual(scripts.sort(), ['commun.ps1', 'desinstaller.ps1', 'installer.ps1', 'netcarto.ps1']);
  for (const f of scripts) {
    const chemin = path.join(WIN, f), b = fs.readFileSync(chemin);
    assert.deepStrictEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${f} : marque UTF-8 en tête`);
    const r = ps(['-Command', `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${chemin.replace(/'/g, "''")}', [ref]$null, [ref]$e); if ($e.Count) { $e | ForEach-Object { Write-Output ("{0} ligne {1} : {2}" -f '${f}', $_.Extent.StartLineNumber, $_.Message) }; exit 1 }`]);
    assert.strictEqual(r.code, 0, r.sortie);
    const texte = b.toString('utf8');
    // Les dossiers viennent du système (ProgramFiles, ProgramData), jamais d'une lettre de lecteur écrite en dur
    assert.doesNotMatch(texte.replace(/^\s*#.*$/gm, ''), /['"][A-Za-z]:\\/, `${f} : chemin absolu en dur`);
    // Aucune suppression récursive hors de la fonction prévue pour cela
    if (f !== 'commun.ps1') assert.doesNotMatch(texte, /Remove-Item[^\n]*-Recurse|\brd\b[^\n]*\/s|rmdir[^\n]*\/s/i, `${f} : une suppression de dossier passe par Supprimer-DossierNetCarto`);
  }
  // Comptes désignés par leur identifiant universel : le nom « SERVICE LOCAL » ou « Administrateurs » dépend de la langue de Windows
  const commun = (lire(path.join(WIN, 'commun.ps1')) + lire(path.join(WIN, 'installer.ps1'))).replace(/^\s*#.*$/gm, '');
  assert.match(commun, /S-1-5-19/); assert.doesNotMatch(commun, /LOCAL SERVICE|SERVICE LOCAL|Administrators|Administrateurs|BUILTIN\\/i);
  // La tâche n'a pas de durée limite (par défaut, Windows arrête une tâche au bout de trois jours) et démarre aussi sur batterie
  const inst = lire(path.join(WIN, 'commun.ps1'));
  assert.match(inst, /ExecutionTimeLimit\s+\(\[TimeSpan\]::Zero\)/); assert.match(inst, /-AllowStartIfOnBatteries/); assert.match(inst, /-DontStopIfGoingOnBatteries/);
});

/* --- Installation réelle, sous Windows : machine jetable seulement --- */
const REELLE = sousWindows && process.env.NETCARTO_TEST_INSTALLATION_WINDOWS === 'oui';
const PORT = 18443, PROGRAMME = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NetCarto'), DONNEES = path.join(process.env.ProgramData || 'C:\\ProgramData', 'NetCarto');
const netcarto = (args, env = {}) => { const r = spawnSync('cmd.exe', ['/d', '/c', path.join(PROGRAMME, 'netcarto.cmd'), ...args], { encoding: 'utf8', timeout: 180000, env: { ...ENV, ...env } }); return { code: r.status, sortie: `${r.stdout || ''}${r.stderr || ''}` }; };
const api = (methode, chemin, corps) => new Promise((ok, ko) => { const d = corps ? JSON.stringify(corps) : ''; const q = https.request({ host: '127.0.0.1', port: PORT, path: '/api/v1' + chemin, method: methode, rejectUnauthorized: false, headers: d ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) } : {} }, r => { let c = ''; r.on('data', x => { c += x; }); r.on('end', () => { let json = null; try { json = JSON.parse(c); } catch { /* pas du JSON */ } ok({ code: r.statusCode, json }); }); }); q.on('error', ko); q.end(d); });
const connexion = () => api('POST', '/session', { identifiant: 'admin-essai', motDePasse: 'Mot-de-passe-d-essai-2026' });
const psValeur = commande => { const r = ps(['-Command', commande]); assert.strictEqual(r.code, 0, r.sortie); return r.sortie.trim(); };
let extrait = null;
/* Extraite là où un utilisateur l'extrairait : un dossier dont le nom porte des espaces, un accent et des parenthèses */
async function archiveExtraite() { if (!extrait) { const a = await archivePrete(); extrait = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-extrait-')), 'Téléchargements', `NetCarto-windows-${VERSION} (1)`); extraire(a.zip, extrait); } return extrait; }
const script = (dossier, nom) => path.join(dossier, 'programme', 'installation', 'windows', nom);

test('Windows : garde-fou de suppression — seuls les dossiers de NetCarto, avec leur témoin, jamais un lien', { skip: !REELLE && 'installation réelle : Windows et NETCARTO_TEST_INSTALLATION_WINDOWS=oui' }, async t => {
  const d = temp(t), garde = path.join(d, 'a-garder.txt'); fs.writeFileSync(garde, 'x');
  const appel = (cible, temoin = 'a-garder.txt') => ps(['-Command', `. '${path.join(WIN, 'commun.ps1')}'; try { Supprimer-DossierNetCarto '${cible}' '${temoin}'; exit 0 } catch { Write-Output $_.Exception.Message; exit 1 }`]);
  for (const cible of ['', 'C:\\', 'C:\\Windows', process.env.ProgramFiles, process.env.ProgramData, d, d + '\\', PROGRAMME + '\\..', PROGRAMME + '\\serveur', DONNEES + '\\..\\..', '*', '.', process.env.USERPROFILE]) {
    const r = appel(cible); assert.strictEqual(r.code, 1, `« ${cible} » aurait dû être refusé`); assert.match(r.sortie, /Refus/);
  }
  assert.strictEqual(appel(PROGRAMME, '').code, 1, 'sans témoin indiqué, même un dossier de la liste est refusé');
  assert.ok(fs.existsSync(garde));
});

test('Windows : installation, service, droits, mise à jour, retour arrière, désinstallation', { skip: !REELLE && 'installation réelle : Windows et NETCARTO_TEST_INSTALLATION_WINDOWS=oui', timeout: 1500000 }, async t => {
  const x = await archiveExtraite();
  t.after(() => { ps(['-File', script(x, 'desinstaller.ps1'), '-Tout', '-Oui']); });
  const installer = (dossier, ...args) => ps(['-File', script(dossier, 'installer.ps1'), '-Oui', ...args]);

  await t.test('une archive abîmée est refusée avant toute écriture', () => {
    const abime = fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-abime-')); fs.cpSync(x, abime, { recursive: true });
    fs.appendFileSync(path.join(abime, 'programme', 'serveur', 'app.js'), '\n// modifié');
    const r = installer(abime, '-Port', String(PORT)); assert.strictEqual(r.code, 1, r.sortie); assert.match(r.sortie, /ne correspond pas|abîmée|incomplète/i); assert.match(r.sortie, /serveur[\\/]app\.js/);
    assert.ok(!fs.existsSync(PROGRAMME), 'rien n\'a été installé'); fs.rmSync(abime, { recursive: true, force: true });
  });

  await t.test('installation neuve : service en marche, code d\'initialisation, droits', async () => {
    const r = installer(x, '-Port', String(PORT)); assert.strictEqual(r.code, 0, r.sortie);
    assert.match(r.sortie, new RegExp(`NetCarto ${VERSION.replace(/\./g, '\\.')} est en service`)); assert.match(r.sortie, new RegExp(`https://[a-z0-9.-]+:${PORT}`));
    const code = /^\s+([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})\s*$/m.exec(r.sortie); assert.ok(code, `code d'initialisation affiché :\n${r.sortie}`);
    // Tâche planifiée : en marche, sous le compte de service local (S-1-5-19), sans durée limite, lancée au démarrage de Windows
    assert.strictEqual(psValeur(`(Get-ScheduledTask -TaskName NetCarto).State`), 'Running');
    assert.strictEqual(psValeur(`(New-Object Security.Principal.NTAccount((Get-ScheduledTask -TaskName NetCarto).Principal.UserId)).Translate([Security.Principal.SecurityIdentifier]).Value`), 'S-1-5-19');
    assert.strictEqual(psValeur(`(Get-ScheduledTask -TaskName NetCarto).Settings.ExecutionTimeLimit`), 'PT0S');
    assert.match(psValeur(`(Get-ScheduledTask -TaskName NetCarto).Triggers | ForEach-Object { $_.CimClass.CimClassName }`), /BootTrigger/);
    assert.strictEqual(psValeur(`(Get-ScheduledTask -TaskName NetCarto).Principal.RunLevel`), 'Limited');
    // Le serveur tourne bien sous ce compte, avec le Node.js de l'archive
    assert.match(psValeur(`Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like '*\\NetCarto\\noeud\\node.exe' } | ForEach-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid } | Select-Object -Unique`), /^S-1-5-19$/);
    // Pare-feu : le port, pour les réseaux du domaine et privés seulement
    assert.strictEqual(psValeur(`(Get-NetFirewallRule -DisplayName NetCarto | Get-NetFirewallPortFilter).LocalPort`), String(PORT));
    assert.strictEqual(psValeur(`[int](Get-NetFirewallRule -DisplayName NetCarto).Profile`), '3', 'profils Domaine (1) et Privé (2), pas Public (4)');
    // Programmes et fonctionnalités
    assert.strictEqual(psValeur(`(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto').DisplayVersion`), VERSION);
    // Menu Démarrer : chercher « NetCarto » doit trouver de quoi l'ouvrir. Le raccourci lance le navigateur sur l'adresse du service, avec l'icône de NetCarto.
    const RACCOURCI = `(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'NetCarto.lnk'))`;
    assert.strictEqual(psValeur(`Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'NetCarto.lnk')`), 'True');
    assert.match(psValeur(`${RACCOURCI}.TargetPath`), /explorer\.exe$/i);
    assert.match(psValeur(`${RACCOURCI}.Arguments`), new RegExp(`^https://[a-z0-9-]+:${PORT}$`));
    assert.match(psValeur(`${RACCOURCI}.IconLocation`), /NetCarto\\netcarto\.ico,0$/i);
    assert.match(psValeur(`(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto').DisplayIcon`), /netcarto\.ico$/i);
    // Santé, page, API
    const s = netcarto(['sante']); assert.strictEqual(s.code, 0, s.sortie); assert.match(s.sortie, /NetCarto est en marche/);
    assert.strictEqual((await api('GET', '/sante')).json.ok, true);
    // Données : ni les utilisateurs ordinaires ni « tout le monde » n'y ont accès ; le compte du service peut y écrire
    const acl = psValeur(`(Get-Acl '${DONNEES}').Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value + '=' + [int]$_.FileSystemRights } | Sort-Object -Unique`).split(/\r?\n/);
    assert.deepStrictEqual(acl.map(l => l.split('=')[0]).sort(), ['S-1-5-18', 'S-1-5-19', 'S-1-5-32-544'], acl.join(' '));
    assert.strictEqual(psValeur(`(Get-Acl '${DONNEES}').AreAccessRulesProtected`), 'True', 'les droits du dossier parent ne s\'appliquent pas');
    assert.ok(fs.existsSync(path.join(DONNEES, 'donnees', 'netcarto.sqlite'))); assert.ok(fs.existsSync(path.join(DONNEES, 'netcarto.toml')));
    // Le programme n'est modifiable que par un administrateur
    assert.doesNotMatch(psValeur(`(Get-Acl '${PROGRAMME}').Access | Where-Object { $_.FileSystemRights -band [Security.AccessControl.FileSystemRights]::Write -and $_.AccessControlType -eq 'Allow' } | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }`), /S-1-5-32-545|S-1-5-11|S-1-1-0|S-1-5-19/);
    // Journal daté
    assert.match(lire(path.join(DONNEES, 'journal', 'netcarto.log')), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d NetCarto .* à l'écoute sur https:/m);
    // Compte administrateur créé avec le code, comme le fera la personne qui installe
    const init = await api('POST', '/initialisation', { code: code[1], identifiant: 'admin-essai', nom: 'Essai', motDePasse: 'Mot-de-passe-d-essai-2026' }); assert.strictEqual(init.code, 200, JSON.stringify(init.json));
    assert.strictEqual((await connexion()).code, 200);
  });

  await t.test('commandes d\'exploitation : arrêt propre, démarrage, état, journal, sauvegarde, compte', async () => {
    let r = netcarto(['arreter']); assert.strictEqual(r.code, 0, r.sortie);
    assert.strictEqual(netcarto(['sante']).code, 1); assert.notStrictEqual(psValeur(`(Get-ScheduledTask -TaskName NetCarto).State`), 'Running');
    assert.strictEqual(psValeur(`@(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like '*\\NetCarto\\noeud\\node.exe' }).Count`), '0', 'plus aucun processus de NetCarto');
    assert.match(lire(path.join(DONNEES, 'journal', 'netcarto.log')), /\[service\] Arrêt demandé/);
    r = netcarto(['etat']); assert.match(r.sortie, /arrêté/i);
    r = netcarto(['demarrer']); assert.strictEqual(r.code, 0, r.sortie); assert.strictEqual(netcarto(['sante']).code, 0);
    assert.doesNotMatch(lire(path.join(DONNEES, 'journal', 'netcarto.log')), /Un témoin récent existe/, 'l\'arrêt était propre : le redémarrage n\'attend pas');
    r = netcarto(['etat']); assert.match(r.sortie, /en marche/i);
    r = netcarto(['journal', '5']); assert.strictEqual(r.code, 0); assert.match(r.sortie, /à l'écoute/);
    r = netcarto(['sauvegarde']); assert.strictEqual(r.code, 0, r.sortie); assert.match(r.sortie, /Sauvegarde faite/);
    r = netcarto(['compte', 'secours'], { NETCARTO_MOT_DE_PASSE: 'Un-autre-mot-de-passe-77' }); assert.strictEqual(r.code, 0, r.sortie); assert.match(r.sortie, /Compte « secours » créé/);
    // Ce que ces commandes écrivent reste lisible par le service (la sauvegarde automatique de la nuit doit pouvoir purger les anciennes)
    assert.strictEqual((await api('POST', '/session', { identifiant: 'secours', motDePasse: 'Un-autre-mot-de-passe-77' })).code, 200);
    r = netcarto(['redemarrer']); assert.strictEqual(r.code, 0, r.sortie); assert.strictEqual((await connexion()).code, 200);
    assert.doesNotMatch(r.sortie, /Pare-feu/, 'port inchangé : rien à dire du pare-feu');
    // Constat de l'essai sur Windows 11 et Server 2019 : après un changement de port dans les réglages, la règle de pare-feu restait sur l'ancien
    const reglages = path.join(DONNEES, 'netcarto.toml'), portRegle = () => psValeur(`(Get-NetFirewallRule -DisplayName NetCarto | Get-NetFirewallPortFilter).LocalPort`);
    const changerPort = n => fs.writeFileSync(reglages, lire(reglages).replace(/^port = \d+/m, `port = ${n}`));
    changerPort(PORT + 1);
    r = netcarto(['redemarrer']); assert.strictEqual(r.code, 0, r.sortie);
    assert.match(r.sortie, new RegExp(`Pare-feu : la règle « NetCarto » suit le nouveau port \\(${PORT} → ${PORT + 1}\\)`)); assert.match(r.sortie, new RegExp(`en marche \\(port ${PORT + 1}\\)`));
    assert.strictEqual(portRegle(), String(PORT + 1)); assert.strictEqual(psValeur(`[int](Get-NetFirewallRule -DisplayName NetCarto).Profile`), '3', 'la règle refaite garde ses profils');
    r = netcarto(['etat']); assert.match(r.sortie, new RegExp(`Pare-feu : port ${PORT + 1} ouvert`));
    changerPort(PORT);
    r = netcarto(['redemarrer']); assert.strictEqual(r.code, 0, r.sortie); assert.strictEqual(portRegle(), String(PORT)); assert.strictEqual((await connexion()).code, 200);
    // Constat : une commande inconnue renvoyait vers « node netcarto.js --aide » et oubliait les commandes propres à Windows
    r = netcarto(['nexistepas']); assert.strictEqual(r.code, 2, r.sortie);
    assert.match(r.sortie, /Commande inconnue : « nexistepas »/); for (const c of ['etat', 'demarrer', 'arreter', 'redemarrer', 'journal', 'compte', 'sauvegarde', 'restaurer', 'sante']) assert.ok(r.sortie.includes(c), `commande ${c} rappelée`);
    assert.doesNotMatch(r.sortie, /node netcarto\.js/); assert.match(r.sortie, /netcarto\.cmd aide/);
    assert.strictEqual(netcarto(['sante']).code, 0, 'la commande inconnue n\'a rien lancé ni arrêté');
    r = netcarto(['aide']); assert.strictEqual(r.code, 0); assert.match(r.sortie, /--role lecture\|technicien\|administrateur/);
  });

  await t.test('mise à jour : sauvegarde, données et réglages gardés', async () => {
    const reglages = lire(path.join(DONNEES, 'netcarto.toml')), avant = fs.readdirSync(path.join(DONNEES, 'donnees', 'sauvegardes')).length;
    const r = installer(x, '-MiseAJour'); assert.strictEqual(r.code, 0, r.sortie);
    assert.match(r.sortie, /Sauvegarde faite/); assert.match(r.sortie, /Réglages existants gardés/); assert.doesNotMatch(r.sortie, /Aucun compte n'existe encore/);
    assert.strictEqual(fs.readdirSync(path.join(DONNEES, 'donnees', 'sauvegardes')).length, avant + 1);
    assert.strictEqual(lire(path.join(DONNEES, 'netcarto.toml')), reglages); assert.strictEqual((await connexion()).code, 200);
    assert.ok(!fs.existsSync(PROGRAMME + '.ancien') && !fs.existsSync(PROGRAMME + '.nouveau'), 'aucun dossier de travail ne reste');
    assert.strictEqual(psValeur(`(Get-NetFirewallRule -DisplayName NetCarto | Get-NetFirewallPortFilter).LocalPort`), String(PORT), 'le port des réglages est gardé');
  });

  await t.test('une nouvelle version qui ne démarre pas : retour à la précédente, données intactes', async () => {
    const casse = fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-casse-')); fs.cpSync(x, casse, { recursive: true });
    const prog = path.join(casse, 'programme'); fs.writeFileSync(path.join(prog, 'serveur', 'app.js'), 'throw new Error("version cassée pour l\'essai");\n');
    // Les sommes sont refaites : l'archive est « entière », c'est le programme qui est mauvais
    fs.writeFileSync(path.join(prog, 'SOMMES.txt'), fichiers(prog).filter(f => f !== 'SOMMES.txt').map(f => `${crypto.createHash('sha256').update(fs.readFileSync(path.join(prog, f))).digest('hex')}  ${f}`).join('\r\n') + '\r\n');
    const r = installer(casse, '-MiseAJour'); assert.strictEqual(r.code, 1, r.sortie);
    assert.match(r.sortie, /version précédente a été remise en service/); assert.match(r.sortie, /version cassée pour l'essai/, 'les dernières lignes du journal sont montrées');
    assert.strictEqual(netcarto(['sante']).code, 0); assert.strictEqual((await connexion()).code, 200);
    assert.doesNotMatch(lire(path.join(PROGRAMME, 'serveur', 'app.js')), /version cassée/);
    assert.ok(!fs.existsSync(PROGRAMME + '.ancien') && !fs.existsSync(PROGRAMME + '.nouveau')); fs.rmSync(casse, { recursive: true, force: true });
  });

  await t.test('désinstallation : le programme part, les données restent ; réinstallation : on retrouve ses comptes', async () => {
    let r = ps(['-File', script(x, 'desinstaller.ps1'), '-Oui']); assert.strictEqual(r.code, 0, r.sortie);
    assert.ok(!fs.existsSync(PROGRAMME)); assert.ok(fs.existsSync(path.join(DONNEES, 'donnees', 'netcarto.sqlite')), 'les données sont gardées');
    assert.strictEqual(psValeur(`@(Get-ScheduledTask -TaskName NetCarto -ErrorAction SilentlyContinue).Count`), '0');
    assert.strictEqual(psValeur(`@(Get-NetFirewallRule -DisplayName NetCarto -ErrorAction SilentlyContinue).Count`), '0');
    assert.strictEqual(psValeur(`Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto'`), 'False');
    r = installer(x); assert.strictEqual(r.code, 0, r.sortie); assert.doesNotMatch(r.sortie, /Aucun compte n'existe encore/);
    assert.strictEqual((await connexion()).code, 200);
    // Désinstallation lancée depuis le dossier installé (ce que fait « Programmes et fonctionnalités »), données comprises
    r = ps(['-File', path.join(PROGRAMME, 'installation', 'windows', 'desinstaller.ps1'), '-Tout', '-Oui']); assert.strictEqual(r.code, 0, r.sortie);
    assert.ok(!fs.existsSync(PROGRAMME)); assert.ok(!fs.existsSync(DONNEES), 'avec -Tout, les données partent aussi');
    assert.strictEqual(psValeur(`Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'NetCarto.lnk')`), 'False', 'le raccourci du menu Démarrer part avec le programme');
  });
});

/* --- Icône : le dessin de la page, fabriqué sans outil ni fichier binaire dans le dépôt --- */
test('Windows : l\'icône de NetCarto est un fichier .ico valide, en quatre tailles, et l\'archive la contient', () => {
  const { COTES, icone, tracer } = require('../windows/icone.js'), ico = icone();
  assert.deepStrictEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, COTES.length], 'en-tête d\'un fichier .ico');
  COTES.forEach((cote, n) => {
    const o = 6 + 16 * n, taille = ico.readUInt32LE(o + 8), place = ico.readUInt32LE(o + 12), image = ico.subarray(place, place + taille);
    assert.strictEqual(ico[o], cote % 256, `taille ${cote}`);
    assert.strictEqual(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `image PNG de ${cote} points`);
    assert.deepStrictEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [cote, cote]);
    // L'image se décompresse et a la bonne taille : une ligne par rangée, précédée de son octet de filtre
    const idat = image.indexOf('IDAT'), donnees = require('zlib').inflateSync(image.subarray(idat + 4, idat + 4 + image.readUInt32BE(idat - 4)));
    assert.strictEqual(donnees.length, cote * (cote * 4 + 1));
  });
  // Le dessin : coins transparents, fond sombre au centre, trait vert sur la barre de la lettre N
  const p = tracer(48), point = (x, y) => [...p.subarray((y * 48 + x) * 4, (y * 48 + x) * 4 + 4)];
  assert.strictEqual(point(0, 0)[3], 0, 'coin transparent');
  assert.deepStrictEqual(point(28, 6), [0x11, 0x1a, 0x18, 255], 'fond');
  assert.deepStrictEqual(point(10, 24), [0x34, 0xd3, 0x99, 255], 'trait');
  assert.strictEqual(icone().equals(ico), true, 'toujours le même fichier : la somme de contrôle de l\'archive ne change pas d\'une fabrication à l\'autre');
});

/* --- Installateur .exe : un seul fichier, fabriqué avec IExpress (fourni avec Windows). Il s'extrait, puis lance l'installation ci-dessus. --- */
test('Windows : le récapitulatif de fin d\'installation tient dans la fenêtre — aucune ligne de plus de 100 caractères', () => {
  // Constat du 30 décembre, sur un poste Windows 11 : la ligne « Exploitation » dépassait la fenêtre et se coupait au milieu du mot « sauvegarde »
  const script = fs.readFileSync(path.join(__dirname, '..', 'windows', 'installer.ps1'), 'utf8');
  const debut = script.indexOf('Dire "Adresse'), fin = script.indexOf('# Code d\'initialisation', debut);
  assert.ok(debut > 0 && fin > debut, 'récapitulatif retrouvé dans installer.ps1');
  const lignes = script.slice(debut, fin).split(/\r?\n/).map(l => /^\s*Dire "(.*)"\s*$/.exec(l)).filter(Boolean)
    .map(m => m[1].replace(/`"/g, '"').replace(/\$commande/g, 'C:\\Program Files\\NetCarto\\netcarto.cmd').replace(/\$\(\$NetCarto\.Base\)/g, 'C:\\ProgramData\\NetCarto\\donnees')
      .replace(/\$\(\$NetCarto\.Reglages\)/g, 'C:\\ProgramData\\NetCarto\\netcarto.toml').replace(/\$fichierJournal/g, 'C:\\ProgramData\\NetCarto\\journal\\netcarto.log'));
  assert.ok(lignes.length >= 6, `lignes du récapitulatif lues : ${lignes.length}`);
  const longues = lignes.filter(l => l.length > 100);
  assert.deepStrictEqual(longues, [], 'lignes trop longues');
  const exploitation = lignes.slice(lignes.findIndex(l => l.startsWith('Exploitation'))).join(' ');
  for (const commande of ['etat', 'demarrer', 'arreter', 'redemarrer', 'journal', 'compte <identifiant>', 'sauvegarde', 'sauvegardes', 'restaurer <sauvegarde>', 'aide']) assert.ok(exploitation.includes(commande), `la commande « ${commande} » est citée`);
});

test('Installateur .exe : fichier de directives d\'IExpress et lanceur — forme vérifiée sur toute machine', () => {
  const sed = texteSed({ cible: 'C:\\sortie\\NetCarto-windows-1.2.3.exe', nom: 'NetCarto 1.2.3', dossier: 'C:\\travail\\', fichiers: ['netcarto.zip', 'lancer.cmd'], commande: 'cmd /c lancer.cmd' });
  assert.ok(!/[^\r]\n/.test(sed) && sed.includes('\r\n'), 'fins de ligne CRLF');
  for (const ligne of ['[Version]', 'Class=IEXPRESS', '[Options]', 'PackagePurpose=InstallApp', 'RebootMode=N', 'UseLongFileName=1', 'HideExtractAnimation=1', 'InstallPrompt=', 'FinishMessage=', 'TargetName=C:\\sortie\\NetCarto-windows-1.2.3.exe', 'FriendlyName=NetCarto 1.2.3',
    'AppLaunched=cmd /c lancer.cmd', 'PostInstallCmd=<None>', 'FILE0="netcarto.zip"', 'FILE1="lancer.cmd"', '[SourceFiles]', 'SourceFiles0=C:\\travail\\', '[SourceFiles0]', '%FILE0%=', '%FILE1%=']) assert.ok(sed.split('\r\n').includes(ligne), `directive attendue : ${ligne}`);
  assert.throws(() => texteSed({ cible: 'C:\\x.exe', nom: 'a\r\nAppLaunched=calc', dossier: 'C:\\t\\', fichiers: ['a'], commande: 'x' }), /retour à la ligne/, 'aucune valeur ne peut ajouter une directive');
  assert.strictEqual(nomExe('1.2.3'), 'NetCarto-windows-1.2.3.exe');
  // Le lanceur : ASCII et CRLF comme tout fichier .cmd ; il prend le PowerShell 64 bits, n'efface aucun dossier lui-même, et garde la fenêtre ouverte
  const b = fs.readFileSync(path.join(WIN, 'lancer-exe.cmd')), lanceur = b.toString('latin1');
  assert.ok(b.every(o => o < 128), 'ASCII seulement'); assert.ok(!/[^\r]\n/.test(lanceur) && lanceur.includes('\r\n'), 'fins de ligne CRLF');
  assert.match(lanceur, /Sysnative\\WindowsPowerShell/, 'PowerShell 64 bits même si le lanceur tourne en 32 bits'); assert.match(lanceur, /installer\.ps1" %NETCARTO_INSTALLATEUR_OPTIONS%/);
  assert.doesNotMatch(lanceur, /\brd\b|rmdir|Remove-Item|\bdel\b/i, 'aucune suppression : IExpress nettoie son dossier temporaire'); assert.match(lanceur, /pause/);
  if (!sousWindows) assert.throws(() => fabriquerExe({ archive: 'x.zip', sortie: os.tmpdir() }), /sous Windows/);
});

test('Windows : l\'installateur .exe s\'extrait, installe NetCarto, et ne laisse rien dans le dossier temporaire', { skip: !REELLE && 'installation réelle : Windows et NETCARTO_TEST_INSTALLATION_WINDOWS=oui', timeout: 900000 }, async t => {
  const a = await archivePrete(), x = await archiveExtraite();
  t.after(() => { ps(['-File', script(x, 'desinstaller.ps1'), '-Tout', '-Oui']); });
  const exe = process.env.NETCARTO_TEST_EXE ? path.resolve(process.env.NETCARTO_TEST_EXE) : fabriquerExe({ archive: a.zip, sortie: temp(t) }).exe;
  assert.strictEqual(path.basename(exe), nomExe(VERSION)); assert.ok(fs.statSync(exe).size > 30e6, 'le .exe contient l\'archive entière');
  assert.strictEqual(lire(exe + '.sha256').split(' ')[0], crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex'));
  const tete = fs.readFileSync(exe).subarray(0, 2).toString('latin1'); assert.strictEqual(tete, 'MZ');
  const temporaire = () => psValeur(`@(Get-ChildItem -LiteralPath $env:TEMP -Directory -Filter 'IXP*.TMP' -ErrorAction SilentlyContinue | Where-Object { Test-Path (Join-Path $_.FullName 'netcarto.zip') }).Count`);
  assert.ok(!fs.existsSync(PROGRAMME), 'NetCarto n\'est pas installé avant l\'essai');
  // Lancé sans fenêtre ni question, comme le ferait un script : les options passent par l'environnement
  const debut = Date.now(), r = spawnSync(exe, [], { encoding: 'utf8', timeout: 600000, env: { ...ENV, NETCARTO_INSTALLATEUR_OPTIONS: `-Oui -Port ${PORT}`, NETCARTO_INSTALLATEUR_SILENCIEUX: '1' } });
  assert.strictEqual(r.error, undefined, String(r.error)); t.diagnostic(`installateur .exe : ${Math.round((Date.now() - debut) / 1000)} s, code ${r.status}`);
  const s = netcarto(['sante']); assert.strictEqual(s.code, 0, `${s.sortie}\n${r.stdout}${r.stderr}`);
  assert.strictEqual((await api('GET', '/sante')).json.ok, true);
  // Installé par le PowerShell 64 bits : la clé de désinstallation est là où la désinstallation la cherchera
  assert.strictEqual(psValeur(`(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto').DisplayVersion`), VERSION);
  assert.strictEqual(psValeur(`Test-Path 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto'`), 'False');
  assert.strictEqual(psValeur(`(Get-ScheduledTask -TaskName NetCarto).State`), 'Running'); assert.strictEqual(psValeur(`(Get-NetFirewallRule -DisplayName NetCarto | Get-NetFirewallPortFilter).LocalPort`), String(PORT));
  assert.match(lire(path.join(DONNEES, 'journal', 'netcarto.log')), /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/, 'installation neuve : le code d\'initialisation est au journal');
  assert.strictEqual(temporaire(), '0', 'le dossier temporaire de l\'installateur a été nettoyé');
  // Relancé sur une installation existante : c'est une mise à jour, les données restent
  const code = /([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})\s*$/m.exec(lire(path.join(DONNEES, 'journal', 'netcarto.log')))[1];
  assert.strictEqual((await api('POST', '/initialisation', { code, identifiant: 'admin-essai', nom: 'Essai', motDePasse: 'Mot-de-passe-d-essai-2026' })).code, 200);
  const r2 = spawnSync(exe, [], { encoding: 'utf8', timeout: 600000, env: { ...ENV, NETCARTO_INSTALLATEUR_OPTIONS: '-Oui', NETCARTO_INSTALLATEUR_SILENCIEUX: '1' } });
  assert.strictEqual(r2.error, undefined, String(r2.error)); assert.strictEqual(netcarto(['sante']).code, 0); assert.strictEqual((await connexion()).code, 200, 'le compte est toujours là après la mise à jour par le .exe');
  assert.ok(fs.readdirSync(path.join(DONNEES, 'donnees', 'sauvegardes')).length >= 1, 'une sauvegarde a été faite avant la mise à jour'); assert.strictEqual(temporaire(), '0');
});

test('Windows : l\'archive s\'extrait aussi avec « Extraire tout » de l\'Explorateur et avec tar', { skip: !REELLE && 'installation réelle : Windows et NETCARTO_TEST_INSTALLATION_WINDOWS=oui', timeout: 600000 }, async t => {
  const a = await archivePrete(), x = await archiveExtraite(), attendus = fichiers(x).filter(f => !f.startsWith('essai/')), d = temp(t);
  const sommes = dossier => Object.fromEntries(['programme/noeud/node.exe', 'programme/serveur/netcarto.js', 'programme/installation/windows/installer.ps1', 'LISEZ-MOI.txt', 'Installer.cmd'].map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(dossier, f))).digest('hex')]));
  // tar : fourni avec Windows 10, 11 et Server 2019 et suivants
  const parTar = path.join(d, 'par tar'); fs.mkdirSync(parTar);
  const r = spawnSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', a.zip, '-C', parTar], { encoding: 'utf8', env: ENV });
  assert.strictEqual(r.status, 0, r.stderr); assert.deepStrictEqual(fichiers(parTar), attendus); assert.deepStrictEqual(sommes(parTar), sommes(x));
  // L'Explorateur : c'est ce que fait « Extraire tout ». La copie se fait en arrière-plan : on attend que tous les fichiers soient là.
  const parExplorateur = path.join(d, 'par explorateur'); fs.mkdirSync(parExplorateur);
  const copie = ps(['-Command', `$s = New-Object -ComObject Shell.Application; $z = $s.NameSpace('${a.zip}'); if (-not $z) { Write-Output 'INDISPONIBLE'; exit 0 }; $s.NameSpace('${parExplorateur}').CopyHere($z.Items(), 0x614); for ($i = 0; $i -lt 360; $i++) { if (@(Get-ChildItem -LiteralPath '${parExplorateur}' -Recurse -File -Force).Count -ge ${attendus.length}) { break }; Start-Sleep -Milliseconds 500 }; Start-Sleep -Seconds 2`]);
  assert.strictEqual(copie.code, 0, copie.sortie);
  if (/INDISPONIBLE/.test(copie.sortie)) return t.diagnostic('L\'Explorateur n\'est pas disponible dans cette session : extraction par l\'Explorateur non essayée.');
  assert.deepStrictEqual(fichiers(parExplorateur), attendus, 'l\'Explorateur extrait tous les fichiers'); assert.deepStrictEqual(sommes(parExplorateur), sommes(x));
});

test('Windows : essai sans installation, avec le Node.js de l\'archive et sans droits particuliers', { skip: !REELLE && 'installation réelle : Windows et NETCARTO_TEST_INSTALLATION_WINDOWS=oui' }, async t => {
  const x = await archiveExtraite(), port = 19443;
  const p = spawn('cmd.exe', ['/d', '/c', path.join(x, 'Essayer.cmd')], { env: { ...ENV, NETCARTO_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let sortie = ''; p.stdout.on('data', c => { sortie += c; }); p.stderr.on('data', c => { sortie += c; });
  t.after(() => { spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f']); });
  await attendre(() => /Aucun compte n'existe encore/.test(sortie), 60000, `serveur d'essai prêt :\n${sortie}`);
  const r = await new Promise((ok, ko) => https.get({ host: '127.0.0.1', port, path: '/api/v1/sante', rejectUnauthorized: false }, q => { q.resume(); ok(q.statusCode); }).on('error', ko));
  assert.strictEqual(r, 200); assert.ok(fs.existsSync(path.join(x, 'essai', 'donnees', 'netcarto.sqlite')));
});
