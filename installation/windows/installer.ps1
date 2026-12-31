# Installe NetCarto sous Windows, ou met à jour une installation existante.
#   Double-cliquez sur « Installer.cmd » (ou « Mettre-a-jour.cmd ») à la racine de l'archive.
#
# Ce que fait le script :
#   - il vérifie que l'archive est entière (somme de contrôle de chaque fichier) ;
#   - programme dans « Program Files\NetCarto », avec son propre Node.js (rien d'autre n'est installé sur la machine) ;
#   - données dans « ProgramData\NetCarto » : réglages netcarto.toml (jamais écrasés), base, sauvegardes, journal ;
#     seuls le système, un administrateur et le compte du service y ont accès ;
#   - tâche planifiée « NetCarto », lancée tout de suite et à chaque démarrage de Windows, sous un compte sans privilège ;
#   - règle de pare-feu « NetCarto » : le port est ouvert aux réseaux de domaine et privés, pas aux réseaux publics ;
#   - inscription dans « Programmes et fonctionnalités » ; commande « netcarto.cmd » pour l'exploitation.
# Relancé sur une installation existante, il la met à jour : les données et les réglages sont gardés, une sauvegarde est faite,
# et l'ancienne version est remise en service si la nouvelle ne démarre pas.
#
# Options :
#   -Port <n>        port d'écoute d'une première installation (8443 par défaut) ; ensuite, il se change dans les réglages
#   -SansPareFeu     n'ouvre pas le port dans le pare-feu de Windows
#   -MiseAJour       refuse de faire une première installation
#   -Oui             ne pose aucune question et ne demande pas d'élévation (usage dans un script lancé par un administrateur)
param([switch]$MiseAJour, [int]$Port = 0, [switch]$SansPareFeu, [switch]$Oui, [switch]$Fenetre)
. (Join-Path $PSScriptRoot 'commun.ps1')

