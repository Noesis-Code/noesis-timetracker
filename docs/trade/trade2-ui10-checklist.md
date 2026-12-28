# Trade 2, lot 12 (en-tête de Trade sans croix) : checklist R1 à R59, F1 à F5 et captures

Branche `claude/trade2-sans-croix2`. Fichiers : `public/js/trade2.js` (`buildHeader` : la croix ✕ de l'en-tête est retirée), `public/sw.js` (CACHE_VERSION seule), suivi (`docs/produit/file-attente.md`). Demande de Gaspard, 27 déc. 2026 (« enlève la croix en haut à droite », rien à la place), avec le feu vert qu'il dit avoir reçu d'Émilien ; **non vérifié par cette session** : Émilien valide sur staging avant `main`.

**Écart à la règle R13** (fermeture d'un plein écran = croix ✕) : justifié par la demande. La page Trade se ferme déjà quand on touche un volet de la barre ou une autre ligne du tiroir (`trade2.js`, écouteur de clic) (le bouton « + » ouvre le tiroir ; toucher « Temps » ferme Trade, vérifié à 390 et 360 px) ; Échap ne ferme que les fenêtres, pas la page ; les fenêtres (pop-ups) de Trade gardent leur croix ✕. Si Émilien refuse l'écart, rétablir `TMT.ui.closeBtn(close, 'Fermer')` dans `buildHeader` (une ligne).

Captures (390 et 360 px) : `captures/ui10-01-entete-sans-croix-*.png`.

## Checklist
- R1 à R12 [x] sans objet : aucun élément ajouté, aucune couleur, rien de déplacé hors l'élément retiré. R13 [x] écart justifié ci-dessus (demande explicite, autre sortie existante, fenêtres inchangées).
- R14 à R59 [x] sans objet : aucun composant, texte, champ, fenêtre ni style touché. R30 [x] demande de Gaspard ; plan = capture finale `ui10-01-entete-sans-croix-390.png`.
- F1 à F4 [x] sans objet ; F5 [x] la croix de l'en-tête de Trade est retirée à la demande ; rien d'autre.
