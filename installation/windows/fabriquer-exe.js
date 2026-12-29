#!/usr/bin/env node
/* Fabrique l'installateur .exe pour Windows : NetCarto-windows-<version>.exe, et sa somme de contrôle à côté.
   Usage (sous Windows) : node installation/windows/fabriquer-exe.js --archive <NetCarto-windows-x.y.z.zip> --sortie <dossier>

   C'est un seul fichier, pour qui préfère un double-clic à une archive à extraire. Il ne contient rien de plus que l'archive :
   il l'extrait dans un dossier temporaire, lance son script d'installation (installer.ps1), puis le dossier temporaire est nettoyé.
   Installer, mettre à jour : c'est le même fichier. Désinstaller se fait par « Programmes et fonctionnalités ».

   Il est fabriqué par IExpress (iexpress.exe), fourni avec Windows depuis toujours : aucun outil n'est ajouté au projet.
   IExpress n'existe que sous Windows : cet installateur se fabrique et s'essaie sur les machines Windows de GitHub.
   Le .exe n'est pas signé : Windows peut afficher un avertissement à son lancement, comme pour l'archive. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');

const nomExe = version => `NetCarto-windows-${version}.exe`;

/* Le fichier de directives d'IExpress (.SED). Une valeur ne contient jamais de retour à la ligne : elle ne peut pas ajouter une directive. */
function texteSed({ cible, nom, dossier, fichiers, commande }) {
  for (const v of [cible, nom, dossier, commande, ...fichiers]) if (typeof v !== 'string' || /[\r\n]/.test(v)) throw new Error('valeur refusée dans le fichier de directives : retour à la ligne interdit');
  return [
    '[Version]', 'Class=IEXPRESS', 'SEDVersion=3',
    '[Options]', 'PackagePurpose=InstallApp', 'ShowInstallProgramWindow=0', 'HideExtractAnimation=1', 'UseLongFileName=1', 'InsideCompressed=0',
    'CAB_FixedSize=0', 'CAB_ResvCodeSigning=0', 'RebootMode=N',
    'InstallPrompt=', 'DisplayLicense=', 'FinishMessage=',
    `TargetName=${cible}`, `FriendlyName=${nom}`, `AppLaunched=${commande}`, 'PostInstallCmd=<None>', `AdminQuietInstCmd=${commande}`, `UserQuietInstCmd=${commande}`,
    'SourceFiles=SourceFiles',
    '[Strings]', ...fichiers.map((f, i) => `FILE${i}="${f}"`),
    '[SourceFiles]', `SourceFiles0=${dossier}`,
    '[SourceFiles0]', ...fichiers.map((_, i) => `%FILE${i}%=`),
    '',
  ].join('\r\n');
}

/* options : { archive (le .zip fabriqué par fabriquer.js), sortie }. Renvoie { exe, somme, version }. */
function fabriquerExe({ archive, sortie }) {
  if (process.platform !== 'win32') throw new Error('l\'installateur .exe ne se fabrique que sous Windows : IExpress en fait partie, et n\'existe pas ailleurs');
  const version = (/^NetCarto-windows-(\d+\.\d+\.\d+)\.zip$/.exec(path.basename(archive)) || [])[1];
  if (!version) throw new Error(`archive attendue : NetCarto-windows-<version>.zip (reçu : ${path.basename(archive)})`);
  const iexpress = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'iexpress.exe');
  if (!fs.existsSync(iexpress)) throw new Error(`IExpress introuvable (${iexpress})`);
  fs.mkdirSync(sortie, { recursive: true });
  const travail = fs.mkdtempSync(path.join(os.tmpdir(), 'netcarto-exe-')), exe = path.join(path.resolve(sortie), nomExe(version));
  try {
    fs.copyFileSync(archive, path.join(travail, 'netcarto.zip'));
    // Le lanceur garde les fins de ligne CRLF, où que le dépôt ait été récupéré
    fs.writeFileSync(path.join(travail, 'lancer.cmd'), fs.readFileSync(path.join(__dirname, 'lancer-exe.cmd'), 'latin1').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), 'latin1');
    const sed = path.join(travail, 'netcarto.sed');
    fs.writeFileSync(sed, texteSed({ cible: exe, nom: `NetCarto ${version}`, dossier: travail + path.sep, fichiers: ['netcarto.zip', 'lancer.cmd'], commande: 'cmd /c lancer.cmd' }), 'latin1');
    fs.rmSync(exe, { force: true });
    const r = spawnSync(iexpress, ['/N', '/Q', sed], { encoding: 'utf8', timeout: 600000 });
    if (r.error) throw new Error(`IExpress n'a pas pu être lancé : ${r.error.message}`);
    // IExpress rend parfois la main avant d'avoir fini d'écrire : on attend que le fichier soit là et ne grossisse plus
    let taille = -1;
    for (let i = 0; i < 240; i++) {
      const t = fs.existsSync(exe) ? fs.statSync(exe).size : -1;
      if (t > 0 && t === taille) break;
      taille = t; spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 500)']);
    }
    if (!fs.existsSync(exe) || fs.statSync(exe).size < fs.statSync(archive).size / 2) throw new Error(`IExpress n'a pas produit l'installateur (code ${r.status}). ${r.stdout || ''}${r.stderr || ''}`);
  } finally { fs.rmSync(travail, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
  const somme = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  fs.writeFileSync(exe + '.sha256', `${somme}  ${path.basename(exe)}\n`);
  return { exe, somme, version };
}

module.exports = { fabriquerExe, nomExe, texteSed };

if (require.main === module) {
  const arg = nom => { const i = process.argv.indexOf('--' + nom); return i >= 0 ? process.argv[i + 1] || '' : ''; };
  if (!arg('archive') || !arg('sortie')) { console.error('Usage : node installation/windows/fabriquer-exe.js --archive <NetCarto-windows-x.y.z.zip> --sortie <dossier>'); process.exit(2); }
  try { const r = fabriquerExe({ archive: path.resolve(arg('archive')), sortie: arg('sortie') }); console.log(`Installateur : ${r.exe}\nNetCarto ${r.version}, ${(fs.statSync(r.exe).size / 1048576).toFixed(1)} Mo\nSHA-256 : ${r.somme}`); }
  catch (e) { console.error(`Fabrication impossible : ${e.message}`); process.exit(1); }
}
