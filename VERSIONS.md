# NetCarto — notes de version

Le numéro de version est le même dans l'interface (affiché à côté du nom), le serveur (ligne de démarrage du journal), le module de supervision et l'image Docker (`docker inspect`). Il change à chaque livraison. Une version qui modifie le schéma de la base le dit ici, avec ce qu'il faut savoir avant de revenir en arrière.

## 0.22.0 — 28 décembre 2026

Une pièce se voit en 3D, et un fichier 3D peut l'habiller. **Le schéma de la base passe au niveau 7.**

**À savoir avant de mettre à jour**

- La base est modifiée : une colonne s'ajoute aux pièces (leur fichier 3D, facultatif). Une sauvegarde « avant-migration » est faite automatiquement. Pour revenir à la version 0.21.0, il faut remettre cette sauvegarde : ce qui a été saisi depuis est perdu (`installation/README.md`, « Revenir à la version précédente »).
- Un fichier 3D fait 512 Ko au plus. Il est enregistré dans la base, comme un fond de plan : beaucoup de fichiers 3D alourdissent le chargement de la page.

**Ajouté**

- **Vue « Pièce 3D »** (Cartographie, à côté de « Baie 3D ») : la pièce en volume, avec ses baies, ses prises murales et ses équipements à leur place réelle. Chaque objet se survole et se choisit. La vue est en coupe à 1,20 m, pour voir dans la pièce ; un bouton l'affiche en entier. Sans fichier 3D, la pièce a des murs simples à ses dimensions.
- **Fichier 3D d'une pièce** (fiche de la pièce, ou barre de la vue 3D) : un fichier au format OBJ habille la pièce — cloisons, mobilier fixe. Il s'écrit à la main, sort d'un logiciel 3D, ou se fait écrire par une IA. Le fichier est contrôlé ligne par ligne ; il doit tenir dans la pièce, ce qui le fait coïncider avec les baies et les prises. Il se télécharge, se remplace et se retire.
- **La règle du fichier 3D**, affichée dans la fenêtre d'import et téléchargeable en Markdown, avec un exemple et une consigne à donner à une IA. Comme celle du fichier d'étage, elle est produite par le code et vérifiée par un essai.

**Choix du format.** OBJ est un format de texte : il ne peut contenir ni lien, ni image, ni code, et une IA l'écrit directement. Les couleurs viennent de noms de matière d'une liste (mur, bois, métal, verre…), que NetCarto rend dans ses deux thèmes. Les fichiers de matières, les textures et le format glTF ne sont pas lus.

## 0.21.0 — 28 décembre 2026

Un étage se décrit dans un fichier et s'importe. **Le schéma de la base passe au niveau 6.**

**À savoir avant de mettre à jour**

- La base est modifiée : une colonne s'ajoute aux étages (la hauteur sous plafond, facultative). Une sauvegarde « avant-migration » est faite automatiquement. Pour revenir à la version 0.20.3, il faut remettre cette sauvegarde : ce qui a été saisi depuis est perdu (`installation/README.md`, « Revenir à la version précédente »).

**Ajouté**

- **Importer un étage** (fiche d'un bâtiment ou d'un étage, dans la Cartographie) : un fichier JSON décrit l'étage, ses pièces, ses prises et la place de ses baies. Il s'écrit à la main, ou se fait écrire par une IA à partir d'un plan. Tout le fichier est contrôlé avant l'import, un aperçu dit ce qui sera créé et modifié, et l'import est une seule opération, annulable. Un étage déjà présent est mis à jour ; l'import ne supprime jamais rien.
- **La règle du fichier**, affichée dans la fenêtre d'import et téléchargeable en Markdown, avec un exemple et une consigne à donner à une IA. Elle est produite par le code : un essai importe l'exemple qu'elle contient.
- **Télécharger l'étage** (fiche d'un étage) : le même fichier, pour un étage existant, à modifier puis à réimporter.
- Hauteur sous plafond d'un étage, facultative : dans le fichier d'étage et dans la fiche de l'étage.

## 0.20.3 — 28 décembre 2026

Sept défauts relevés par la maintenance hebdomadaire du 27 décembre, chacun avec l'essai qui le rejoue. Aucune fonction ne change. Le schéma de la base ne change pas. Détail : `SECURITE.md`, section 13.

