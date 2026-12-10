# Checklist R1–R36 et F1–F5 : consentement Loi 25 par case cochée à l'étape « profil » (10 déc. 2026)

Branche `claude/consentement-profil`. Décision d'Émilien (10 déc. 2026) : « on fait ça ». Le compte est créé au code courriel avec acceptation implicite (« En continuant… » sur la feuille, inchangée) ; à l'étape « profil » du parcours d'arrivée, une case « J'accepte les conditions et la politique de confidentialité » est exigée pour continuer. Le serveur (`PUT /api/profile/onboarding`, étape `profil`) refuse sans `termsAccepted === true` (400) et enregistre `termsAcceptMethod='explicite'`, `termsAcceptedAt`, `termsVersion`, `privacyVersion`.

- Écran touché : étape « Quel est votre profil ? » (#onbProfileStep). Captures dans `docs/audits/captures-consentement-profil/` (webp) : avant `avant-390-profil-choisi.webp`, `avant-360-profil-choisi.webp` ; après `apres-{390,360}-profil-choisi-case-decochee.webp` (Continuer grisé) et `apres-{390,360}-profil-choisi-case-cochee.webp` (Continuer actif).
- Composant réutilisé : case `.pollFormRow` (R29), texte `.onbLegalText`, liens qui déclenchent les gestionnaires de #onbLegalTermsLink / #onbPrivacyPolicyLink. Une seule règle CSS ajoutée (`#onbProfileStep .pollFormRow`, `css/reglages.css`) : calage à gauche et marge de 16 px.
- Un compte déjà passé l'étape « profil » n'est pas concerné ; un compte en reprise à cette étape voit la case.

| Règle | État | Justification |
|---|---|---|
| R1 | OK | Action principale unique : « Continuer » (violet). |
| R2 | OK | 8 éléments avec ✕, titre, aide, 5 choix, case, bouton : la case est exigée par la loi (consentement explicite), un choix « Autre » existant. Justifié. |
| R3, R6 | OK | Marge de 16 px autour de la case. |
| R4 | Non touché | Aucune action destructrice. |
| R5 | OK | « J'accepte », mêmes mots que la feuille (« conditions », « politique de confidentialité »). |
| R7 | À surveiller | Case 22 px (composant existant), libellé 14 px ; les liens du texte sont cliquables. Zone de toucher de la case non agrandie (composant partagé, non modifié). |
| R8 | OK | Aucune option : case obligatoire, décochée par défaut. |
| R9 | Justifié | Ajout exigé par la loi 25 ; la phrase de la feuille reste (information avant la saisie). |
| R10 | OK | Captures avant/après 390 et 360 px jointes. |
| R11, R12 | OK | Aucune couleur nouvelle (jetons existants). |
| R13 | OK | ✕ existant, non modifié. |
| R14, R17, R24, R31 | Non touché | Aucun fond ni verre. |
| R15 | OK | Aucune icône. |
| R16, R18, R19, R20, R21, R22 | Non touché | Aucun pôle, onglet, flèche ni séparateur. |
| R23, R29 | OK | Case `.pollFormRow` existante réutilisée, rien recopié. |
| R25, R32 | Non touché | Aucune marque secondaire ni suppression. |
| R26, R27 | Non touché | Aucune fonction retirée ni mécanique inventée. |
| R28 | Non touché | Aucune confirmation. |
| R30 | OK | Décision d'Émilien le 10 déc. 2026, capture finale conforme au plan décrit. |
| R33, R34, R35 | Non touché | Aucun « + », aucun module. |
| R36 | Non touché | Aucune modification de liste. |
| F1, F2, F3, F4, F5 | OK / non touché | Pas d'onglet, pas de doublon de fonction (la case est le consentement explicite, la feuille l'information), rien déplacé ni retiré. |

Tests : `node test/parcours-arrivee-test.js` (refus sans case, `termsAccepted` strictement `true`, méthode `explicite` enregistrée), `node test/face-id-test.js`, `node test/fonctionnel-parcours.js`.
