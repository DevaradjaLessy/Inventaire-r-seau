# Désinstalle NetCarto.
#   Desinstaller.cmd          retire le service, le programme, la règle de pare-feu et l'inscription ; GARDE les données et les réglages
#   Desinstaller.cmd -Tout    retire aussi les données, les sauvegardes, les réglages et le journal
#
# Avec -Tout, le script demande de taper SUPPRIMER (ou l'option -Oui, pour un usage dans un script).
# Chaque dossier n'est supprimé que s'il figure dans la liste des dossiers de NetCarto et contient son fichier témoin :
# une erreur de chemin ne peut pas effacer autre chose.
param([switch]$Tout, [switch]$Oui, [switch]$Fenetre)
. (Join-Path $PSScriptRoot 'commun.ps1')

function Desinstaller {
  Exiger-Windows
  # Le script peut être lancé depuis le dossier installé (« Programmes et fonctionnalités ») : on en sort avant de le supprimer
  Set-Location -LiteralPath $env:SystemRoot; [Environment]::CurrentDirectory = $env:SystemRoot
  if ($Tout -and -not $Oui) {
    Dire "Vous allez supprimer DÉFINITIVEMENT la base de NetCarto, ses sauvegardes, ses réglages et son journal :"
    Dire "    $($NetCarto.Donnees)"
    Dire "Copiez d'abord ailleurs les sauvegardes que vous voulez garder ($(Join-Path $NetCarto.Base 'sauvegardes'))."
    if ((Read-Host 'Pour confirmer, tapez SUPPRIMER') -cne 'SUPPRIMER') { Echec "désinstallation annulée : rien n'a été modifié." }
  }

  Etape "Service"
  if (Tache-EstLaNotre (Tache-NetCarto)) {
    Arreter-Service
    Unregister-ScheduledTask -TaskName $NetCarto.Tache -TaskPath '\' -Confirm:$false
    Dire "Tâche planifiée arrêtée et retirée."
  } elseif (Tache-NetCarto) { Arreter-Service; Dire "Une tâche planifiée « $($NetCarto.Tache) » existe, mais elle ne vient pas de NetCarto : elle est laissée telle quelle." }
  else { Arreter-Service; Dire "Aucune tâche planifiée à retirer." }
  Fermer-PareFeu
  Desinscrire-Programme
  Retirer-Raccourci

  Etape "Programme"
  $echecs = 0
  foreach ($dossier in @($NetCarto.Programme, ($NetCarto.Programme + '.nouveau'), ($NetCarto.Programme + '.ancien'))) {
    if (-not (Test-Path -LiteralPath $dossier)) { if ($dossier -eq $NetCarto.Programme) { Dire "$dossier : déjà absent." }; continue }
    try { Supprimer-DossierNetCarto $dossier $NetCarto.Temoin; Dire "$dossier supprimé." } catch { Dire $_.Exception.Message; $echecs++ }
  }

  if ($Tout) {
    Etape "Données, réglages et journal"
    if (Test-Path -LiteralPath $NetCarto.Donnees) {
      try { Supprimer-DossierNetCarto $NetCarto.Donnees $NetCarto.TemoinDonnees; Dire "$($NetCarto.Donnees) supprimé." } catch { Dire $_.Exception.Message; $echecs++ }
    } else { Dire "$($NetCarto.Donnees) : déjà absent." }
  } else {
    Dire ""
    Dire "Les données et les réglages sont gardés : $($NetCarto.Donnees)"
    Dire "Une nouvelle installation les retrouvera. Pour les supprimer aussi : Desinstaller.cmd -Tout"
  }
  if ($echecs) { Echec "la désinstallation est incomplète : voyez les refus ci-dessus." }
  Dire ""
  Dire "NetCarto est désinstallé."
}

$code = 0
try { Exiger-Administrateur $PSCommandPath @($PSBoundParameters.Keys | Where-Object { $_ -ne 'Fenetre' } | ForEach-Object { "-$_" }); Desinstaller }
catch { Write-Host ''; Write-Host "ERREUR : $($_.Exception.Message)"; $code = 1 }
if ($Fenetre) { Write-Host ''; [void](Read-Host 'Appuyez sur Entrée pour fermer cette fenêtre') }
exit $code
