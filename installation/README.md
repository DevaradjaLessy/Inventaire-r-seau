# Installer NetCarto

Deux façons d'installer NetCarto sur un serveur Linux, et une façon de l'essayer sur son poste. Pour un serveur, dans les deux cas :

| Quoi | Où |
|---|---|
| Base de données, sauvegardes, certificat HTTPS | `/var/lib/netcarto` |
| Réglages | `/etc/netcarto/netcarto.toml` |
| Adresse | `https://<adresse-du-serveur>:8443` |

Le fichier de réglages est créé à la première installation, puis n'est plus jamais écrasé.

## Essayer sur son poste

Pour voir le logiciel complet (comptes, administration, sauvegardes) sur un poste Windows, macOS ou Linux, sans installer de serveur. Il faut seulement Docker : Docker Desktop sous Windows et macOS.

1. Récupérez le dépôt : sur sa page GitHub, bouton **Code**, puis **Download ZIP**, et décompressez l'archive.
2. Ouvrez un terminal dans le dossier décompressé, celui qui contient `docker-compose.essai.yml`.
3. Lancez NetCarto. La première fois, l'image est construite : comptez quelques minutes.

```bash
docker compose -f docker-compose.essai.yml up -d
```

   Au tout premier lancement, Docker affiche `pull access denied for netcarto` : c'est normal. Il cherche l'image en ligne, ne la trouve pas, puis la construit. Aucun compte Docker n'est nécessaire.

   Si la construction échoue sur un téléchargement (`SELF_SIGNED_CERT_IN_CHAIN`, `certificate`), votre réseau passe par un proxy qui inspecte le HTTPS : voyez « Derrière un proxy d'entreprise », plus bas.

4. Affichez le journal : il donne le **code d'initialisation**, de la forme `XXXX-XXXX-XXXX`.

```bash
docker compose -f docker-compose.essai.yml logs netcarto
```

5. Ouvrez `https://127.0.0.1:8443`, acceptez l'avertissement du navigateur (certificat auto-signé), puis créez le compte administrateur avec ce code.

| Pour… | Commande |
|---|---|
| Arrêter, en gardant les données | `docker compose -f docker-compose.essai.yml down` |
| Arrêter et tout effacer | `docker compose -f docker-compose.essai.yml down --volumes` |
| Relancer après une mise à jour du dépôt | `docker compose -f docker-compose.essai.yml up -d --build` |

Ce fichier d'essai lance le même conteneur que l'installation ci-dessous, avec les mêmes protections. Deux différences : la base et les réglages vont dans des volumes de Docker, et non dans `/var/lib/netcarto` et `/etc/netcarto`, qui n'existent pas sur un poste Windows ; et la base démarre remplie du **jeu de démonstration fictif**, pour avoir tout de suite quelque chose à regarder. Le port 8443 n'est ouvert qu'au poste lui-même (`127.0.0.1`) : les autres machines du réseau ne peuvent pas atteindre l'essai.

## Avec Docker

Il faut Docker avec le module Compose (`docker compose version`).

Depuis la racine du dépôt :

```bash
docker compose up -d
```

La première fois, l'image est construite (quelques minutes). Affichez ensuite le journal :

```bash
docker compose logs netcarto
```

Il contient le **code d'initialisation**, de la forme `XXXX-XXXX-XXXX`. Ouvrez `https://<adresse-du-serveur>:8443`, acceptez l'avertissement du navigateur (certificat auto-signé), puis créez le compte administrateur avec ce code.

La base d'une installation neuve est vide. L'écran d'accueil propose alors à l'administrateur de créer son premier site, ou de charger la démonstration pour découvrir l'outil ; elle s'efface ensuite par *Réinitialiser*, puis *Base vide*.

### Commandes utiles

Créer un compte, ou retrouver l'accès (le mot de passe est demandé au clavier) :

