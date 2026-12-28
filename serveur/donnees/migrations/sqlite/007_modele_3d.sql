-- NetCarto — migration 007 : fichier 3D d'une pièce (format OBJ, en texte), affiché dans la vue 3D de la pièce.
-- Facultatif : une pièce sans fichier garde une colonne vide. Sa forme est contrôlée par le serveur avant l'écriture ;
-- la limite de taille est répétée ici.

ALTER TABLE pieces ADD COLUMN modele_3d TEXT CONSTRAINT ck_piece_modele CHECK (modele_3d IS NULL OR length(modele_3d) <= 512000);
