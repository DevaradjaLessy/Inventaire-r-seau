/* NetCarto sur un serveur Windows qui héberge déjà autre chose : un IIS et ses sites.
   L'essai prend une « empreinte » du serveur (IIS, ports, services, tâches, pare-feu, registre, certificats, variables, dossiers),
   installe NetCarto, puis vérifie que l'empreinte n'a changé que de ce que NetCarto annonce ; après désinstallation, elle est revenue
   à ce qu'elle était. Il essaie aussi les conflits : un port déjà pris par IIS, un port lié à un site arrêté, un port réservé par Windows,
   un nom déjà utilisé, un dossier de données posé d'avance par un autre compte.

   Il modifie la machine (il y installe IIS) : il ne tourne que sur une machine jetable, celles de GitHub.
     NETCARTO_TEST_COHABITATION=oui   sous Windows, en administrateur
     NETCARTO_TEST_ARCHIVE=…zip       l'archive à installer (sinon elle est fabriquée) */
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), https = require('https'), http = require('http');
const { spawnSync } = require('child_process');

const RACINE = path.join(__dirname, '..', '..'), WIN = path.join(RACINE, 'installation', 'windows');
const { fabriquer } = require(path.join(WIN, 'fabriquer.js'));
const VERSION = require(path.join(RACINE, 'serveur', 'package.json')).version;
const ICI = process.platform === 'win32' && process.env.NETCARTO_TEST_COHABITATION === 'oui';
const SAUT = !ICI && 'machine jetable : Windows et NETCARTO_TEST_COHABITATION=oui';

