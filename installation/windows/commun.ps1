# Fonctions communes aux scripts d'installation Windows de NetCarto (Windows 10, 11 et Server, 64 bits ; PowerShell 5.1).
# Ce fichier est lu par installer.ps1, desinstaller.ps1 et netcarto.ps1 ; il ne se lance pas seul.
#
# Où va NetCarto :
#   programme  %ProgramFiles%\NetCarto   (modifiable par un administrateur seulement)
#   données    %ProgramData%\NetCarto    (réglages netcarto.toml, secrets netcarto.env, base et sauvegardes dans « donnees », journal dans « journal »)
# Le serveur est lancé au démarrage de Windows par une tâche planifiée, sous le compte de service du système
# (sans mot de passe, sans privilège), désigné ici par son identifiant universel, S-1-5-19 : son nom dépend de la langue de Windows.

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
# Sortie relue par un autre programme (essais, journalisation) : en UTF-8. Dans une fenêtre, Windows affiche déjà les accents.
try { if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } } catch { }

$racineProgrammes = if ($env:ProgramW6432) { $env:ProgramW6432 } else { $env:ProgramFiles }
$NetCarto = @{
  Programme     = Join-Path $racineProgrammes 'NetCarto'
  Donnees       = Join-Path $env:ProgramData 'NetCarto'
  Temoin        = '.installation-netcarto'    # fichier posé dans le dossier du programme : prouve que ce dossier est bien celui de NetCarto
  TemoinDonnees = '.donnees-netcarto'         # même preuve pour le dossier des données
  Tache         = 'NetCarto'
  Regle         = 'NetCarto'
  Registre      = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\NetCarto'
  PortParDefaut = 8443
}
$NetCarto.Reglages = Join-Path $NetCarto.Donnees 'netcarto.toml'
$NetCarto.Secrets  = Join-Path $NetCarto.Donnees 'netcarto.env'
$NetCarto.Base     = Join-Path $NetCarto.Donnees 'donnees'
$NetCarto.Journal  = Join-Path $NetCarto.Donnees 'journal'
$NetCarto.Noeud    = Join-Path $NetCarto.Programme 'noeud\node.exe'
$NetCarto.Icone    = Join-Path $NetCarto.Programme 'netcarto.ico'
# Menu Démarrer de tous les utilisateurs : le dossier est donné par Windows, son nom dépend de la langue
$NetCarto.Raccourci = Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'NetCarto.lnk'
$NetCarto.Serveur  = Join-Path $NetCarto.Programme 'serveur\netcarto.js'
$SansMarque = New-Object System.Text.UTF8Encoding $false

function Dire([string]$texte = '') { Write-Host $texte }
function Etape([string]$texte) { Write-Host ''; Write-Host "== $texte" }
function Echec([string]$texte) { throw (New-Object System.InvalidOperationException $texte) }

function Est-Administrateur {
  $moi = [Security.Principal.WindowsIdentity]::GetCurrent()
  return (New-Object Security.Principal.WindowsPrincipal $moi).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Les scripts d'installation modifient le système : lancés sans droits d'administrateur, ils se relancent en les demandant.
# Avec -Oui (usage dans un script), rien n'est demandé : c'est un refus net.
function Exiger-Administrateur([string]$script, [string[]]$arguments) {
  if (Est-Administrateur) { return }
  if ($arguments -contains '-Oui') { Echec "ce script doit être lancé par un administrateur." }
  Dire "Les droits d'administrateur sont nécessaires : Windows va vous demander de confirmer."
  Dire "La suite s'affiche dans une nouvelle fenêtre."
  $liste = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $script)) + $arguments + @('-Fenetre')
  try { $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $liste -Verb RunAs -Wait -PassThru }
  catch { Echec "droits d'administrateur refusés : rien n'a été modifié." }
  exit $p.ExitCode
}

