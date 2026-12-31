# NetCarto

Outil web de cartographie, d'inventaire et de gestion du matériel réseau physique : câblage, équipements, prises, stock.
NetCarto est un logiciel serveur, avec sa propre base de données ; son interface fonctionne aussi seule dans le navigateur, en démonstration. **Les données fournies dans ce dépôt sont fictives.**

## Deux façons de l'utiliser

| | Serveur NetCarto | Démonstration |
|---|---|---|
| Pour quoi | Travailler sur votre vrai réseau, à plusieurs | Découvrir l'outil |
| Données | Base SQLite sur le serveur | Fictives, gardées dans le navigateur |
| Comment | Installer : [`installation/README.md`](installation/README.md) (Docker, Debian et Ubuntu, ou Windows 10, 11 et Server). Essayer sur son poste : avec Docker, [`installation/README.md`](installation/README.md) ; avec Node.js, [`serveur/README.md`](serveur/README.md) | Page GitHub Pages, ou la section ci-dessous |

Le serveur apporte les comptes et les rôles, le journal d'audit, le HTTPS, les sauvegardes automatiques et la restauration. Il s'installe avec Docker, sur Debian et Ubuntu, ou sous Windows (10, 11 et Server), et fonctionne sans accès à Internet. L'audit de sécurité et les mesures à prendre à l'installation sont dans [`SECURITE.md`](SECURITE.md).

## Ouvrir la démonstration

- **En local :** la page doit être servie par HTTP (un double-clic sur `index.html` ne suffit pas, car le navigateur bloque les modules en local). Dans le dossier du projet, lancez `python3 -m http.server 8000`, puis ouvrez `http://localhost:8000`.
- Aucune connexion Internet n'est nécessaire : Three.js (vue 3D) est fourni avec le projet, dans `js/vendor/three/`.
- **Sur GitHub Pages :** dans le dépôt, allez dans *Settings → Pages*, choisissez *Deploy from a branch*, puis la branche qui contient `index.html` et le dossier `/ (root)`. La page est publiée à l'adresse `https://<utilisateur>.github.io/<dépôt>/`.

## Les quatre onglets

| Onglet | Rôle |
|---|---|
| **Cartographie** | Arbre Site → Bâtiment → Étage → Pièce → Baie → Équipement → Port. Plan 2D, baie en 3D, topologie logique, traçage du câblage. |
| **Inventaire** | Tableau filtrable et triable de tous les équipements, qui tient dans la fenêtre : les colonnes secondaires se retirent quand la place manque. Ajout d'un équipement en choisissant son emplacement sur la carte : une baie, une pièce, ou aucun après un avertissement ; les équipements sans emplacement sont comptés. Recherche, export CSV et JSON. Sur téléphone, une fiche courte par équipement. |
| **Matériel disponible** | Catalogue (onze catégories de matériel réseau, plus Imprimantes et Autres), fiche technique, aperçu 3D, stock. Rangement du stock : la pièce de la carte et un repère libre (armoire, étagère, boîte), avec filtre et regroupement. Exemplaires de réserve identifiés par leur numéro de série, qui les suit à l'installation et au retour en stock. Filtre « Stock bas », feuille de stock à télécharger. Installation et retrait. |
| **Tableau de bord** | Indicateurs, occupation des ports et des baies, PoE, alertes, historique. |

Les onglets partagent la même base : une modification faite dans l'un apparaît tout de suite dans les autres.

Raccourcis : `/` pour la recherche, `Ctrl+Z` pour annuler, `Échap` pour fermer une fenêtre.

## Données

- La base est un objet JSON unique, sauvegardé dans le navigateur (`localStorage`, clé `netcarto:db:v1`).
- **Exporter / Importer** (boutons en haut à droite) : fichier JSON complet de la base.
- **Réinitialiser** : recharge le jeu de données fictif, ou repart d'une base vide.

### Modèle de données

