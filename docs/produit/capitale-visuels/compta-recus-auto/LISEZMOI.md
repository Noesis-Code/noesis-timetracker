# Comptabilité : lecture automatique des reçus (janvier 2027, branche claude/recus-auto)

Décision d'Émilien/Gaspard : l'IA PROPOSE, ne décide jamais. Saisir une dépense > Achat / Charge > Importer une photo : fournisseur, date, montant avant taxes, n° de TPS et de TVQ sont préremplis dans le formulaire EXISTANT ; champs modifiables, rien d'enregistré avant Enregistrer, champ illisible ou incohérent laissé vide, champ déjà rempli ou touché jamais écrasé. Fonction de l'abonnement Expansion ; compte gratuit : aucune différence visible.
**BLOQUÉE PAR DÉFAUT** : rien ne s'active sans la variable d'environnement serveur `RECUS_AUTO=1` (absente partout) ; sans elle, aucun appel à l'IA, aucun coût, aucun changement d'interface. Fiche : `docs/fonctionnalites/comptabilite.md` ; test : `test/fonctionnel-compta-recus.js` (faux fournisseur, 42 vérifications).

## Captures
12 captures (390 et 360 px) dans ce dossier : `achat-fonction-bloquee`, `achat-apres-import-bloque` (fonction bloquée : formulaire inchangé), `invite-accord`, `prerempli` (vue défilée : TPS, TVQ et numéros visibles), `recu-flou-champs-vides`, `budget-atteint`. Aucun débordement ; aucun élément visuel nouveau (champs existants, `TMT.ui.confirm` et `.comptaMsg` existants). Testé avec un faux fournisseur : aucun appel réel à l'API.

## Coût estimé (à mesurer dans ai_usage_log, fonction `lecture-recu`)
Haiku (1 $ entrée / 5 $ sortie par million de jetons, `aimodels.PRICES`), image réduite ~1 300 px (~900 jetons d'entrée) + consigne + ~60 jetons de sortie : environ 0,003 $ US par reçu. Plafonds : budget IA du compte (existant) + 10 lectures/minute et 100/jour. Note : la réservation de budget (`estimateMaxCost`) compte l'image en base64 comme du texte et surestime : un compte près de son plafond peut être bloqué un peu plus tôt.

## Checklist R1–R30, R46–R52, F1–F5
R1-R9, R11-R30, R46-R52, F1-F5 : [x] sans objet ou respectés, justification commune : AUCUN bouton, écran, couleur, icône, option ni composant nouveau ; le formulaire, le bouton Importer (`importBtn`), `TMT.ui.confirm`, `.comptaMsg` et `say()` existants sont réutilisés ; mode sombre seulement ; vouvoiement (R57) ; aucune règle de disposition touchée (`compta.css` non modifié). R10 : captures 390/360 px [ ] à faire par le testeur. R50 (bouton Enregistrer collé) : inchangé. R30 : plan = cette fiche (aucun changement visuel).

## À valider (Émilien)
1. Texte de l'accord Loi 25 : libellé PROVISOIRE et neutre dans `public/js/compta.js` (`readReceipt`, marqué « TEXTE À FAIRE VALIDER PAR ÉMILIEN / JURISTE ») ; à faire valider avant toute activation ; politique de confidentialité et CGU (section IA) à compléter : elles ne mentionnent pas l'envoi d'une IMAGE de reçu.
2. Rétention chez Anthropic : l'API n'a pas de paramètre « ne rien conserver » ; la rétention par défaut du fournisseur (contrôles d'abus) est à vérifier/contractualiser (accord « zéro rétention » possible) avant activation.
3. Révocation de l'accord : route `DELETE /api/compta/recus/accord` prête, mais AUCUN interrupteur n'existe dans Réglages (ce serait une option nouvelle) : où le placer ? (refus au premier envoi = saisie manuelle ; il est redemandé une fois par ouverture de l'application).
4. Activation : `RECUS_AUTO=1` sur Railway (staging d'abord), compte Expansion, `ANTHROPIC_API_KEY` ; prix/inclusion dans l'abonnement à confirmer ; surveiller le coût réel par reçu.
5. Limites : PDF et HEIC non lus ; un compte qui utilise sa propre IA non-Anthropic (« Connecter mon IA ») n'est pas garanti.