function Exiger-Windows {
  if (-not [Environment]::Is64BitOperatingSystem) { Echec "NetCarto demande un Windows 64 bits." }
  # Un PowerShell 32 bits écrirait dans la partie 32 bits du registre, que la désinstallation ne lirait pas
  if (-not [Environment]::Is64BitProcess) { Echec "ce script tourne dans un PowerShell 32 bits. Lancez-le par Installer.cmd, Mettre-a-jour.cmd ou Desinstaller.cmd, ou depuis un PowerShell 64 bits. Rien n'a été modifié." }
  if ([Environment]::OSVersion.Version.Major -lt 10) { Echec "NetCarto demande Windows 10, Windows 11 ou Windows Server 2016 et suivants." }
  if ($PSVersionTable.PSVersion -lt [Version]'5.1') { Echec "PowerShell 5.1 est nécessaire (il fait partie de Windows 10 et de Windows Server 2016)." }
}

# Supprime un dossier de NetCarto, et seulement cela.
# Refuse tout chemin qui n'est pas exactement dans la liste, tout lien vers un autre emplacement, et tout dossier sans son fichier témoin :
# une variable vide ou un chemin modifié par erreur ne peut donc jamais effacer autre chose.
function Supprimer-DossierNetCarto([string]$dossier, [string]$temoin) {
  $permis = @($NetCarto.Programme, ($NetCarto.Programme + '.nouveau'), ($NetCarto.Programme + '.ancien'), $NetCarto.Donnees)
  if (-not $dossier -or -not @($permis | Where-Object { $_ -ieq $dossier }).Count) { Echec "Refus de supprimer « $dossier » : ce n'est pas un dossier de NetCarto." }
  if (-not $temoin) { Echec "Refus de supprimer « $dossier » : aucun fichier témoin indiqué." }
  if (-not (Test-Path -LiteralPath $dossier)) { return }
  $objet = Get-Item -LiteralPath $dossier -Force
  if (-not $objet.PSIsContainer) { Echec "Refus de supprimer « $dossier » : ce n'est pas un dossier." }
  if ($objet.Attributes -band [IO.FileAttributes]::ReparsePoint) { Echec "Refus de supprimer « $dossier » : c'est un lien vers un autre emplacement." }
  if (-not (Test-Path -LiteralPath (Join-Path $dossier $temoin) -PathType Leaf)) { Echec "Refus de supprimer « $dossier » : le fichier « $temoin » n'y est pas. Ce dossier ne semble pas être celui de NetCarto." }
  # « rd » retire un lien rencontré en chemin sans jamais vider ce vers quoi il pointe
  for ($i = 0; $i -lt 5 -and (Test-Path -LiteralPath $dossier); $i++) {
    if ($i) { Start-Sleep -Seconds 1 }
    Start-Process -FilePath $env:ComSpec -ArgumentList ('/d /c rd /s /q "{0}"' -f $dossier) -Wait -WindowStyle Hidden
  }
  if (Test-Path -LiteralPath $dossier) {
    # La suppression a pu retirer le témoin avant de buter : il est reposé, sinon ce dossier serait refusé à toute relance
    try { [IO.File]::WriteAllText((Join-Path $dossier $temoin), "suppression incomplète le {0:yyyy-MM-ddTHH:mm:ss}`r`n" -f (Get-Date), $SansMarque) } catch { }
    Echec "le dossier $dossier n'a pas pu être supprimé entièrement : un de ses fichiers est ouvert dans un autre programme (une invite de commandes ouverte dedans, un journal ouvert dans un éditeur). Fermez-le, puis relancez."
  }
}