```text
meta       { app, schemaVersion, updatedAt, demo, seq }
vlans      [{ id, name, color, subnet }]
sites      [{ id, name, code, address }]
buildings  [{ id, siteId, code, name }]
floors     [{ id, buildingId, level, name, width, height, planImage }]      dimensions en mètres
rooms      [{ id, floorId, name, type, x, y, w, h }]
racks      [{ id, roomId, catalogId, name, heightU, x, y, serial, installDate, status }]
devices    [{ id, catalogId, hostname, rackId, u, roomId, x, y, serial, ip, mac, firmware, installDate, status, layer?, notes }]
ports      [{ id, deviceId, idx, name, kind, role, speed, status, vlan, poe:{ capable, watts }, mac, connected, description }]
outlets    [{ id, roomId, label, x, y, usage }]
cables     [{ id, a, b, type, length, color, label }]                       a et b : id d'un port ou d'une prise
catalog    [{ id, category, brand, model, ref, template, mount, heightU, layer, ports:[…], poeBudgetW, poeDrawW, powerW, firmware, specs, visual, description }]
stock      [{ catalogId, available, threshold, location, roomId }]     un nombre par modèle ; roomId : la pièce de rangement
units      [{ id, catalogId, serial, roomId, location, notes }]        exemplaires en réserve identifiés, jamais plus nombreux que le stock
interventions [{ id, ref, title, note, date, assignee, status, createdBy, createdAt, doneAt }]
history    [{ id, ts, type, text, ref }]
```

- Un équipement en baie porte `rackId` et `u` (U la plus basse occupée). Un équipement hors baie porte `roomId`, `x` et `y`.
- Un port de panneau de brassage ou de tiroir optique a le rôle `pp` (passif). Il accepte deux câbles : le lien permanent à l'arrière, le cordon à l'avant.
- La quantité installée d'un modèle n'est pas stockée : elle est calculée à partir des équipements.

## Démarrer sur votre propre réseau

1. Cliquez sur *Réinitialiser* (flèche circulaire, en haut à droite) et choisissez **Base vide**. Elle n'a ni site, ni équipement, ni modèle : les modèles se prennent dans la bibliothèque (onglet *Matériel*), au fur et à mesure.
2. Dans la Cartographie, créez le **site**, puis depuis la fiche de droite : *Ajouter un bâtiment*, *Ajouter un étage* (avec ses dimensions en mètres), *Ajouter une pièce*.
3. Pour aller plus vite, utilisez le bouton **Pièce** du plan : tracez un rectangle à la souris, il s'aligne tous les 50 cm.
4. Renseignez le stock dans *Matériel disponible*, puis installez les baies et les équipements.
5. Adaptez les **VLAN** depuis le tableau de bord (bouton *VLAN*).

Chaque étape est annulable avec `Ctrl+Z`. Pensez à *Exporter* régulièrement : les données restent dans votre navigateur.

## Ajouter un modèle d'équipement

**Depuis la bibliothèque :** onglet *Matériel* → *Modèles fournis*. NetCarto est livré avec une bibliothèque de modèles, rangés par catégorie. Une base neuve n'en contient aucun : ouvrez une catégorie, puis ajoutez à votre matériel ceux dont vous avez besoin. Les catégories de la colonne de gauche suivent votre matériel. La bibliothèque est dans l'application : elle ne demande aucune connexion, et grandit avec les versions.

**Depuis l'interface :** onglet *Matériel disponible* → *Nouveau modèle*. Choisissez la catégorie, le gabarit 3D, les groupes de ports, la couleur de façade, le stock de départ.

**Avec une photo réelle :** dans le même formulaire, renseignez *Photo de façade* (URL ou data URI). La photo remplace la façade générée dans la vue 3D.

**Dans le code :** pour ajouter un modèle à la bibliothèque, ajoutez une entrée dans `defaultCatalog()` (fichier `js/catalogue.js`). Exemple :

```js
C('cat-mon-switch', 'switch', 'Marque', 'Modèle 24P', 'REF-24P', 'switch', 'rack', 1, {
  ports: [g('rj45', 24, 1000, { poe: true, prefix: 'Gi1/0/' }), g('sfp+', 4, 10000, { role: 'uplink', prefix: 'Te1/1/' })],
  poe: 370, power: 80, color: '#26333b', accent: '#049fd9',
}),
```

