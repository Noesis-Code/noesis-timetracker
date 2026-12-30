# Fiche Aide et textes d’explication — groupe g1
Captures `captures/g1/`. Justifications : `justifications-aide.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Aide et suggestions | 2 | 4 | 4 | 4 | 3 | 3,5 | à retoucher | aide-390 |
| Information IA (fenêtre au 1er passage Objectifs) | 3 | 2 | 2 | 4 | 4 | 3,0 | à retoucher | consent-ia-390 |
| États vides rencontrés (Chrono vide, Profil, Centre) | 3 | 4 | 4 | 3 | 2 | 3,0 | à retoucher | chrono-vide-390 / profil-390 |

**Aide et suggestions** — Aucun écran d’aide réel ; icônes 32/36 px. Correction : Renommer « Suggestion ou bug » ; ajouter 3 réponses courtes (« Comment lancer le chrono ? »…). Effort : moyen. `public/index.html (#feedbackMessageInput)`
**Information IA (fenêtre au 1er passage Objectifs)** — Texte légal long non résumé. Correction : Résumer en 3 phrases + lien « En savoir plus » ; bouton 48 px. Effort : petit. `public/index.html (#aiNoticeModal), public/legal-en.js`
**États vides rencontrés (Chrono vide, Profil, Centre)** — États vides sans action. Correction : Un bouton d’action par état vide (« Démarrer un chrono », « Écrire »). Effort : petit. `public/index.html, public/i18n.js`
