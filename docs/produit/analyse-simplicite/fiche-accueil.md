# Fiche Accueil et inscription (1/2) — groupe g1
Captures `captures/g1/` (390 et 360 px). Justifications : `captures/g1/justifications-accueil.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Accueil (Commencer) | 2 | 3 | 4 | 3 | 3 | 3,0 | à retoucher | accueil-390/360 |
| Continuer avec (Apple/Google/courriel) | 4 | 4 | 5 | 4 | 4 | 4,0 | clair | continuer-avec-390 |
| Courriel | 5 | 4 | 5 | 4 | 3 | 4,0 | clair | courriel-390 |
| Code reçu par courriel | 3 | 4 | 4 | 4 | 3 | 3,5 | à retoucher | code-390 |
| Création du mot de passe (2 écrans) | 4 | 4 | 4 | 3 | 4 | 4,0 | clair | mdp-390 |
| Face ID (proposition) | 4 | 3 | 4 | 4 | 3 | 3,5 | à retoucher | face-390 |
| Conditions et politiques | 3 | 4 | 3 | 4 | 3 | 3,5 | à retoucher | legal-390 |

**Accueil (Commencer)** — Le bouton Commencer n’apparaît qu’après ~13 s de séquence animée ; le slogan n’explique pas l’app. Correction : Rendre Commencer actif dès ~2 s (ou toucher = saute l’animation) ; remplacer le slogan par une phrase de 8 mots disant l’usage (« Notez votre temps, planifiez vos tâches »). Effort : petit. `public/index.html (séquence .spCta, #bsStart)`
**Code reçu par courriel** — Renvoi grisé quasi illisible ; l’adresse n’est pas rappelée. Correction : Sous le titre : « Code envoyé à <courriel> » ; renvoi à pleine opacité (désactivé = texte, pas fantôme). Effort : petit. `public/index.html (#bsCodeView)`
**Face ID (proposition)** — Écran supplémentaire pour une option facultative, affiché tel quel dans le Chromium de test. Correction : N’afficher que si l’appareil le gère (déjà testé ?) sinon supprimer ; à défaut proposer l’option plus tard dans Réglages. Effort : petit. `public/index.html (#bsFaceView)`
**Conditions et politiques** — « Accepter » seul : quoi ? et la ligne « 16 ans » n’est ni action ni case. Correction : Une seule case : « J’accepte les conditions, la politique de confidentialité et j’ai 16 ans ou plus ». Effort : petit. `public/index.html (#bsLegalView)`