```bash
docker compose exec netcarto netcarto compte alice --role administrateur
```

Sauvegarde immédiate, puis liste des sauvegardes :

```bash
docker compose exec netcarto netcarto sauvegarde
```

```bash
docker compose exec netcarto netcarto sauvegardes
```

Restaurer toute la base (comptes compris) : le serveur doit être arrêté. La commande le vérifie et refuse sinon ; après un arrêt brutal, attendez 90 secondes (ou ajoutez `--forcer` si vous êtes certain que rien ne tourne).

```bash
docker compose stop
```

```bash
docker compose run --rm netcarto restaurer netcarto-2026-01-15_023000-auto.sqlite
```

```bash
docker compose start
```

Après une modification de `/etc/netcarto/netcarto.toml` :

```bash
docker compose restart
```

### Mettre à jour

Récupérez la nouvelle version du dépôt, puis :

```bash
docker compose up -d --build
```

Les données et les réglages restent en place. Si la nouvelle version modifie la base, une sauvegarde « avant mise à jour » est faite automatiquement. Les notes de version (`VERSIONS.md`) disent ce qui change.

Avant de mettre à jour, gardez de quoi revenir en arrière : une sauvegarde, et l'image en service sous un autre nom.

```bash
docker compose exec netcarto netcarto sauvegarde
```

```bash
docker tag netcarto:latest netcarto:precedente
```

**Revenir à la version précédente.** Remettez l'ancienne image en service :

```bash
docker tag netcarto:precedente netcarto:latest
```

```bash
docker compose up -d
```

Si la version que vous quittez avait modifié la base (ses notes de version le disent), l'ancienne refuse de démarrer et nomme la sauvegarde « avant-migration » à remettre : arrêtez le service, restaurez-la comme indiqué plus haut, puis relancez. `docker inspect netcarto:latest` et la première ligne du journal donnent le numéro de la version en service.

### Désinstaller

```bash
docker compose down --rmi local
```

Cette commande retire le conteneur et l'image. Elle ne touche ni à `/var/lib/netcarto` ni à `/etc/netcarto` : supprimez ces deux dossiers vous-même si vous ne voulez rien garder.

### À savoir

- **Compte du service.** Le conteneur démarre en root, le temps de préparer les deux dossiers, puis le serveur tourne sous le compte `netcarto` (numéro 10001), sans privilège. Le système de fichiers du conteneur est en lecture seule.
- **Nom dans le certificat.** Pour que le certificat auto-signé porte le nom ou l'adresse que vos collègues utilisent, renseignez `noms` dans la section `[https]` des réglages, puis redémarrez. Vous pouvez aussi fournir votre propre certificat (`certificat` et `cle`).
- **Fuseau horaire.** La variable `TZ` de `docker-compose.yml` fixe l'heure locale, donc l'heure de la sauvegarde automatique.
- **Secrets de supervision.** Les jetons PRTG et communautés SNMP ne s'écrivent ni dans les réglages ni dans `docker-compose.yml` : mettez-les dans un fichier `.env` à côté de `docker-compose.yml`, et décommentez les lignes correspondantes de la section `environment`.
- **Adresse des postes.** NetCarto limite les échecs de connexion par adresse (20 en 10 minutes). Vérifiez que chaque poste garde bien la sienne : après un mot de passe faux tapé depuis un autre poste, la ligne `SECURITE echec_connexion … adresse=…` du journal doit porter l'adresse de ce poste. Si tous les postes y portent la même adresse (celle de Docker, ce qui peut arriver avec Docker Desktop sous Windows ou macOS), la limite vaudrait pour toute l'équipe à la fois : relevez alors `tentativesParAdresse` dans les réglages. Depuis la machine qui héberge le conteneur, voir l'adresse de la passerelle Docker est normal.
- **Journal.** `docker compose logs -t netcarto` donne la date de chaque ligne. Le journal du conteneur est borné à cinq fichiers de 10 Mo ; le conteneur lui-même, à 2 Go de mémoire et 256 processus.
- **Certificat auto-signé expiré.** NetCarto le refait seul au démarrage, pour 825 jours, et le dit dans le journal ; les navigateurs demandent alors de l'accepter de nouveau. Un certificat que vous avez fourni n'est jamais touché.

