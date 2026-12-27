# Comptabilité — exports PDF/CSV multi-pages, bouton Outils retiré (27 déc. 2026)

Besoin de Gaspard 27 déc. : retirer le bouton flottant Outils ; icône télécharger à droite du menu des pages ; chaque page exportable en PDF ou CSV, plusieurs à la fois en un seul document ou en documents séparés. Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : pilule Outils supprimée (mode « compta » retiré de barre-volets.js, aucun autre volet ne s'en servait) ; icône « Exporter » dans la rangée .comptaBar ; fenêtre « Exporter » (plage Jour à Année, pages à cocher dont Ventes/Achats/Soumissions/Clients, PDF | CSV, un seul document | séparés) ; route `GET /api/compta/export/page` (lecture seule, mêmes gardes, formules CSV neutralisées, HTML échappé). CSV un seul document = un fichier avec titres de section ; séparés = téléchargements successifs. PDF = page HTML imprimable (« Enregistrer en PDF » du navigateur), un seul document avec sauts de page ou un onglet par page. Pas de ZIP, pas de dépendance.

Disparus avec Outils (non recréés, à décider) : comparaison « préc. X $ · +Y % » de l'Accueil, saisie rapide. Le sélecteur Jour/Sem./Période/Mois/Année vit maintenant dans la fenêtre Exporter et règle aussi la plage affichée.

Captures 390 et 360 px : rangée Saisir | menu | export, fenêtre Exporter (haut, bas), un et plusieurs documents ; exemples exportés dans `exemples/` (données de test). Points connus : ✕ de 32 px (composant partagé .cmpClose) ; blocage des fenêtres multiples par certains navigateurs non testé sur appareil ; budget exporté = celui du mois où commence la plage.

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement, aucune couleur nouvelle, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
