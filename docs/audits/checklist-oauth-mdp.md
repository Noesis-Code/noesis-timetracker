# Checklist R1–R29 / F1–F5 — Apple/Google suivis du mot de passe (11 déc. 2026)

Branche `claude/oauth-mot-de-passe`. Aucun élément visuel nouveau : après Apple/Google, un compte avec mot de passe voit la vue `#bsLockView` EXISTANTE (verrou) ; sans mot de passe, la vue `#bsPwdNewView` existante (titre « Bienvenue {nom}. », champ « Choisissez un mot de passe »). Captures regardées : `captures-oauth-mdp/apres-apple-390.png` et `apres-apple-360.png` (vue « Bienvenue Emilien. / Entrez votre mot de passe »). Pas de capture « avant » : l'avant était l'entrée directe dans l'app, sans vue.

Justification commune (cochée = conforme par réutilisation) : la vue n'est ni créée ni modifiée (HTML/CSS inchangés), seuls les appels qui l'ouvrent changent.

- [x] R1 Une action principale violette (Continuer) — vue existante.
- [x] R2 Moins de 7 éléments (titre, ✕, champ, Continuer, Face ID, lien oublié).
- [x] R3 Champs groupés — inchangé.
- [x] R4 Aucune action destructrice ajoutée.
- [x] R5 Libellés courts, mêmes mots que le verrou et courriel + code.
- [x] R6 Espacements inchangés (CSS non touché).
- [x] R7 Cibles ≥ 44 px, texte ≥ 13 px — inchangé.
- [x] R8 Aucune option ajoutée.
- [x] R9 Aucun élément ajouté ; rien retiré.
- [x] R10 Captures 390 et 360 px jointes.
- [x] R11 Palette inchangée.
- [x] R12 Aucune couleur sémantique ajoutée.
- [x] R13 ✕ en haut à droite = déconnexion locale, retour à « Commencer ».
- [x] R14 Verre inchangé.
- [x] R15 Icônes inchangées.
- [x] R16 Sans objet (couleurs de pôle non touchées).
- [x] R17 Verre calme/fort inchangé.
- [x] R18 Sans objet (barre des volets non touchée).
- [x] R19 Sans objet (Réglages non touchés).
- [x] R20 Sans objet (pages non touchées).
- [x] R21 Sans objet (aucune flèche).
- [x] R22 Sans objet (aucune séparation).
- [x] R23 Sans objet (aucun nouveau contrôle).
- [x] R24 Aucun verre fort ajouté.
- [x] R25 Sans objet.
- [x] R26 Sans objet (aucune fonction retirée).
- [x] R27 Mécanique du verrou réutilisée (aucune nouvelle).
- [x] R28 Pas de confirmation ajoutée.
- [x] R29 Aucun contrôle récurrent recopié.
- [x] F1 Aucun onglet ajouté. F2 Une fonction, un endroit (le verrou sert aux deux entrées). F3 Sans objet. F4 Sans objet. F5 Aucune fusion qui retire une fonction.

Sécurité / serveur (hors design) : le serveur pose toujours la session à l'identification Apple/Google ; le mot de passe n'est exigé que par le client (verrou, `inert` sur #app, échec de l'ouverture = déconnexion locale). Nouvelle colonne additive `users.emailProvenAt` : un courriel prouvé par un code garde son mot de passe lors d'un rattachement Apple/Google ; NULL = ancien comportement.

- R30 : vue réutilisée sans changement visuel (pas de capture du plan) ; décision d'Émilien du 9 déc. 2026 : pas d'attente de son Oui, validation après sur staging ; captures finales 390 et 360 px jointes (captures-oauth-mdp/).