const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^psmodulepath$/i.test(k)));
const ps = (args, options = {}) => { const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8', timeout: 900000, env: ENV, maxBuffer: 64 * 1024 * 1024, ...options }); return { code: r.status, sortie: `${r.stdout || ''}${r.stderr || ''}` }; };
const commande = texte => { const r = ps(['-Command', `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; ${texte}`]); assert.strictEqual(r.code, 0, `${texte}\n${r.sortie}`); return r.sortie.trim(); };
const pause = ms => new Promise(ok => setTimeout(ok, ms));

const PORT = 18443;                       // le port de NetCarto dans cet essai
const SITES = { clair: 8080, chiffre: 443, surLePortDeNetCarto: 8443 };   // les sites d'IIS : le troisième occupe le port par défaut de NetCarto
const PROGRAMME = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NetCarto'), DONNEES = path.join(process.env.ProgramData || 'C:\\ProgramData', 'NetCarto');

/* Une page demandée à un site, sans contrôle du certificat (certificats d'essai) : { code, corps } */
const page = (adresse) => new Promise((ok, ko) => {
  const q = (adresse.startsWith('https') ? https : http).get(adresse, { rejectUnauthorized: false, timeout: 15000 }, r => { let c = ''; r.on('data', x => { c += x; }); r.on('end', () => ok({ code: r.statusCode, corps: c })); });
  q.on('timeout', () => q.destroy(new Error(`délai dépassé : ${adresse}`))); q.on('error', ko);
});
const sitesIIS = async () => ({ clair: await page(`http://127.0.0.1:${SITES.clair}/`), chiffre: await page(`https://127.0.0.1:${SITES.chiffre}/`), autre: await page(`http://127.0.0.1:${SITES.surLePortDeNetCarto}/`) });
const ATTENDU_IIS = { clair: { code: 200, corps: 'site-clair' }, chiffre: { code: 200, corps: 'site-chiffre' }, autre: { code: 200, corps: 'site-autre' } };

/* L'empreinte du serveur : tout ce qu'un programme d'installation pourrait changer sans le dire.
   Chaque rubrique est une liste de lignes triées : la comparaison dit exactement ce qui est apparu ou a disparu. */
const EMPREINTE = `
$e = [ordered]@{}
$inet = Join-Path $env:windir 'System32\\inetsrv'
$e.iisConfig = @((Get-FileHash -LiteralPath (Join-Path $inet 'config\\applicationHost.config') -Algorithm SHA256).Hash)
$e.iisSites = @(& (Join-Path $inet 'appcmd.exe') list site | Sort-Object)
$e.iisPools = @(& (Join-Path $inet 'appcmd.exe') list apppool | Sort-Object)
$e.httpReservations = @(netsh http show urlacl | Where-Object { $_ -match 'http' } | ForEach-Object { $_.Trim() } | Sort-Object)
$e.httpCertificats = @(netsh http show sslcert | Where-Object { $_ -match ':\\d+\\s*$|Hash' } | ForEach-Object { ($_ -replace '\\s+', ' ').Trim() } | Sort-Object)
# Un dossier nommé d'après un numéro de version (l'antivirus de Windows se met à jour de lui-même, et change alors de dossier) n'est pas comparé
$e.services = @(Get-CimInstance Win32_Service | ForEach-Object { '{0} | {1} | {2}' -f $_.Name, $_.StartMode, ([string]$_.PathName -replace '\\\\[\\d.-]+\\\\', '\\<version>\\') } | Sort-Object)
$e.taches = @(Get-ScheduledTask | ForEach-Object { $_.TaskPath + $_.TaskName } | Sort-Object)
$e.pareFeu = @(Get-NetFirewallRule | ForEach-Object { '{0} | {1} | {2} | {3} | {4}' -f $_.Name, $_.DisplayName, $_.Enabled, $_.Direction, $_.Action } | Sort-Object)
$e.variables = @([Environment]::GetEnvironmentVariables('Machine').GetEnumerator() | ForEach-Object { '{0}={1}' -f $_.Key, $_.Value } | Sort-Object)
$e.politique = @(Get-ExecutionPolicy -List | ForEach-Object { '{0}={1}' -f $_.Scope, $_.ExecutionPolicy })
$e.certificats = @(Get-ChildItem Cert:\\LocalMachine -Recurse | Where-Object { -not $_.PSIsContainer } | ForEach-Object { $_.PSParentPath.Split('\\')[-1] + ' ' + $_.Thumbprint } | Sort-Object)
$e.programmes = @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall' | ForEach-Object { Get-ChildItem $_ -ErrorAction SilentlyContinue } | ForEach-Object { $_.Name } | Sort-Object)
$e.demarrage = @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run' | ForEach-Object { $c = $_; (Get-Item $c -ErrorAction SilentlyContinue).Property | ForEach-Object { $c + ' : ' + $_ } } | Sort-Object)
$e.composants = @(Get-WindowsFeature | Where-Object { $_.Installed } | ForEach-Object { $_.Name } | Sort-Object)
$e.comptes = @((Get-LocalUser | ForEach-Object { 'compte ' + $_.Name + ' ' + $_.Enabled }) + (Get-LocalGroup | ForEach-Object { 'groupe ' + $_.Name }) | Sort-Object)
$e.administrateurs = @(Get-LocalGroupMember -SID 'S-1-5-32-544' | ForEach-Object { $_.SID.Value } | Sort-Object)
$e.hotes = @((Get-FileHash -LiteralPath (Join-Path $env:windir 'System32\\drivers\\etc\\hosts') -Algorithm SHA256).Hash)
$e.programmeFiles = @(Get-ChildItem -LiteralPath $env:ProgramFiles -Force | ForEach-Object { $_.Name } | Sort-Object)
$e.programData = @(Get-ChildItem -LiteralPath $env:ProgramData -Force | ForEach-Object { $_.Name } | Sort-Object)
$e.menuDemarrer = @(Get-ChildItem -LiteralPath ([Environment]::GetFolderPath('CommonPrograms')) -Force | ForEach-Object { $_.Name } | Sort-Object)
$e.bureauCommun = @(Get-ChildItem -LiteralPath ([Environment]::GetFolderPath('CommonDesktopDirectory')) -Force | ForEach-Object { $_.Name } | Sort-Object)
$e.portsReserves = @(netsh int ipv4 show excludedportrange protocol=tcp | Where-Object { $_ -match '^\\s*\\d+' } | ForEach-Object { ($_ -replace '\\s+', ' ').Trim() } | Sort-Object)
$attente = @()
if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { $attente += 'composants' }
if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') { $attente += 'mises à jour' }
$renommages = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager' -Name PendingFileRenameOperations -ErrorAction SilentlyContinue).PendingFileRenameOperations
$attente += 'fichiers à renommer : ' + @($renommages | Where-Object { $_ -match 'NetCarto' }).Count
$e.redemarrageDemande = @($attente)
# Les ports en écoute : par programme. Les ports choisis au hasard par Windows (49152 et plus) changent d'eux-mêmes : ils ne sont pas comparés.
$e.ecoutes = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -lt 49152 } | ForEach-Object { '{0} | {1}' -f $_.LocalPort, (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName } | Sort-Object -Unique)
$e | ConvertTo-Json -Depth 3 -Compress
`;
const empreinte = () => { const r = ps(['-Command', `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; ${EMPREINTE}`]); assert.strictEqual(r.code, 0, r.sortie); return JSON.parse(r.sortie.slice(r.sortie.indexOf('{'))); };
/* Ce qui a changé entre deux empreintes : { rubrique: { plus: [...], moins: [...] } }, rubriques inchangées omises */
function ecart(avant, apres) {
  const r = {};
  for (const k of Object.keys(avant)) {
    const a = new Set([].concat(avant[k] || [])), b = new Set([].concat(apres[k] || []));
    const plus = [...b].filter(x => !a.has(x)), moins = [...a].filter(x => !b.has(x));
    if (plus.length || moins.length) r[k] = { plus, moins };
  }
  return r;
}

let extrait = null;
async function archiveExtraite() {
  if (extrait) return extrait;
  let zip = process.env.NETCARTO_TEST_ARCHIVE && path.resolve(process.env.NETCARTO_TEST_ARCHIVE);
  if (!zip) zip = (await fabriquer({ racine: RACINE, sortie: fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-archive-')), node: '', versionNode: '' })).zip;
  extrait = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-cohabitation-')), `NetCarto-windows-${VERSION}`);
  commande(`Expand-Archive -LiteralPath '${zip}' -DestinationPath '${extrait}' -Force`);
  return extrait;
}
const script = (dossier, nom) => path.join(dossier, 'programme', 'installation', 'windows', nom);

test('Windows : NetCarto à côté d\'un IIS et de ses sites — rien d\'autre ne change sur le serveur, et tout revient après désinstallation', { skip: SAUT, timeout: 2400000 }, async t => {
  const x = await archiveExtraite();
  const installer = (...args) => ps(['-File', script(x, 'installer.ps1'), '-Oui', ...args]);
  const desinstaller = (...args) => ps(['-File', script(x, 'desinstaller.ps1'), '-Oui', ...args]);
  t.after(() => { desinstaller('-Tout'); });
  let depart = null;

  await t.test('le serveur de départ : IIS, un site en clair, un site chiffré, un site sur le port par défaut de NetCarto', async () => {
    commande(`
      Install-WindowsFeature -Name Web-Server -IncludeManagementTools | Out-Null
      Import-Module WebAdministration
      Get-Website | Where-Object { $_.Name -eq 'Default Web Site' } | Remove-Website
      $racine = Join-Path $env:SystemDrive 'sites-essai'
      foreach ($s in @(@{ n = 'site-clair'; p = ${SITES.clair}; h = 'http' }, @{ n = 'site-chiffre'; p = ${SITES.chiffre}; h = 'https' }, @{ n = 'site-autre'; p = ${SITES.surLePortDeNetCarto}; h = 'http' })) {
        $d = Join-Path $racine $s.n; New-Item -ItemType Directory -Path $d -Force | Out-Null
        [IO.File]::WriteAllText((Join-Path $d 'index.html'), $s.n)
        if ($s.h -eq 'https') { New-Website -Name $s.n -PhysicalPath $d -Port $s.p -Ssl -Force | Out-Null } else { New-Website -Name $s.n -PhysicalPath $d -Port $s.p -Force | Out-Null }
      }
      $certificat = New-SelfSignedCertificate -DnsName 'site-chiffre.essai' -CertStoreLocation Cert:\\LocalMachine\\My
      (Get-WebBinding -Name 'site-chiffre' -Protocol https).AddSslCertificate($certificat.Thumbprint, 'My')
      Get-Website | ForEach-Object { if ($_.State -ne 'Started') { Start-Website -Name $_.Name } }
    `);
    await pause(3000);
    assert.deepStrictEqual(await sitesIIS(), ATTENDU_IIS);
    depart = empreinte();
    assert.ok(depart.ecoutes.some(l => l.startsWith(`${SITES.surLePortDeNetCarto} | `)), `IIS écoute sur ${SITES.surLePortDeNetCarto} :\n${depart.ecoutes.join('\n')}`);
    assert.ok(!fs.existsSync(PROGRAMME) && !fs.existsSync(DONNEES));
  });

  await t.test('port par défaut déjà pris par un site d\'IIS : refus qui le dit, et rien n\'est modifié', async () => {
    const r = installer(); assert.strictEqual(r.code, 1, r.sortie);
    assert.match(r.sortie, /port 8443 est déjà utilisé/); assert.match(r.sortie, /Rien n'a été modifié/); assert.match(r.sortie, /-Port/);
    assert.deepStrictEqual(ecart(depart, empreinte()), {}); assert.deepStrictEqual(await sitesIIS(), ATTENDU_IIS);
  });

  await t.test('port réservé par Windows (comme le font Hyper-V et les conteneurs), sans programme à l\'écoute : refus avant toute modification', async () => {
    /* Une réservation du système : le port n'apparaît dans aucune liste d'écoute, et pourtant aucun programme ne peut l'ouvrir.
       (Une exclusion ajoutée à la main par « netsh … add excludedportrange » ne bloque pas un programme qui demande ce port : essayé.) */
    const reserver = quoi => commande(`
      Add-Type -Namespace Essai -Name Ports -MemberDefinition '[DllImport("iphlpapi.dll")] public static extern uint CreatePersistentTcpPortReservation(ushort debut, ushort nombre, out ulong jeton); [DllImport("iphlpapi.dll")] public static extern uint DeletePersistentTcpPortReservation(ushort debut, ushort nombre);'
      $port = [uint16]${((19443 & 0xff) << 8) | (19443 >> 8)}   # 19443, octets dans l'ordre du réseau
      $jeton = [uint64]0
      $r = ${quoi === 'poser' ? '[Essai.Ports]::CreatePersistentTcpPortReservation($port, 1, [ref]$jeton)' : '[Essai.Ports]::DeletePersistentTcpPortReservation($port, 1)'}
      if ($r -ne 0) { throw "réservation du port : code $r" }`);
    reserver('poser');
    try {
      assert.ok(!empreinte().ecoutes.some(l => l.startsWith('19443 | ')), 'aucun programme n\'écoute sur ce port');
      const avant = empreinte(), r = installer('-Port', '19443'); assert.strictEqual(r.code, 1, r.sortie);
      assert.match(r.sortie, /port 19443 ne peut pas être ouvert/); assert.match(r.sortie, /réservé par Windows/); assert.match(r.sortie, /Rien n'a été modifié/);
      assert.deepStrictEqual(ecart(avant, empreinte()), {});
    } finally { reserver('lever'); if (fs.existsSync(PROGRAMME)) desinstaller('-Tout'); }
  });

  await t.test('un site d\'IIS ARRÊTÉ est lié au port : plus rien n\'écoute, et pourtant l\'installation refuse de lui prendre son port', async () => {
    commande(`Import-Module WebAdministration; Stop-Website -Name 'site-autre'`);
    try {
      await pause(2000);
      const avant = empreinte();
      assert.ok(!avant.ecoutes.some(l => l.startsWith(`${SITES.surLePortDeNetCarto} | `)), `plus aucune écoute sur ${SITES.surLePortDeNetCarto}`);
      const r = installer(); assert.strictEqual(r.code, 1, r.sortie);
      assert.match(r.sortie, /port 8443 est retenu/); assert.match(r.sortie, /site d'IIS est lié au port 8443/); assert.match(r.sortie, /Rien n'a été modifié/);
      assert.deepStrictEqual(ecart(avant, empreinte()), {});
    } finally { commande(`Import-Module WebAdministration; Start-Website -Name 'site-autre'`); if (fs.existsSync(PROGRAMME)) desinstaller('-Tout'); }
    await pause(2000);
    assert.deepStrictEqual(await sitesIIS(), ATTENDU_IIS, 'le site redémarre : son port est resté le sien');
  });

  await t.test('un dossier de données posé d\'avance par un autre compte, avec une base dedans : jamais adopté', async () => {
    // Tout compte du serveur peut créer un dossier dans ProgramData. S'il y posait sa propre base, il aurait son compte administrateur dans NetCarto.
    fs.mkdirSync(path.join(DONNEES, 'donnees'), { recursive: true });
    fs.writeFileSync(path.join(DONNEES, '.donnees-netcarto'), 'imitation du témoin'); fs.writeFileSync(path.join(DONNEES, 'donnees', 'netcarto.sqlite'), 'base posée par un autre');
    commande(`icacls.exe '${DONNEES}' /setowner '*S-1-5-32-545' | Out-Null`);        // propriétaire : le groupe des utilisateurs ordinaires
    try {
      const r = installer('-Port', String(PORT)); assert.strictEqual(r.code, 1, r.sortie);
      assert.match(r.sortie, /appartient à un compte qui n'est ni le système ni un administrateur/); assert.match(r.sortie, /Rien n'a été modifié/);
      assert.strictEqual(fs.readFileSync(path.join(DONNEES, 'donnees', 'netcarto.sqlite'), 'utf8'), 'base posée par un autre');
      assert.ok(!fs.existsSync(PROGRAMME));
      // Le même dossier, cette fois à un administrateur mais sans le témoin de NetCarto et avec des fichiers : refusé aussi
      commande(`icacls.exe '${DONNEES}' /setowner '*S-1-5-32-544' | Out-Null`); fs.rmSync(path.join(DONNEES, '.donnees-netcarto'));
      const r2 = installer('-Port', String(PORT)); assert.strictEqual(r2.code, 1, r2.sortie); assert.match(r2.sortie, /n'a pas été créé par NetCarto/);
      assert.ok(!fs.existsSync(PROGRAMME));
    } finally { fs.rmSync(DONNEES, { recursive: true, force: true }); }
    assert.deepStrictEqual(ecart(depart, empreinte()), {});
  });

  await t.test('une tâche planifiée, une règle de pare-feu ou une fiche de programme « NetCarto » qui ne sont pas les siennes : jamais écrasées', async () => {
    // Une tâche planifiée du même nom, qui lance autre chose : l'installation refuse, la tâche est intacte
    commande(`Register-ScheduledTask -TaskName NetCarto -Action (New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c rem autre chose') -Trigger (New-ScheduledTaskTrigger -Once -At '2099-01-01') | Out-Null`);
    try {
      const avant = empreinte(), r = installer('-Port', String(PORT)); assert.strictEqual(r.code, 1, r.sortie);
      assert.match(r.sortie, /tâche planifiée « NetCarto » existe déjà/); assert.match(r.sortie, /Rien n'a été modifié/);
      assert.deepStrictEqual(ecart(avant, empreinte()), {});
      assert.strictEqual(commande(`(Get-ScheduledTask -TaskName NetCarto).Actions[0].Execute`), 'cmd.exe');
      // La désinstallation, lancée sur une machine où NetCarto n'est pas, ne retire pas cette tâche non plus
      desinstaller(); assert.strictEqual(commande(`(Get-ScheduledTask -TaskName NetCarto).Actions[0].Execute`), 'cmd.exe');
    } finally { commande(`Unregister-ScheduledTask -TaskName NetCarto -Confirm:$false`); }
    // Une fiche « NetCarto » dans la liste des programmes, qui désigne un autre dossier : refus
    commande(`New-Item -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto' -Force | Out-Null; Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto' -Name InstallLocation -Value 'D:\\Autre'`);
    try {
      const r = installer('-Port', String(PORT)); assert.strictEqual(r.code, 1, r.sortie); assert.match(r.sortie, /liste des programmes/); assert.match(r.sortie, /Rien n'a été modifié/);
      assert.strictEqual(commande(`(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto').InstallLocation`), 'D:\\Autre');
      assert.ok(!fs.existsSync(PROGRAMME));
    } finally { commande(`Remove-Item -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto' -Force`); }
    assert.deepStrictEqual(ecart(depart, empreinte()), {});
  });

  let installe = null;
  await t.test('installation sur un autre port : l\'empreinte ne change que de ce que NetCarto annonce', async () => {
    // Une règle de pare-feu du même nom, pour un autre programme, existe déjà : elle doit rester, à l'installation comme à la désinstallation
    commande(`New-NetFirewallRule -Name 'regle-d-un-autre' -DisplayName NetCarto -Direction Inbound -Action Allow -Protocol TCP -LocalPort 9999 -Program 'C:\\autre\\programme.exe' | Out-Null`);
    assert.ok(!fs.existsSync(PROGRAMME) && !fs.existsSync(DONNEES), 'aucun essai précédent n\'a laissé NetCarto installé');
    depart = empreinte();
    const r = installer('-Port', String(PORT)); assert.strictEqual(r.code, 0, r.sortie);
    assert.match(r.sortie, new RegExp(`NetCarto ${VERSION.replace(/\./g, '\\.')} est en service`));
    await pause(5000);
    installe = empreinte();
    const e = ecart(depart, installe);
    // Ce que NetCarto annonce : deux dossiers, une tâche planifiée, une règle de pare-feu, une ligne dans la liste des programmes, un raccourci, un port
    assert.deepStrictEqual(e.programmeFiles, { plus: ['NetCarto'], moins: [] });
    assert.deepStrictEqual(e.programData, { plus: ['NetCarto'], moins: [] });
    assert.deepStrictEqual(e.taches, { plus: ['\\NetCarto'], moins: [] });
    assert.deepStrictEqual(e.programmes, { plus: ['HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NetCarto'], moins: [] });
    assert.deepStrictEqual(e.menuDemarrer, { plus: ['NetCarto.lnk'], moins: [] });
    assert.strictEqual(e.pareFeu.plus.length, 1, JSON.stringify(e.pareFeu)); assert.match(e.pareFeu.plus[0], /\| NetCarto \| True \| Inbound \| Allow$/); assert.deepStrictEqual(e.pareFeu.moins, []);
    assert.deepStrictEqual(e.ecoutes, { plus: [`${PORT} | node`], moins: [] });
    // Et rien d'autre : ni IIS, ni service, ni certificat de Windows, ni variable, ni composant, ni compte, ni redémarrage demandé
    const autres = Object.keys(e).filter(k => !['programmeFiles', 'programData', 'taches', 'programmes', 'menuDemarrer', 'pareFeu', 'ecoutes'].includes(k));
    assert.deepStrictEqual(autres, [], `changements inattendus : ${JSON.stringify(Object.fromEntries(autres.map(k => [k, e[k]])), null, 1)}`);
    assert.deepStrictEqual(await sitesIIS(), ATTENDU_IIS);
    const accueil = await page(`https://127.0.0.1:${PORT}/`); assert.strictEqual(accueil.code, 200); assert.match(accueil.corps, /NetCarto/);
  });

  await t.test('droits : le service lit ses réglages et ses secrets sans pouvoir les modifier ; il n\'écrit que dans ses données et son journal', async () => {
    // Droits du compte du service (S-1-5-19) sur chaque objet, lus par Windows. « Modify » contient l'écriture ; « ReadAndExecute » non.
    const droits = cible => commande(`((Get-Acl -LiteralPath '${cible}').GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | Where-Object { $_.IdentityReference.Value -eq 'S-1-5-19' } | ForEach-Object { $_.AccessControlType.ToString() + ':' + $_.FileSystemRights.ToString() }) -join ';'`);
    for (const f of ['netcarto.toml', 'netcarto.env', '.donnees-netcarto']) {
      const d = droits(path.join(DONNEES, f)); assert.match(d, /Allow:.*Read/, `${f} : ${d}`); assert.doesNotMatch(d, /Modify|Write|FullControl|Delete/, `${f} ne doit pas être modifiable par le service : ${d}`);
    }
    assert.doesNotMatch(droits(DONNEES), /Modify|Write|FullControl|Delete/, 'le service ne crée rien à la racine du dossier');
    for (const d of ['donnees', 'journal']) assert.match(droits(path.join(DONNEES, d)), /Allow:.*Modify/, `${d} : le service y écrit`);
    // Personne d'autre que le système, les administrateurs et le service
    const qui = commande(`((Get-Acl -LiteralPath '${DONNEES}').GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value } | Sort-Object -Unique) -join ','`);
    assert.strictEqual(qui, 'S-1-5-18,S-1-5-19,S-1-5-32-544');
    assert.strictEqual(commande(`(Get-Acl -LiteralPath '${DONNEES}').GetOwner([Security.Principal.SecurityIdentifier]).Value`), 'S-1-5-32-544', 'le dossier appartient au groupe d\'administration');
    // Le programme : le service ne peut pas le modifier
    assert.strictEqual(droits(PROGRAMME), '', 'aucun droit propre au service sur le dossier du programme : il le lit comme tout utilisateur');
    // Le serveur tourne toujours avec ces droits : il a écrit sa base et son journal, et il répond
    assert.ok(fs.existsSync(path.join(DONNEES, 'donnees', 'netcarto.sqlite'))); assert.ok(fs.statSync(path.join(DONNEES, 'journal', 'netcarto.log')).size > 0);
    const etat = spawnSync('cmd.exe', ['/d', '/c', path.join(PROGRAMME, 'netcarto.cmd'), 'etat'], { encoding: 'utf8', env: ENV, timeout: 120000 });
    assert.strictEqual(etat.status, 0, `${etat.stdout}${etat.stderr}`);
  });

  await t.test('charge au repos : mémoire et processeur du service, mesurés', async () => {
    await pause(20000);
    const m = JSON.parse(commande(`
      $p = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like '*\\NetCarto\\noeud\\node.exe' })
      $avant = ($p | ForEach-Object { (Get-Process -Id $_.ProcessId).TotalProcessorTime.TotalSeconds } | Measure-Object -Sum).Sum
      Start-Sleep -Seconds 20
      $apres = ($p | ForEach-Object { (Get-Process -Id $_.ProcessId).TotalProcessorTime.TotalSeconds } | Measure-Object -Sum).Sum
      @{ processus = $p.Count; memoireMo = [int](($p | ForEach-Object { (Get-Process -Id $_.ProcessId).WorkingSet64 } | Measure-Object -Sum).Sum / 1MB); processeurSur20s = [math]::Round($apres - $avant, 2); disqueMo = [int]((Get-ChildItem -LiteralPath '${PROGRAMME}', '${DONNEES}' -Recurse -File -Force | Measure-Object -Property Length -Sum).Sum / 1MB) } | ConvertTo-Json -Compress`));
    console.log(`    mesure au repos : ${m.processus} processus, ${m.memoireMo} Mo de mémoire, ${m.processeurSur20s} s de processeur en 20 s, ${m.disqueMo} Mo sur le disque`);
    assert.strictEqual(m.processus, 2, 'le lanceur du service et le serveur');
    assert.ok(m.memoireMo < 400, `mémoire au repos : ${m.memoireMo} Mo`);
    assert.ok(m.processeurSur20s < 2, `processeur au repos : ${m.processeurSur20s} s en 20 s`);
    assert.ok(m.disqueMo < 400, `place sur le disque : ${m.disqueMo} Mo`);
  });

  await t.test('IIS redémarre, NetCarto redémarre : chacun continue sans l\'autre', async () => {
    commande('iisreset /restart | Out-Null'); await pause(3000);
    assert.deepStrictEqual(await sitesIIS(), ATTENDU_IIS); assert.strictEqual((await page(`https://127.0.0.1:${PORT}/`)).code, 200);
    const r = spawnSync('cmd.exe', ['/d', '/c', path.join(PROGRAMME, 'netcarto.cmd'), 'redemarrer'], { encoding: 'utf8', env: ENV, timeout: 240000 });
    assert.strictEqual(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.deepStrictEqual(await sitesIIS(), ATTENDU_IIS); assert.strictEqual((await page(`https://127.0.0.1:${PORT}/`)).code, 200);
    assert.deepStrictEqual(ecart(installe, empreinte()), {}, 'ni l\'un ni l\'autre redémarrage ne change le serveur');
  });

  await t.test('une seconde installation par-dessus la première est une mise à jour : le port, les réglages et les données restent', async () => {
    const reglages = fs.readFileSync(path.join(DONNEES, 'netcarto.toml'), 'utf8');
    // L'administrateur a restreint la règle de pare-feu de NetCarto à son réseau : la mise à jour ne doit pas défaire ce réglage
    const REGLE = `Get-NetFirewallRule -DisplayName NetCarto | Where-Object { $_.Name -ne 'regle-d-un-autre' }`;
    commande(`${REGLE} | Set-NetFirewallRule -RemoteAddress 10.20.0.0/16`);
    const r = installer(); assert.strictEqual(r.code, 0, r.sortie);          // sans -Port : le port des réglages est gardé, le 8443 d'IIS n'est pas demandé
    assert.strictEqual(fs.readFileSync(path.join(DONNEES, 'netcarto.toml'), 'utf8'), reglages);
    assert.strictEqual(commande(`(${REGLE} | Get-NetFirewallAddressFilter).RemoteAddress`), '10.20.0.0/255.255.0.0');
    assert.strictEqual(commande(`(${REGLE} | Get-NetFirewallPortFilter).LocalPort`), String(PORT));
    await pause(4000);
    assert.deepStrictEqual(ecart(installe, empreinte()), {}); assert.deepStrictEqual(await sitesIIS(), ATTENDU_IIS);
    // L'administrateur a retiré la règle de NetCarto (il ouvre le port autrement, ou pas du tout) : une mise à jour ne la recrée pas
    commande(`${REGLE} | Remove-NetFirewallRule`);
    const r2 = installer(); assert.strictEqual(r2.code, 0, r2.sortie); assert.match(r2.sortie, /aucune règle « NetCarto » n'existait, la mise à jour n'en crée pas/);
    assert.strictEqual(commande(`@(${REGLE}).Count`), '0');
    assert.strictEqual((await page(`https://127.0.0.1:${PORT}/`)).code, 200);
  });

  await t.test('désinstallation complète : le serveur est revenu à son empreinte de départ', async () => {
    const r = desinstaller('-Tout'); assert.strictEqual(r.code, 0, r.sortie);
    await pause(3000);
    assert.deepStrictEqual(ecart(depart, empreinte()), {});
    assert.ok(!fs.existsSync(PROGRAMME) && !fs.existsSync(DONNEES));
    assert.deepStrictEqual(await sitesIIS(), ATTENDU_IIS);
    // Rien n'est resté dans le dossier temporaire du système, ni dans celui de l'utilisateur, ni dans celui du compte du service
    const restes = commande(`@(Get-ChildItem -LiteralPath $env:TEMP, (Join-Path $env:windir 'Temp'), (Join-Path $env:windir 'ServiceProfiles\\LocalService\\AppData\\Local\\Temp') -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'netcarto' -and $_.Name -notmatch '^netcarto-(cohabitation|archive)-' } | ForEach-Object { $_.FullName }) -join ';'`);
    assert.strictEqual(restes, '', `restes dans les dossiers temporaires : ${restes}`);
    assert.strictEqual(commande(`@(Get-NetFirewallRule -DisplayName NetCarto).Count`), '1', 'la règle de pare-feu d\'un autre programme, du même nom, est toujours là');
    commande(`Remove-NetFirewallRule -Name 'regle-d-un-autre'`);
  });
});
