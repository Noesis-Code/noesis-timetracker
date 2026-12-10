# Prise de rendez-vous, phase 1 (5 déc. 2026, décisions d'Émilien)

Code : `server/lib/rendezvous.js` (règles), `server/routes/rendezvous.js` (routes), `server/lib/rendezvouspage.js` (page publique), `public/js/rendez-vous.js` (réglages), `test/fonctionnel-rendez-vous.js`.

## Règles
- Réglages dans les réglages d'une activité, d'un pôle ou d'un secteur, sous « Avancé » (replié), ligne « Rendez-vous » qui se déroule sur place (R36). Jamais dans les objectifs ni dans un volet. Un seul bouton Enregistrer : celui de la fiche.
- Héritage comme « responsable » : secteur, puis pôle, puis activité. Une ligne propre (même désactivée) arrête l'héritage ; « Reprendre l'héritage » la retire.
- Qui règle : propriétaire, responsable d'activité ou responsable de la catégorie (`portee.peutEcrireTache`). Les rendez-vous vont à la personne qui a enregistré les réglages effectifs.
- Disponibilités OFFERTES (une plage par jour, lundi = 1 ... dimanche = 7, tranches de 15 min), UNE durée par lien (curseur .cmpSlider, 5 à 240 min, pas d’une minute), battement au curseur (0 à 60 min, pas d’une minute). Anciennes durées 15/30/45 : la première est reprise. Le lien et les réglages sont rattachés à UNE activité, UN pôle ou UN secteur ; la tâche arrive dans ce pôle/secteur (un pôle qui a des secteurs ne reçoit pas de tâche : premier secteur, règle verrouillée). Un créneau tous les (durée + battement). Ce n'est pas un horaire de tâches.
- Lien : `/rdv/<jeton>` (144 bits, un par catégorie), page publique sans compte, 28 jours offerts, délai minimal 60 min, fuseau de la personne qui règle (en-tête du client), America/Toronto par défaut.
- Réservation : prénom, nom, courriel, note (500 max), case de consentement Loi 25 obligatoire (refus 422). Un rendez-vous devient une TÂCHE du jour du propriétaire, titre « Rendez-vous à 14 h 30 (30 min) - Prénom Nom » SEULEMENT (jamais courriel ni note : le titre est lu par le flux calendrier, l'IA connectée, les membres, l'export) ; courriel et note restent dans `rdv_bookings`, lisibles par le propriétaire via `GET /api/rendez-vous/:itemId` (aucun écran). Supprimer la tâche efface la ligne (déclencheur SQL) et libère le créneau. Pôle avec secteurs : premier secteur ; activité : premier pôle.
- Double réservation impossible : index unique + vérification des chevauchements (durée + battement) par PERSONNE, d'un lien à l'autre, dans une transaction.
- Sécurité : lecture 60/min par IP, réservations 6/heure par IP et 60/jour par lien, champ piège, validation stricte, la page n'expose que le nom d'affichage, jamais d'identifiant, `no-store`, `noindex`, `Referrer-Policy: no-referrer`. Nom, courriel et note effacés de `rdv_bookings` 90 jours après le rendez-vous (au démarrage, puis chaque jour).

