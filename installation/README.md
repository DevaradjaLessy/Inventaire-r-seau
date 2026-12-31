# Installer NetCarto

Trois façons d'installer NetCarto sur un serveur, et deux façons de l'essayer sur son poste.

| Serveur | Comment | Section |
|---|---|---|
| Linux, avec Docker | une image, un fichier `docker-compose.yml` | [Avec Docker](#avec-docker) |
| Debian ou Ubuntu, sans Docker | un script, un service systemd | [Sur Debian ou Ubuntu](#sur-debian-ou-ubuntu-sans-docker) |
| Windows 10, 11 ou Server, sans Docker | une archive à extraire, un double-clic | [Sous Windows](#sous-windows-sans-docker) |

Dans tous les cas, l'équipe ouvre ensuite `https://<adresse-du-serveur>:8443` dans son navigateur : rien n'est à installer sur les postes.

| Quoi | Sous Linux (Docker ou script) | Sous Windows |
|---|---|---|
| Base de données, sauvegardes, certificat HTTPS | `/var/lib/netcarto` | `C:\ProgramData\NetCarto\donnees` |
| Réglages | `/etc/netcarto/netcarto.toml` | `C:\ProgramData\NetCarto\netcarto.toml` |
| Programme | `/opt/netcarto` (script) | `C:\Program Files\NetCarto` |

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

**Le port.** NetCarto écoute sur le port 8443. Pour en choisir un autre à la première installation : `sudo installation/linux/installer.sh --port 9443`. Ensuite, c'est la ligne `port` de `/etc/netcarto/netcarto.toml` qui compte, et le script le dit si l'option est donnée quand même. À une première installation, le port est contrôlé **avant la moindre écriture** : si un autre programme y écoute, l'installation s'arrête et n'a rien modifié. C'est la même règle que sous Windows.

Les mêmes options valent pour `mettre-a-jour.sh`.

### À savoir

- **Cloisonnement.** Le service ne peut écrire que dans `/var/lib/netcarto` ; le reste du système lui est en lecture seule, il n'a aucun privilège, ses appels système sont limités à ceux d'un service ordinaire et il ne voit que ses propres processus (voir `installation/linux/netcarto.service`).
- **Pare-feu.** Si `ufw` est actif, ouvrez le port : `sudo ufw allow 8443/tcp`.
- **Autres systèmes Linux.** Le script refuse de s'exécuter ailleurs que sur Debian ou Ubuntu : utilisez Docker.

## Sous Windows, sans Docker

Pour Windows 10, Windows 11 et Windows Server 2016 et suivants, en 64 bits. Tout tient dans une archive, `NetCarto-windows-<version>.zip` : le programme, ses composants et son propre Node.js. Aucun accès à Internet n'est nécessaire sur la machine, et rien d'autre n'y est installé. Le mode d'emploi complet, `LISEZ-MOI.txt`, est dans l'archive.

**Où trouver l'archive.** Sur la page GitHub du dépôt, rubrique **Releases** : chaque version y porte son archive et sa somme de contrôle (`.sha256`). GitHub la fabrique et l'essaie sur Windows Server avant de la publier (voir « Tests », plus bas).

**En un seul fichier.** La même installation existe en `NetCarto-windows-<version>.exe`, au même endroit. Un double-clic : il s'extrait, puis fait ce que fait `Installer.cmd`. Relancé sur une installation existante, il la met à jour. Il ne permet pas l'essai sans installation, qui demande l'archive.

1. Téléchargez l'archive. Clic droit sur le fichier, **Propriétés**, cochez **Débloquer**, puis **OK**.
2. Extrayez **toute** l'archive dans un dossier (clic droit, **Extraire tout**).

### Essayer sans rien installer

Double-cliquez sur `Essayer.cmd`. Aucun droit d'administrateur n'est demandé et rien n'est installé : NetCarto tourne dans la fenêtre qui s'ouvre, n'écoute que sur ce poste (`https://localhost:8443`) et range tout dans le dossier `essai`, à côté. La fenêtre affiche le code d'initialisation. La fermer arrête NetCarto ; supprimer le dossier efface tout.

### Installer

Double-cliquez sur `Installer.cmd` et acceptez la demande de droits d'administrateur. À la fin, la fenêtre donne l'adresse à ouvrir et le **code d'initialisation**, qui sert à créer le compte administrateur.

| Ce qui est fait | Détail |
|---|---|
| Contrôle de l'archive | chaque fichier est comparé à sa somme de contrôle ; une archive incomplète ou modifiée est refusée avant toute écriture |
| Programme | `C:\Program Files\NetCarto`, modifiable par un administrateur seulement |
| Données | `C:\ProgramData\NetCarto` : réglages, base, sauvegardes, journal. Seuls le système, un administrateur et le compte du service y ont accès. Le service **lit** ses réglages et ses secrets ; il n'**écrit** que dans `donnees` et `journal` |
| Service | tâche planifiée « NetCarto », lancée tout de suite et à chaque démarrage de Windows, sous le compte de service local, sans privilège |
| Pare-feu | règle « NetCarto » : le port est ouvert aux réseaux de domaine et privés, pas aux réseaux publics |
| Menu Démarrer | Raccourci « NetCarto », avec son icône : il ouvre l'adresse du service dans le navigateur, et suit le port après `netcarto.cmd redemarrer`. NetCarto est un service, sans fenêtre : sans ce raccourci, la recherche de Windows ne trouvait rien |
| Désinstallation | NetCarto apparaît dans « Programmes et fonctionnalités », avec son icône |

Options, dans une invite de commandes ouverte en tant qu'administrateur : `Installer.cmd -Port 9443` (un autre port, à la première installation ; ensuite, c'est la ligne `port` des réglages qui compte, et l'installation le dit), `Installer.cmd -SansPareFeu` (ne touche pas au pare-feu).

Pour changer de port plus tard : modifiez `port` dans `netcarto.toml`, puis `netcarto.cmd redemarrer`. La règle de pare-feu suit le nouveau port, et la commande le dit.

### Sur un serveur qui héberge déjà autre chose (IIS et ses sites)

NetCarto n'utilise pas IIS : il apporte son propre serveur web, sur son propre port. Les deux tournent côte à côte.

| Question | Réponse | Vérifié par un essai |
|---|---|---|
| L'installation modifie-t-elle IIS ? | Non : ni sa configuration, ni ses sites, ni ses certificats, ni ses réservations d'adresses. Elle les **lit** seulement, pour savoir si le port est retenu | Oui : état d'IIS comparé avant et après, sites interrogés |
| Ajoute-t-elle quelque chose à Windows ? | Non : ni composant, ni service, ni certificat dans le magasin de Windows, ni variable, ni compte ; aucun redémarrage demandé | Oui : état du serveur comparé avant et après |
| Que laisse-t-elle après désinstallation complète ? | Rien : le serveur revient à son état de départ | Oui |
| Et si le port est pris ? | Le port est contrôlé avant toute modification. L'installation s'arrête, le dit et n'a rien modifié si un programme y écoute (pour un site d'IIS, le programme affiché est « System »), si un site d'IIS y est lié **même arrêté**, si Windows y garde une réservation ou un certificat, ou s'il est réservé par Windows (Hyper-V, conteneurs) | Oui : site en marche, site arrêté, port réservé |
| Et si un autre programme s'appelle déjà « NetCarto » ? | Une tâche planifiée ou une fiche de programme du même nom arrête l'installation ; une règle de pare-feu du même nom est laissée en place. Rien n'est écrasé, ni retiré à la désinstallation | Oui |
| Et si le dossier `ProgramData\NetCarto` existe déjà ? | Il n'est adopté que s'il appartient au système ou à un administrateur, et s'il est celui de NetCarto ou vide. Tout compte peut créer un dossier dans `ProgramData` : sans ce contrôle, il pourrait y poser sa propre base | Oui |
| La règle de pare-feu que j'ai restreinte, ou retirée ? | Gardée telle quelle par les mises à jour et les changements de port : seul le port suit. Une mise à jour ne recrée pas une règle retirée | Oui |
| Que consomme NetCarto au repos ? | Mesuré sur Windows Server 2022 et 2025 : environ 80 Mo de mémoire, pas de processeur, 100 Mo de disque avant les données | Oui : mesure affichée par l'essai |

Ces essais sont dans `installation/tests/windows-cohabitation.test.js` : un IIS réel, trois sites dont un sur le port 8443, sur les machines Windows Server de GitHub.

**Donnez à NetCarto un nom à lui.** Ouvert par le nom du serveur (`https://serveur:8443`), NetCarto partage ce nom avec les autres sites de la machine. Deux conséquences, à connaître sur un serveur partagé :

| Sujet | Ce qui se passe | Ce qu'il faut faire |
|---|---|---|
| `hsts` (rubrique `[https]` des réglages) | Allumé, il demande aux navigateurs de n'ouvrir ce **nom de machine** qu'en HTTPS, pendant un an, tous ports confondus. Avec un certificat reconnu, un autre site servi en HTTP sous le même nom deviendrait injoignable pour quiconque a ouvert NetCarto, même après désinstallation | Il est **éteint par défaut**. Ne l'allumez que si le nom ne sert qu'à NetCarto |
| Session | Le navigateur présente le cookie de session de NetCarto aux autres sites HTTPS du même nom | Un nom dédié (`netcarto.exemple.interne`, inscrit dans le DNS et dans `noms`) règle les deux points |

Pour savoir à l'avance si un programme écoute sur le port : `netstat -ano -p tcp | findstr LISTENING | findstr /c:":8443 "` (aucune ligne : aucun). Regardez aussi les liaisons de vos sites dans IIS : un site arrêté n'écoute pas.

Ce que ces essais ne disent pas : le comportement sous forte charge du serveur, un antivirus d'entreprise, un Windows Server plus ancien que 2022, un redémarrage réel de la machine. Le compte du service (`S-1-5-19`, « Service local ») est un compte de Windows **partagé** : un autre service réglé sur ce même compte aurait les mêmes droits sur les données de NetCarto. Vérifiez ce qui tourne sous ce compte sur un serveur partagé.

### Commandes utiles

Dans une invite de commandes ouverte en tant qu'administrateur :

| Pour… | Commande |
|---|---|
| Savoir si NetCarto répond, et ce que le pare-feu laisse entrer | `"C:\Program Files\NetCarto\netcarto.cmd" etat` |
| Arrêter, démarrer, redémarrer | `netcarto.cmd arreter`, `demarrer`, `redemarrer` |
| Lire le journal | `netcarto.cmd journal` (fichier : `C:\ProgramData\NetCarto\journal\netcarto.log`) |
| Créer un compte ou changer un mot de passe perdu | `netcarto.cmd compte <identifiant>` ; pour un autre rôle : `--role lecture`, `--role technicien` |
| Sauvegarder tout de suite, lister, restaurer | `netcarto.cmd sauvegarde`, `sauvegardes`, `restaurer <sauvegarde>` (arrêtez d'abord) |

Après une modification de `netcarto.toml` : `netcarto.cmd redemarrer`. Un mot de passe de source de supervision ne s'écrit pas dans les réglages : la valeur `"env:NOM"` est lue dans `C:\ProgramData\NetCarto\netcarto.env`, une ligne `NOM=valeur` par secret.

### Mettre à jour

Téléchargez la nouvelle archive, extrayez-la dans un **nouveau** dossier, puis double-cliquez sur `Mettre-a-jour.cmd`. Une sauvegarde est faite, NetCarto est arrêté le temps de remplacer le programme, les données et les réglages sont gardés. Si la nouvelle version ne démarre pas, l'ancienne est remise en service d'elle-même. Rien n'est automatique : NetCarto ne va chercher aucune version sur Internet.

### Désinstaller

`Desinstaller.cmd`, ou « Programmes et fonctionnalités » : le programme, la tâche planifiée et la règle de pare-feu sont retirés, les données sont **gardées**. `Desinstaller.cmd -Tout` supprime aussi les données, les sauvegardes et les réglages, après avoir demandé de taper `SUPPRIMER`.

### À savoir

- **Fichiers non signés.** L'archive et l'installateur `.exe` ne le sont pas. Windows peut afficher « Windows a protégé votre ordinateur » : cliquez sur « Informations complémentaires », puis « Exécuter quand même ». Sur une machine d'entreprise, un antivirus peut refuser un programme qu'il ne connaît pas : voyez avec le service informatique plutôt que de le contourner.
- **Scripts.** Les lanceurs `.cmd` appellent des scripts PowerShell (`programme\installation\windows`), lisibles avant de les lancer. Si une stratégie de l'entreprise interdit tout script non signé, ils ne démarreront pas.
- **Réseau classé « public ».** Sur un tel réseau, le pare-feu garde le port fermé : c'est voulu. L'installation le signale.
- **Pas de service Windows au sens strict.** NetCarto est lancé par le Planificateur de tâches, qui fait partie de Windows : aucun outil supplémentaire n'est installé. Il n'apparaît donc pas dans la console « Services », mais dans le Planificateur de tâches.
- **Journal.** Chaque ligne est datée. Le fichier tourne à 5 Mo ; cinq anciens fichiers sont gardés.
- **Après un arrêt brutal ou un redémarrage de Windows**, NetCarto reprend sans attendre : il voit que le serveur précédent tournait sur cette machine et que son processus a disparu.
- **Ce qui a été essayé.** GitHub essaie l'archive et l'installateur `.exe` sur Windows Server 2022 et 2025, à chaque envoi de code. L'installation complète a aussi été déroulée une fois sous Windows 11 et dans une machine virtuelle Windows Server 2019, redémarrage compris. Windows 10 et Windows Server 2016 utilisent les mêmes outils (PowerShell 5.1, Planificateur de tâches), mais l'installation n'y a pas été déroulée : commencez par `Essayer.cmd`.

## Tests

Les essais construisent un vrai conteneur : l'image Docker d'une part, une Debian 12 avec systemd d'autre part, où l'installation, la mise à jour, le retour arrière et la désinstallation sont déroulés pour de bon. Ils sont ignorés si Docker n'est pas disponible.

```bash
node --test --test-concurrency=1 "installation/tests/*.test.js"
```

L'installation Windows a ses essais dans `installation/tests/windows.test.js`. Une partie tourne partout : fabrication de l'archive, lanceur du service (journal, relance, arrêt propre), essai sans installation, syntaxe des scripts. L'installation réelle (dossier « Program Files », tâche planifiée, pare-feu, mise à jour, retour arrière, désinstallation, installateur `.exe`) ne tourne que sous Windows et seulement avec `NETCARTO_TEST_INSTALLATION_WINDOWS=oui` : elle modifie la machine, et sert sur les machines jetables de GitHub (`.github/workflows/windows.yml`), pas sur un poste de travail.

Fabriquer l'archive soi-même, sur toute machine, après `npm ci` dans `serveur/` et `connecteurs/` :

```bash
node installation/windows/fabriquer.js --sortie archive
```