**Nouvelle forme 3D :** ajoutez un gabarit dans `GABARITS` (fichier `js/3d/facades.js`). Un gabarit de type `facade` décrit un équipement 19" dessiné sur un canvas. Un gabarit de type `object` renvoie vers une fonction de `OBJECTS` (fichier `js/3d/objets.js`) qui construit la géométrie.

## Ajouter un plan réel

1. Dans la Cartographie, sélectionnez l'étage.
2. Dans la fiche de droite, cliquez sur *Importer un plan* et choisissez une image (PNG, JPG ou SVG).
3. L'image s'affiche en fond du plan, étirée sur les dimensions de l'étage (`width` × `height`, en mètres). Activez le mode *Édition* pour replacer les prises, bornes et baies à la souris.

Préférez une image de moins de 2 Mo : elle est enregistrée dans la base locale.

## Décrire un étage dans un fichier

Plutôt que de créer les pièces une à une, un étage peut se décrire dans un fichier JSON : ses dimensions, ses pièces, ses prises murales et ses baies (une baie absente est créée, si le fichier donne son modèle). Le fichier s'écrit à la main, ou se fait écrire par une IA à partir d'un plan.

1. Dans la Cartographie, sélectionnez le bâtiment ou l'étage, puis *Importer un étage*.
2. La fenêtre affiche **la règle du fichier**. *Télécharger la règle (.md)* la donne en Markdown : c'est ce texte qu'on remet à une IA, avec le plan. *Télécharger un exemple* donne un fichier complet.
3. Choisissez le fichier : NetCarto le contrôle en entier et montre ce qui sera créé ou modifié. Un fichier refusé n'est jamais importé à moitié.
4. *Importer*. L'opération s'annule avec Ctrl+Z.

Un étage déjà présent est mis à jour ; l'import ne supprime jamais rien. *Télécharger l'étage*, sur la fiche d'un étage, donne ce même fichier pour un étage existant : à modifier, puis à réimporter.

NetCarto ne contient pas d'IA et n'appelle aucun service extérieur : l'IA travaille de son côté, NetCarto reçoit un fichier.

## Faire décrire un étage complet par une IA

Trois fichiers suffisent à décrire un étage équipé et câblé. Ils s'importent dans cet ordre, chacun avec son aperçu :

| Ordre | Fichier | Ce qu'il crée | Où l'importer |
|---|---|---|---|
| 1 | L'étage (JSON) | Pièces, prises murales, baies | Cartographie, fiche du bâtiment, *Importer un étage* |
| 2 | Les équipements (CSV) | Switchs, panneaux, bornes, téléphones | Inventaire, *Importer* |
| 3 | Le câblage (JSON) | Les liaisons : prise, panneau, port de switch | Cartographie, fiche du bâtiment, *Importer un câblage* |

Chaque fenêtre d'import affiche la règle de son fichier et la donne à télécharger.

Pour faire écrire ces fichiers par une IA (Cowork, Claude Code ou une autre), la fiche d'un bâtiment propose le **Dossier pour une IA** : un seul fichier, qui contient la consigne, l'état du bâtiment et les règles. On le remet à l'IA ; elle pose ses questions, puis écrit les fichiers un par un. Les adresses IP, les adresses MAC et les numéros de série n'y figurent que si l'on coche la case.

L'IA n'accède jamais à NetCarto. Un import ne supprime rien, et s'annule avec Ctrl+Z : on ajuste ensuite à la main ce qui doit l'être.

## Voir une pièce en 3D

La vue *Pièce 3D* de la Cartographie montre la pièce en volume, avec ses baies, ses prises et ses équipements à leur place. Elle s'ouvre depuis la fiche d'une pièce (*Vue 3D*) ou par l'onglet de la vue.