**À savoir avant de mettre à jour**

- Un nombre de l'inventaire tient désormais dans la plage des entiers exacts (2^53, environ neuf millions de milliards). Aucune grandeur réelle n'en approche. Une valeur plus grande est refusée à l'écriture et à l'import.
- Une source de supervision qui renvoie plus de 20 000 équipements dans une seule réponse est mise en erreur pour ce relevé.

**Corrigé**

- Un nombre entier démesuré, accepté à l'écriture, rendait ensuite toute la table illisible : la page ne chargeait plus la base, pour personne.
- Supervision : les analyses de texte (débit et message de PRTG, nom d'interface de PRTG et de Zabbix, contrôle d'une adresse IP) se font en un seul passage. La version précédente coupait chaque texte, mais une réponse en contient des milliers. La fusion des sources est calculée une fois par relevé, et non à chaque lecture de l'état.
- Un type de source au nom réservé du langage (`constructor`…) passait le contrôle des réglages.
- Comptes : deux demandes simultanées pouvaient retirer les deux derniers administrateurs. Chaque opération de compte (mot de passe, sessions, ligne d'audit) est maintenant faite entière ou pas du tout.
- Une requête coupée en cours d'envoi écrivait « Erreur interne » au journal.
- Interface : trois tables de libellés et un attribut alignés sur les règles du projet.

## 0.20.2 — 24 décembre 2026

Durcissement : tous les défauts relevés par les maintenances hebdomadaires des 6, 13 et 20 décembre, et les mises à jour de composants qu'elles signalaient. Aucune fonction ne change. Le schéma de la base ne change pas. Détail : `SECURITE.md`, section 13.

**À savoir avant de mettre à jour**

- **Node.js 26.15.0 ou plus récent** est exigé : c'est la version de sécurité du 7 décembre 2026. L'image Docker apporte la 26.15.1 ; `mettre-a-jour.sh` télécharge la dernière version de la branche 26. Sans accès à Internet, apportez une archive `node-v26.15.0` ou plus récente : avec une archive plus ancienne, la mise à jour s'arrête avant de toucher à l'installation en service.
- Une couleur s'écrit `#rrggbb` ou `#rgb`, et le type d'un câble est l'un des cinq types connus. Rien ne change pour ce qui est saisi dans la page. Une base qui contiendrait une autre forme, écrite par l'API sous une version précédente, s'ouvre toujours ; la valeur est à corriger à la prochaine modification de l'objet.
- Un compte verrouillé ne peut plus changer son mot de passe tant que le verrou tient (15 minutes par défaut), même avec le bon mot de passe actuel.
- La page servie par le relais de supervision autonome (`connecteurs/`, option `webRoot`) porte désormais la même politique de sécurité du contenu que celle du serveur : elle n'appelle que l'adresse du relais lui-même.

**Corrigé**

- Relais de supervision autonome : une adresse mal formée, envoyée sans jeton, arrêtait le processus ; un octet nul dans un nom de fichier aussi.
- Un texte démesuré venu de PRTG ou de Zabbix pouvait occuper le serveur pendant des secondes, sans qu'il réponde à personne. Chaque texte reçu est coupé avant d'être analysé.
- Verrou de compte : un essai raté de changement de mot de passe levait le verrou ; la connexion et le changement de mot de passe, envoyés ensemble, ne comptaient que pour un échec.
- Journal : un message d'erreur venu d'une source de supervision ou d'un serveur d'envoi pouvait y écrire une fausse ligne.
- Un secret mal écrit dans les réglages de la supervision était recopié dans l'erreur de démarrage, donc au journal.
- Une source qui répond au compte-gouttes gardait sa liaison ouverte sans fin. Chaque échange a maintenant une durée totale (quatre fois `timeoutMs`).
- « Erreur interne » au lieu d'un refus propre pour une collection au nom réservé du langage (`constructor`…) ou un identifiant mal codé dans l'adresse.
- Limite par adresse : au-delà de 20 000 adresses suivies, tous les blocages étaient levés.
- Interface : réglages de supervision relus du navigateur sans contrôle ; valeur réservée du langage prise pour un type connu ; type de câble libre qui cassait la vue 3D en démonstration ; compteur d'identifiants non contrôlé à l'import.

**Composants**

- Image Docker : `node:26-bookworm-slim` au condensat du 24 décembre 2026 (Node.js 26.15.1).
- Tests lancés par GitHub : `actions/setup-node` 7.2.0.
- Scénarios d'interface : Playwright 1.66.1. La version 1.66.0 échouait sur un scénario de la vue 3D, dont l'attente (8 s) était trop courte pour les machines de GitHub ; les cinq attentes de ce genre passent à 20 s et s'arrêtent dès que le résultat est là.

## 0.20.1 — 1er décembre 2026

Supervision SNMP confrontée à des relevés pris sur de vrais Juniper (EX4600 en pile, QFX5100, MX, SRX), rejoués localement. Le schéma de la base ne change pas.

**Corrigé**

- Voisins LLDP et adresses MAC perdus quand le switch les rattache à l'unité logique d'un port (`ge-0/0/0.0`) : ils reviennent au port physique.
- Port du voisin affiché comme un numéro (« 612 ») entre deux Juniper : c'est maintenant son nom (`ge-0/1/2`), lu dans la description du port.
- Interfaces internes de Junos (`bme0`, `vlan`, `vme`, `jsrv`) comptées comme des ports du switch.
- Famille du voisin mal déduite quand l'agent rend ses capacités en texte.

**Ajouté**

- Un rejoueur de relevés SNMP (`connecteurs/tests/rejoueur-snmprec.js`) et un essai qui passe la source SNMP contre un dossier de relevés réels (`installation/tests/snmp-releves.test.js`).

## 0.20.0 — 1er décembre 2026

Première version numérotée de façon suivie. Elle réunit les corrections des deux audits du 30 novembre 2026 (`SECURITE.md`, sections 11 et 12).

**À savoir avant de mettre à jour**

- **Node.js 26.13.1 ou plus récent** est exigé (la branche 22 n'est plus maintenue après le 30 avril 2027). L'installation par script télécharge la bonne version ; l'image Docker l'apporte. Sans accès à Internet, apportez une archive `node-v26.x.y` et le paquet système `libatomic1`, dont Node.js 26 a besoin (voir `installation/README.md`).
- Le schéma de la base ne change pas : revenir à la version précédente ne demande aucune restauration.
- Les réglages de la supervision sont contrôlés au démarrage. Une clé mal écrite, tolérée jusqu'ici, arrête maintenant le serveur avec un message qui la nomme.
- Par l'API, un nouvel identifiant doit porter le préfixe de sa famille (`site-`, `dev-`, `p-`…). Les objets existants ne sont pas concernés.

**Corrigé**

- Travail en équipe : passé 400 modifications, les saisies de plusieurs postes se refusaient entre elles.
- Une réponse SNMP illisible arrêtait tout le serveur ; un parcours SNMP pouvait ne jamais finir.
- Une restauration pouvait remplacer la base sous un serveur en marche.
- L'annulation d'une opération qui crée et supprime à la fois était incomplète.
- Une fenêtre ouverte pendant qu'un collègue modifiait la base pouvait agir sur un autre objet que celui affiché.
- Zabbix : avec plusieurs hôtes, aucun problème n'était rattaché ; une valeur ancienne s'affichait comme actuelle.
- Le contrôle de santé répondait « ok » pendant une panne du disque.
- Des saisies confirmées pouvaient se perdre sur une coupure de courant.
- Une sauvegarde interrompue restait listée comme bonne ; un saut d'horloge arrêtait les sauvegardes.
- Un switch lent ou un paquet perdu levait une alerte « injoignable » ; un switch lent vidait toute la source SNMP.

**Ajouté**

- Numéro de version affiché dans la page ; avis « rechargez la page » quand le serveur est mis à jour sous une page ouverte.
- Le serveur refuse de démarrer sur une base absente (alors que des sauvegardes existent), abîmée, ou d'un schéma plus récent, et dit quoi faire.
- Un seul serveur par dossier de données.
- Contrôle de chaque saisie : une valeur que la base refuserait n'est jamais écrite.
- Détection de l'appareil branché au bout d'une prise (LLDP et adresses MAC).
- Fichier d'essai Docker (`docker-compose.essai.yml`).
