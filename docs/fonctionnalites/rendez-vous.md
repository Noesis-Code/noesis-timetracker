# Prise de rendez-vous, phase 1 (5 déc. 2026, décisions d'Émilien)

Code : `server/lib/rendezvous.js` (règles), `server/routes/rendezvous.js` (routes), `server/lib/rendezvouspage.js` (page publique), `public/js/rendez-vous.js` (réglages), `test/fonctionnel-rendez-vous.js`.

## Règles
- Réglages dans les réglages d'une activité, d'un pôle ou d'un secteur, sous « Avancé » (replié), ligne « Rendez-vous » qui se déroule sur place (R36). Jamais dans les objectifs ni dans un volet. Un seul bouton Enregistrer : celui de la fiche.
- Héritage comme « responsable » : secteur, puis pôle, puis activité. Une ligne propre (même désactivée) arrête l'héritage ; « Reprendre l'héritage » la retire.
- Qui règle : propriétaire, responsable d'activité ou responsable de la catégorie (`portee.peutEcrireTache`). Les rendez-vous vont à la personne qui a enregistré les réglages effectifs.
- Disponibilités OFFERTES (une plage par jour, lundi = 1 ... dimanche = 7, tranches de 15 min), durées 15/30/45 (une ou plusieurs), battement 0/5/10/15/30 min. Un créneau tous les (durée + battement). Ce n'est pas un horaire de tâches.
- Lien : `/rdv/<jeton>` (144 bits, un par catégorie), page publique sans compte, 28 jours offerts, délai minimal 60 min, fuseau de la personne qui règle (en-tête du client), America/Toronto par défaut.
- Réservation : prénom, nom, courriel, note (500 max), case de consentement Loi 25 obligatoire (refus 422). Un rendez-vous devient une TÂCHE du jour du propriétaire (« Rendez-vous à 14 h 30 (30 min) - Nom - courriel - note »), jamais un objectif ; pôle avec secteurs : dans son premier secteur ; activité : dans son premier pôle.
- Double réservation impossible : index unique + vérification des chevauchements (durée + battement) par PERSONNE, d'un lien à l'autre, dans une transaction.
- Sécurité : lecture 60/min par IP, réservations 6/heure par IP et 60/jour par lien, champ piège, validation stricte, la page n'expose que le nom d'affichage, jamais d'identifiant, `no-store`, `noindex`, `Referrer-Policy: no-referrer`. Courriel et note effacés de la table `rdv_bookings` 90 jours après le rendez-vous.

## Hors périmètre (à faire en phase 2 ou après avis d'un juriste)
Prix, paiement, Stripe, commission, création de compte client, bouton sur le profil d'un expert (Communauté), courriel de confirmation (aucun envoi vers un tiers n'est branché : la confirmation s'affiche sur la page), annulation par le client, rappel.

## À valider par un juriste
Texte de consentement (finalité, destinataire, hébergement Railway Amsterdam, droit de retrait par admin@compagnienoesis.com), durée de conservation (le nom, le courriel et la note restent dans le texte de la tâche tant que la personne ne la supprime pas), et mention du transfert hors Québec.
