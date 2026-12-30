# Fiche Accueil et inscription (2/2) — groupe g1
Suite : de « Domaine » au chrono qui tourne. Voir `scenarios.md`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Domaine à exceller | 3 | 4 | 4 | 4 | 3 | 3,5 | à retoucher | domaine-390 |
| Identité (prénom, nom, téléphone) | 3 | 3 | 4 | 4 | 3 | 3,5 | à retoucher | identite-390/360 |
| Code reçu par texto | 3 | 4 | 4 | 4 | 3 | 3,5 | à retoucher | code-sms-390 |
| Connecter votre IA | 2 | 2 | 3 | 3 | 3 | 2,5 | à refaire | ia-390 |
| Créez vos activités | 3 | 3 | 3 | 4 | 3 | 3,0 | à retoucher | activites-390 |
| Chrono vide (premier usage) | 3 | 4 | 4 | 3 | 2 | 3,0 | à retoucher | chrono-vide-390/360 |
| Type de l’activité (fenêtre) | 2 | 2 | 3 | 2 | 3 | 2,5 | à refaire | type-activite-390/360 |
| Chrono en cours | 4 | 3 | 4 | 4 | 4 | 4,0 | clair | chrono-en-cours-390/360 |
| Chrono en cours — type non choisi (✕) | 3 | 2 | 3 | 4 | 4 | 3,0 | à retoucher | chrono-apres-croix-390 |
| Verrou (mot de passe) | 4 | 4 | 4 | 3 | 4 | 4,0 | clair | verrou-390/360 |

**Domaine à exceller** — Question sans bénéfice annoncé, +1 touche. Correction : Retirer l’étape (ou la rendre facultative dans Réglages) tant qu’elle ne change rien de visible. Effort : petit. `public/app.js (étape onbSteps)`
**Identité (prénom, nom, téléphone)** — Le numéro de téléphone est exigé sans dire pourquoi (code par texto). Correction : Sous le champ : « Sert à retrouver votre compte (un code par texto). » ; adresse déjà facultative : ok. Effort : petit. `public/app.js (#onbDetailStep)`
**Code reçu par texto** — Un 2e code (après celui du courriel) : 12 touches avant le chrono déjà consommées. Correction : Rappeler le numéro (« Code envoyé au +1 514… »). Effort : petit. `public/app.js (onbPhoneCode)`
**Connecter votre IA** — Écran d’arrivée qui demande de choisir un branchement d’IA que l’utilisateur ne connaît pas encore. Correction : Retirer l’écran de l’arrivée ; garder « Mon IA » dans Réglages (déjà présent). Effort : petit. `public/js/connexion-ia.js`
**Créez vos activités** — Trop d’options pour une première activité. Correction : Garder nom + Continuer ; masquer Catégories/Membres/Avancé (disponibles dans Réglages). Effort : moyen. `public/app.js (#onbActivitiesBack, onbDraftName)`
**Chrono vide (premier usage)** — Aucune consigne ; contraste faible. Correction : Ajouter une ligne « Touchez une activité pour démarrer » ; texte clair sur les bandes sombres. Effort : petit. `public/styles.css (.activityChoiceBtn), public/app.js`
**Type de l’activité (fenêtre)** — Fenêtre bloquante avant le 1er chrono, qui revient si on la ferme. Correction : Ne plus la montrer à l’arrivée ; type « Perso » par défaut, modifiable dans Réglages > activité. Effort : petit. `public/app.js (« Quel est le type… »)`
**Chrono en cours — type non choisi (✕)** — Rentrée/Sortie surgissent si la fenêtre de type est fermée par ✕. Correction : Masquer Rentrée/Sortie hors module Comptabilité actif. Effort : petit. `public/app.js, public/index.html (#chronoEntry…)`
