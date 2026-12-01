# NetCarto — notes de version

Le numéro de version est le même dans l'interface (affiché à côté du nom), le serveur (ligne de démarrage du journal), le module de supervision et l'image Docker (`docker inspect`). Il change à chaque livraison. Une version qui modifie le schéma de la base le dit ici, avec ce qu'il faut savoir avant de revenir en arrière.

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
