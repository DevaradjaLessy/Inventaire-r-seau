# Fonctions communes aux scripts d'installation Linux de NetCarto (Debian et Ubuntu).
# Ce fichier est lu par installer.sh, mettre-a-jour.sh et desinstaller.sh ; il ne se lance pas seul.

APP=/opt/netcarto
DONNEES=/var/lib/netcarto
REGLAGES=/etc/netcarto
FICHIER_REGLAGES="$REGLAGES/netcarto.toml"
FICHIER_SECRETS="$REGLAGES/netcarto.env"
UNITE=/etc/systemd/system/netcarto.service
COMMANDE=/usr/local/bin/netcarto
COMPTE=netcarto
PORT_PAR_DEFAUT=8443
TEMOIN=.installation-netcarto      # fichier posé dans /opt/netcarto : prouve que le dossier est bien celui de NetCarto
NODE_BRANCHE=latest-v26.x          # la dernière version de la branche 26 est téléchargée (branche maintenue jusqu'en avril 2029)
# Version minimale acceptée : la dernière version de sécurité connue de la branche 26. À relever quand Node.js publie une version
# de sécurité (les package.json, leurs fichiers de verrouillage, l'image Docker, les tests GitHub et les guides disent la même
# chose : un essai le vérifie). Changer de branche se fait ici aussi, avant la fin de maintenance de celle-ci.
NODE_MINIMUM=26.15.0

dire()   { printf '%s\n' "$*"; }
etape()  { printf '\n== %s\n' "$*"; }
echec()  { printf 'ERREUR : %s\n' "$*" >&2; exit 1; }

exiger_root() { [ "$(id -u)" = "0" ] || echec "ce script doit être lancé en root (sudo)."; }

exiger_debian() {
  [ -r /etc/os-release ] || echec "système non reconnu (fichier /etc/os-release absent)."
  # shellcheck disable=SC1091
  . /etc/os-release
  case " ${ID:-} ${ID_LIKE:-} " in
    *" debian "*|*" ubuntu "*) ;;
    *) echec "ce script est prévu pour Debian et Ubuntu (système détecté : ${PRETTY_NAME:-inconnu}). Utilisez Docker sur les autres systèmes." ;;
  esac
  command -v systemctl >/dev/null 2>&1 || echec "systemd est nécessaire (commande systemctl introuvable)."
}

# Supprime un dossier de NetCarto, et seulement cela.
#   $1 : dossier à supprimer        $2 : fichier témoin qui doit s'y trouver
# Refuse tout chemin qui n'est pas dans la liste, tout lien symbolique, et tout dossier sans son témoin :
# une variable vide ou un chemin modifié par erreur ne peut donc jamais effacer autre chose.
supprimer_dossier() {
  local dossier="${1:-}" temoin="${2:-}"
  case "$dossier" in
    /opt/netcarto|/opt/netcarto.nouveau|/opt/netcarto.ancien|/var/lib/netcarto|/etc/netcarto) ;;
    *) dire "Refus de supprimer « $dossier » : ce n'est pas un dossier de NetCarto." >&2; return 1 ;;
  esac
  [ -n "$temoin" ] || { dire "Refus de supprimer « $dossier » : aucun fichier témoin indiqué." >&2; return 1; }
  [ -e "$dossier" ] || [ -L "$dossier" ] || return 0
  if [ -L "$dossier" ] || [ "$(readlink -f -- "$dossier")" != "$dossier" ]; then
    dire "Refus de supprimer « $dossier » : c'est un lien vers un autre emplacement." >&2; return 1
  fi
  [ -d "$dossier" ] || { dire "Refus de supprimer « $dossier » : ce n'est pas un dossier." >&2; return 1; }
  if [ ! -e "$dossier/$temoin" ]; then
    dire "Refus de supprimer « $dossier » : le fichier « $temoin » n'y est pas. Ce dossier ne semble pas être celui de NetCarto." >&2; return 1
  fi
  rm -rf --one-file-system -- "$dossier"
}

