# Design — ce qu'Émilien a validé

Extrait de `DESIGN.md` et des règles R1–R56. En cas de doute, le CSS fait foi. Tout écart : le signaler à Émilien AVANT de coder.

## Principes
- Sombre uniquement. Aucune variante claire.
- Le violet est la couleur principale, halos compris. Aucune autre teinte sans demande.
- Verre : fonds translucides, flou, liseré clair, halo violet flou en bas. Fond de l'app noir pur.
- Une seule technique par fonction : fermer = ✕ (`.cmpClose`), réordonner = glisser-déposer, envoi DANS la zone d'écriture.
- Moins de texte, moins d'étapes. On retire avant d'ajouter. Rien de nouveau sans demande.

## Jetons (variables, jamais de couleur en dur)
- Violet `--purple` #9C8CC8 · texte `--text` · gris `--text-light` · fond `--bg` · carte `--card`.
- Rayons : `--radius-sm` 8, `--radius-lg` 14, `--radius-xl` 20, 999 pour pastilles et champs capsule.
- Espacements : 8, 12, 16 ou 24 px. Toucher : 44 px au moins. Texte : 13 px au moins.
- Rouge (#E0626B) seulement pour supprimer ou retirer. Vert/jaune/rouge : états de semaine.

## Composants uniques (jamais recopiés)
- Bouton principal `.btn.btn-primary` ; inactif = violet pâle (R52) ; Enregistrer (R35, R50).
- Sélecteur `.cmpSeg` · navigation `.cmpNav` · ajout `.cmpAdd` (pointillé gris, + violet).
- Verre commun `.cmpGlass` · feuille du bas `.cmpSheet` · pop-up centré `.communityMembersModal`.
- Fermeture `.cmpClose` en haut à droite · suppression `.cmpRemove` (croix cerclée rouge).
- Champs : fond `--card`, focus violet + halo. Interrupteur `.toggleSwitch`.

## Nouveautés validées (ajoutées ici APRÈS le oui d'Émilien)
- Écran d'accueil (8 déc. 2026, v34) : petit N + phrase « Viser haut. Planifier juste. / Converger ici. » (Jost léger, lilas du N #C4B9E6 avec un reflet foncé (violet des boutons #9C8CC8) en bande courte, gauche à droite, 3,2 s, v41) + bouton « Commencer » pilule violette (#9C8CC8, texte #15111C) + lien violet « J'ai déjà un compte ».
- Feuille « Se connecter » (8 déc. 2026, v35) : monte du bas en verre calme (EXCEPTION demandée par Émilien à « pop-up centré »), ✕ 44 px en haut à droite, Apple violet plein, Google et courriel (pilules comme « Commencer ») en verre violet intermédiaire #9C8CC8 ; le N grandit (×0,46) pendant que phrase et boutons s'effacent. Règle d’Émilien (8 déc.) : l’accueil n’a que 3 nuances : fond #15111C, violet des boutons #9C8CC8, lilas du N #C4B9E6 (phrase et titre ; reflet foncé = violet des boutons).
