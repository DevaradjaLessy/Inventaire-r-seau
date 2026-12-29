# Commande « netcarto » d'une installation Windows : état, démarrage, arrêt, journal, et les commandes du serveur
# (compte, sauvegarde, sauvegardes, restaurer, sante) avec les réglages de l'installation.
# À lancer dans une invite de commandes ouverte en tant qu'administrateur : le dossier des données est fermé aux autres comptes.
. (Join-Path $PSScriptRoot 'commun.ps1')

$AIDE = @"
NetCarto — exploitation (invite de commandes ouverte en tant qu'administrateur)
  netcarto etat                         le service est-il en marche ? le serveur répond-il ?
  netcarto demarrer | arreter | redemarrer
  netcarto journal [lignes]             dernières lignes du journal (40 par défaut)
  netcarto compte <identifiant>         crée un compte administrateur, ou change son mot de passe et le déverrouille
  netcarto sauvegarde                   copie immédiate de la base (le serveur peut rester en marche)
  netcarto sauvegardes                  liste des sauvegardes
  netcarto restaurer <sauvegarde>       remplace toute la base par une sauvegarde (arrêtez d'abord : netcarto arreter)
  netcarto sante                        code de retour 0 si le serveur répond, 1 sinon
Réglages : $($NetCarto.Reglages)
Journal  : $(Join-Path $NetCarto.Journal 'netcarto.log')
"@

function Demarrer-EtAttendre {
  Demarrer-Service
  if (Attendre-Sante) { Dire "NetCarto est en marche (port $(Port-DesReglages))."; return 0 }
  Dire "NetCarto ne répond pas. Dernières lignes de son journal :"
  Dernieres-Lignes 20 | ForEach-Object { Dire "    $_" }
  return 1
}

$commande = if ($args.Count) { [string]$args[0] } else { '' }
$code = 0
try {
  if ($commande -in @('', 'aide', '--aide', '-h', '/?')) { Dire $AIDE; exit 0 }
  if (-not (Est-Administrateur)) { Echec "ouvrez une invite de commandes en tant qu'administrateur (clic droit sur « Invite de commandes »), puis relancez cette commande." }
  if (-not (Test-Path -LiteralPath $NetCarto.Noeud)) { Echec "NetCarto n'est pas installé sur cette machine." }
  switch ($commande) {
    'demarrer'   { $code = Demarrer-EtAttendre }
    'arreter'    { Arreter-Service; Dire "NetCarto est arrêté. Il redémarrera avec Windows, ou par : netcarto demarrer" }
    'redemarrer' { Arreter-Service; $code = Demarrer-EtAttendre }
    'etat' {
      if (Service-EnMarche) {
        $s = Lancer-NetCarto @('sante')
        if ($s.Code -eq 0) { Dire $s.Sortie } else { Dire "Le service est lancé, mais le serveur ne répond pas : $($s.Sortie)"; $code = 1 }
      } else { Dire "NetCarto est arrêté."; $code = 1 }
    }
    'journal' {
      $nombre = 40; if ($args.Count -gt 1 -and "$($args[1])" -match '^\d+$') { $nombre = [int]$args[1] }
      Dernieres-Lignes $nombre | ForEach-Object { Dire $_ }
    }
    default {
      # Commandes du serveur lui-même : elles gardent le clavier (mot de passe demandé sans l'afficher) et leur code de retour
      $env:NETCARTO_CONFIG = $NetCarto.Reglages
      & $NetCarto.Noeud $NetCarto.Serveur @args
      $code = $LASTEXITCODE
      # Sans commande, le serveur démarrerait dans cette fenêtre : sous Windows, c'est le rôle du service
    }
  }
} catch { Write-Host "ERREUR : $($_.Exception.Message)"; $code = 1 }
exit $code