# Télécharge l'archive Node.js de la branche voulue dans le dossier $1 et vérifie sa somme de contrôle.
# Écrit le nom du fichier téléchargé sur la sortie standard.
telecharger_node() {
  local dossier="$1" archi="$2" sommes archive
  sommes="$(curl --proto '=https' --tlsv1.2 -fsSL "https://nodejs.org/dist/$NODE_BRANCHE/SHASUMS256.txt")" || { dire "téléchargement impossible depuis nodejs.org (accès à Internet nécessaire, ou option --node)." >&2; return 1; }
  archive="$(printf '%s\n' "$sommes" | awk -v a="linux-$archi.tar.gz" '$2 ~ a"$" { print $2 }' | head -n 1)"
  [ -n "$archive" ] || { dire "archive Node.js introuvable pour linux-$archi." >&2; return 1; }
  curl --proto '=https' --tlsv1.2 -fsSL -o "$dossier/$archive" "https://nodejs.org/dist/$NODE_BRANCHE/$archive" || { dire "téléchargement de $archive impossible." >&2; return 1; }
  (cd "$dossier" && printf '%s\n' "$sommes" | grep " $archive\$" | sha256sum -c --quiet - >&2) || { dire "l'archive Node.js téléchargée ne correspond pas à sa somme de contrôle." >&2; rm -f -- "$dossier/$archive"; return 1; }
  printf '%s\n' "$archive"
}

# Vérifie la somme de contrôle SHA-256 ($2) du fichier $1
somme_correcte() {
  local fichier="$1" attendue
  attendue="$(printf '%s' "$2" | tr 'A-F' 'a-f')"
  [[ "$attendue" =~ ^[0-9a-f]{64}$ ]] || return 1
  [ "$(sha256sum -- "$fichier" | awk '{ print $1 }')" = "$attendue" ]
}

# Vrai si la version $1 (« 26.15.0 ») est au moins NODE_MINIMUM. Une valeur qui n'a pas cette forme est refusée.
version_node_suffisante() {
  local v="${1:-}" a b c x y z
  [[ "$v" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)$ ]] || return 1
  a=${BASH_REMATCH[1]}; b=${BASH_REMATCH[2]}; c=${BASH_REMATCH[3]}
  IFS=. read -r x y z <<< "$NODE_MINIMUM"
  (( a > x )) && return 0
  (( a < x )) && return 1
  (( b > y )) && return 0
  (( b < y )) && return 1
  (( c >= z ))
}
# Vrai si le programme Node.js $1 convient
# Node.js 26 a besoin de la bibliothèque libatomic (paquet « libatomic1 »), qu'une Debian ou une Ubuntu minimale n'a pas
libatomic_presente() {
  ldconfig -p 2>/dev/null | grep -q 'libatomic\.so\.1' && return 0
  ls /usr/lib/*/libatomic.so.1 /lib/*/libatomic.so.1 >/dev/null 2>&1
}
node_convenable() {
  version_node_suffisante "$("$1" -p 'process.versions.node' 2>/dev/null)"
}

# Le service est-il connu de systemd ? En marche ?
service_installe() { [ -f "$UNITE" ]; }
service_actif()    { systemctl is-active --quiet netcarto 2>/dev/null; }

# Attend que le serveur réponde (30 secondes au plus)
attendre_sante() {
  local i
  for i in $(seq 1 30); do
    if "$COMMANDE" sante >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  return 1
}

# Port écrit dans les réglages : celui de la rubrique [serveur], pas celui d'une autre (le courriel a aussi une ligne « port »). Rien si la ligne manque.
port_des_reglages() {
  # Les réglages se lisent comme le serveur les lit : retrait, tabulations, « [ serveur ] » et séparateur de milliers (9_000) sont admis
  local lu
  lu="$(sed -n '/^[[:space:]]*\[[[:space:]]*serveur[[:space:]]*\]/,/^[[:space:]]*\[/ s/^[[:space:]]*port[[:space:]]*=[[:space:]]*\([0-9][0-9_]*\).*/\1/p' "$1" | head -n 1)"
  # Écriture sans rubrique : « serveur.port = 9000 »
  [ -n "$lu" ] || lu="$(sed -n 's/^[[:space:]]*serveur[[:space:]]*\.[[:space:]]*port[[:space:]]*=[[:space:]]*\([0-9][0-9_]*\).*/\1/p' "$1" | head -n 1)"
  printf '%s\n' "$lu" | tr -d '_'
}

# Programme qui écoute déjà sur un port TCP : son nom sur la sortie, et code 0. Code 1 si aucun programme n'y écoute.
# Lecture seule. Sans la commande « ss », un essai de connexion sur cette machine dit seulement que le port répond.
occupant_du_port() {
  local port="$1" ligne nom
  if command -v ss >/dev/null 2>&1; then
    ligne="$(ss -Hltnp 2>/dev/null | awk -v fin=":$port" '{ n = length($4) - length(fin); if (n >= 0 && substr($4, n + 1) == fin) { print; exit } }')"
    [ -n "$ligne" ] || return 1
    nom="$(printf '%s\n' "$ligne" | sed -n 's/.*users:(("\([^"]*\)".*/\1/p')"
    printf '%s\n' "${nom:-inconnu}"
    return 0
  fi
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then printf 'inconnu\n'; return 0; fi
  return 1
}
