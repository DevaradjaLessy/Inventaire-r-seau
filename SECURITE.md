# NetCarto — audit de sécurité

*Audit mené le 22 novembre 2026, avant un déploiement en entreprise. Point de vue : responsable de la sécurité des systèmes d'information.*

## 1. Conclusion

**NetCarto peut être déployé sur un réseau interne d'entreprise**, à condition d'appliquer les cinq mesures d'exploitation de la section 5. Elles ne dépendent pas du logiciel mais de son installation.

L'audit a trouvé **16 points**, dont 1 de gravité haute et 6 de gravité moyenne. **14 sont corrigés** dans cette version, chacun avec un test automatique qui échouerait si la faille revenait. **2 sont acceptés** et documentés (section 4).

Une **campagne d'attaques** a ensuite été menée contre la version corrigée (section 8). Sur 40 essais, 3 défenses ont cédé, toutes liées à des tentatives envoyées en rafale. Elles sont corrigées, ainsi que 6 autres points trouvés en chemin. Rejouée, la campagne ne passe plus nulle part.

Une **relecture avec des grilles extérieures** (section 9) a ensuite trouvé 6 points dans le code, dont 1 de gravité haute, et 10 écarts dans la tenue du dépôt et de l'installation. Les 16 sont corrigés ; 5 autres points sont laissés en l'état et expliqués.

Un **audit technique** (section 11, 30 novembre 2026) a ensuite cherché les défauts de robustesse plutôt que les failles d'accès. Il en a trouvé de sérieux : une réponse illisible sur le port SNMP arrêtait tout le serveur, une restauration pouvait remplacer la base sous un serveur en marche, une annulation pouvait perdre des objets. Les huit points de sa première priorité sont corrigés, chacun avec un essai ; dix-sept points de moindre gravité restent ouverts et sont listés. **Tant qu'ils le sont, et tant que l'outil n'a pas tourné contre le matériel réel, NetCarto convient à un essai ou à un pilote, pas encore à un service dont l'équipe dépend.**

Un **audit d'exploitation** (section 12, même jour) a confirmé ce jugement en éprouvant l'outil comme le ferait son exploitant : 59 constats, dont un blocage du travail en équipe, corrigé, et deux défauts introduits par les corrections précédentes, corrigés aussi.

Ce document n'est pas une certification. Il ne remplace ni un test d'intrusion mené par un tiers, ni la revue de votre propre politique de sécurité.

## 2. Méthode et périmètre

| Examiné | Comment |
|---|---|
| Authentification, sessions, récupération de compte | Lecture du code, puis attaques réelles contre un serveur de test |
| Autorisations (trois rôles) | Appels directs à l'API avec chaque rôle |
| Contenu saisi et affiché | Base où chaque texte libre porte une charge d'injection, puis visite de tous les écrans |
| En-têtes HTTP, cookies, TLS | Requêtes directes, lecture des réponses |
| Fichiers, droits, journalisation | Lecture du disque après un démarrage réel |
| Dépendances | `npm audit` sur le serveur et les connecteurs : aucune vulnérabilité connue |
| Installation | Image Docker, Debian 12 et Ubuntu avec systemd, essayées pour de bon (`installation/tests/`) |

**Hors périmètre :** test d'intrusion externe, revue du système hôte, du réseau et du pare-feu, analyse du code de Node.js et de SQLite, connecteurs PRTG et SNMP sur du matériel réel.

Référentiels utilisés comme grille de lecture : OWASP Top 10 (2021), OWASP ASVS niveau 2 pour l'authentification et les sessions, guide d'hygiène informatique de l'ANSSI.

## 3. Failles trouvées et corrigées

### Gravité haute

