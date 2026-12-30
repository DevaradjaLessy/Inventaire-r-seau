/* Icône de NetCarto pour Windows (menu Démarrer, liste des programmes) : le même dessin que l'icône de la page, tracé ici point par point.
   Aucun outil ni fichier binaire dans le dépôt : l'icône se fabrique avec l'archive, et s'essaie sur toute machine.
   Format ICO à images PNG (Windows Vista et suivants). */
'use strict';
const zlib = require('zlib');

const FOND = [0x11, 0x1a, 0x18], TRAIT = [0x34, 0xd3, 0x99];
/* Le dessin, dans un carré de 24 : un fond aux coins arrondis, la lettre N et trois barres */
const SEGMENTS = [[5, 17, 5, 7], [5, 7, 12, 17], [12, 17, 12, 7], [16, 7, 19, 7], [16, 12, 19, 12], [16, 17, 19, 17]];
const RAYON = 5, DEMI_TRAIT = 1;

const dansLeFond = (x, y) => { const dx = Math.max(RAYON - x, 0, x - (24 - RAYON)), dy = Math.max(RAYON - y, 0, y - (24 - RAYON)); return dx * dx + dy * dy <= RAYON * RAYON; };
const surLeTrait = (x, y) => SEGMENTS.some(([x1, y1, x2, y2]) => { const vx = x2 - x1, vy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy))), px = x1 + t * vx - x, py = y1 + t * vy - y; return px * px + py * py <= DEMI_TRAIT * DEMI_TRAIT; });

/* Image de `cote` points de côté, en rouge-vert-bleu-opacité ; chaque point est la moyenne de 4 × 4 mesures, pour des bords doux */
function tracer(cote) {
  const N = 4, pixels = Buffer.alloc(cote * cote * 4);
  for (let j = 0; j < cote; j++) for (let i = 0; i < cote; i++) {
    let fond = 0, trait = 0;
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) { const x = (i + (a + 0.5) / N) * 24 / cote, y = (j + (b + 0.5) / N) * 24 / cote; if (!dansLeFond(x, y)) continue; fond++; if (surLeTrait(x, y)) trait++; }
    const o = (j * cote + i) * 4, part = fond ? trait / fond : 0;
    for (let c = 0; c < 3; c++) pixels[o + c] = Math.round(FOND[c] + (TRAIT[c] - FOND[c]) * part);
    pixels[o + 3] = Math.round(255 * fond / (N * N));
  }
  return pixels;
}
const morceau = (type, donnees) => { const corps = Buffer.concat([Buffer.from(type, 'latin1'), donnees]), tete = Buffer.alloc(4), fin = Buffer.alloc(4); tete.writeUInt32BE(donnees.length); fin.writeUInt32BE(zlib.crc32(corps) >>> 0); return Buffer.concat([tete, corps, fin]); };
/* Image PNG (couleurs et opacité sur 8 bits) */
function png(cote) {
  const pixels = tracer(cote), lignes = Buffer.alloc(cote * (cote * 4 + 1)), entete = Buffer.alloc(13);
  for (let j = 0; j < cote; j++) pixels.copy(lignes, j * (cote * 4 + 1) + 1, j * cote * 4, (j + 1) * cote * 4);   // chaque ligne commence par l'octet « sans filtre »
  entete.writeUInt32BE(cote, 0); entete.writeUInt32BE(cote, 4); entete[8] = 8; entete[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), morceau('IHDR', entete), morceau('IDAT', zlib.deflateSync(lignes, { level: 9 })), morceau('IEND', Buffer.alloc(0))]);
}
const COTES = [16, 32, 48, 256];
/* Fichier .ico : un sommaire, puis une image par taille */
function icone() {
  const images = COTES.map(png), tete = Buffer.alloc(6 + 16 * images.length);
  tete.writeUInt16LE(1, 2); tete.writeUInt16LE(images.length, 4);
  let place = tete.length;
  images.forEach((image, n) => { const o = 6 + 16 * n; tete[o] = tete[o + 1] = COTES[n] % 256; tete.writeUInt16LE(1, o + 4); tete.writeUInt16LE(32, o + 6); tete.writeUInt32LE(image.length, o + 8); tete.writeUInt32LE(place, o + 12); place += image.length; });
  return Buffer.concat([tete, ...images]);
}
module.exports = { COTES, icone, png, tracer };
if (require.main === module) { const cible = process.argv[2]; if (!cible) { console.error('Usage : node icone.js <fichier.ico>'); process.exit(2); } require('fs').writeFileSync(cible, icone()); }