## Lot 3 (7 déc. 2026) : courriels, déplacer / annuler, bouton Réserver
- Message type : champ des réglages (500 caractères au plus, vide = « Bonjour, voici les détails de ton rendez-vous. »), même zone « Avancé > Rendez-vous ». Il ouvre chaque courriel au client.
- Courriels par Resend (`server/lib/mail.js`), texte seulement, sans la note ni l'adresse du propriétaire (pas de reply-to) : confirmation à la réservation, déplacement (ancien et nouveau moment), annulation. État du courriel de confirmation dans `rdv_bookings.mailStatus` (ok | failed).
- Dans la tâche (panneau de modification d'une tâche « Rendez-vous à … ») : bloc Rendez-vous avec jour, heure (pas de 5 min), « Déplacer » et « Annuler le rendez-vous » (rouge, confirmation). `POST /api/rendez-vous/:itemId/deplacer|annuler`, réservés au propriétaire ; déplacer refuse le passé et tout chevauchement (durée + battement). Repli visible : si l'envoi échoue, la tâche (ou le message d'annulation) affiche « Le courriel n'a pas pu partir, écris toi-même à … ».
- Bouton « Réserver » sur le profil d'un membre (Communauté) : `GET /profile/:id/public` ajoute `rdvToken` (lien actif de la personne, l'activité d'abord ; null sur son propre profil). Il ouvre `/rdv/<jeton>` dans un nouvel onglet.
- Les tâches n'ont pas d'heure : seuls les autres rendez-vous retirent des créneaux.
- Variables : `RESEND_API_KEY` et `RESEND_FROM` (domaine d'expédition vérifié sur Resend ; sans domaine, `onboarding@resend.dev` n'écrit qu'au compte Resend, donc les clients ne recevraient rien : le repli s'affiche).

## Hors périmètre (à faire après avis d'un juriste ou sur demande)
Prix, paiement, Stripe, commission, création de compte client, annulation par le client, rappel.

## À valider par un juriste
Texte de consentement (finalité, destinataire, hébergement Railway Amsterdam, droit de retrait par admin@compagnienoesis.com), durée de conservation (le nom, le courriel et la note restent dans le texte de la tâche tant que la personne ne la supprime pas), et mention du transfert hors Québec.

## Planificateur (ouvert)
Rien ne protège un rendez-vous : `goalscaptureplace.js#redispatchOverdue` (tâche non cochée dont le jour est passé) et `goalsoverload.js` (surcharge ; `pinned` ligne ~180 ne couvre que réforme et maintenance urgente) peuvent le déplacer. Pour le protéger : ajouter `rdv_bookings.itemId` aux tâches `pinned` de goalsoverload.js et l'exclure des requêtes de redispatchOverdue, goalsperiodlate.js (~165) et changeproposals.js (~68). Non fait (planificateur non modifié).

## État au 7 déc. 2026 (lots 4 à 6) et points d'entrée à vérifier

- **Réglages** : Réglages > Activités > « Modifier cette activité » > Avancé > **Rendez-vous** : pop-up en 3 étapes (durée et battement au curseur ; créneaux d'un jour précis + semaine type ; message du courriel, plateformes, lien, trois chiffres). Portée au choix : activité, pôle ou secteur (`public/js/rendez-vous.js`).
- **Page publique** `/rdv/<jeton>` : calendrier du mois, créneaux, coordonnées + consentement, confirmation (maquette V4 B9 à B11). Un lien par plateforme (`rdv_plat_links`).
- **Profil Communauté** : bouton « Réserver » si le membre a un lien actif.
- **Tâche de rendez-vous** (onglet Tâches) : Déplacer / Annuler ; le client est prévenu par courriel (Resend), repli visible. Le jour de la tâche est protégé du planificateur par le déclencheur SQL `rdv_garde_jour`.
- **Chiffres** : rendez-vous, visites (ouverture de la page publique, supposition à confirmer), taux.
- **Reste** : domaine d'expédition Resend à vérifier (compte Resend + DNS) ; création de compte client (B13/B14) après avis juridique ; onglet Agenda de la maquette (n'existe pas dans l'app) ; texte de consentement à faire valider par un juriste.

## Dans l'agenda (9 déc. 2026, demande de Gaspard)
Bouton « Rendez-vous » à droite du filtre de l'onglet Tâches : ouvre le pop-up de réglages (activité du filtre, sinon la première où l'on peut régler). Les rendez-vous pris par des clients s'affichent aussi comme événements du calendrier (« Rendez-vous – Prénom Nom », heure, rattachés au pôle/secteur du lien ; ni courriel ni note) en plus de la tâche. Code : `rdvEventsInRange` (`server/lib/externalcalendar.js`), `buildRdvBtn` (`public/js/aujourdhui.js`), test `test/fonctionnel-rendez-vous-agenda.js`.

## Événement seul, tâches facultatives, fiche (9 déc. 2026, décisions de Gaspard ; serveur)
- Une réservation est un ÉVÉNEMENT du calendrier seulement (plus de tâche par défaut, `itemId` nul). Réglage hérité `autoTasks` (faux par défaut) + `tasks` (1 à 5 : `{title ≤100, minutes 1-240, when: veille|jour|lendemain}` ; vide et actif = « Préparer le rendez-vous », 15 min, veille). Les tâches créées (« titre – Prénom Nom ») ne sont PAS liées (`taskIds` sert seulement à retirer le nom après 90 jours) ; supprimer une tâche ne supprime pas le rendez-vous. Anciennes réservations avec `itemId` : tout marche comme avant.
- `rdvEventsInRange` renvoie toutes les réservations (`rdv, rdvId, name, via`, jamais courriel ni note) ; rattachement = celui du lien sauf modification (`affSet/affAct/affPole/affSector/affSectorLabel`, « aucun » = `affSet=1` et `affAct` nul). Événements perso : `id` et `note` (colonne `note`, 500 max).
- Routes (propriétaire seulement, no-store) : `GET|PATCH /api/rdv-bookings/:id`, `POST /api/rdv-bookings/:id/deplacer|annuler` (même logique et courriels que les routes par tâche), `GET|PATCH /api/calendar/user-events/:id`, `GET /api/rendez-vous/summary` (enabled, links, bookings, visits, rate).

## Visibilité du bouton « Rendez-vous » de l'agenda (10 déc. 2026, maquette P6 de Gaspard)
- Le bouton de la rangée du filtre (onglet Tâches) est INVISIBLE tant qu'aucun endroit (activité, pôle, secteur) n'a la prise de rendez-vous activée (ligne propre enabled = 1), et pendant le chargement. On l'active par la carte « Découvrir » ou Réglages > Activité > Avancé > Rendez-vous.
- Ensuite : filtre sur une activité seule = visible seulement si l'activité elle-même est activée ; filtre sur un pôle/secteur = visible si l'endroit ou un ancêtre est activé (le panneau « Mes disponibilités » / « Mes liens de réservation » ouvre le pop-up sur CE pôle/secteur, étape 2 ou 3) ; « Tous » = visible dès qu'un endroit est activé, panneau = liste des endroits activés.
- Serveur : `GET /api/rendez-vous/places` (`rendezvous.places`). Interface : `TMT.rdvAgenda.targets/panel`, `TMT.rendezVous.open(id, onSaved, step, scopeKey)`. La section « Prise de rendez-vous » sous la liste du jour est supprimée.