Le bouton *Vue 360* y place au milieu de la pièce, à hauteur d'yeux : on regarde tout autour en glissant, et un clic sur le sol y mène. Un nouveau clic ressort vers la vue d'ensemble. C'est le modèle de NetCarto vu de l'intérieur, pas une photo.

Un **fichier 3D** peut habiller la pièce : cloisons, mobilier fixe. *Importer un fichier 3D*, sur la fiche de la pièce, affiche la règle de ce fichier (format OBJ, en texte) et la donne à télécharger en Markdown, avec un exemple. Le fichier doit tenir dans la pièce : c'est ce qui le fait coïncider avec ce que NetCarto y pose. Sans fichier 3D, la pièce s'affiche avec des murs simples.

## Supervision en direct

NetCarto peut afficher l'état **mesuré** des équipements et des ports à la place de l'état saisi : LEDs de la vue 3D, ports, plan, alertes. La base n'est pas modifiée ; la fiche d'un port montre les deux états et signale un écart.

Le réglage se fait avec l'icône de jauge en haut à droite (*Sources de données*) :

| Source | Usage |
|---|---|
| Aucune | États saisis à la main (par défaut) |
| Simulation | Fait vivre la démonstration, sans équipement |
| Relais NetCarto | État réel, remonté depuis PRTG ou depuis les switchs en SNMP |

Le relais est un petit service à installer sur votre réseau : voir [`connecteurs/README.md`](connecteurs/README.md). Il a été testé contre des simulateurs, pas encore sur du matériel réel.

## Sécurité

Cette page est publique. **Ne mettez pas de vraies données dans ce dépôt.** Un mot de passe en JavaScript dans une page publique ne protège rien.

Pour travailler avec les vraies données, plusieurs options :

1. **Hébergement interne** : copier `index.html` et les dossiers `css/` et `js/` sur un serveur web de l'intranet, accessible seulement depuis le LAN ou le VPN. C'est le plus simple et le plus sûr.
2. **Dépôt privé et GitHub Pages privé** (GitHub Enterprise Cloud) : accès réservé aux membres de l'organisation.
3. **Authentification devant la page** : reverse proxy avec SSO ou LDAP (Nginx, Authelia, Authentik), ou Cloudflare Access.
4. **Données séparées du code** : garder la page publique avec la démo, et importer le JSON réel localement. Il reste dans le navigateur et n'est jamais commité.
5. **Évolution avec backend** : NetBox comme source de vérité, ou une petite API avec base de données, rôles et journal d'audit.

## Développement

Aucune étape de build : les fichiers sont des modules JavaScript natifs, chargés tels quels par le navigateur.

```text
index.html            structure de la page
css/style.css         thème et mise en page
js/main.js            point d'entrée
js/config.js          constantes
js/utils.js, icones.js
js/catalogue.js       bibliothèque : les modèles fournis avec NetCarto
js/demo.js            jeu de données fictif
js/store.js           état, annulation, sauvegarde
js/forme.js           forme imposée à chaque donnée (contrôle d'un fichier importé)
js/services/etage-fichier.js, cablage-fichier.js, modele-obj.js, regle-import.js   fichiers d'import (étage, câblage, fichier 3D d'une pièce) : lecture, contrôle, et leurs règles affichées
js/services/dossier-ia.js   le « dossier pour une IA » : consigne, état d'un bâtiment et règles en un seul fichier
js/services/          logique métier (câblage, topologie, traçage, stock…)
js/3d/                moteur 3D (Three.js) : baie, objet seul, pièce
js/ui/                interface : socle, cartographie, inventaire, matériel, tableau de bord
```

- Sens des dépendances : `config → utils → store → services → 3d → ui`.
- Tests de bout en bout dans `tests/` : `npm install` puis `npm test` (Chromium piloté par Playwright).
- Tests du relais dans `connecteurs/` : `npm install` puis `npm test`.
- Seule bibliothèque externe : Three.js `0.160.0`.
- Ce dépôt ne contient que la solution, sur la branche `main`. Le suivi du projet (cahier des charges, décisions, journal) est tenu à part, dans un dépôt privé.