### Derrière un proxy d'entreprise

Un proxy qui inspecte le HTTPS remplace les certificats des sites : la construction de l'image échoue alors sur un téléchargement (`SELF_SIGNED_CERT_IN_CHAIN`). Donnez à Docker le certificat de l'autorité de votre proxy (un fichier `ca.crt`, à demander à votre service informatique) :

```bash
docker build --secret id=ca,src=ca.crt --build-arg HTTPS_PROXY=http://proxy.exemple.interne:3128 -t netcarto:latest -f installation/docker/Dockerfile .
```

L'image est construite sous le nom que Compose attend. Lancez ensuite NetCarto **sans** `--build` :

```bash
docker compose up -d
```

Pour l'essai sur un poste, la seconde commande devient `docker compose -f docker-compose.essai.yml up -d`. Le certificat ne reste pas dans l'image : il ne sert que pendant la construction.

## Sur Debian ou Ubuntu, sans Docker

Il faut un accès root, systemd, et un accès à Internet pendant l'installation (sinon, voir « Sans accès à Internet »). NetCarto installe son propre Node.js dans `/opt/netcarto` : celui du système, s'il existe, n'est pas modifié.

Depuis la racine du dépôt :

```bash
sudo installation/linux/installer.sh
```

Le script :

1. télécharge Node.js 26 sur nodejs.org et vérifie sa somme de contrôle ;
2. copie le programme dans `/opt/netcarto` (modifiable par root seulement) ;
3. crée le compte système `netcarto`, sans privilège ni interpréteur de commandes ;
4. pose les réglages par défaut dans `/etc/netcarto/netcarto.toml`, s'ils n'existent pas ;
5. installe et démarre le service systemd `netcarto` ;
6. affiche l'adresse et le **code d'initialisation** pour créer le compte administrateur.

### Commandes utiles

```bash
systemctl status netcarto
```

```bash
journalctl -u netcarto
```

Après une modification de `/etc/netcarto/netcarto.toml` :

```bash
sudo systemctl restart netcarto
```

La commande `netcarto` sert à l'exploitation. Lancée en root, elle passe d'elle-même sous le compte du service :

```bash
sudo netcarto compte alice --role administrateur
```

```bash
sudo netcarto sauvegarde
```

```bash
sudo netcarto sauvegardes
```

Restaurer toute la base (comptes compris) : le serveur doit être arrêté. La commande le vérifie et refuse sinon ; après un arrêt brutal, attendez 90 secondes (ou ajoutez `--forcer` si vous êtes certain que rien ne tourne).

```bash
sudo systemctl stop netcarto
```

```bash
sudo netcarto restaurer netcarto-2026-01-15_023000-auto.sqlite
```

```bash
sudo systemctl start netcarto
```

Les jetons PRTG et communautés SNMP se rangent dans `/etc/netcarto/netcarto.env` (lisible par root seulement), une ligne `NOM=valeur` par secret ; les réglages y renvoient par `"env:NOM"`.

### Mettre à jour

Récupérez la nouvelle version du dépôt, puis :

```bash
sudo installation/linux/mettre-a-jour.sh
```

Une sauvegarde est faite, puis la nouvelle version remplace l'ancienne. **Si elle ne démarre pas, l'ancienne est remise en service automatiquement.** Les réglages ne sont jamais touchés. Les notes de version (`VERSIONS.md`) disent ce qui change, et si la base est modifiée.

