-- NetCarto — migration 009 : la liste des catégories du catalogue quitte la base.
-- La migration 001 l'avait écrite dans une contrainte de la table « catalogue ». La version 0.27.0 a ajouté deux catégories
-- (Imprimantes, Autres) dans l'interface : la base les refusait, et la fonction ne marchait qu'en démonstration.
-- La liste est désormais tenue par le programme (serveur/donnees/schema.js), contrôlée avant chaque écriture : ajouter une
-- catégorie ne demandera plus de reconstruire une table.
--
-- SQLite ne sait pas retirer une contrainte : la table est reconstruite, à l'identique, sans elle.
-- Les groupes de ports sont recopiés aussi : ils sont supprimés avec le catalogue (ON DELETE CASCADE).
-- Les tables qui désignent un modèle (stock, baies, équipements) ne sont pas touchées ; leurs références sont vérifiées
-- à la validation de la transaction, quand le catalogue a retrouvé toutes ses lignes.

CREATE TEMP TABLE catalogue_avant AS SELECT * FROM catalogue;
CREATE TEMP TABLE catalogue_ports_avant AS SELECT * FROM catalogue_ports;
DROP TABLE catalogue;

CREATE TABLE catalogue (
  id                TEXT PRIMARY KEY,
  categorie         TEXT NOT NULL CONSTRAINT ck_catalogue_categorie_presente CHECK (length(categorie) > 0),
  marque            TEXT NOT NULL DEFAULT '',
  modele            TEXT NOT NULL CONSTRAINT ck_catalogue_modele CHECK (length(modele) > 0),
  reference         TEXT NOT NULL DEFAULT '',
  gabarit           TEXT NOT NULL,
  montage           TEXT NOT NULL,
  hauteur_u         INTEGER NOT NULL DEFAULT 0 CONSTRAINT ck_catalogue_hauteur CHECK (hauteur_u >= 0),
  niveau            TEXT,
  budget_poe_w      REAL NOT NULL DEFAULT 0,
  conso_poe_w       REAL NOT NULL DEFAULT 0,
  puissance_w       REAL NOT NULL DEFAULT 0,
  firmware          TEXT NOT NULL DEFAULT '',
  caracteristiques  TEXT NOT NULL DEFAULT '{}',
  couleur           TEXT NOT NULL DEFAULT '',
  accent            TEXT NOT NULL DEFAULT '',
  logo              TEXT NOT NULL DEFAULT '',
  image_facade      TEXT NOT NULL DEFAULT '',
  largeur_m         REAL,
  profondeur_m      REAL,
  description       TEXT NOT NULL DEFAULT ''
) STRICT;

INSERT INTO catalogue SELECT * FROM catalogue_avant;
INSERT INTO catalogue_ports SELECT * FROM catalogue_ports_avant;
DROP TABLE catalogue_avant;
DROP TABLE catalogue_ports_avant;
