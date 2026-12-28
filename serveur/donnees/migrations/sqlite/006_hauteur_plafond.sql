-- NetCarto — migration 006 : hauteur sous plafond d'un étage, en mètres.
-- Facultative : un étage sans hauteur garde une colonne vide. Elle sert à la vue 3D d'une pièce et se donne dans le fichier d'étage.

ALTER TABLE etages ADD COLUMN hauteur_plafond REAL CONSTRAINT ck_etage_hauteur CHECK (hauteur_plafond IS NULL OR (hauteur_plafond >= 2 AND hauteur_plafond <= 20));