**Revenir à la version précédente**, quand la nouvelle démarre mais ne convient pas : gardez le dossier du dépôt de l'ancienne version (ou récupérez-la par son étiquette, `git checkout v0.20.0`), et lancez **son** script de mise à jour. Il remet l'ancien code en service, en quelques secondes :

```bash
sudo /chemin/vers/ancienne-version/installation/linux/mettre-a-jour.sh
```

Si la version que vous quittez avait modifié la base, l'ancienne refuse de démarrer sur ce schéma et nomme la sauvegarde « avant-migration » à remettre :

```bash
sudo systemctl stop netcarto
```

```bash
sudo netcarto restaurer netcarto-AAAA-MM-JJ_HHMMSS-avant-migration-NNN.sqlite
```

```bash
sudo systemctl start netcarto
```

Ce qui a été saisi depuis la mise à jour est alors perdu : c'est le prix d'un retour sur un schéma plus ancien. La première ligne du journal (`journalctl -u netcarto`) donne le numéro de la version en service.

### Désinstaller

Retirer le programme et le service, en gardant les données et les réglages :

```bash
sudo installation/linux/desinstaller.sh
```

Tout retirer, base et sauvegardes comprises (le script demande de taper `SUPPRIMER`) :

```bash
sudo installation/linux/desinstaller.sh --tout
```

Le script ne supprime un dossier que s'il s'agit bien de l'un des trois dossiers de NetCarto, qu'il n'est pas un lien vers un autre emplacement, et qu'il contient son fichier témoin. Dans le doute, il refuse et le dit.

### Sans accès à Internet

Sur un poste relié à Internet : récupérez le dépôt, lancez `npm ci --omit=dev` dans `serveur/` puis dans `connecteurs/`, et téléchargez l'archive `node-v26.x.y-linux-x64.tar.gz` sur `https://nodejs.org/dist/latest-v26.x/`. Il faut Node.js 26.15.0 ou plus récent : une archive plus ancienne est refusée, car elle porte des failles corrigées depuis. Node.js 26 a aussi besoin du paquet système `libatomic1`, absent d'une installation minimale : avec Internet le script l'installe ; sans Internet, il s'arrête en le demandant (sur un poste relié de même système : `apt-get download libatomic1`, puis `dpkg -i` sur le serveur). Recopiez le tout sur le serveur, puis :

```bash
sudo installation/linux/installer.sh --hors-ligne --node /chemin/vers/node-v26.x.y-linux-x64.tar.gz
```

Pour être sûr que l'archive est bien celle publiée par Node.js, donnez sa somme de contrôle, lue dans le fichier `SHASUMS256.txt` du même dossier de nodejs.org :

```bash
sudo installation/linux/installer.sh --hors-ligne --node /chemin/vers/node-v26.x.y-linux-x64.tar.gz --somme <somme SHA-256>
```

Si l'archive ne correspond pas, l'installation s'arrête avant toute écriture. Sans `--somme`, le script affiche la somme de l'archive : comparez-la vous-même.

Les mêmes options valent pour `mettre-a-jour.sh`.

### À savoir

- **Cloisonnement.** Le service ne peut écrire que dans `/var/lib/netcarto` ; le reste du système lui est en lecture seule, il n'a aucun privilège, ses appels système sont limités à ceux d'un service ordinaire et il ne voit que ses propres processus (voir `installation/linux/netcarto.service`).
- **Pare-feu.** Si `ufw` est actif, ouvrez le port : `sudo ufw allow 8443/tcp`.
- **Autres systèmes Linux.** Le script refuse de s'exécuter ailleurs que sur Debian ou Ubuntu : utilisez Docker.

## Tests

Les essais construisent un vrai conteneur : l'image Docker d'une part, une Debian 12 avec systemd d'autre part, où l'installation, la mise à jour, le retour arrière et la désinstallation sont déroulés pour de bon. Ils sont ignorés si Docker n'est pas disponible.

```bash
node --test --test-concurrency=1 "installation/tests/*.test.js"
```