| # | Faille | Risque | Correction |
|---|---|---|---|
| 1 | **Injection de code dans la page (XSS stocké).** Trois affichages inséraient un texte de la base sans le neutraliser : l'emplacement en tête de la fiche d'une pièce, celui de la fiche d'une baie, et la date d'installation (fiche et tableau de l'Inventaire). | Un technicien, ou un fichier importé piégé, pouvait faire exécuter du code dans le navigateur d'un administrateur. En mode serveur, la politique de sécurité du contenu bloquait l'exécution, mais pas l'insertion de faux contenu ; en mode démonstration, rien ne la bloquait. | Les trois affichages neutralisent le texte. Un test charge une base où **tous** les textes libres portent une charge d'injection, visite tous les écrans et toutes les fenêtres, et échoue au moindre élément inséré. |

### Gravité moyenne

| # | Faille | Risque | Correction |
|---|---|---|---|
| 2 | **Le serveur ne contrôlait pas la forme des couleurs, des images et des dates.** Seule l'interface le faisait. | Par un appel direct à l'API, un technicien pouvait enregistrer une valeur que l'interface juge invalide : la base devenait illisible pour tous les postes (déni de service), ou servait de support à une injection. | Le serveur impose la forme de ces valeurs : couleur `#rrggbb`, image intégrée seulement (jamais d'adresse extérieure), date `AAAA-MM-JJ`. Les textes libres sont limités à 20 000 caractères. |
| 3 | **Aucune limite de tentatives par adresse.** Seul le verrouillage par compte existait. | Un attaquant pouvait essayer un mot de passe courant sur tous les comptes, sans jamais déclencher de verrou. | Après 20 échecs en 10 minutes, l'adresse attend la fin de la fenêtre (réglable). La limite couvre la connexion, l'initialisation et la récupération de mot de passe. |
| 4 | **Le serveur révélait l'existence d'un compte.** Un compte verrouillé répondait autrement qu'un compte inconnu, et plus vite. | Énumération des identifiants valides, étape préalable à une attaque ciblée. | Une seule réponse pour tous les refus, calculée dans le même temps. Le message rappelle la règle de verrouillage sans dire si elle s'applique. |
| 5 | **Requêtes sans session acceptées jusqu'à 25 Mo.** | Saturation de la mémoire du serveur sans aucun compte. | Limite de 64 Ko pour toute requête sans session. |
| 6 | **Coût des empreintes de mots de passe sous la recommandation**, et calculs sans limite de simultanéité. | Base volée plus facile à attaquer hors ligne ; rafale de connexions capable de saturer le processeur. | scrypt à N = 2^17 (recommandation OWASP). Les empreintes plus faibles sont refaites à la connexion suivante. Deux calculs au plus à la fois. |
| 7 | **Formules dans les exports CSV.** Une valeur commençant par `=`, `+`, `-` ou `@` était écrite telle quelle. | Ouvert dans un tableur, le fichier pouvait exécuter une formule choisie par un tiers. | Ces valeurs reçoivent une apostrophe en tête, dans les trois exports (inventaire, impact, journal d'audit). |

### Gravité faible

| # | Faille | Correction |
|---|---|---|
| 8 | Mots de passe courants acceptés s'ils faisaient 12 caractères (`Motdepasse123!`). | Refus des mots et suites les plus répandus, même allongés de chiffres. |
| 9 | En-têtes de sécurité absents des réponses de l'API. | `Referrer-Policy`, `X-Frame-Options`, `Cross-Origin-Resource-Policy` partout ; `Cross-Origin-Opener-Policy` et `Permissions-Policy` sur la page. |
| 10 | Version du serveur donnée sans session. | Donnée seulement à un compte connecté. |
| 11 | Base de données lisible par tous les comptes de la machine (droits 644), protégée seulement par son dossier. | Base, journal d'écriture et sauvegardes en 600 ; le serveur crée tous ses fichiers ainsi. |
| 12 | Aucun événement de sécurité dans le journal du service. | Lignes `SECURITE …` (échec de connexion, compte verrouillé, adresse bloquée), sans retour à la ligne injectable, exploitables par un outil de surveillance. |
| 13 | Derrière un proxy inverse, toutes les requêtes portaient l'adresse du proxy. | Réglage `serveur.proxyDeConfiance` : l'adresse réelle est alors lue dans l'en-tête ajouté par votre proxy. Désactivé par défaut, car cet en-tête se falsifie. |
| 14 | Cookie de session sans préfixe ; version de TLS et délais de connexion laissés aux valeurs par défaut ; un bouton de la page d'erreur utilisait un gestionnaire que la politique de sécurité bloque. | Cookie `__Host-` en HTTPS, TLS 1.2 au minimum, délais courts contre les connexions lentes, bouton corrigé. |

## 4. Risques acceptés

| # | Risque | Pourquoi il reste | Mesure compensatoire |
|---|---|---|---|
| 15 | **Un tiers peut verrouiller un compte** en se trompant volontairement cinq fois de mot de passe, y compris celui d'un administrateur. | Le verrouillage par compte est une exigence du projet ; le supprimer rouvrirait l'attaque par essais successifs. | Limite par adresse (point 3), verrou de 15 minutes seulement, déverrouillage par un autre administrateur ou par la commande `netcarto compte`. Prévoir deux administrateurs. |
| 16 | **Un technicien peut effacer l'historique affiché** dans l'application. | L'historique sert à l'annulation et doit rester modifiable. | Le journal d'audit, lui, ne peut être ni modifié ni effacé, et garde chaque opération avec son auteur. |

## 5. Mesures d'exploitation à appliquer

Aucune ne peut être faite par le logiciel à votre place.

1. **Certificat.** Remplacer le certificat auto-signé par celui de votre autorité interne (`https.certificat`, `https.cle`). Ne jamais lancer avec `--http` hors d'un poste d'essai.
2. **Sauvegardes hors de la machine.** Elles sont sur le même disque que la base et ne sont pas chiffrées. Les copier chaque nuit vers un autre serveur, sur un support chiffré.
3. **Deux administrateurs au moins**, avec des mots de passe distincts et longs. La carte « Sécurité du serveur » signale quand il n'y en a qu'un.
4. **Filtrage réseau.** N'ouvrir le port 8443 qu'aux postes qui en ont besoin. Ne jamais exposer NetCarto sur Internet : il n'a pas de double authentification.
5. **Surveillance.** Envoyer le journal du service (`journalctl -u netcarto`, ou les journaux Docker) vers votre outil de collecte, et alerter sur les lignes `SECURITE adresse_bloquee` et `SECURITE compte_verrouille`.

## 6. Ce qui était déjà solide

- Mots de passe jamais stockés ; jeton de session et lien de réinitialisation gardés sous forme d'empreinte seulement.
- Contrôle des rôles fait par le serveur à chaque requête, jamais par l'interface seule.
- Toutes les requêtes SQL sont paramétrées et confinées à `serveur/donnees/`.
- Écritures refusées quand elles viennent d'un autre site ; cookie `HttpOnly` et `SameSite=Strict`.
- Politique de sécurité du contenu stricte, sans script en ligne non déclaré. La page ne charge rien et n'appelle rien d'elle-même sur Internet. Seule exception, voulue et annoncée à l'écran : sur la fiche d'un site, deux liens ouvrent Google Maps dans un nouvel onglet, au clic de l'utilisateur ; l'adresse du site lui est alors transmise.
- Journal d'audit protégé par la base elle-même contre toute modification.
- Service sous un compte sans privilège, système de fichiers en lecture seule, conteneur sans capacité superflue.
- Aucun secret dans le dépôt ni dans les fichiers de réglages (`"env:NOM"`).

## 7. Manques connus, à planifier

| Sujet | Portée |
|---|---|
| Double authentification pour les administrateurs | La mesure qui apporterait le plus après cet audit |
| Raccordement à l'annuaire de l'entreprise (LDAP, Active Directory, SSO) | Éviterait un mot de passe de plus, et couperait l'accès au départ d'un salarié |
| Chiffrement des sauvegardes | Aujourd'hui à la charge de l'exploitant |
| Alertes envoyées (courriel, webhook) | Le module d'envoi existe, les alertes non |
| Test d'intrusion par un tiers | À faire avant toute ouverture hors du réseau interne |
| Envoi de courriels en STARTTLS ou TLS | Écrit, mais essayé seulement contre un faux serveur sans chiffrement |

## 8. Campagne d'attaques

*Menée le 22 novembre 2026, après les correctifs de la section 3, contre un serveur de test local et jetable, en HTTP. Point de vue : un attaquant sur le réseau interne, d'abord sans compte, puis avec un compte en lecture, un compte de technicien, et enfin une session volée.*

La campagne est rejouable : `npm run attaques` dans `serveur/`. Elle démarre son propre serveur, lance 40 essais et rend un code d'erreur si une défense cède.

### 8.1 Résultat

**Premier passage : 37 défenses ont tenu, 3 ont cédé**, et un quatrième défaut est apparu à la lecture des réponses. Les quatre sont corrigés. **Second passage : 40 sur 40 tiennent.**

| Famille d'essais | Essais | Résultat |
|---|---|---|
| Accès sans compte : huit routes de l'API, cookies forgés, cookie rejoué après déconnexion | 11 | Tient |
| Élévation de privilèges : routes d'administration, écriture par un lecteur, tables internes, promotion de soi-même, variantes d'adresse, méthodes inattendues | 6 | Tient |
| Requêtes venues d'un autre site : écriture forcée, formulaire simple, origine nulle ou imitée, lecture croisée | 5 | Tient |
| Injection : SQL, traversée de dossier, nom de sauvegarde détourné, pollution de prototype | 4 | Tient |
| Robustesse : requêtes mal formées, tronquées ou démesurées ; adresse de courriel conçue pour ralentir le contrôle | 2 | Tient |
| Devinette de mots de passe : rafale par adresse, rafale par compte, adresse usurpée par un en-tête, session volée | 4 | **3 cédaient**, corrigé |
| Récupération de compte : jeton altéré, lien détourné vers un autre compte, jeton dans le journal | 3 | Tient |
| Fuites : empreintes, messages d'erreur, tables internes, en-têtes, temps de réponse | 5 | Tient |

Un essai regroupe souvent plusieurs requêtes : 18 pour les routes d'administration, 13 pour la traversée de dossier, 11 pour l'injection SQL.

### 8.2 Les attaques qui ont réussi

Probabilité et impact sont notés pour un réseau interne d'entreprise.

| # | Attaque | Probabilité | Impact | Risque | Correction |
|---|---|---|---|---|---|
| 17 | **Rafale contre la limite par adresse.** 80 tentatives de connexion envoyées en même temps : toutes étaient essayées, car l'échec n'était compté qu'à la fin du calcul. La limite de 20 ne valait que pour un attaquant patient. | Haute : un script de dix lignes | Moyen | **Haut** | La tentative est comptée dès son arrivée, avant tout calcul. Une connexion réussie rend sa place. |
| 18 | **Rafale contre le verrou du compte.** 60 tentatives simultanées sur un seul compte : le verrou, prévu au cinquième échec, ne tombait pas à temps. Le bon mot de passe, placé en 46e position, était accepté. | Haute | Haut : le verrou est la défense principale d'un compte | **Haut** | Les tentatives d'un même compte passent une par une. Au-delà de douze en attente, les suivantes sont refusées sans être essayées. |
| 19 | **Session volée, mot de passe deviné sans limite.** Avec un cookie de session volé, le changement de mot de passe acceptait un nombre illimité d'essais du mot de passe actuel. L'attaquant passait d'un accès de quelques heures à un accès durable. | Faible : il faut d'abord voler une session | Haut | **Moyen** | Un mot de passe actuel faux compte comme un échec de connexion : cinquième échec, compte verrouillé et sessions fermées. La limite par adresse s'applique aussi. |
| 20 | **Adresse de courriel porteuse de balises.** Une adresse comme `"><img src=x>"@exemple.test` était acceptée. L'interface la neutralisait, mais elle partait telle quelle dans l'en-tête du courriel de récupération. | Faible : réservé à un administrateur | Faible | **Faible** | Seuls les lettres, les chiffres et `. _ % + -` sont admis avant l'arobase. |

### 8.3 Durcissements du second passage

Aucun n'a donné lieu à une attaque réussie. Ils ferment des contournements que la relecture du code, en cherchant la parade aux correctifs ci-dessus, a montrés possibles.

| # | Contournement | Correction |
|---|---|---|
| 21 | Un attaquant en IPv6 dispose de milliards d'adresses dans son propre réseau : la limite par adresse ne le gênait pas. | La limite compte par réseau `/64` en IPv6. Une adresse IPv4 écrite au format IPv6 est ramenée à sa forme IPv4. |
| 22 | Un compte en lecture pouvait envoyer 25 Mo à n'importe quelle route. | 64 Ko pour toutes les routes, sauf l'envoi d'un lot et le remplacement de la base. |
| 23 | Le téléchargement d'une sauvegarde, donc de toute la base, ne laissait aucune trace. | Inscrit au journal d'audit (« Sauvegarde téléchargée »). |
| 24 | Un compte pouvait ouvrir des sessions sans limite et remplir la table. | Vingt sessions par compte ; la plus ancienne est fermée. |
| 25 | Des milliers de connexions ouvertes sans rien envoyer occupaient le serveur jusqu'au délai. | Connexions muettes fermées en dix secondes, vérification toutes les deux secondes, 1 000 connexions au plus. |

### 8.4 Risques qui restent après la campagne

| Risque | Niveau | Pourquoi il reste | Parade |
|---|---|---|---|
| Un tiers verrouille un compte en se trompant cinq fois (point 15). Le point 18 le rend un peu plus facile : les tentatives en file comptent toutes. | Moyen | Contrepartie directe du verrou | Deux administrateurs, verrou de 15 minutes, alerte sur `SECURITE compte_verrouille` |
| Plusieurs postes derrière une même adresse (traduction d'adresses, proxy sans `proxyDeConfiance`) partagent la limite de 20 tentatives. | Faible | La limite ne connaît que l'adresse | Régler `serveur.proxyDeConfiance` derrière un proxy ; relever `securite.tentativesParAdresse` au besoin |
| Un technicien malveillant peut supprimer beaucoup d'objets, un par un ou par lot. | Moyen | C'est son droit d'écriture | Journal d'audit non modifiable, sauvegarde quotidienne, restauration en une commande |
| Une session volée reste valable jusqu'à son expiration (12 heures, ou 2 heures d'inactivité, réglables). | Moyen | Pas de double authentification | Cookie illisible par les scripts, HTTPS obligatoire, fermeture des autres sessions au changement de mot de passe |
| Attaque distribuée depuis de nombreuses adresses. | Faible en interne | Aucune limite par adresse ne l'arrête | Verrou par compte, filtrage réseau (mesure 4 de la section 5) |

La campagne confirme les priorités de la section 7 : la **double authentification** est la seule mesure qui réduirait à la fois le risque de session volée et celui de mot de passe deviné.

## 9. Relecture avec des grilles extérieures

*Menée le 24 novembre 2026. Deux relectures indépendantes : l'une du code modifié depuis la campagne d'attaques, l'autre de la tenue du dépôt et de l'installation. Elles ont suivi des listes de contrôle publiques : `TikiTribe/claude-secure-coding-rules`, `Consensys/repo-security-review`, `Security-Phoenix-demo/security-skills-claude-code`, `trilwu/secskills` et `anthropics/claude-code-security-review`. Ces dépôts ont servi de grilles de lecture ; rien n'en a été installé.*

### 9.1 Failles trouvées et corrigées

| # | Faille | Gravité | Correction |
|---|---|---|---|
| 26 | **Balisage injecté par le type d'une entrée d'historique.** Le serveur acceptait n'importe quel texte dans le champ `type` de l'historique, et le tableau de bord l'affichait sans le neutraliser. Un technicien pouvait y placer du balisage. La politique de sécurité du contenu bloquait tout script, mais pas un faux bouton : posé sur la page, il pouvait faire créer un compte administrateur par un administrateur qui cliquait dessus. | **Haute** : il faut un compte de technicien, mais le gain est le rôle d'administrateur | Le type est pris dans une liste fermée, au serveur (refus 400) comme au contrôle des fichiers importés. Le tableau de bord neutralise la valeur. Le formulaire de création de compte ne lit que ses propres champs. |
| 27 | **Nom d'une source de supervision affiché tel quel** dans l'infobulle du bouton « Sources ». Une source compromise, ou un relais mal réglé, pouvait y placer du balisage. | Faible | Le nom est neutralisé. Un scénario charge un relevé où chaque texte est piégé (noms, messages, erreurs, écarts) et visite tous les écrans qui l'affichent. |
| 28 | **Mesures attendues en nombre, acceptées en texte.** Erreurs de trame, nombre d'adresses MAC, puissance PoE, débit : un texte à la place du nombre arrivait jusqu'à la fiche du port. | Faible | Une mesure est un nombre ou rien. Une adresse MAC est un texte ou rien. |
| 29 | **Réponse mal formée d'une source.** Un élément inattendu dans la réponse (un nombre à la place d'un équipement, une liste de ports qui n'en est pas une) arrêtait la fusion des sources. | Faible : la supervision s'arrêtait, pas l'inventaire | Les éléments mal formés sont écartés ; les autres sources continuent. *Ce point ne couvrait que les réponses HTTP : voir le n° 42 pour SNMP.* |
| 30 | **Réponse sans limite de taille.** Une source pouvait envoyer une réponse démesurée et saturer la mémoire du serveur. | Faible | Réponse coupée à 32 Mo, avec le message « Réponse trop volumineuse ». |
| 31 | **Adresse d'expéditeur mal contrôlée.** Le réglage `courriel.expediteur` était vérifié par un motif non ancré : un retour à la ligne y passait. | Faible : réglage réservé à l'administrateur du serveur | Motif ancré, retour à la ligne refusé au démarrage. |

### 9.2 Tenue du dépôt et de l'installation

| # | Écart | Correction |
|---|---|---|
| 32 | Le fichier d'exemple rangeait la base dans `serveur/donnees/`, qui est un dossier de code, non ignoré par git. Une base réelle pouvait partir dans un commit. | L'exemple indique `donnees-locales`, dossier ignoré. |
| 33 | Pas de `.gitignore` à la racine du dépôt. | Ajouté : `.env`, bases SQLite, clés, certificats, réglages locaux. |
| 34 | L'image Docker et le script d'installation copiaient tout le contenu de `serveur/` et de `connecteurs/`, y compris une base, une clé ou un fichier de réglages laissés là. | Exclus de l'image (`.dockerignore`) et de la copie du script. |
| 35 | Une archive Node.js apportée à la main (`--node`) n'était pas vérifiée. Le téléchargement pouvait suivre une redirection hors HTTPS. | Option `--somme` : l'installation s'arrête avant toute écriture si l'archive ne correspond pas. Sans l'option, la somme est affichée pour comparaison. `curl` est limité à HTTPS et TLS 1.2 au moins. |
| 36 | La construction de l'image exécutait les scripts d'installation des paquets. | `npm ci --ignore-scripts` : les dépendances sont du JavaScript seul. |
| 37 | Les tests d'interface n'avaient pas de fichier de verrouillage. | `tests/package-lock.json`, sur la version de Playwright réellement utilisée. |
| 38 | L'image des essais d'installation était désignée par son étiquette. | Désignée par son condensat. |
| 39 | Le service systemd pouvait utiliser tous les appels système et voyait les processus des autres comptes. | `SystemCallFilter=@system-service`, `ProtectProc=invisible`, `ProcSubset=pid`, `RemoveIPC`. Le niveau d'exposition mesuré par `systemd-analyze security` sur Ubuntu 24.04 est de 1,5 sur 10 ; les essais d'installation exigent moins de 2,5 sur Debian 12, Ubuntu 22.04 et 24.04. |
| 40 | L'image Docker partait d'une image de base désignée par son étiquette, qui change dans le temps. | Désignée par son condensat ; Dependabot propose le nouveau quand l'image officielle est corrigée. |
| 41 | Aucun test ne se lançait de lui-même à l'envoi du code. | GitHub lance les tests du serveur, la campagne d'attaques, les tests de la supervision et `npm audit` à chaque envoi. Les actions utilisées sont désignées par leur commit, avec des droits en lecture seule. |

### 9.3 Points relevés et laissés en l'état

| Point | Pourquoi il reste | Ce qui le couvre |
|---|---|---|
| Le libellé d'une opération au journal d'audit vient du poste qui l'envoie. Un technicien peut intituler « Mise à jour » une suppression. | Le libellé sert à lire le journal, pas à faire foi | Le détail de chaque objet créé, modifié ou supprimé est écrit par le serveur, avec le compte réel |
| Le champ « créée par » d'une intervention vient lui aussi du poste. | Même raison | Le journal d'audit porte le compte réel |
| Une source de supervision peut être réglée en `http://`. Son secret d'accès circule alors en clair. | PRTG est souvent installé sans HTTPS sur un réseau interne : refuser empêcherait de s'en servir | NetCarto le signale : avertissement dans la fenêtre « Sources de données » et ligne au journal du serveur, sans jamais y écrire le secret. À régler en HTTPS dès que la source le permet, avec un compte en lecture seule côté supervision |
| Le conteneur démarre en root, le temps de préparer ses dossiers, avant de passer au compte du service. | Démarrer sans root rendrait la première installation fragile (droits des dossiers) | Conteneur en lecture seule, privilèges retirés, serveur toujours sous un compte sans privilège |
| Les alertes de dépendances et la recherche automatique de secrets sont des réglages du dépôt GitHub. | Seul son propriétaire peut les activer | Le dépôt porte déjà ce qui dépend du code : tests lancés par GitHub à chaque envoi (`.github/workflows/tests.yml`), mises à jour proposées chaque semaine (`.github/dependabot.yml`) |

## 10. Vérifier par vous-même

| Sujet | Test |
|---|---|
| Injection dans l'interface, exports CSV | `tests/netcarto.test.js`, bloc « Sécurité de l'interface » (3 scénarios, dont le relevé de supervision piégé) |
| Serveur : contenu, tentatives, indices, tailles, en-têtes, empreintes, proxy, journal, droits, TLS, rafales, session volée, IPv6, sessions par compte | `serveur/tests/securite.test.js` |
| Campagne d'attaques complète (40 essais) | `npm run attaques` dans `serveur/` |
| Réponses mal formées ou démesurées d'une source de supervision ; réponse SNMP illisible, table sans fin | `connecteurs/tests/test.js` |
| Un seul serveur par dossier de données, restauration refusée sous un serveur en marche, commande inconnue | `serveur/tests/temoin.test.js` |
| Le serveur et l'interface contrôlent les données de la même façon ; identifiants anciens | `serveur/tests/forme.test.js` |
| Historique borné par le serveur, saisie à plusieurs avec historique plein | `serveur/tests/depot.test.js`, scénario « Serveur : historique plein… » |
| Fichier importé piégé ou incohérent ; annulation d'une opération qui crée et supprime ; fenêtre ouverte pendant qu'un collègue modifie | `tests/netcarto.test.js` (scénarios « Import : un fichier piégé… », « Annulation : une opération qui crée et supprime… », « Serveur : une fenêtre ouverte… ») |
| Somme de contrôle de l'archive Node.js, cloisonnement du service systemd | `installation/tests/linux.test.js` (Docker nécessaire) |
| Comptes, rôles, récupération | `serveur/tests/comptes.test.js`, `serveur/tests/administration.test.js` |

Réglages ajoutés par cet audit : `securite.tentativesParAdresse` (20), `securite.fenetreMinutes` (10), `securite.coutMotDePasse` (17), `serveur.proxyDeConfiance` (false).

## 11. Audit technique du 30 novembre 2026

*Mené sur toute la solution par quatre relectures indépendantes, chaque constat vérifié par une reproduction. Il cherchait ce qui casse, pas seulement ce qui s'attaque. Note donnée : 6 sur 10.*

### 11.1 Première priorité : corrigée

| # | Défaut | Gravité | Correction |
|---|---|---|---|
| 42 | **Une réponse SNMP illisible arrêtait tout le serveur.** Un paquet qui n'est pas du SNMP, reçu d'un équipement interrogé ou de quiconque répond à sa place, levait une erreur que rien ne rattrapait : le processus s'arrêtait, l'inventaire avec. | Critique | L'erreur est écoutée sur chaque session : l'équipement est noté « réponse illisible », les autres continuent. Une erreur que rien n'attend est désormais journalisée avant un arrêt propre, que le service relance. |
| 43 | **Parcours SNMP sans fin.** Un agent qui répond « objet inconnu » ou qui renvoie toujours la même ligne faisait tourner la lecture jusqu'au délai, ou remplir la mémoire. | Élevée | Le parcours s'arrête sur une exception SNMP, sur une ligne répétée, et à 50 000 lignes par table. |
| 44 | **Restauration possible sous un serveur actif.** Le témoin « serveur en marche » était réécrit à chaque lancement : un second lancement raté, ou une faute de frappe dans une commande, le laissait désigner un processus mort. La restauration remplaçait alors la base sous le serveur ; les saisies suivantes étaient perdues au redémarrage. | Élevée | Le témoin porte un jeton propre à chaque lancement ; il est créé en exclusivité, rafraîchi toutes les 10 secondes, retiré seulement par celui qui l'a posé. Seul son horodatage fait foi : sous Docker, ni le numéro de processus ni le nom de machine ne prouvent qu'un serveur est arrêté. Un second serveur sur le même dossier est refusé ; un serveur qui constate qu'un autre a pris le témoin s'arrête. Une commande inconnue est refusée au lieu de lancer un serveur. `restaurer --forcer` passe outre, en connaissance de cause. |
| 45 | **Annulation incomplète.** Une opération qui créait et supprimait à la fois (remplacer un équipement, renuméroter un VLAN) n'enregistrait pas ses suppressions : `Ctrl+Z` laissait des objets en trop, et le serveur ne recevait qu'une partie du changement. | Élevée | Le calcul d'écarts cherche toujours les suppressions. |
| 46 | **Objet périmé dans une fenêtre ouverte.** Si la base était rechargée (modification d'un collègue) pendant qu'une fenêtre était ouverte, la validation pouvait supprimer un autre objet que celui affiché. | Élevée | La base n'est plus rechargée sous une fenêtre ouverte ; une fenêtre ouverte avant un rechargement refuse de valider ; chaque suppression retrouve l'objet par son identifiant et s'arrête s'il n'existe plus. Un changement fait ailleurs juste avant un envoi est maintenant relu. |
| 47 | **Zabbix : problèmes jamais rattachés** dès que deux hôtes étaient surveillés : aucun hôte n'apparaissait « dégradé ». | Élevée | Les hôtes de chaque problème sont demandés par leur déclencheur. Vérifié contre un simulateur à deux hôtes ; à confirmer sur un Zabbix réel. |
| 48 | **Champs numériques non contrôlés à l'import.** Hauteur, puissance, débit, longueur : un texte à la place du nombre entrait dans la page sans être neutralisé. Concerne la démonstration hors ligne ; le serveur refusait déjà ces valeurs. | Moyenne | Chaque champ de chaque section a un type imposé (`js/forme.js`), pendant du schéma du serveur. |
| 48 bis | **Photo de façade d'un modèle saisie comme une adresse.** Le formulaire proposait « URL ou data URI » ; une adresse extérieure aurait fait appeler un autre site par la page, et la base enregistrée aurait été refusée à l'ouverture suivante. | Moyenne | Le formulaire n'accepte qu'une image intégrée. En démonstration, une base enregistrée que le contrôle refuse n'est plus remplacée en silence : elle est gardée en copie de secours, et une fenêtre le dit. |
| 49 | **Fichier incohérent accepté à l'import** : référence vers rien, nom absent, identifiant en double ou sans le préfixe de sa section. L'affichage plantait ensuite à chaque ouverture. | Moyenne | Références, unicité et préfixes sont contrôlés avant tout remplacement. Le serveur impose les mêmes préfixes à la création : un essai vérifie que tout ce qu'il accepte, l'interface l'accepte. *Première version trop stricte : voir le n° 51.* |

### 11.2 Ce qui reste ouvert

| Sujet | Gravité |
|---|---|
| Le journal d'audit garde une copie de chaque image de plan modifiée : la base grossit vite | Moyenne |
| Installation sous un `umask` strict ; dossier de sauvegarde hors du dossier de données | Moyenne |
| Analyse d'impact qui compte trop de terminaux ; fraîcheur du relevé jugée par l'horloge du poste | Moyenne |
| Deux équipements au même nom court, sans adresse, fusionnés par la supervision | Moyenne |
| Réponses très longues de PRTG ou de Zabbix : analyse lente, limite de 32 Mo atteinte vers 200 switchs | Moyenne |
| Lenteur au-delà de 3 000 équipements | Moyenne |
| Plusieurs essais d'installation prouvent moins qu'ils ne l'annoncent ; une seule version de Node.js essayée | Moyenne |
| Table de commutation des Cisco Catalyst lue pour un seul VLAN | Moyenne |
| Réponse plus rapide pour un compte désactivé que pour un compte inconnu (contredit le point 4) | Faible |

## 12. Audit d'exploitation du 30 novembre 2026

*Le point de vue de l'exploitant d'astreinte. Cinq relectures indépendantes ont installé, mis à jour, provoqué des pannes, fait travailler cinq postes ensemble et simulé 200 switchs. 59 constats : 2 bloquants, 9 élevés, 29 moyens, 19 faibles. Conclusion : prêt pour un pilote à une ou deux personnes, pas encore pour une équipe.*

### 12.1 Corrigé

| # | Défaut | Gravité | Correction |
|---|---|---|---|
| 50 | **Passé 400 modifications, les saisies d'une équipe se refusaient entre elles.** Chaque poste envoyait le retrait de la plus ancienne ligne d'historique ; deux postes retiraient la même, et le second lot — la saisie de l'utilisateur — était refusé en entier. Avec cinq postes : 77 saisies refusées sur 99. | Bloquant | Le serveur borne lui-même l'historique. Le retrait d'une ligne d'historique déjà partie n'est plus un conflit. |
| 51 | **La règle des préfixes (n° 49) s'appliquait aussi aux objets déjà en base.** Un objet créé par l'API sous une version précédente, sans préfixe, ne se modifiait plus ; la sauvegarde d'avant mise à jour ne se restaurait plus ; la page refusait toute la base, pour tout le monde. Défaut introduit par la correction n° 49. | Élevé | Seule une création nouvelle est refusée. Un objet ancien reste lisible, modifiable, supprimable et restaurable ; l'interface reconnaît son genre à sa section ; le serveur en donne la liste au démarrage. Si la base du serveur ne passe plus le contrôle, la page le dit au lieu de rester figée. |
| 52 | **Une saisie ordinaire pouvait donner une base refusée à l'ouverture suivante** (démonstration hors ligne) : seuil de stock à 2,5, modèle à 1,5 U, date impossible, fond de plan dans un format non admis. Défaut rendu visible par la correction n° 48. | Moyen | Chaque enregistrement contrôle ce qu'il vient de créer ou de modifier : la saisie est refusée tout de suite, avec le nom du champ, et rien n'est écrit. |

| 53 | **Le contrôle de santé répondait « ok » pendant une panne totale** (disque plein, lecture seule, base abîmée) : la mention était une constante. | Élevé | Une vraie écriture, au plus toutes les dix secondes ; `503` et la cause sinon. La consultation reste possible quand l'écriture ne l'est plus ; une modification refusée dit pourquoi. |
| 54 | **Saisies confirmées perdues sur une coupure du stockage.** | Moyen | Écriture durable (`synchronous = FULL`). Coupure simulée : 20 lots perdus sur 20 avant, 0 après. |
| 55 | **Démarrage sans alerte sur une base vide, abîmée, ou d'un schéma plus récent.** Un dossier de données non monté ressemblait à une installation neuve. | Moyen | Refus de démarrer, avec le fichier, la dernière sauvegarde et la commande à lancer. |
| 56 | **Sauvegarde ratée listée comme bonne**, et sauvegardes arrêtées après un saut d'horloge. | Moyen | Nom provisoire jusqu'au contrôle de la copie ; restes d'un arrêt brutal balayés au démarrage ; échéance notée dans la base, en temps absolu. |
| 57 | **Supervision : fausses alertes et états périmés.** Un switch lent ou un paquet perdu donnait « injoignable » ; un switch lent vidait toute la source SNMP ; une valeur Zabbix de la veille s'affichait comme actuelle. | Élevé | Deux relevés de suite sans réponse avant « injoignable » ; budget de temps par équipement ; valeurs Zabbix de plus de 15 minutes écartées et signalées. |
| 58 | **Réglage mal écrit accepté.** `intervalle = "30s"` lançait des relevés sans pause : 14 000 requêtes par switch en dix secondes. | Moyen | Chaque réglage de la supervision est contrôlé au démarrage ; une faute l'arrête, avec le nom de la clé. |

| 59 | **Aucune version identifiable** : trois livraisons successives s'annonçaient « 0.19.0 », l'interface « 1.0 » ; aucun retour arrière documenté. | Élevé | Un seul numéro, affiché dans la page, écrit au journal, porté par l'image Docker ; un essai vérifie qu'il est le même partout. Notes de version (`VERSIONS.md`). Retour arrière documenté pour Linux et Docker. Une page restée ouverte pendant une mise à jour invite à recharger. |
| 60 | **Node.js 22 en fin de maintenance le 30 avril 2027.** | Élevé | Passage à la branche 26, maintenue jusqu'en avril 2029 : script d'installation, image Docker, tests. Le module de base de données n'y émet plus d'avertissement : les lanceurs ne masquent plus aucun avertissement. |
| 61 | **Les tests lancés par GitHub ne couvraient ni l'interface ni l'installation.** | Élevé | Deux tâches ajoutées : les scénarios d'interface dans Chromium, et les essais d'installation (image Docker, script Debian avec systemd, agent SNMP réel). |

### 12.2 Ce qui reste ouvert

Les points de la section 11.2 (quatre d'entre eux sont corrigés ci-dessus et en ont été retirés), et :

| Sujet | Gravité |
|---|---|
| Le dépôt n'a pas de licence : aucun droit d'usage n'est accordé | Bloquant, hors code |
| Journal d'audit nominatif sans durée de conservation ni purge ; un identifiant inconnu saisi à la connexion y est gardé | Élevée |
| Session terminée pendant une saisie : la modification est abandonnée après un message de réussite | Moyenne |
| Certificat : expiration sans avertissement ; droits de la clé non documentés | Moyenne |
| Le fichier d'essai Docker publie le port sur toutes les interfaces | Moyenne |
| Seul Chromium est essayé | Moyenne |

## 13. Maintenances hebdomadaires de décembre 2026

*Chaque dimanche, une relecture automatique contrôle les composants, rejoue toutes les suites et relit le code sensible, sans rien modifier. Les passages des 6, 13 et 20 décembre ont relevé les défauts ci-dessous ; ils ont été corrigés ensemble dans la version 0.20.2, chacun avec l'essai qui le rejoue. Aucun ne donnait accès aux données de l'inventaire.*

### 13.1 Corrigé

| # | Défaut | Gravité | Correction |
|---|---|---|---|
| 62 | **Le relais de supervision autonome s'arrêtait sur une requête mal formée, sans jeton.** L'adresse était analysée avant le contrôle du jeton, et l'exception n'était pas rattrapée. Un octet nul dans un nom de fichier avait le même effet. Le serveur NetCarto n'était pas touché. | Moyen | Refus `400` ; aucune requête ne peut plus arrêter le relais ; octet nul et antislash refusés avant la lecture du disque. |
| 63 | **Un texte démesuré venu de PRTG ou de Zabbix figeait le serveur.** L'analyse d'un débit mettait 3,5 s sur 3 000 espaces ; ce calcul ne s'interrompt pas, et pendant ce temps le serveur ne répond à personne. | Moyen | Tout texte reçu d'une source est coupé avant d'être analysé (`borne`, `connecteurs/lib/contrat.js`). 100 000 caractères : moins d'une seconde. |
| 64 | **Le verrou d'un compte se levait avec une session ouverte.** Un essai raté de changement de mot de passe remettait le verrou à zéro. Et la connexion et le changement de mot de passe, envoyés ensemble, lisaient le même compteur : dix essais par verrouillage au lieu de cinq. Il fallait déjà tenir une session du compte (cas n° 19). | Moyen | Pendant le verrou, aucun essai n'est accepté et le verrou n'est pas touché ; les deux opérations passent par la même file. Le premier défaut a été trouvé en écrivant l'essai du second. |
| 65 | **Fausse ligne au journal.** Le message d'erreur d'une source de supervision, ou la réponse d'un serveur d'envoi, y était écrit avec ses retours à la ligne : de quoi fabriquer une ligne `SECURITE …`. | Faible | Ces messages sont ramenés à une ligne, sans caractère de contrôle, avant d'aller au journal et à l'interface. |
| 66 | **Un secret mal écrit dans les réglages finissait au journal.** L'erreur de démarrage citait la valeur refusée, par exemple un `passhash` écrit sans guillemets. | Faible | Pour les clés qui portent un secret, le message donne le type de la valeur, jamais la valeur. |
| 67 | **Une source au compte-gouttes gardait ses liaisons ouvertes.** Le délai ne comptait que l'inactivité. | Faible | Durée totale par échange (quatre fois `timeoutMs`) ; au-delà, la liaison est fermée. |
| 68 | **« Erreur interne » au lieu d'un refus.** Une collection nommée `constructor` ou `toString` passait le contrôle ; un identifiant mal codé dans l'adresse (`%zz`) n'était pas rattrapé. Chaque requête écrivait une trace au journal. Aucune écriture en base. | Faible | Refus `400` et `404`, sans trace. |
| 69 | **Limite par adresse levée par le nombre.** Au-delà de 20 000 adresses suivies, tous les compteurs repartaient de zéro, blocages compris. | Faible | La place est faite sans lever aucun blocage : sortent d'abord les adresses qui n'ont pas atteint le seuil. |
| 70 | **Le relais autonome servait la page sans politique de sécurité du contenu.** | Faible | Mêmes en-têtes que le serveur, politique de contenu comprise. |
| 71 | **Interface : valeurs non contrôlées.** Réglages de supervision relus du navigateur sans contrôle de type, et intervalle inséré sans `esc()` ; valeur réservée du langage (`constructor`) prise pour un type de pièce, un état ou un gabarit connu ; type de câble libre, qui cassait la vue 3D en démonstration ; compteur d'identifiants non contrôlé à l'import ; couleur admise sous des formes qui ne sont pas des couleurs. | Faible | Réglages repris champ par champ ; tables de constantes sans propriétés héritées ; type de câble en liste fermée et couleur `#rrggbb` ou `#rgb`, des deux côtés ; compteur contrôlé. Une base déjà enregistrée garde l'ancienne tolérance : elle n'est jamais refusée pour une valeur admise auparavant. |
| 72 | **Node.js : version de sécurité du 7 décembre 2026 non exigée.** | Moyen | Minimum relevé à 26.15.0 ; image Docker au condensat de la 26.15.1. |

Le passage du 27 décembre, premier sur la version 0.20.2, a relevé sept défauts de plus, corrigés dans la version 0.20.3 :

| # | Défaut | Gravité | Correction |
|---|---|---|---|
| 73 | **Un nombre entier démesuré rendait une table illisible pour tous.** Le contrôle « nombre entier » acceptait 2^60 ; la base le rangeait, puis toute lecture de la table échouait. Un technicien suffisait ; la ligne ne se corrigeait plus par l'API. | Moyen | Tout nombre doit tenir dans la plage des entiers exacts (2^53), au serveur comme à l'import. Un essai écrit une valeur démesurée dans chaque champ numérique de chaque collection : elle est refusée, ou la base se relit. |
| 74 | **Le durcissement n° 63 bornait chaque texte, pas leur nombre.** Sur 64 ou 200 caractères choisis pour cela, les analyses restaient coûteuses ; répétées par dizaines de milliers dans une réponse, elles occupaient encore le serveur plusieurs secondes (1,7 s mesurée pour 20 000 débits). | Moyen | Analyses en un seul passage sur le texte, sans retour en arrière ; plafond de 20 000 équipements par réponse et de 4 096 ports par équipement. |
| 75 | **Contrôle d'adresse IP coûteux, refait à chaque lecture de l'état.** La fusion des sources était recalculée à chaque demande de la page. | Moyen | Longueur contrôlée avant l'expression ; fusion calculée une fois par relevé. |
| 76 | **Type de source au nom réservé** (`constructor`) accepté par le contrôle des réglages. Le fichier est écrit par l'administrateur : écart à la règle, sans risque. | Faible | `Object.hasOwn`. |
| 77 | **Dernier administrateur retiré par deux demandes simultanées.** Le contrôle précédait le calcul de l'empreinte du mot de passe. Il fallait déjà être administrateur. | Faible | Le calcul se fait d'abord ; contrôles et écritures viennent ensuite d'un seul trait. |
| 78 | **Opérations de compte hors transaction** : mot de passe, sessions et ligne d'audit étaient des écritures séparées. | Faible | Une transaction par opération ; un essai simule une panne au milieu et vérifie que rien n'a changé. |
| 79 | **Requête coupée en cours d'envoi : « Erreur interne » au journal**, sans session. De quoi le remplir de fausses pannes. | Faible | Refus `400`, sans trace de panne. |

Les versions 0.21.0 et 0.22.0 ajoutent deux fichiers que l'utilisateur prépare hors de NetCarto, au besoin avec une IA : la description d'un étage (JSON) et le fichier 3D d'une pièce (OBJ). NetCarto n'appelle aucune IA ni aucune adresse extérieure : il reçoit un fichier. Ce qui les encadre :

- le fichier d'étage est contrôlé en entier contre la base avant toute écriture (clés connues, types, listes fermées, limites, pièces dans l'étage et sans chevauchement) ; refusé, il n'est jamais importé à moitié ; importé, c'est une seule opération annulable, qui ne supprime rien ;
- le fichier 3D est du texte dont chaque ligne a une forme imposée, la même dans l'interface et au serveur ; il ne peut porter ni lien, ni image, ni code ; il n'est jamais inséré dans la page, seulement lu comme une suite de nombres ; sa taille, son nombre de sommets et de triangles sont bornés ;
- les noms venus de ces fichiers passent par `esc()` à l'affichage ; les scénarios importent un nom piégé et vérifient qu'il ne s'exécute pas.

La version 0.22.1 suit un audit par l'usage (NetCarto sous Docker, société inventée, API). Ce qu'elle change pour la sécurité et la justesse des données :

- **les règles de saisie de la page sont aussi celles du serveur** : cuivre et optique, recouvrement de pièces, prise dans sa pièce, VLAN existant, ports du modèle. Un compte technicien, ou un script, ne peut plus enregistrer par l'API ce que la page refuse (`serveur/donnees/regles.js`, `serveur/tests/regles-lot.test.js`) ;
- **l'essai Docker sur un poste n'écoute plus que sur `127.0.0.1`** : sur un réseau d'entreprise, les voisins ne peuvent plus atteindre la démonstration ;
- **le conteneur est borné** en mémoire, en processus et en taille de journal ;
- **un certificat auto-signé expiré est refait** au démarrage.

La version 0.22.2 ajoute une route sans session, `POST /recuperation/verification` : la page y demande si un lien de mot de passe est encore valable, avant d'afficher le formulaire. Elle passe par la limite par adresse, un lien refusé compte comme une tentative, et elle ne dit rien d'autre que « valable » ou non ; le jeton fait 256 bits et ne se devine pas.

Le nom d'hôte reste un texte libre : c'est voulu. Tout texte est neutralisé à l'affichage, et les scénarios « aucun texte saisi n'est interprété comme du code » le vérifient avec des noms piégés.

### 13.2 Ce qui reste ouvert

Les points des sections 11.2 et 12.2, inchangés.

## 14. Installation sous Windows (version 0.23.0)

*La version 0.23.0 ajoute une installation pour Windows 10, 11 et Server (`installation/windows/`). Le logiciel est le même ; ce qui change, c'est ce qui l'entoure. Les essais sont dans `installation/tests/windows.test.js` et tournent sur Windows Server 2022 et 2025 (`.github/workflows/windows.yml`).*

| Point | Ce qui est fait | Vérifié par un essai |
|---|---|---|
| Compte du service | Le serveur tourne sous le compte de service local de Windows (`S-1-5-19`), sans privilège ni mot de passe, niveau d'exécution limité | Oui : propriétaire du processus, réglages de la tâche |
| Données | `ProgramData\NetCarto` : l'héritage des droits est coupé. Seuls le système, le groupe d'administration et le compte du service y ont accès. Sous Windows, les droits de fichier POSIX n'existent pas : c'est ce réglage du dossier qui les remplace | Oui : liste exacte des trois identités |
| Moindre droit du service (version 0.29.0) | Le compte du service **lit** ses réglages (`netcarto.toml`), ses secrets (`netcarto.env`) et un certificat fourni ; il n'**écrit** que dans `donnees` (base, sauvegardes, certificat créé par NetCarto) et `journal`. Un serveur détourné ne peut donc pas réécrire ses propres réglages ni ses secrets. Avant la 0.29.0, il pouvait modifier tout le dossier | Oui : droits lus sur chaque fichier (`windows-cohabitation.test.js`) |
| Dossier de données posé d'avance (version 0.29.0) | Tout compte peut créer un dossier dans `ProgramData`. Un dossier `NetCarto` déjà là n'est adopté que s'il appartient au système, au groupe d'administration ou à la personne qui installe ; sinon l'installation s'arrête. Le propriétaire est remis au groupe d'administration. Avant la 0.29.0, un compte ordinaire pouvait y poser sa propre base, avec son propre administrateur | Oui |
| Compte partagé | `S-1-5-19` est un compte de Windows partagé : un autre service ou un pool d'applications réglé sur « Service local » lit la base, les secrets et la clé. C'est un choix connu, pas isolé. Piste notée : donner à la tâche son identifiant propre | Non : à vérifier sur le serveur |
| HSTS (version 0.29.0) | L'en-tête `Strict-Transport-Security` vaut pour un nom de machine, tous ports confondus : sur un serveur partagé, il rendrait injoignable un autre site servi en HTTP sous le même nom. Il est devenu un réglage, `https.hsts`, **éteint par défaut**. NetCarto n'écoute qu'en HTTPS et son cookie de session est marqué `Secure` : sans HSTS, une adresse saisie en `http://` échoue, elle n'est pas servie en clair. À allumer quand le nom ne sert qu'à NetCarto | Oui (`serveur/tests/https.test.js`) |
| Variables de la machine (version 0.29.0) | `NODE_OPTIONS`, `NODE_PATH` et `NODE_TLS_REJECT_UNAUTHORIZED`, qu'un autre produit a pu définir pour toute la machine, ne sont pas transmises au serveur : il ne charge pas le code d'un autre, et son contrôle des certificats ne peut pas être coupé de l'extérieur. Le lanceur du service les reçoit encore | Oui |
| Ce qui porte déjà le nom de NetCarto (version 0.29.0) | Une tâche planifiée, une fiche de programme ou une règle de pare-feu « NetCarto » qui ne viennent pas de NetCarto ne sont ni écrasées à l'installation, ni retirées à la désinstallation. Avant la 0.29.0, la désinstallation retirait toute règle de pare-feu de ce nom | Oui |
| Programme | `Program Files\NetCarto` : modifiable par un administrateur seulement ; le compte du service ne peut pas le modifier | Oui |
| Secrets | Hors des réglages, dans `netcarto.env`, à l'intérieur du dossier des données ; jamais écrits au journal par le lanceur | Oui |
| Réseau | Règle de pare-feu limitée au Node.js de NetCarto, à un port, aux réseaux de domaine et privés. Les réseaux publics restent fermés | Oui |
| Essai sans installation | `Essayer.cmd` n'écoute que sur `127.0.0.1`, ne demande aucun droit, n'ouvre aucun port | Oui |
| Archive | Chaque fichier est comparé à sa somme avant toute écriture ; Node.js est pris sur nodejs.org et vérifié par sa somme à la fabrication ; la somme de l'archive est publiée à côté | Oui : une archive modifiée est refusée, rien n'est installé |
| Suppressions | Un seul point de passage, qui refuse tout dossier hors de la liste, tout lien et tout dossier sans son fichier témoin | Oui : treize chemins dangereux refusés |
| Mise à jour | Manuelle. NetCarto n'appelle aucune adresse pour se mettre à jour | — |

**Limites à connaître.**

- **Les fichiers ne sont pas signés.** Windows et un antivirus ne peuvent donc pas vérifier d'où vient l'archive : la somme de contrôle publiée (`.sha256`) est le seul moyen. Vérifiez-la avant d'installer : `Get-FileHash NetCarto-windows-<version>.zip`.
- **Les lanceurs passent outre la stratégie d'exécution de PowerShell pour leur seul lancement** (`-ExecutionPolicy Bypass`), comme le font la plupart des installateurs par script. Une stratégie imposée par l'entreprise garde la priorité.
- **Une commande d'exploitation lancée par un administrateur** crée ses fichiers (une sauvegarde, par exemple) avec les droits du dossier des données : le service peut les lire et les purger. Rien n'est créé hors de ce dossier.
- **Ce qui n'est pas essayé automatiquement** : Windows 10, Windows 11, Windows Server 2016 et 2019 ; la demande de droits d'administrateur au double-clic.

## 15. Imports par fichier et dossier pour une IA (version 0.24.0)

*La version 0.24.0 ajoute le câblage par fichier, la création des baies par le fichier d'étage, et un « dossier pour une IA » téléchargeable. Aucune IA n'accède à NetCarto : elle reçoit un fichier, en rend d'autres.*

| Point | Ce qui est fait | Vérifié par un essai |
|---|---|---|
| Ce qui sort de NetCarto | Le dossier pour une IA décrit un bâtiment. Sans la case cochée, il ne contient ni adresse IP, ni adresse MAC, ni numéro de série, ni sous-réseau ; il ne contient jamais de compte, de mot de passe, de note ni de description de port | Oui : aucune de ces valeurs de la base ne figure dans le dossier |
| Avertissement | Avec la case cochée, le dossier le dit en tête, et la fenêtre rappelle de ne le remettre qu'à une IA autorisée par l'entreprise | Oui |
| Texte venu de la base | Un nom de pièce ou d'équipement ne peut pas casser un tableau du dossier (barres verticales et retours à la ligne retirés) | Oui |
| Ce qui entre dans NetCarto | Un fichier de câblage est contrôlé en entier avant toute écriture, borné à 2 Mo et 20 000 liaisons ; une clé inconnue le fait refuser ; il ne porte aucun identifiant technique | Oui |
| Mêmes règles que la page | Capacité des ports, cuivre et fibre, type de câble : ce que la fenêtre « Connecter » refuse, le fichier le refuse ; le serveur rejuge ensuite le lot avec ses propres règles | Oui, y compris en mode serveur |
| Texte d'un fichier | Un nom piégé dans un fichier reste un texte : l'aperçu l'affiche, il ne s'exécute pas | Oui |

**À savoir.** Le dossier pour une IA contient les noms des pièces, des baies et des équipements, et le plan de câblage du bâtiment. Ce sont des informations internes : c'est à l'entreprise de dire à quelle IA elles peuvent être remises.

## 16. Essai sous Windows 11 et Windows Server 2019, installateur `.exe` (version 0.25.0)

*Un agent autonome a déroulé l'installation complète sous Windows 11, puis dans une machine virtuelle Windows Server 2019 : droits, service, pare-feu, mise à jour, désinstallation, redémarrage sans session ouverte. Aucun écart de sécurité. Cinq lots fautifs envoyés par l'API ont été refusés sans rien écrire, et un compte technicien n'a pu ni lire les comptes, ni remplacer la base, ni lire l'audit ou les sauvegardes.*

| Point | Ce qui change | Vérifié par un essai |
|---|---|---|
| Pare-feu et port | La règle « NetCarto » suit le port des réglages au redémarrage, en gardant ses profils (domaine et privé). Sans règle, aucune n'est créée | Oui, sous Windows |
| Témoin « serveur en marche » | Une « marque de voisinage », fichier vide posé dans le dossier temporaire du système au nom du jeton du témoin, prouve que le serveur précédent tournait sur ce système. Avec elle, et seulement avec elle, un processus disparu vaut preuve d'arrêt. Sans elle (autre conteneur), rien ne change : seul l'horodatage fait foi | Oui : les deux cas, et un jeton mal formé ne sert jamais de nom de fichier |
| Installateur `.exe` | Il ne contient que l'archive et un lanceur. Le script d'installation y contrôle les sommes comme pour l'archive. Il s'exécute en 64 bits, et le dossier temporaire est nettoyé | Oui, sous Windows |

**Limite.** L'installateur `.exe` n'est pas signé, comme l'archive : sa somme de contrôle publiée (`.sha256`) est le seul moyen de vérifier le fichier téléchargé. Un outil de fabrication comme IExpress est parfois signalé par un antivirus : ne le contournez pas, voyez avec le service informatique.

## 17. Relecture indépendante du 30 décembre 2026 (version 0.28.0)

Deux relecteurs indépendants, en lecture seule, ont cherché des failles et des défauts de fonctionnement sur la version 0.27.0. La campagne d'attaques tenait (40 sur 40). Aucune faille critique ni élevée n'a été trouvée.

### 17.1 Corrigé

| Constat | Gravité | Correction | Essai |
|---|---|---|---|
| **Un compte technicien pouvait figer le serveur pour tout le monde.** Un modèle de plusieurs millions de U, posé dans une baie de la même hauteur, était accepté ; chaque écriture suivante parcourait chaque U (mesuré : une vingtaine de secondes sans réponse, 1,6 Go de mémoire) | Moyenne | La règle des baies compare des intervalles, sans boucle sur les U. Les grandeurs démesurées sont refusées à l'écriture : 100 U pour une baie ou un modèle, 1 000 ports par groupe et 4 000 par modèle, 10 km de côté pour un étage | `serveur/tests/relecture.test.js` (F1) |
| **Dossier pour une IA : un nom de la base pouvait se faire passer pour une consigne.** Un code de bâtiment, texte libre, était écrit dans la partie « consigne » du dossier | Moyenne ; ne touche ni la page ni le serveur, dépend de l'obéissance de l'IA du lecteur | Tout nom est coupé à 120 caractères et débarrassé des accents graves et des astérisques ; le dossier dit à l'IA que les noms et l'état du bâtiment sont des données, jamais des consignes | Scénario « Relecture du 30 décembre » |
| **« Erreur interne » pour un texte qui n'en est pas un.** Sans compte, un identifiant envoyé sous la forme d'un objet (`{"toString": 1}`) provoquait une réponse 500 et une trace de plusieurs lignes au journal | Faible | Un texte reçu d'une requête qui n'est ni un texte ni un nombre vaut « rien » | `serveur/tests/relecture.test.js` (F3) |
| Une table de constantes du dossier pour une IA n'était pas protégée contre une clé au nom réservé | Faible | `sansHeritage` | Scénario « Relecture du 30 décembre » |
| Le serveur acceptait un repère de rangement de 20 000 caractères et un équipement posé hors de sa pièce, que l'interface refuse | Faible | Deux règles de lot dans `serveur/donnees/regles.js` | `serveur/tests/relecture.test.js` (F6) |
| Une base sans site, mais avec du stock ou des équipements, était traitée comme vide : un import l'écrasait sans sauvegarde | Perte de données, cas étroit | « Vide » veut dire : ni site, ni équipement, ni baie, ni stock | `serveur/tests/relecture.test.js` (D4) |

### 17.2 Ce qui reste ouvert

| Constat | Gravité | Pourquoi ce n'est pas corrigé |
|---|---|---|
| **La demande de réinitialisation d'un mot de passe répond un peu plus lentement pour un compte qui existe.** Mesuré en local : 0,6 ms contre 1,5 ms. Ne vaut que si l'envoi de courriels est réglé. Limité par 20 demandes par adresse et par 10 minutes, et chaque demande envoie un courriel au titulaire du compte | Faible | La correction touche un parcours sensible ; à faire avec ses propres essais. Non mesuré à travers un vrai réseau |
| **Sous Windows, le compte du service peut modifier ses propres réglages et ses secrets** (`ProgramData\NetCarto`), et ce compte intégré est utilisé par d'autres services de Windows. Sous Linux, ces fichiers sont en lecture seule pour le service | À vérifier | Demande une machine Windows et une étude des droits. À faire avant une installation sur un serveur partagé |
| En démonstration, sans serveur, un fichier importé à la main peut contenir des valeurs que le serveur refuserait (stock négatif, deux équipements dans la même U) | Faible | Sans effet avec le serveur, qui refuse l'import avec un message |

### 17.3 Ce qui a été relu sans rien trouver

Injection de script dans la page, contournement des rôles, routes sans session, injection SQL, pollution de prototype, fichier 3D d'une pièce, traversée de chemin, fuite d'adresses dans le dossier pour une IA, raccourci et icône Windows, flux de travail GitHub.

**Non relu.** Le rendu réel des écrans dans un navigateur avec des textes piégés (lu ligne à ligne seulement) ; les dépendances ; l'installation Linux et Docker ; rien n'a été exécuté sous Windows.