# Lance un programme sans fenêtre et renvoie @{ Code ; Sortie }. Les variables de $environnement ne valent que pour lui.
function Lancer-Programme([string]$programme, [string[]]$arguments, [hashtable]$environnement = @{}) {
  $sortie = [IO.Path]::GetTempFileName(); $erreurs = [IO.Path]::GetTempFileName(); $avant = @{}
  foreach ($nom in $environnement.Keys) { $avant[$nom] = [Environment]::GetEnvironmentVariable($nom); [Environment]::SetEnvironmentVariable($nom, $environnement[$nom]) }
  try {
    $ligne = (@($arguments) | ForEach-Object { if ($_ -match '[\s"]') { '"{0}"' -f $_ } else { $_ } }) -join ' '
    $p = Start-Process -FilePath $programme -ArgumentList $ligne -NoNewWindow -Wait -PassThru -RedirectStandardOutput $sortie -RedirectStandardError $erreurs
    $texte = [IO.File]::ReadAllText($sortie, [Text.Encoding]::UTF8) + [IO.File]::ReadAllText($erreurs, [Text.Encoding]::UTF8)
    return @{ Code = $p.ExitCode; Sortie = $texte.Trim() }
  } finally {
    foreach ($nom in $avant.Keys) { [Environment]::SetEnvironmentVariable($nom, $avant[$nom]) }
    Remove-Item -LiteralPath $sortie, $erreurs -Force -ErrorAction SilentlyContinue
  }
}
# Commande du serveur (sante, sauvegarde…) avec les réglages de l'installation
function Lancer-NetCarto([string[]]$arguments) {
  return Lancer-Programme $NetCarto.Noeud (@($NetCarto.Serveur) + $arguments) @{ NETCARTO_CONFIG = $NetCarto.Reglages }
}

# Vrai si la version $version (« 26.15.1 ») est au moins $minimum
function Version-Suffisante([string]$version, [string]$minimum) {
  if ($version -notmatch '^\d+\.\d+\.\d+$' -or $minimum -notmatch '^\d+\.\d+\.\d+$') { return $false }
  return ([Version]$version -ge [Version]$minimum)
}

# --- Service : une tâche planifiée, lancée au démarrage de Windows ---
# Toujours la tâche de la racine du Planificateur : une tâche du même nom rangée dans un sous-dossier n'est pas celle-ci
function Tache-NetCarto { return Get-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' -ErrorAction SilentlyContinue }
# Vrai si cette tâche lance bien le Node.js de NetCarto. Une tâche du même nom créée par un autre programme n'est ni écrasée, ni arrêtée, ni retirée.
function Tache-EstLaNotre($tache) {
  if (-not $tache) { return $false }
  foreach ($a in @($tache.Actions)) { if ($a.PSObject.Properties['Execute'] -and ([string]$a.Execute).Trim('"') -ieq $NetCarto.Noeud) { return $true } }
  return $false
}
function Service-EnMarche { $t = Tache-NetCarto; return [bool]($t -and (Tache-EstLaNotre $t) -and $t.State -eq 'Running') }
# Ce qui porte déjà le nom de NetCarto sur cette machine sans venir de lui : une phrase par cas, rien si la voie est libre.
# L'installation s'arrête alors avant toute modification : elle n'écrase jamais ce qu'elle n'a pas créé.
function Noms-DejaPris {
  $dits = @()
  $t = Tache-NetCarto
  if ($t -and -not (Tache-EstLaNotre $t)) { $dits += "une tâche planifiée « $($NetCarto.Tache) » existe déjà sur cette machine et ne vient pas de NetCarto (elle lance : $(@($t.Actions | ForEach-Object { if ($_.PSObject.Properties['Execute']) { $_.Execute } }) -join ', ')). Renommez-la ou retirez-la, puis relancez." }
  if (Test-Path -LiteralPath $NetCarto.Registre) {
    $lieu = [string](Get-ItemProperty -LiteralPath $NetCarto.Registre -ErrorAction SilentlyContinue | ForEach-Object { if ($_.PSObject.Properties['InstallLocation']) { $_.InstallLocation } })
    if ($lieu -ine $NetCarto.Programme) { $dits += "la liste des programmes de Windows contient déjà une fiche « NetCarto » qui désigne un autre dossier ($lieu). Désinstallez d'abord ce programme, puis relancez." }
  }
  return $dits
}
# Processus Node.js de NetCarto encore en vie (ceux du dossier du programme, pendant une mise à jour compris)
function Processus-NetCarto {
  $racine = $NetCarto.Programme
  return @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -like ($racine + '\*') -or $_.ExecutablePath -like ($racine + '.*\*')) })
}

