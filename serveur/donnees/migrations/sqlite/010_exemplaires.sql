-- NetCarto — migration 010 : exemplaires en réserve.
-- Le stock d'un modèle reste un nombre (table « stock »). Cette table porte, sous ce nombre, les exemplaires dont on connaît
-- le numéro de série : où chacun est rangé, d'où il vient. Il n'y en a jamais plus que le stock du modèle (règle du programme).
-- Un numéro de série désigne un seul exemplaire, sans tenir compte de la casse.
-- La pièce est facultative. Une pièce où un exemplaire est rangé, ou un modèle qui en a, ne se supprime pas seul : le même lot
-- doit dire ce que deviennent les exemplaires (aucune suppression en cascade : un numéro de série ne disparaît pas en silence).

CREATE TABLE exemplaires (
  id            TEXT PRIMARY KEY,
  catalogue_id  TEXT NOT NULL REFERENCES catalogue (id),
  serie         TEXT NOT NULL CONSTRAINT ck_exemplaire_serie CHECK (length(trim(serie)) > 0),
  piece_id      TEXT REFERENCES pieces (id),
  lieu          TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  date_entree   TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE UNIQUE INDEX ux_exemplaires_serie ON exemplaires (lower(trim(serie)));
CREATE INDEX ix_exemplaires_modele ON exemplaires (catalogue_id);
CREATE INDEX ix_exemplaires_piece ON exemplaires (piece_id);
