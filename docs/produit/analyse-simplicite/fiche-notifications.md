# Fiche Notifications — groupe g1
Captures `captures/g1/`. Justifications : `justifications-notifications.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Réglages > Notifications | 3 | 4 | 5 | 3 | 2 | 3,5 | à retoucher | notif-reglages-390 |
| Centre de notifications (Invitations et demandes de suivi) | 2 | 3 | 4 | 4 | 4 | 3,5 | à retoucher | centre-notif-390 |

**Réglages > Notifications** — Phrase serveur technique ; interrupteur 40×22 px. Correction : Remplacer par « Notifications indisponibles sur cet appareil » ou masquer la section. Effort : petit. `public/app.js, public/i18n.js`
**Centre de notifications (Invitations et demandes de suivi)** — Seul centre de notifications introuvable (pas de cloche dans la barre). Correction : Donner à l’icône un libellé « Invitations » et un point rouge si non lu ; ✕ 44 px. Effort : petit. `public/index.html (#profileNotifBtn, #notifPanelClose)`