function Enregistrer-Tache {
  $arguments = '"{0}" --reglages "{1}" --journal "{2}" --secrets "{3}"' -f (Join-Path $NetCarto.Programme 'installation\windows\service.js'), $NetCarto.Reglages, $NetCarto.Journal, $NetCarto.Secrets
  $action = New-ScheduledTaskAction -Execute ('"{0}"' -f $NetCarto.Noeud) -Argument $arguments -WorkingDirectory $NetCarto.Programme
  $declencheur = New-ScheduledTaskTrigger -AtStartup
  $compte = (New-Object Security.Principal.SecurityIdentifier 'S-1-5-19').Translate([Security.Principal.NTAccount]).Value
  $principal = New-ScheduledTaskPrincipal -UserId $compte -LogonType ServiceAccount -RunLevel Limited
  # Sans durée limite (par défaut, Windows arrête une tâche au bout de trois jours) ; démarre et continue sur batterie (essai sur un portable)
  $reglages = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' -Action $action -Trigger $declencheur -Principal $principal -Settings $reglages -Description 'Serveur NetCarto : cartographie et inventaire du réseau. Géré par la commande netcarto.cmd.' -Force | Out-Null
}

function Demarrer-Service {
  if (-not (Tache-EstLaNotre (Tache-NetCarto))) { Echec "la tâche planifiée « $($NetCarto.Tache) » n'existe pas : NetCarto n'est pas installé." }
  Remove-Item -LiteralPath (Join-Path $NetCarto.Journal 'arret.demande') -Force -ErrorAction SilentlyContinue
  # Une tâche restée désactivée (mise à jour interrompue) est réactivée : sinon elle ne repartirait pas au démarrage de Windows
  if ((Tache-NetCarto).State -eq 'Disabled') { Enable-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' | Out-Null }
  if (-not (Service-EnMarche)) { Start-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' }
}

# Arrêt propre : le fichier « arret.demande » est vu par le lanceur du service, qui laisse le serveur fermer sa base.
# S'il ne s'arrête pas en vingt secondes, la tâche est arrêtée d'office.
function Arreter-Service {
  if (Service-EnMarche) {
    New-Item -ItemType File -Path (Join-Path $NetCarto.Journal 'arret.demande') -Force | Out-Null
    for ($i = 0; $i -lt 40 -and (Service-EnMarche); $i++) { Start-Sleep -Milliseconds 500 }
    if (Service-EnMarche) { Stop-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' -ErrorAction SilentlyContinue }
  }
  foreach ($p in @(Processus-NetCarto)) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  for ($i = 0; $i -lt 20 -and @(Processus-NetCarto).Count; $i++) { Start-Sleep -Milliseconds 500 }
  Remove-Item -LiteralPath (Join-Path $NetCarto.Journal 'arret.demande') -Force -ErrorAction SilentlyContinue
}

# Attend que le serveur réponde. S'arrête tôt si le service a renoncé (le serveur ne démarre pas).
function Attendre-Sante([int]$secondes = 60) {
  $debut = Get-Date; $fin = $debut.AddSeconds($secondes)
  while ((Get-Date) -lt $fin) {
    if ((Lancer-NetCarto @('sante')).Code -eq 0) { return $true }
    # Laisse à Windows le temps de lancer la tâche avant de conclure qu'elle s'est arrêtée
    if (((Get-Date) - $debut).TotalSeconds -gt 10 -and -not (Service-EnMarche)) { Start-Sleep -Seconds 2; if (-not (Service-EnMarche)) { return $false } }
    Start-Sleep -Seconds 1
  }
  return $false
}

function Dernieres-Lignes([int]$nombre = 20) {
  $fichier = Join-Path $NetCarto.Journal 'netcarto.log'
  if (Test-Path -LiteralPath $fichier) { return @(Get-Content -LiteralPath $fichier -Encoding UTF8 -Tail $nombre) }
  return @()
}

# Port écrit dans les réglages (8443 si la ligne manque)
function Port-DesReglages {
  if (Test-Path -LiteralPath $NetCarto.Reglages) {
    # Le port de la rubrique [serveur], pas celui d'une autre (le courriel a aussi une ligne « port »)
    $rubrique = ''
    foreach ($ligne in [IO.File]::ReadAllLines($NetCarto.Reglages, [Text.Encoding]::UTF8)) {
      if ($ligne -match '^\s*\[+\s*([^\]\s]+)') { $rubrique = $Matches[1]; continue }
      if (($rubrique -eq 'serveur' -and $ligne -match '^\s*port\s*=\s*(\d[\d_]*)') -or $ligne -match '^\s*serveur\s*\.\s*port\s*=\s*(\d[\d_]*)') { return [int]($Matches[1] -replace '_', '') }   # 9_000 et « serveur.port = » s'écrivent aussi
    }
  }
  return $NetCarto.PortParDefaut
}

# --- Pare-feu : le port, pour les réseaux « domaine » et « privé » seulement, et pour le seul Node.js de NetCarto ---
# Les règles de NetCarto : celles qui portent son nom ET visent son Node.js. Une règle du même nom posée pour un autre programme n'est pas à lui.
function Regles-NetCarto {
  return @(Get-NetFirewallRule -DisplayName $NetCarto.Regle -ErrorAction SilentlyContinue | Where-Object {
    $programme = [string]($_ | Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue).Program
    [Environment]::ExpandEnvironmentVariables($programme) -ieq $NetCarto.Noeud
  })
}
function Fermer-PareFeu {
  try { Regles-NetCarto | Remove-NetFirewallRule -ErrorAction SilentlyContinue } catch { }
}
# Une règle de NetCarto déjà là est gardée telle quelle : seul son port suit. Ce qu'un administrateur y a réglé
# (adresses autorisées, profils, règle désactivée) survit donc à une mise à jour et à un changement de port.
function Ouvrir-PareFeu([int]$port) {
  try {
    $regles = @(Regles-NetCarto)
    if ($regles.Count -eq 1) {
      if ([string]($regles[0] | Get-NetFirewallPortFilter).LocalPort -ne [string]$port) { $regles[0] | Set-NetFirewallRule -LocalPort $port }
      return $true
    }
    Fermer-PareFeu
    New-NetFirewallRule -DisplayName $NetCarto.Regle -Description 'Accès à NetCarto depuis le réseau interne (réseaux de domaine et privés).' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -Profile Domain, Private -Program $NetCarto.Noeud | Out-Null
    return $true
  } catch { return $false }
}

# Après un changement de port dans les réglages : la règle suit. Renvoie la phrase à afficher, ou rien s'il n'y a rien à dire.
# Sans règle (installation faite avec -SansPareFeu, ou règle retirée à la main), on n'en crée pas : c'était un choix.
function Accorder-PareFeu {
  $regle = Regles-NetCarto | Select-Object -First 1
  if (-not $regle) { return $null }
  $port = Port-DesReglages
  $actuel = [string]($regle | Get-NetFirewallPortFilter).LocalPort
  if ($actuel -eq [string]$port) { return $null }
  if (Ouvrir-PareFeu $port) { return "Pare-feu : la règle « $($NetCarto.Regle) » suit le nouveau port ($actuel → $port)." }
  return "Pare-feu : la règle « $($NetCarto.Regle) » n'a pas pu être mise à jour. Elle ouvre toujours le port $actuel : ouvrez le port $port (TCP, entrant) pour votre réseau interne."
}
# Ce que le pare-feu laisse entrer, en une phrase, pour la commande « etat »
function Etat-PareFeu {
  $regle = Regles-NetCarto | Select-Object -First 1
  if (-not $regle) { return "Pare-feu : aucune règle « $($NetCarto.Regle) ». NetCarto ne s'ouvre que depuis cette machine, sauf si vous avez ouvert le port vous-même." }
  $actuel = [string]($regle | Get-NetFirewallPortFilter).LocalPort; $port = Port-DesReglages
  if ($actuel -ne [string]$port) { return "Pare-feu : la règle ouvre le port $actuel, mais NetCarto est réglé sur le port $port. Lancez : netcarto.cmd redemarrer" }
  return (Phrase-PareFeu $regle $actuel)
}
# Ce que la règle fait vraiment : un administrateur a pu la désactiver ou changer ses profils, et ce réglage est gardé
function Phrase-PareFeu($regle, [string]$port) {
  if ([string]$regle.Enabled -ne 'True') { return "Pare-feu : la règle « $($NetCarto.Regle) » existe mais elle est désactivée. NetCarto ne s'ouvre que depuis cette machine tant qu'elle l'est." }
  if ([int]$regle.Profile -eq 3) { return "Pare-feu : port $port ouvert aux réseaux de domaine et privés (règle « $($NetCarto.Regle) »)." }
  return "Pare-feu : port $port ouvert par la règle « $($NetCarto.Regle) », pour les profils : $($regle.Profile)."
}

# Ce qui retient déjà un port sans y écouter : un site d'IIS arrêté, une réservation d'adresse ou un certificat posés dans Windows (http.sys).
# Lecture seule : rien n'est modifié dans IIS ni dans Windows. Une phrase par cas, rien si le port est libre de toute réservation.
function Reservations-DuPort([int]$port) {
  $dits = @()
  try {
    $iis = Join-Path $env:windir 'System32\inetsrv\config\applicationHost.config'
    if (Test-Path -LiteralPath $iis -PathType Leaf) {
      if ([IO.File]::ReadAllText($iis) -match ('bindingInformation="[^"]*:' + $port + ':[^"]*"')) { $dits += "un site d'IIS est lié au port $port (même arrêté, il voudra ce port à son démarrage)" }
    }
  } catch { }
  try {
    $r = Lancer-Programme 'netsh.exe' @('http', 'show', 'urlacl')
    if ($r.Code -eq 0 -and $r.Sortie -match ('https?://[^/\s]*:' + $port + '/')) { $dits += "une adresse est réservée sur le port $port dans Windows (netsh http show urlacl)" }
    $r = Lancer-Programme 'netsh.exe' @('http', 'show', 'sslcert')
    if ($r.Code -eq 0 -and $r.Sortie -match ('(?m):\s*\S*[:\]]' + $port + '\s*$')) { $dits += "un certificat est attaché au port $port dans Windows (netsh http show sslcert)" }
  } catch { }
  return $dits
}

# Vrai si ce dossier appartient au système, au groupe d'administration ou à la personne qui installe.
# Tout compte peut créer un dossier dans ProgramData avant l'installation et en rester propriétaire : un tel dossier n'est jamais adopté.
function Proprietaire-Sur([string]$dossier) {
  $proprietaire = (Get-Acl -LiteralPath $dossier).GetOwner([Security.Principal.SecurityIdentifier]).Value
  return ($proprietaire -in @('S-1-5-18', 'S-1-5-32-544', [Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
}

# Variables définies pour toute la machine que le Node.js de NetCarto lirait : un autre produit a pu les poser pour lui-même
function Variables-Genantes {
  return @('NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED' | Where-Object { [Environment]::GetEnvironmentVariable($_, 'Machine') })
}

# --- « Programmes et fonctionnalités » ---
function Inscrire-Programme([string]$version) {
  New-Item -Path $NetCarto.Registre -Force | Out-Null
  $desinstaller = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{0}"' -f (Join-Path $NetCarto.Programme 'installation\windows\desinstaller.ps1')
  $taille = [int]((Get-ChildItem -LiteralPath $NetCarto.Programme -Recurse -File -Force | Measure-Object -Property Length -Sum).Sum / 1KB)
  Set-ItemProperty -Path $NetCarto.Registre -Name DisplayName -Value 'NetCarto'
  Set-ItemProperty -Path $NetCarto.Registre -Name DisplayVersion -Value $version
  Set-ItemProperty -Path $NetCarto.Registre -Name Publisher -Value 'NetCarto'
  Set-ItemProperty -Path $NetCarto.Registre -Name InstallLocation -Value $NetCarto.Programme
  Set-ItemProperty -Path $NetCarto.Registre -Name UninstallString -Value $desinstaller
  Set-ItemProperty -Path $NetCarto.Registre -Name EstimatedSize -Value $taille -Type DWord
  Set-ItemProperty -Path $NetCarto.Registre -Name NoModify -Value 1 -Type DWord
  Set-ItemProperty -Path $NetCarto.Registre -Name NoRepair -Value 1 -Type DWord
  if (Test-Path -LiteralPath $NetCarto.Icone) { Set-ItemProperty -Path $NetCarto.Registre -Name DisplayIcon -Value $NetCarto.Icone }
}
# La fiche n'est retirée que si elle désigne le dossier de NetCarto
function Desinscrire-Programme {
  if (-not (Test-Path -LiteralPath $NetCarto.Registre)) { return }
  $lieu = [string](Get-ItemProperty -LiteralPath $NetCarto.Registre -ErrorAction SilentlyContinue | ForEach-Object { if ($_.PSObject.Properties['InstallLocation']) { $_.InstallLocation } })
  if ($lieu -ieq $NetCarto.Programme) { Remove-Item -LiteralPath $NetCarto.Registre -Force }
}

# --- Menu Démarrer ---
# NetCarto est un service, sans fenêtre : sans raccourci, chercher « NetCarto » dans le menu Démarrer ne trouvait que le fichier d'installation.
# Le raccourci ouvre l'adresse de NetCarto dans le navigateur par défaut. Il suit le port des réglages.
# Un raccourci qui ne se crée pas ne fait pas échouer l'installation : la fonction rend alors un message, sinon rien.
# Le nom complet de la machine, celui que porte le certificat : COMPUTERNAME est coupé à quinze caractères
function Adresse-Locale([int]$port) {
  $nom = $env:COMPUTERNAME
  try { $n = [Net.Dns]::GetHostName(); if ($n) { $nom = $n } } catch { }
  return "https://$($nom.ToLowerInvariant()):$port"
}
function Poser-Raccourci([int]$port) {
  try {
    $dossier = Split-Path -Parent $NetCarto.Raccourci
    if (-not (Test-Path -LiteralPath $dossier)) { New-Item -ItemType Directory -Path $dossier -Force | Out-Null }
    $lien = (New-Object -ComObject WScript.Shell).CreateShortcut($NetCarto.Raccourci)
    $lien.TargetPath = Join-Path $env:SystemRoot 'explorer.exe'
    $lien.Arguments = Adresse-Locale $port
    $lien.Description = 'Ouvrir NetCarto dans le navigateur'
    if (Test-Path -LiteralPath $NetCarto.Icone) { $lien.IconLocation = "$($NetCarto.Icone),0" }
    $lien.Save()
    return $null
  } catch { return "Raccourci du menu Démarrer non créé : $($_.Exception.Message)" }
}
function Retirer-Raccourci {
  if (Test-Path -LiteralPath $NetCarto.Raccourci) { Remove-Item -LiteralPath $NetCarto.Raccourci -Force -ErrorAction SilentlyContinue }
}

# Dossier des données : le système (S-1-5-18), le groupe d'administration (S-1-5-32-544) et le compte du service, personne d'autre.
# Les droits hérités du dossier parent (lecture pour tous les utilisateurs) sont retirés : la base contient les comptes.
# Le compte du service LIT ses réglages, ses secrets et un certificat fourni ; il n'ÉCRIT que là où le serveur écrit : « donnees »
# (base, sauvegardes, certificat créé par NetCarto) et « journal ». Un serveur détourné ne peut donc pas réécrire ses propres réglages.
function Proteger-Donnees {
  $r = Lancer-Programme 'icacls.exe' @($NetCarto.Donnees, '/setowner', '*S-1-5-32-544')
  if ($r.Code -ne 0) { Echec "le propriétaire du dossier $($NetCarto.Donnees) n'a pas pu être réglé : $($r.Sortie)" }
  $r = Lancer-Programme 'icacls.exe' @($NetCarto.Donnees, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-19:(OI)(CI)RX')
  if ($r.Code -ne 0) { Echec "les droits du dossier $($NetCarto.Donnees) n'ont pas pu être réglés : $($r.Sortie)" }
  foreach ($d in @($NetCarto.Base, $NetCarto.Journal)) {
    $r = Lancer-Programme 'icacls.exe' @($d, '/grant:r', '*S-1-5-19:(OI)(CI)M')
    if ($r.Code -ne 0) { Echec "les droits du dossier $d n'ont pas pu être réglés : $($r.Sortie)" }
  }
}
