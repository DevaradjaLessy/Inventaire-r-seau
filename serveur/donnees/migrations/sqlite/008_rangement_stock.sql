-- NetCarto — migration 008 : pièce de rangement d'une ligne de stock.
-- Facultative : un stock sans pièce est « non rangé ». Le repère (armoire, étagère, boîte) reste dans la colonne « lieu », en texte libre.
-- Une pièce où du stock est rangé ne se supprime pas seule : le même lot doit dire où va ce stock (l'interface le remet « non rangé »).
-- Pas de remise à vide automatique par la base : elle changerait le stock sans le dire aux autres postes.

ALTER TABLE stock ADD COLUMN piece_id TEXT REFERENCES pieces (id);
CREATE INDEX ix_stock_piece ON stock (piece_id);
