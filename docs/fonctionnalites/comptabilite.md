# Comptabilité (module entreprise) — lot 1

Décision de Gaspard, 15 déc. 2026. Direction visuelle : maquette interactive claude.ai (artifact FEByWPxPLdpQUa4hQqL2wV). Copie archivée : `docs/maquettes/comptabilite.html` (maquette complète : Management, paie, stocks, OCR, 3 rôles ; seul le lot 1 est codé). Comparaisons : `docs/img/compta-lot1-compare-*.png`. Écarts assumés : navigation par sous-pages et ‹ › de mois (le menu à tuiles de la maquette n'est pas repris) ; filtres et choix en `.cmpSeg` (R42) au lieu des pastilles ; Ventes et Résultat attendent le Bilan de fin de journée (carte Résultat à « — »).

## Activation : par activité (comme « Arbre des objectifs »)
- Interrupteur « Comptabilité » dans la fiche de l'activité (Réglages > Vos activités > modifier, juste après « Arbre des objectifs »), éteint par défaut, enregistré avec le bouton Enregistrer (`PUT /api/activities/:id { comptaOn }`).
- Stockage : colonne `activity_members.comptaOn` (personnelle à chaque membre, comme `treeHidden`), renvoyée par `GET /api/activities` (`comptaOn`).
- Chaque activité allumée a SA comptabilité : clé de données = (userId, activityId) ; journal, mois verrouillés et chiffres séparés. Éteindre masque le module pour l'activité (403 `compta_off`), sans effacer aucune écriture ; rallumer les rend.
- **Accès (15 déc. 2026, décision de Gaspard, maquettes validées)** : AUCUN volet « Comptabilité » dans la barre des volets (retiré de `barre-volets.js` et de `index.html`). L'entrée est une pilule en haut de l'onglet **Objectifs** (même composant `.tasksFilterRow` que « profil | Tous | Rendez-vous » de Tâches, réduit à l'avatar + un bouton, sans « Tous » ni « Rendez-vous »), construite par `compta.js`. Elle affiche « Comptabilité » et ouvre l'écran DANS l'onglet Objectifs (la barre garde Objectifs allumé, `switchTab` dans `app.js`) ; dans l'écran elle affiche « Objectifs » et ramène à la vue Objectifs.
- La pilule n'existe que si au moins une activité a allumé l'interrupteur (`TMT.compta.hasAny`) ; sinon l'onglet Objectifs est inchangé. Plusieurs activités allumées : la puce d'en-tête choisit l'activité ; une seule : ouverture directe, aucune puce de choix. Éteindre le dernier interrupteur depuis le module ramène au premier volet.
- Captures : `docs/img/compta-acces-*.png` (390 et 360 px). Correctif joint : la rangée du haut (`.topbarDefault`) laisse désormais passer le toucher vers les pilules (`barre-volets.css`).

## Périmètre du lot 1
Socle serveur, saisies (achat, charge, encaissement du jour), paiement, annulation, verrouillage de mois, Journal, État des résultats. Un seul point de vente ; directrice seule (aucun partage, aucun rôle).

## Modèle de données (`server/lib/compta.js`, tables créées au démarrage, ON DELETE CASCADE vers users et activities)
- `compta_entries` : userId, activityId, date, label, source (saisie / annulation), type (ach, chg, enc, pay), supplier, category, taxMode, tpsNo, tvqNo, taxNoMissing, receipt (0/1), linkId (paiement ou annulation lié), revDate / revBy / revEntryId (annulation), createdAt, author.
- `compta_lines` : entryId, account, debit, credit (cents entiers). Somme des débits = somme des crédits imposée par le serveur.
- `compta_lock_log` : userId, activityId, month, locked, at, by (historique ; le dernier état fait foi).
- Plan comptable « Commerce » : 1010 Banque, 1020 Caisse, 1030 Encaissements à rapprocher, 1200 Stocks de matières, 1300 TPS à recouvrer, 1310 TVQ à recouvrer, 2100 Fournisseurs, 2200 TPS à remettre, 2210 TVQ à remettre, 3000 Capital, 4000 Ventes, 5000 Coût des produits vendus, 5100 Pertes et invendus, 5200 Écarts de caisse, 6100 Loyer, 6200 Énergie, 6300 Assurance, 6400 Fournitures.

## Règles
- Taxes : TPS 5 %, TVQ 9,975 % sur le montant avant taxes, arrondi au cent ; modes détaxé / TPS seulement / TPS + TVQ / exonéré.
- Achat (1200 ou 6400) ou charge (6100, 6200, 6300) : D compte (HT) + D 1300 + D 1310 ; C 2100 (total). « Déjà payée » = écriture de paiement liée (D 2100, C 1010) à la même date ; sinon « À payer », paiement enregistrable ensuite. Fournisseur obligatoire, montant > 0 ; n° de taxe absent = saisie permise mais marquée.
- Encaissement du jour : D 1010 (carte), D 1020 (comptant), C 1030.
- Jamais de suppression ni de modification : « Annuler cette saisie » passe l'écriture inverse (même date, ou aujourd'hui si le mois est verrouillé), l'original est marqué annulé (rev : date, auteur) ; un achat payé annule aussi son paiement.
- Mois verrouillé : aucune écriture ajoutée (409 `mois_verrouille`) ; un mois ne se verrouille qu'une fois terminé ; verrouiller / déverrouiller est inscrit à l'historique.
- Routes `/api/compta/*` (session, `activityId` obligatoire, membre de l'activité et interrupteur allumé, sinon 403) : `GET journal | summary | results ?activityId&month=AAAA-MM`, `POST entries`, `POST entries/:id/pay | cancel`, `PUT months/:mois/lock`.
- Loi 25 : aucune donnée de tiers hors le nom du fournisseur saisi ; rien journalisé ; tables exportées (clé `compta`) et effacées avec le compte (test/privacy-tables-test.js).
- Ventes : au lot 1 rien ne crédite 4000 (les ventes viendront du futur Bilan de fin de journée) ; les encaissements attendent au 1030. L'Accueil montre donc des ventes à 0 tant que ce module n'existe pas.

## Limites du lot 1
- Justificatif : aucun mécanisme générique de pièces jointes dans le code ; la saisie ne retient que « jointe / absente » (le fichier choisi n'est pas conservé). À brancher avec la clôture.
- Pas de Management ni de Bilan de fin de journée (n'existent pas dans le code).

## Hors lot (à faire)
OCR de factures, multi-points de vente et rôles (Visionneur, Responsable), paie et salaires, stocks, immobilisations, exports, devises, taxes détaillées, clôture.

Tests : `test/fonctionnel-compta.js`. Écran : `public/js/compta.js`, `public/css/compta.css`. Captures : `docs/img/compta-lot1-*.png`.
