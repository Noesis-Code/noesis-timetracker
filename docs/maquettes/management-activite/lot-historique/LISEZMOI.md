# Management : lot « Rapport du jour : envoi automatique et historique » (28 déc. 2026)
Branche `claude/team-rapport-auto`. Fiche : `docs/fonctionnalites/management.md` (section « Rapport du jour : résumé automatique et historique »). Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant, `origin/staging`) et `final-<écran>-390|360.png` (après), 780×1688 et 720×1600 px (facteur 2).

## Demande (tâche 6 du chantier Team, citée telle quelle depuis `docs/fonctionnalites/CHANTIER-TEAM.md`)
« **6. Rapport du jour : envoi automatique et historique.**
Fini quand : la Direction reçoit le résumé à l'heure déjà réglable et peut consulter les 30 derniers jours, sans nouveau canal (notifications existantes, aucun courriel). »

## Plan (R30), honnêtement
Pas de maquette séparée validée. Le plan = la capture `plan-rapport-*` de `origin/staging` : le Rapport du jour actuel, sans ligne d'historique. Les pages ajoutées **réutilisent les composants existants** : `head`, `gl`, `gr` (listes de verre à flèche ›), `bt` (titre de section), la pastille `.dotc` des incidents, le bouton lien « Exporter » du Rapport du jour. Aucune règle CSS nouvelle, aucun composant nouveau.