# Vérifie chaque fichier de l'archive contre SOMMES.txt : une extraction incomplète ou un fichier modifié arrête tout, avant la moindre écriture
function Verifier-Archive([string]$source) {
  $liste = Join-Path $source 'SOMMES.txt'
  if (-not (Test-Path -LiteralPath $liste -PathType Leaf)) { Echec "archive incomplète : le fichier SOMMES.txt manque. Extrayez de nouveau l'archive entière, puis relancez." }
  $attendus = @{}
  foreach ($ligne in [IO.File]::ReadAllLines($liste, [Text.Encoding]::UTF8)) { if ($ligne -match '^([0-9a-f]{64})  (.+)$') { $attendus[$Matches[2]] = $Matches[1] } }
  if ($attendus.Count -lt 50) { Echec "archive incomplète : SOMMES.txt est illisible. Extrayez de nouveau l'archive entière, puis relancez." }
  foreach ($relatif in $attendus.Keys) {
    $fichier = Join-Path $source ($relatif -replace '/', '\')
    if (-not (Test-Path -LiteralPath $fichier -PathType Leaf)) { Echec "archive incomplète : $($relatif -replace '/', '\') manque. Extrayez de nouveau l'archive entière, puis relancez. Rien n'a été modifié." }
    if ((Get-FileHash -LiteralPath $fichier -Algorithm SHA256).Hash.ToLower() -ne $attendus[$relatif]) { Echec "archive abîmée : $($relatif -replace '/', '\') ne correspond pas à sa somme de contrôle. Téléchargez de nouveau l'archive. Rien n'a été modifié." }
  }
  foreach ($present in Get-ChildItem -LiteralPath $source -Recurse -File -Force) {
    $relatif = $present.FullName.Substring($source.Length + 1) -replace '\\', '/'
    if ($relatif -ne 'SOMMES.txt' -and -not $attendus.ContainsKey($relatif)) { Echec "fichier inattendu dans l'archive : $($present.FullName). Extrayez l'archive dans un dossier vide, puis relancez. Rien n'a été modifié." }
  }
}

function Deplacer-Dossier([string]$de, [string]$vers) {
  for ($i = 0; $i -lt 8; $i++) {
    try { [IO.Directory]::Move($de, $vers); return } catch { Start-Sleep -Milliseconds 700 }
  }
  Echec "le dossier $de est utilisé par un autre programme (une fenêtre de l'Explorateur ou une invite de commandes ouverte dedans ?). Fermez-le, puis relancez."
}

function Installer {
  Exiger-Windows
  $source = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
  $programme = $NetCarto.Programme; $nouveau = $programme + '.nouveau'; $ancien = $programme + '.ancien'
  if ($source -ieq $programme -or $source -like ($programme + '\*')) { Echec "ce script se lance depuis l'archive extraite (Installer.cmd ou Mettre-a-jour.cmd), pas depuis le dossier où NetCarto est installé." }
  if (-not (Test-Path -LiteralPath (Join-Path $source 'serveur\netcarto.js')) -or -not (Test-Path -LiteralPath (Join-Path $source 'noeud\node.exe'))) { Echec "fichiers de NetCarto introuvables à côté de ce script (attendus dans $source). Extrayez l'archive entière." }
  if ((Test-Path -LiteralPath $programme) -and -not (Test-Path -LiteralPath (Join-Path $programme $NetCarto.Temoin))) { Echec "le dossier $programme existe déjà et n'a pas été créé par ce script. Rien n'a été modifié." }
  $deja = Test-Path -LiteralPath (Join-Path $programme $NetCarto.Temoin)
  if ($MiseAJour -and -not $deja) { Echec "NetCarto n'est pas installé sur cette machine : lancez Installer.cmd." }
  # Un nom de NetCarto déjà porté par autre chose (tâche planifiée, fiche de programme) : jamais écrasé
  foreach ($dit in @(Noms-DejaPris)) { Echec "$dit Rien n'a été modifié." }

  Etape "Contrôle de l'archive"
  Verifier-Archive $source
  $fiche = Get-Content -LiteralPath (Join-Path $source 'installation\windows\archive.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $version = [string]$fiche.version
  $node = Lancer-Programme (Join-Path $source 'noeud\node.exe') @('-p', 'process.versions.node')
  if ($node.Code -ne 0 -or -not (Version-Suffisante $node.Sortie ([string]$fiche.nodeMinimum))) { Echec "le Node.js de l'archive ne convient pas à cette machine (NetCarto demande la version $($fiche.nodeMinimum) ou plus récente, sur un Windows 64 bits). Ce qu'il répond : $($node.Sortie)" }
  Dire "Archive entière : NetCarto $version, Node.js $($node.Sortie)."

  # Un dossier de données déjà là : jamais adopté s'il appartient à un autre compte, ni s'il contient des fichiers sans être celui de NetCarto
  if (Test-Path -LiteralPath $NetCarto.Donnees) {
    if (-not (Proprietaire-Sur $NetCarto.Donnees)) { Echec "le dossier $($NetCarto.Donnees) existe déjà et appartient à un compte qui n'est ni le système ni un administrateur : aucune installation de NetCarto ne l'a créé. Vérifiez ce qu'il contient, puis retirez-le. Rien n'a été modifié." }
    if (-not (Test-Path -LiteralPath (Join-Path $NetCarto.Donnees $NetCarto.TemoinDonnees)) -and @(Get-ChildItem -LiteralPath $NetCarto.Donnees -Recurse -File -Force).Count) { Echec "le dossier $($NetCarto.Donnees) existe déjà et n'a pas été créé par NetCarto. Rien n'a été modifié." }
  }
  $demande = $Port
  $reglagesGardes = Test-Path -LiteralPath $NetCarto.Reglages
  if ($deja -or $reglagesGardes) {
    $Port = Port-DesReglages       # réglages d'une installation en place, ou gardés d'une installation précédente
    if ($demande -and $demande -ne $Port) { Dire "L'option -Port $demande est ignorée : des réglages existent déjà ($($NetCarto.Reglages)), et ils disent le port $Port." }
  } else {
    if ($Port -eq 0) { $Port = $NetCarto.PortParDefaut }
    if ($Port -lt 1 -or $Port -gt 65535) { Echec "port invalide : $Port." }
  }
  # Comment changer de port : par l'option à la première installation, par les réglages ensuite
  $autrePort = if ($reglagesGardes) { "Changez la ligne « port » de $($NetCarto.Reglages), puis relancez." } else { "Choisissez-en un autre : Installer.cmd -Port 9443." }
  if (-not $deja) {
    $ecoute = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($ecoute) {
      $processus = Get-Process -Id $ecoute.OwningProcess -ErrorAction SilentlyContinue
      $occupant = if ($processus) { $processus.ProcessName } else { 'inconnu' }
      # Un site d'IIS écoute par le noyau de Windows : le programme affiché est alors « System »
      if ($occupant -ieq 'System') { $occupant = 'System, c''est-à-dire Windows lui-même : le plus souvent un site d''IIS' }
      Echec "le port $Port est déjà utilisé sur cette machine (programme : $occupant). $autrePort Rien n'a été modifié."
    }
    # Un port retenu sans écoute : un site d'IIS arrêté, une réservation de Windows. NetCarto pourrait le prendre, et priver ce site de son port.
    foreach ($dit in @(Reservations-DuPort $Port)) { Echec "le port $Port est retenu sur cette machine : $dit. $autrePort Rien n'a été modifié." }
    # La liste des écoutes ne dit pas tout : Windows réserve des plages de ports où personne n'écoute. Seul un essai réel le montre.
    # Essai sur cette machine seulement (127.0.0.1) : une écoute ouverte au réseau ferait apparaître la question du pare-feu de Windows
    $essai = Lancer-Programme (Join-Path $source 'noeud\node.exe') @((Join-Path $source 'installation\windows\port-libre.js'), [string]$Port)
    if ($essai.Code -ne 0) {
      $motif = if ($essai.Sortie -match 'EACCES') { "il est réservé par Windows (plage de ports exclue : netsh int ipv4 show excludedportrange protocol=tcp)" } elseif ($essai.Sortie -match 'EADDRINUSE') { "un autre programme l'utilise déjà" } else { "réponse de Windows : $($essai.Sortie)" }
      Echec "le port $Port ne peut pas être ouvert sur cette machine : $motif. $autrePort Rien n'a été modifié."
    }
  }

  # --- Nouvelle version préparée à côté, sans toucher à celle en service ---
  Etape "Programme"
  if (Test-Path -LiteralPath $nouveau) { Supprimer-DossierNetCarto $nouveau $NetCarto.Temoin }
  # Le témoin est posé avant la copie : une copie interrompue (disque plein, fenêtre fermée) laisse un dossier que la relance sait retirer
  New-Item -ItemType Directory -Path $nouveau -Force | Out-Null
  [IO.File]::WriteAllText((Join-Path $nouveau $NetCarto.Temoin), ("installé le {0:yyyy-MM-ddTHH:mm:ss}`r`n" -f (Get-Date)), $SansMarque)
  Get-ChildItem -LiteralPath $source -Force | Copy-Item -Destination $nouveau -Recurse -Force
  # Une archive téléchargée marque ses fichiers « venus d'Internet » : la marque est retirée de la copie installée
  Get-ChildItem -LiteralPath $nouveau -Recurse -File -Force | Unblock-File -ErrorAction SilentlyContinue
  Dire "NetCarto $version prêt."

  Etape "Dossiers et réglages"
  foreach ($d in @($NetCarto.Donnees, $NetCarto.Base, $NetCarto.Journal)) { if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null } }
  $temoinDonnees = Join-Path $NetCarto.Donnees $NetCarto.TemoinDonnees
  if (-not (Test-Path -LiteralPath $temoinDonnees)) {
    [IO.File]::WriteAllText($temoinDonnees, "Dossier des données de NetCarto.`r`n", $SansMarque)
  }
  Proteger-Donnees
  if (-not (Test-Path -LiteralPath $NetCarto.Reglages)) {
    $modele = [IO.File]::ReadAllText((Join-Path $source 'installation\windows\netcarto.toml'), [Text.Encoding]::UTF8)
    [IO.File]::WriteAllText($NetCarto.Reglages, $modele.Replace('@PORT@', [string]$Port).Replace('@PROGRAMME@', ($programme -replace '\\', '/')), $SansMarque)
    Dire "Réglages par défaut posés dans $($NetCarto.Reglages)"
  } else { Dire "Réglages existants gardés : $($NetCarto.Reglages)" }
  if (-not (Test-Path -LiteralPath $NetCarto.Secrets)) {
    [IO.File]::WriteAllText($NetCarto.Secrets, "# Secrets des sources de supervision et du courriel, lus par les valeurs `"env:NOM`" des réglages. Une ligne NOM=valeur par secret.`r`n# PRTG_TOKEN=`r`n# SNMP_COMMUNITY=`r`n# SMTP_MDP=`r`n", $SansMarque)
  }

  # --- Bascule : sauvegarde, arrêt, échange des dossiers, démarrage, contrôle ---
  if ($deja) {
    Etape "Mise à jour de l'installation existante"
    if (Test-Path -LiteralPath (Join-Path $NetCarto.Base 'netcarto.sqlite')) {
      $s = Lancer-NetCarto @('sauvegarde')
      if ($s.Code -eq 0) { Dire (($s.Sortie -split "`r?`n")[0]) } else { Dire "Sauvegarde préalable impossible : la mise à jour continue (une sauvegarde est faite avant toute migration)." }
    }
    # Nettoyé avant l'arrêt : si ce dossier résiste, NetCarto n'a pas été arrêté pour rien
    if (Test-Path -LiteralPath $ancien) { Supprimer-DossierNetCarto $ancien $NetCarto.Temoin }
    Arreter-Service
    Disable-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' -ErrorAction SilentlyContinue | Out-Null     # aucune relance automatique pendant l'échange
    try { Deplacer-Dossier $programme $ancien }
    catch { Enable-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' -ErrorAction SilentlyContinue | Out-Null; Demarrer-Service; Supprimer-DossierNetCarto $nouveau $NetCarto.Temoin; throw }
  }
  try { Deplacer-Dossier $nouveau $programme }
  catch {
    # La nouvelle version n'a pas pu prendre sa place : l'ancienne, mise de côté à l'instant, est remise en service
    if ($deja -and (Test-Path -LiteralPath (Join-Path $ancien $NetCarto.Temoin)) -and -not (Test-Path -LiteralPath $programme)) {
      Deplacer-Dossier $ancien $programme
      Enable-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' -ErrorAction SilentlyContinue | Out-Null; Demarrer-Service
    }
    throw
  }
  Enregistrer-Tache
  Inscrire-Programme $version
  $raccourci = Poser-Raccourci $Port
  # Une mise à jour ne crée pas de règle là où il n'y en a pas : installer sans pare-feu, ou retirer la règle, était un choix
  $pareFeu = $null; $sansRegle = $deja -and -not @(Regles-NetCarto).Count
  if (-not $SansPareFeu -and -not $sansRegle) { $pareFeu = Ouvrir-PareFeu $Port }

  Etape "Démarrage"
  $fichierJournal = Join-Path $NetCarto.Journal 'netcarto.log'
  $tailleAvant = 0; if (Test-Path -LiteralPath $fichierJournal) { $tailleAvant = (Get-Item -LiteralPath $fichierJournal).Length }
  Demarrer-Service
  if (Attendre-Sante) {
    if (Test-Path -LiteralPath $ancien) { try { Supprimer-DossierNetCarto $ancien $NetCarto.Temoin } catch { Dire "L'ancienne version n'a pas pu être retirée ($ancien) : supprimez ce dossier plus tard." } }
  } else {
    Dire "Le serveur ne répond pas. Dernières lignes de son journal :"
    Dernieres-Lignes 20 | ForEach-Object { Dire "    $_" }
    if (Test-Path -LiteralPath (Join-Path $ancien $NetCarto.Temoin)) {
      Dire "Retour à la version précédente."
      Arreter-Service
      Disable-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' -ErrorAction SilentlyContinue | Out-Null
      Deplacer-Dossier $programme $nouveau; Deplacer-Dossier $ancien $programme
      try { Supprimer-DossierNetCarto $nouveau $NetCarto.Temoin } catch { }
      $precedente = [string](Get-Content -LiteralPath (Join-Path $programme 'installation\windows\archive.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
      Enregistrer-Tache; Inscrire-Programme $precedente
      Demarrer-Service
      if (Attendre-Sante) { Echec "la nouvelle version ne démarre pas : la version précédente a été remise en service, et elle répond." }
      # La nouvelle version a pu modifier la base avant d'échouer : la précédente la refuse alors. Une sauvegarde a été faite juste avant.
      Dire "La version précédente ne répond pas non plus. Dernières lignes de son journal :"
      Dernieres-Lignes 20 | ForEach-Object { Dire "    $_" }
      Echec "la nouvelle version ne démarre pas, et la version précédente, remise en place, ne répond pas : la base a peut-être été modifiée par la nouvelle. Une sauvegarde a été faite avant : netcarto.cmd sauvegardes, puis netcarto.cmd restaurer <sauvegarde>."
    }
    Echec "NetCarto est installé mais ne démarre pas. Corrigez d'après le journal ci-dessus ($fichierJournal), puis : netcarto.cmd demarrer"
  }

  $commande = Join-Path $programme 'netcarto.cmd'
  Etape "NetCarto $version est en service"
  Dire "Adresse      : $(Adresse-Locale $Port)"
  if ($raccourci) { Dire "Raccourci    : $raccourci" }
  else { Dire "Raccourci    : menu Démarrer, « NetCarto » (ouvre cette adresse dans le navigateur)" }
  Dire "Réglages     : $($NetCarto.Reglages)   (puis : netcarto.cmd redemarrer)"
  Dire "Données      : $($NetCarto.Base)"
  Dire "Journal      : $fichierJournal"
  # Lignes courtes : dans une fenêtre de 120 colonnes, une ligne plus longue se coupe au milieu d'un mot
  Dire "Exploitation : `"$commande`" <commande>"
  Dire "               etat | demarrer | arreter | redemarrer | journal | compte <identifiant>"
  Dire "               sauvegarde | sauvegardes | restaurer <sauvegarde> | aide"
  Dire "               (dans une invite de commandes ouverte en tant qu'administrateur)"
  # Code d'initialisation : lu dans ce que le serveur vient d'écrire au journal, pas dans ce qu'il y avait avant
  $neuf = ''
  try {
    $flux = New-Object IO.FileStream($fichierJournal, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    try { if ($flux.Length -ge $tailleAvant) { [void]$flux.Seek($tailleAvant, [IO.SeekOrigin]::Begin) }; $neuf = (New-Object IO.StreamReader($flux, [Text.Encoding]::UTF8)).ReadToEnd() } finally { $flux.Dispose() }
  } catch { }
  $codes = [regex]::Matches($neuf, '(?m)^\S+ \S+\s+([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})\s*$')
  if ($codes.Count) {
    Dire ""
    Dire "Aucun compte n'existe encore. Ouvrez l'adresse ci-dessus, acceptez l'avertissement du navigateur"
    Dire "(certificat créé sur cette machine), puis créez le compte administrateur avec ce code :"
    Dire ""
    Dire "    $($codes[$codes.Count - 1].Groups[1].Value)"
  }
  Dire ""
  if ($SansPareFeu) { Dire "Pare-feu : le port $Port n'a pas été ouvert (option -SansPareFeu). NetCarto ne s'ouvre que depuis cette machine tant qu'il ne l'est pas." }
  elseif ($sansRegle) { Dire "Pare-feu : aucune règle « $($NetCarto.Regle) » n'existait, la mise à jour n'en crée pas. NetCarto ne s'ouvre que depuis cette machine, sauf si vous avez ouvert le port vous-même." }
  elseif (-not $pareFeu) { Dire "Pare-feu : la règle n'a pas pu être créée. Ouvrez le port $Port (TCP, entrant) pour votre réseau interne." }
  else {
    Dire (Phrase-PareFeu (Regles-NetCarto | Select-Object -First 1) ([string]$Port))
    $publics = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' })
    if ($publics.Count) { Dire "Attention : cette machine voit un réseau classé « public » ($(($publics | ForEach-Object { $_.Name }) -join ', ')). Depuis ce réseau, NetCarto n'est pas joignable : c'est voulu." }
  }
  $genantes = @(Variables-Genantes)
  if ($genantes.Count) { Dire "Attention : $($genantes -join ', ') est défini pour toute la machine, sans doute par un autre produit. NetCarto n'en tient pas compte pour son serveur." }
}

$code = 0
try { Exiger-Administrateur $PSCommandPath (@($PSBoundParameters.Keys | Where-Object { $_ -ne 'Port' -and $_ -ne 'Fenetre' } | ForEach-Object { "-$_" }) + $(if ($Port) { @('-Port', [string]$Port) } else { @() })); Installer }
catch { Write-Host ''; Write-Host "ERREUR : $($_.Exception.Message)"; $code = 1 }
if ($Fenetre) { Write-Host ''; [void](Read-Host 'Appuyez sur Entrée pour fermer cette fenêtre') }
exit $code
