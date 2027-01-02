# Comptabilité — envoi réel de courriel (Resend) — 2 janv. 2027

Branche `claude/courriel-reel`. Facture et relance partent par Resend avec la facture en PDF jointe. Vrai envoi seulement en production (clé + `RAILWAY_ENVIRONMENT_NAME=production`) ; sur staging le destinataire est remplacé par `COMPTA_COURRIEL_TEST_TO` (objet « [TEST] »). Sans clé : simulé comme avant.

## Modifications d'interface (textes seulement, composants existants)
- Aperçu d'envoi : ligne d'information du mode (test / simulé) et mention « La facture est jointe en PDF (nom) ».
- « Courriel et signature » : ligne du mode + une phrase sur le « De » (domaine de Noèsis, nom affiché) et le « Répondre à ».
- Ligne du détail de facture : « Envoyé le … à … », « Échec de l'envoi : … · réessayez par Envoyer », « Envoi simulé le … ».
- Aucun bouton, écran ni couleur nouveau. Captures 390 / 360 px à prendre après déploiement sur staging (écrans : aperçu, réglages, détail avec ligne d'échec).

## Checklist R1–R30 (changement de texte seulement)
R1–R29 : sans objet ou inchangés (aucune structure, aucun composant, aucune couleur, aucun bouton ni champ ajouté ; les lignes d'information réutilisent `comptaDetailSub`, les messages réutilisent `msg comptaMsg`). R57 vouvoiement : tous les textes vérifiés (test `fonctionnel-compta-courriel-reel.js`). R30 : pas de changement visuel de plan ; captures finales à joindre sur staging.

## À valider par Gaspard
1. Domaine Resend vérifié (DNS), `RESEND_FROM="Noèsis <facturation@domaine-verifie>"` posé sur Railway production (et staging).
2. Staging : poser `RESEND_API_KEY` et `COMPTA_COURRIEL_TEST_TO` (votre boîte de test), envoyer une facture et une relance, ouvrir le PDF joint (mise en page, accents, totaux).
3. Production : ne poser `RESEND_API_KEY` que le jour voulu ; le premier envoi réel partira au vrai client.
4. Loi 25 : volet texte et évaluation à venir plus tard (rien de juridique rédigé ici).
5. Suivi des rebonds (webhook Resend) : À FAIRE, non construit.

## Captures et vérification
10 captures (390 et 360 px) dans ce dossier : `reglages`, `apercu`, `envoye`, `echec`, `limite`. Aucun débordement ; aucun élément visuel nouveau (lignes d'information et messages existants). Testé sans aucun envoi réel (faux fournisseur). Un délai d'attente de 15 s a été ajouté à l'appel Resend (`mail.js`) après le contrôle du testeur : une panne de Resend se termine en échec visible, réessai possible. Écart connu : ✕ de fermeture à 32 px (composant commun).