## Contenu du lot
- **Envoi** : inchangé. C'est le « résumé du jour » du lot D (notification existante de type `resume`, compteurs seulement, aucun courriel, aucun nouveau canal), à l'heure réglée dans « Notifications par rôle › Résumé de fin de journée » (18:00 à défaut), une fois par jour et par destinataire. **Décision de produit à confirmer** : dans un document neuf, `NOTIF.on` est vide, donc le résumé est à « Non » pour tous les rôles tant que la Direction ne l'a pas activé. Je n'ai pas changé ce défaut (changer ce que reçoivent les gens sans qu'ils l'aient demandé relève d'Émilien et de Gaspard) ; l'activer par défaut pour la Direction est une ligne à changer si vous le voulez.
- **Historique** : `doc.RJ`, un instantané compact par jour (compteurs faites / à faire / à valider / bloquées / en retard / incidents / sans personne / en avance / total, et 10 titres au plus de tâches non réalisées, 60 caractères ; aucun nom d'employé en champ, mais les titres de tâches sont du texte libre de la Direction et peuvent contenir un nom ; purgés à 30 jours et supprimés avec l'activité ou le compte), 30 jours au plus, posé par le serveur à l'heure du résumé **même si la notification est désactivée ou le push non configuré**. Un seul instantané par jour : la clé est le jour, dans le document lui-même (rien à perdre ni à purger à part au redémarrage). Un jour sans aucune tâche n'est pas enregistré. Le « jour » et l'heure sont ceux de **America/Toronto** (comme tout le serveur).
- **Droits** : écrit par le serveur seulement (le PUT de la Direction garde le `RJ` du serveur) ; réservé à la Direction par `viewFor` ; validé (forme, 30 jours, 3 Ko par jour ; le serveur vise 1,5 Ko en octets). Un `RJ` déjà stocké ne bloque jamais un PUT.
- **Changement de comportement** : l'heure d'envoi des notifications existantes (résumé du jour, escalades, formations) passe de l'heure du serveur à l'heure de Toronto (America/Toronto).
- **Écrans (Direction)** : sur le Rapport du jour, ligne « Historique (30 jours) · 30 jours enregistrés ›» → liste des jours (plus récent d'abord, « X faites / Y non faites », pastille rouge et « · N incident(s) » si incidents) → toucher un jour : détail en lecture seule (9 compteurs, titres des tâches non réalisées) ; ✕ revient d'un cran. Bouton « Exporter » de la liste : CSV d'une ligne par jour (BOM UTF-8, séparateur « ; », 11 colonnes, protection des formules).

## Vérifications faites (navigateur réel, Chromium 390 et 360 px, serveur réel redémarré, base temporaire)
Serveur de la branche, comptes Direction (compte entreprise), Responsable, deux Acteurs reliés par de vraies invitations. Aujourd'hui = lundi 28 déc. 2026.
1. **Historique fabriqué par le vrai code** : 35 jours simulés (23 nov. → 27 déc., 18:30 de Toronto) par `runManagementHistory` avec temps injecté, document modifié entre chaque jour : le tableau garde 30 jours (28 nov. → 27 déc.), purge correcte.
2. **Écrans** : ligne « Historique (30 jours) · 30 jours enregistrés » ; liste de 30 jours, 27 déc. en tête, 28 nov. en bas, 8 pastilles d'incident ; détail du 23 déc. (7 faites, 2 non faites, 1 incident, titres) sans champ de saisie ; ✕ du détail → liste, ✕ de la liste → Rapport ; **état vide** (« Aucun jour enregistré pour l'instant… », pas de bouton Exporter) ; aucun défilement horizontal (390/390 et 360/360).
3. **Export** : `historique-rapport-2026-12-28.csv`, BOM EF BB BF, 32 lignes (méta, en-tête, 30 jours), 11 colonnes partout, ordre décroissant ; activité renommée « =Boulangerie+cmd » : la cellule devient `'=Boulangerie+cmd`.
4. **Rôles** : Responsable, Acteur et Acteur 2 : `RJ` absent du GET (le mot n'apparaît nulle part dans la réponse).
5. **Document périmé** : PUT à jour avec un `RJ` falsifié → 200, `RJ` du serveur intact ; PUT sur version périmée → 409, `RJ` intact ; PUT sans `RJ` → 200, `RJ` conservé.
6. **Redémarrages réels** : l'heure du résumé mise à 00:00, premier démarrage : le balayage ajoute le 28 déc. (30 jours, le plus ancien purgé) ; arrêt, deuxième démarrage réel : même tableau, même version du document (aucun second instantané) ; un processus séparé avec l'instant simulé du 28 déc. 18:30 : `saved = 0`.
7. Aucune erreur JavaScript de page (Direction, 390 et 360 px).
Tests : `node --check` sur chaque `.js` touché ; `test/management-test.js` 288 réussis, 0 échec ; `test/management-notif-test.js` OK ; les deux sous `TZ=UTC` et `TZ=America/Toronto` (résultat identique) ; `scripts/check-fiches.js` OK ; suite complète : 310 réussies, 46 échecs sur la branche contre 308 et 48 sur `origin/staging` extrait : **aucun échec propre à la branche** (tous les échecs de la branche sont aussi des échecs de staging, y compris `notif-liens-test` ; staging en a 2 de plus : intégrité des fichiers et garde des sources).

## Limites et défauts relevés
- **Résumé à « Non » par défaut** (voir plus haut) : tant que la Direction ne l'active pas, personne ne reçoit le résumé, mais l'historique, lui, s'enregistre quand même.
- **Un jour tombe si le serveur est arrêté de l'heure du résumé à minuit** : l'instantané est pris au premier balayage après l'heure (toutes les 10 min) ; aucun rattrapage des jours manqués, ils restent absents de la liste.
- **Instantané pris à l'heure du résumé** : une tâche faite ensuite, avant minuit, n'y figure pas.
- **Dates des anciens jours** : un jour n'est jamais recalculé ; si une tâche est supprimée plus tard, l'historique ne change pas (c'est voulu).
- **Titre à deux lignes** : « Historique du rapport » passe sur 2 lignes à 390 et 360 px à cause des liens « Réglages › » et « Exporter » et du ✕ (même mise en page que les autres pages du module).
- **Pastille** : les lignes avec incident sont décalées vers la droite de la largeur de la pastille (comportement du composant `gr`, comme dans le Rapport du jour).
- Les titres du détail d'un jour sont tronqués à 60 caractères, 10 au plus ; le détail le dit (« Les N premières ») seulement quand il y en a plus.
- L'historique couvre les jours enregistrés depuis le déploiement : pas de reprise des jours passés.
