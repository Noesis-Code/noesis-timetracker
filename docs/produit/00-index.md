# Index produit — TimeTracker (Noèsis)

**Lire d'abord `DECISIONS.md`, puis ce fichier, puis le fichier du sujet, EN ENTIER à chaque message.** Jamais de survol.
Chaque fichier fait 40 lignes au plus. Au-delà : prévenir Émilien et découper en deux.

## Routage : de quoi parle le message ?
| Sujet du message | Fichier à relire |
|---|---|
| État de tout : fait, à faire, bloqué | `etat.md` (lire en premier) |
| Apparence, couleur, bouton, fenêtre, composant | `design.md` |
| Créer un compte, se connecter, mot de passe, Face ID, installation | `01-compte-connexion.md` |
| Connexion Apple / Google, variables Railway | `connexion-apple-google.md` |
| Première arrivée, premières fonctions | (à créer, dans l'ordre du parcours) |
| IA dans l'app, qui paie, ChatGPT, appareil | `ia-dans-lapp.md` |
| Une fonction retirée de l'app | `mis-de-cote/` (une fiche par fonction) |

## Règles de travail
- Une nouveauté visuelle : je signale l'écart au design, Émilien confirme, je code.
- Émilien valide le rendu : alors seulement la nouveauté entre dans `design.md`.
- Mis de côté = interface retirée, code et données gardés, fiche dans `mis-de-cote/` (où est le code, comment réactiver).
- Contrôle de taille : `node scripts/check-fiches.js`.

## Anciens documents (longs, gardés)
`DESIGN.md` (racine) et `docs/regles/regles-rangement.md` restent la référence détaillée, à découper peu à peu dans `design.md`.
