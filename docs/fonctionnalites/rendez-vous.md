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

## Hors périmètre (à faire en phase 2 ou après avis d'un juriste)
Prix, paiement, Stripe, commission, création de compte client, bouton sur le profil d'un expert (Communauté), courriel de confirmation (aucun envoi vers un tiers n'est branché : la confirmation s'affiche sur la page), annulation par le client, rappel.

## À valider par un juriste
Texte de consentement (finalité, destinataire, hébergement Railway Amsterdam, droit de retrait par admin@compagnienoesis.com), durée de conservation (le nom, le courriel et la note restent dans le texte de la tâche tant que la personne ne la supprime pas), et mention du transfert hors Québec.

## Planificateur (ouvert)
Rien ne protège un rendez-vous : `goalscaptureplace.js#redispatchOverdue` (tâche non cochée dont le jour est passé) et `goalsoverload.js` (surcharge ; `pinned` ligne ~180 ne couvre que réforme et maintenance urgente) peuvent le déplacer. Pour le protéger : ajouter `rdv_bookings.itemId` aux tâches `pinned` de goalsoverload.js et l'exclure des requêtes de redispatchOverdue, goalsperiodlate.js (~165) et changeproposals.js (~68). Non fait (planificateur non modifié).
