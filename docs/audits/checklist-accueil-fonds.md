# Checklist R1–R30 / F1–F5 — fonds de l'écran d'accueil (10 déc. 2026)

Branche `claude/accueil-fonds`. Écran : `#bootSplash` (accueil, personne non connectée). 5 peintures du domaine public (Roerich, Aivazovsky, Bierstadt, Hodler, Church), WebP ≤ 100 Ko dans `public/img/accueil/`, une par ouverture (dernière retenue dans `localStorage.noesis_accueil_fond`, jamais deux fois de suite), fixe pendant la visite. Animation « sort du noir » (canvas, 2,2 à 5,8 s), séquence ≈ 6,5 s, filtre noir, zone et ombre du texte par image (--f, --z, --ts), voile en dégradé ; bas du N en verre liquide opaque (jetons `--glass-opaque-*`), reduced-motion = affichage direct. Captures 390 et 360 px des 5 fonds prises avant livraison.

- R1 oui : action principale = « Commencer », inchangée.
- R2 oui : N + phrases + bouton, rien d'ajouté.
- R3, R4, R19, R20, R21, R22, R44, R45, R46 n/a : aucun champ, liste ni navigation.
- R5 oui : aucun texte nouveau.
- R6 oui : aucune marge modifiée.
- R7 oui : bouton 52 px, texte inchangé.
- R8, R9 oui : rien ajouté, rien retiré.
- R10 oui : captures 390/360 des 5 fonds.
- R11 oui : seule la peinture apporte des couleurs ; voile noir neutre, aucune teinte violette, aucun vert.
- R12 n/a : aucune couleur sémantique.
- R13 oui : aucun ✕ ajouté.
- R14 oui avec écart : bas du N en verre opaque via jeton ; le flou (backdrop-filter) est impossible sur un polygone SVG, remplissage translucide + liseré `--glass-border` seulement.
- R15 oui : aucune icône touchée.
- R16 n/a : aucune couleur de pôle.
- R17 oui : verre plus opaque que le calme, réservé au bas du N (demande d'Émilien), pas de verre sur le texte ni le bouton.
- R18 n/a : barre des volets absente de l'accueil.
- R23, R25, R26, R27, R29 oui/n/a : aucun contrôle nouveau, rien recopié.
- R24 oui : un seul verre fort à l'écran.
- R28 oui : pas de rouge.
- R30 oui : plan fourni par Émilien (maquettes rr-*), captures finales conformes aux cadrages de la consigne.
- Fond de l'app / verre (R31, R40) n/a : écran d'accueil hors app.
- F1–F5 n/a : aucune fonction ajoutée, déplacée ni retirée.

Écart signalé : trois phrases au lieu de deux lignes ; flou du verre impossible sur un polygone SVG.

## Captures (390 et 360 px)
Dossier `captures-accueil-fonds/` : état final des 5 fonds (`<fond>-final-390.webp`, `<fond>-final-360.webp`) et état à 4 s d'animation pour Navire qui passe et Sierra Nevada (`<fond>-animation-4s-390.webp`, `-360.webp`). Fonds : `blue-cliff`, `navire-qui-passe`, `sierra-nevada`, `hodler`, `church-twilight`.

## Droits des images (domaine public, licence « Public domain » indiquée par Wikimedia Commons)
- Nicholas Roerich, « Blue Cliff » : https://commons.wikimedia.org/wiki/File:Nicholas_Roerich_-_Blue_Cliff.jpg
- Ivan Aïvazovski, « Passing Ship on a Moonlit Night » : https://commons.wikimedia.org/wiki/File:Ivan_Konstantinovich_Aivazovsky_-_Passing_Ship_on_a_Moonlit_Night.jpg
- Albert Bierstadt, « Sierra Nevada Morning » (1870) : https://commons.wikimedia.org/wiki/File:Sierra_Nevada_Morning_oil_1870_Albert_Bierstadt.jpg
- Ferdinand Hodler, « Eiger, Mönch und Jungfrau in der Morgensonne » (1908) : https://commons.wikimedia.org/wiki/File:Hodler_-_Eiger,_M%C3%B6nch_und_Jungfrau_in_der_Morgensonne_-_1908.jpg
- Frederic Edwin Church, « Twilight in the Wilderness » : https://commons.wikimedia.org/wiki/File:Twilight_in_the_Wilderness_by_Frederic_Edwin_Church_(3).jpg
Les WebP sont recompressés depuis les versions 1920 px de Commons (1036 à 1766 px de large selon le poids ≤ 100 Ko), non retouchés.

## Comportement vérifié
Fond choisi une fois par visite (`sessionStorage`, identique après rechargement) ; `localStorage` ne sert qu'à éviter le même fond deux fois de suite. Bouton « Commencer » activé par la fin de son fondu (~6,8 s), filet à 7 s.
