# Fiche Connexions extérieures (groupe g6)

Connexions fictives (`CONNEXIONS_FAKE=1`), calendrier ICS, Mon IA. Aucune connexion Apple/Google réelle atteignable (seul le fournisseur « Test fictif »). Justifications : `justifications-connexions.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Réglages — entrées de connexion | 3 | 3 | 4 | 2 | 4 | 3,0 | à retoucher | reglages-connexions-390.png |
| Mes données — calendrier ICS + export | 3 | 2 | 3 | 3 | 2 | 2,5 | à refaire | donnees-ics-390.png |
| Connexions (liste, consentement) | 4 | 4 | 3 | 4 | 4 | 4,0 | clair | connexions-390.png |
| Mon IA — Connecter mon IA | 3 | 3 | 3 | 3 | 3 | 3,0 | à retoucher | monia-390.png |

**Écrans < 4 : problème → correction la plus simple (effort, fichier)**

- **Réglages — entrées de connexion** — Trois entrées pour « brancher l’extérieur » : Mon IA (Claude…), Mes données (calendrier), Connexions (Banque, courtier, Meta) ; « Meta » inexpliqué ; sous-titre « Langue, notifications, mo… » coupé à 390 px. → Une seule ligne « Connexions » (IA, calendrier, banque) ; raccourcir le sous-titre de Préférences. (moyen ; `public/index.html (settingsGroup), public/js/connexions.js`)
- **Mes données — calendrier ICS + export** — Champ « https://…/basic.ics » ; l’aide (« adresse ICS ») est cachée dans un « i » de 20 px dont l’infobulle recouvre le bouton « Ajouter » ; une adresse fausse est acceptée (« Agenda enregistré. ») ; erreur « URL invalide. » sans consigne ; textes à 12 px. → Écrire « Lien de votre agenda » + une ligne visible (« Dans Google Agenda : Paramètres > lien secret iCal ») ; refuser un lien injoignable ; message d’erreur « Ce lien ne fonctionne pas : copiez-le depuis… » ; boutons à 13 px et 44 px. (moyen ; `public/app.js:10107, public/index.html:3375`)
- **Mon IA — Connecter mon IA** — « Partiel / Absent » (mode IA) mêlés à « Connecter mon IA » ; « adresse de connexion », « case ci-dessous » ; « Détails » à 12 px. → Séparer en deux écrans (mode / connexion) ou replier la connexion sous « Avancé » ; « Créer le lien » ; texte « Détails » à 13 px. (moyen ; `public/js/connexion-ia.js`)
