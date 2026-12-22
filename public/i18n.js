// Noèsis — traduction de l'interface (français / anglais)
//
// Principe volontairement simple, pour ne rien casser dans le reste de
// l'app : la CLÉ de traduction est la phrase française elle-même, telle
// qu'elle est déjà écrite dans index.html, app.js et les réponses du
// serveur. Conséquences pratiques :
//
//  - en français (lang = 'fr'), t(x) renvoie x tel quel : rien ne change,
//    aucune régression possible sur l'app existante ;
//  - en anglais (lang = 'en'), t(x) cherche la traduction dans DICT ;
//  - les textes STATIQUES de index.html n'ont pas besoin d'être annotés un
//    par un : translateStaticDom() parcourt le DOM au démarrage et traduit
//    les nœuds de texte + les attributs visibles (placeholder, title,
//    aria-label) dont le contenu exact est une clé connue. Ça évite de
//    toucher à chaque ligne de index.html, fichier partagé par les cinq
//    discussions du projet ;
//  - les textes DYNAMIQUES (construits dans app.js) passent explicitement
//    par t() ;
//  - les messages d'erreur/confirmation renvoyés par le serveur (toujours
//    en français, aucune route serveur n'a été touchée pour ce chantier)
//    sont traduits à l'affichage : les messages fixes via DICT, ceux qui
//    contiennent une valeur variable via PATTERNS ci-dessous.
//
// Langue par défaut : français depuis le 9 septembre 2026 (chantier
// « Français par défaut » de l'échéance du 11 septembre — la Charte de la
// langue française donne au consommateur québécois le droit d'être servi
// en français, et Noèsis cible d'abord des résidents du Québec ; voir
// server/db.js et server/routes/profile.js). Entre le 29 août et le
// 9 septembre 2026, ce défaut avait été l'anglais (demande d'Emilien) ; les
// profils créés avant le 29 août étaient déjà en français et n'ont jamais
// été affectés par ce changement.

(function (global) {
  'use strict';

  // ------------------- Dictionnaire français -> anglais -------------------
  var DICT = {
    // ---- Onboarding ----
    // 11 septembre 2026 (écran "ajoute Noèsis à ton écran d'accueil",
    // affiché tant que l'app n'est pas ouverte en mode autonome).
    "Ajoute Noèsis à ton écran d'accueil": 'Add Noèsis to your home screen',
    "Pour créer ou retrouver ton profil, ajoute d'abord Noèsis à ton écran d'accueil — ça ne prend que quelques secondes, et l'app s'ouvrira ensuite comme une vraie application.": "To create or find your profile, first add Noèsis to your home screen — it only takes a few seconds, and the app will then open like a real application.",
    "Une fois l'icône ajoutée, ouvre Noèsis à partir d'elle — cet écran ne s'affichera plus.": "Once the icon is added, open Noèsis from it — this screen won't appear again.",
    "Ouvre ce lien directement dans le navigateur de ton appareil (Safari sur iPhone, Chrome sur Android, ton navigateur habituel sur ordinateur) — pas depuis une application comme Messenger ou Instagram, qui n'offre pas l'option d'installation.": "Open this link directly in your device's browser (Safari on iPhone, Chrome on Android, your usual browser on a computer) — not from an app like Messenger or Instagram, which doesn't offer the install option.",
    'Touche les trois petits points (⋯) pour faire apparaître le bouton Partager.': 'Tap the three dots (⋯) to reveal the Share button.',
    'Touche le bouton Partager.': 'Tap the Share button.',
    "Fais défiler les options et touche « Ajouter à l'écran d'accueil ».": "Scroll down the options and tap “Add to Home Screen”.",
    'Touche « Ajouter » en haut à droite.': 'Tap “Add” in the top right corner.',
    'Touche le menu ⋮ (trois points) en haut à droite du navigateur.': 'Tap the ⋮ menu (three dots) in the top right of the browser.',
    "Touche « Ajouter à l'écran d'accueil » (ou « Installer l'application »).": 'Tap “Add to Home screen” (or “Install app”).',
    'Confirme en touchant « Ajouter » ou « Installer ».': 'Confirm by tapping “Add” or “Install”.',
    "Clique sur l'icône d'installation (⊕) dans la barre d'adresse, à droite.": 'Click the install icon (⊕) in the address bar, on the right.',
    'Clique sur « Installer ».': 'Click “Install”.',
    "Noèsis s'ouvre dans sa propre fenêtre, accessible depuis ton bureau ou ton menu de démarrage.": 'Noèsis opens in its own window, accessible from your desktop or start menu.',
    'Tapez votre nom complet...': 'Type your full name...',
    'Tapez au moins 3 caractères de votre nom complet pour retrouver votre profil.': 'Type at least 3 characters of your full name to find your profile.',
    "Comment t'appelles-tu ?": "What's your name?",
    'Prénom ou pseudo': 'First name or nickname',
    'Prénom': 'First name',
    'Nom de famille': 'Last name',
    'Numéro de téléphone': 'Phone number',
    'Adresse email': 'Email address',
    'Choisis un code (4 à 6 chiffres)': 'Choose a PIN (4 to 6 digits)',
    'Confirme le code': 'Confirm the PIN',
    "Choisissez votre première activité et une couleur. Vous pourrez en ajouter ou en modifier plus tard dans Réglages.": "Choose your first activity and a colour. You can add or edit more later in Settings.",
    "Choisis les activités que tu veux suivre, et une couleur pour chacune. Tu pourras en ajouter ou en modifier plus tard dans Réglages.": "Choose the activities you want to track, and a colour for each. You can add or edit them later in Settings.",
    "Importer les réservations (CSV)": "Import reservations (CSV)",
    "Rapport des réservations. Colonnes : date ; heure ; taille du groupe (+ statut). Aucun nom de client n’est gardé.": "Reservations report. Columns: date; time; party size (+ status). No guest name is kept.",
    "réservation(s)": "reservation(s)",
    "couverts": "covers",
    "jour(s)": "day(s)",
    "Soir": "Evening",
    "Colonnes non reconnues : il faut une date, une heure et la taille du groupe dans la première ligne.": "Columns not recognised: the first row needs a date, a time and the party size.",
    "Nom d'utilisateur oublié ?": "Forgot your username?",
    "Connecte-toi avec le courriel de ton compte et ton mot de passe.": "Sign in with your account email and your password.",
    "Se connecter": "Sign in",
    "Indique ton mot de passe.": "Enter your password.",
    "Courriel ou mot de passe incorrect.": "Incorrect email or password.",
    "Informations sur l'entreprise": "Company information",
    "Afficher le mot de passe": "Show password",
    "Masquer le mot de passe": "Hide password",
    "J'ai déjà un compte.": "I already have an account.",
    "Me connecter": "Sign in",
    "Création de compte": "Account creation",
    "Qui êtes-vous ?": "Who are you?",
    "Individu": "Individual",
    "Utilisation commerciale des données de l'entreprise": "Commercial use of the company data",
    "J'accepte que Noesis utilise les données saisies pour l'entreprise afin d'analyser l'usage, produire des statistiques, envoyer des communications commerciales à l'entreprise et cibler ses propres campagnes publicitaires. Les mots de passe et les messages privés ne sont jamais utilisés. L'entreprise peut retirer cet accord à tout moment dans Réglages, section Sécurité.": "I agree that Noesis may use the data entered for the company to analyse usage, produce statistics, send commercial communications to the company and target its own advertising campaigns. Passwords and private messages are never used. The company can withdraw this consent at any time in Settings, Security section.",
    "J'accepte que le nom de l'entreprise et celui de son responsable puissent être trouvés dans la recherche de membres de l'écran de connexion.": "I agree that the company name and the name of the person in charge may be found in the member search on the sign-in screen.",
    "Gouvernance des renseignements de l'entreprise": "Company information governance",
    ", et j'utilise ce compte pour l'entreprise.": ", and I use this account for the company.",
    "J'ai déjà un compte": "I already have an account",
    "Créer un compte": "Create an account",
    "Tu crées un compte pour…": "You are creating an account for…",
    "Je suis un individu": "I am an individual",
    "Je suis une entreprise": "I am a company",
    "Nom de l'entreprise": "Company name",
    "Nom légal de l'entreprise": "Legal company name",
    "Information sur l'entreprise": "Company information",
    "Information sur le responsable": "Contact person information",
    "Voulez-vous configurer votre Face ID pour les prochaines utilisations ?": "Would you like to set up Face ID for next time?",
    "Voulez-vous configurer le verrouillage de votre appareil pour les prochaines utilisations ?": "Would you like to set up your device lock for next time?",
    "Adresse (facultatif)": "Address (optional)",
    "Domaine": "Field", "Agriculture": "Agriculture", "Commerce": "Retail", "Construction": "Construction", "Culture": "Culture", "Éducation": "Education", "Finance": "Finance", "Industrie": "Industry", "Minier": "Mining", "Restauration": "Food service", "Santé": "Health", "Services": "Services", "Technologie": "Technology", "Transport": "Transport",
    "Nom du responsable": "Name of the person in charge",
    "Indiquez le nom de l'entreprise.": "Enter the company name.",
    "Indique le nom du responsable.": "Enter the name of the person in charge.",
    "Mot de passe oublié": "Forgot password",
    "Entrez le courriel de votre compte : nous vous envoyons un lien pour choisir un nouveau mot de passe.": "Enter your account email: we will send you a link to choose a new password.",
    "Courriel du compte": "Account email",
    "Envoyer le lien": "Send the link",
    "Un lien vient d’être envoyé.": "A link has just been sent.",
    "Ajoutez votre courriel": "Add your email",
    "Votre courriel sert à retrouver votre compte si vous oubliez votre mot de passe. Il est obligatoire pour tout le monde.": "Your email is used to recover your account if you forget your password. It is required for everyone.",
    "Votre courriel": "Your email",
    "Ton courriel": "Your email",
    "Mot de passe changé. Ouvre l’app depuis ton écran d’accueil et connecte-toi avec ton nouveau mot de passe.": "Password changed. Open the app from your home screen and sign in with your new password.",
    "Lien invalide ou expiré. Demande un nouveau lien.": "Invalid or expired link. Request a new one.",
    "Trop de demandes. Réessaie dans quelques minutes.": "Too many requests. Try again in a few minutes.", "Trop de demandes. Réessayez dans quelques minutes.": "Too many requests. Try again in a few minutes.",
    "Trop de tentatives. Réessaie dans quelques minutes.": "Too many attempts. Try again in a few minutes.",
    "Ajoutez votre courriel pour continuer.": "Add your email to continue.",
    "Trop de demandes. Réessaie dans quelques minutes.": "Too many requests. Try again in a few minutes.",
    'Trop de demandes. Réessayez dans quelques minutes.': "Too many requests. Try again in a few minutes.",
    'Trop de tentatives. Réessayez dans quelques minutes.': "Too many attempts. Try again in a few minutes.",
    "Ajoute ton courriel pour continuer.": "Add your email to continue.",
    "Se connecter avec Face ID": "Sign in with Face ID",
    "Face ID": "Face ID",
    "Biométrie": "Biometrics",
    "Désactiver vos données biométriques sur cet appareil": "Turn off your biometric data on this device",
    "Connectez-vous avec Face ID ou Touch ID.": "Sign in with Face ID or Touch ID.",
    "Activer vos données biométriques sur cet appareil": "Turn on your biometric data on this device",
    "Connectez-vous avec Face ID, Touch ID ou le code de votre appareil. Le code reçu par courriel reste toujours possible.": "Sign in with Face ID, Touch ID or your device passcode. The code sent by email always still works.",
    "Activer Face ID sur cet appareil": "Turn on Face ID on this device",
    "Aucun appareil pour l’instant.": "No device yet.",
    "Appareil": "Device",
    "Retirer Face ID de cet appareil ?": "Remove Face ID from this device?",
    "Vous pourrez toujours vous connecter avec le code reçu par courriel.": "You can still sign in with the code sent by email.",
    "Activer Face ID ?": "Turn on Face ID?",
    "Déverrouiller": "Unlock",
    "Bienvenue {name}.": "Welcome {name}.",
    "Bienvenue.": "Welcome.",
    "Feuille": "Sheet", "Par semaine": "By week", "Par période": "By period", "Par année": "By year", "Statistiques indisponibles pour le moment.": "Statistics are unavailable for now.",
    "Face ID n’est pas disponible dans ce navigateur. Utilisez l’application sur votre téléphone.": "Face ID is not available in this browser. Use the app on your phone.",
    "Confirmer le mot de passe": "Confirm password",
    "Les mots de passe diffèrent.": "The passwords differ.",
    "Confirmez votre mot de passe": "Confirm your password",
    "Vous avez 16 ans ou plus": "You are 16 or older",
    "Lire": "Read",
    "Lire ›": "Read ›",
    "Accepter": "Accept",
    "Entrez votre mot de passe": "Enter your password",
    "Entrez votre ancien code à chiffres": "Enter your old numeric code",
    "Choisissez un mot de passe": "Choose a password",
    "Entrez votre mot de passe.": "Enter your password.",
    "Déverrouiller Noèsis": "Unlock Noèsis",
    "Déverrouillez Noèsis plus vite la prochaine fois.": "Unlock Noèsis faster next time.",
    "Désactiver Face ID sur cet appareil": "Turn off Face ID on this device",
    "Face ID désactivé.": "Face ID turned off.",
    "Face ID n’a pas pu vous reconnaître.": "Face ID could not recognize you.",
    "Créez votre mot de passe pour continuer.": "Create your password to continue.",
    "Acceptez les conditions et la politique de confidentialité pour continuer.": "Accept the terms and the privacy policy to continue.",
    "Connectez-vous plus vite la prochaine fois.": "Sign in faster next time.",
    "Activer": "Turn on",
    "Plus tard": "Later",
    "Confirmez votre identité pour activer Face ID.": "Confirm your identity to turn on Face ID.",
    "Confirmez votre identité pour retirer Face ID.": "Confirm your identity to remove Face ID.",
        "Face ID activé.": "Face ID turned on.",
    "Face ID n’a pas pu être activé.": "Face ID could not be turned on.",
    "Face ID n’a pas pu vous connecter.": "Face ID could not sign you in.",
    "Face ID n’est pas disponible sur cette adresse.": "Face ID is not available at this address.",
    "Cet appareil est déjà enregistré.": "This device is already registered.",
    "Demande expirée. Recommencez.": "Request expired. Try again.",
    "Trop d’appareils enregistrés.": "Too many devices registered.",
    "Vous avez déjà 10 appareils avec Face ID. Retirez-en un d’abord.": "You already have 10 devices with Face ID. Remove one first.",
    "Choisis un mot de passe (10 caractères ou plus)": "Choose a password (10 characters or more)",
    "Confirmez le mot de passe": "Confirm the password",
    "Mot de passe": "Password",
    "Mot de passe actuel": "Current password",
    "Nouveau mot de passe": "New password",
    "Confirmez le nouveau mot de passe": "Confirm the new password",
    "Changer mon mot de passe": "Change my password",
    "Saisissez votre mot de passe pour confirmer": "Enter your password to confirm",
    "10 caractères ou plus.": "10 characters or more.",
    "Ancien code": "Old PIN",
    "Choisissez un nouveau mot de passe": "Choose a new password",
    "Pour protéger votre compte et vos données, votre ancien code à 4 chiffres est remplacé par un mot de passe solide : 10 caractères ou plus.": "To protect your account and your data, your old 4-digit PIN is replaced by a strong password: 10 characters or more.",
    "Choisissez un mot de passe.": "Choose a password.",
    "10 caractères ou plus, avec majuscule, minuscule, chiffre et symbole.": "10 characters or more, with an uppercase letter, a lowercase letter, a digit and a symbol.",
    "J'accepte les conditions et la politique de confidentialité, et j'ai 16 ans ou plus.": "I accept the terms and the privacy policy, and I am 16 or older.",
    "Choisis un nouveau mot de passe": "Choose a new password",
    "Pour protéger ton compte et tes données, ton ancien code à 4 chiffres est remplacé par un mot de passe solide : 10 caractères ou plus.": "To protect your account and your data, your old 4-digit PIN is replaced by a strong password: 10 characters or more.",
    
    
    "Les deux mots de passe ne correspondent pas.": "The two passwords do not match.",
    "Mot de passe mis à jour.": "Password updated.",
    "Mot de passe de {name}": "Password for {name}",
    "Définissez un mot de passe pour {name}": "Set a password for {name}",
    "Ce profil n'a pas encore de mot de passe (créé avant l'ajout de cette protection). Définissez-en un maintenant.": "This profile has no password yet (it was created before this protection existed). Set one now.",
    "Le mot de passe est trop long (128 caractères au plus).": "The password is too long (128 characters at most).",
    "Mot de passe incorrect.": "Wrong password.",
    "Mot de passe actuel incorrect.": "Wrong current password.",
    "Choisissez un nouveau mot de passe pour continuer.": "Choose a new password to continue.",
    "Saisissez votre mot de passe pour confirmer la suppression.": "Enter your password to confirm the deletion.",
    "Saisissez votre mot de passe pour exporter vos données.": "Enter your password to export your data.",
    "Confirmez votre mot de passe pour exporter vos données.": "Confirm your password to export your data.",
    "Choisis un nouveau mot de passe pour continuer.": "Choose a new password to continue.",
    "Saisis ton mot de passe pour confirmer la suppression.": "Enter your password to confirm the deletion.",
    "Saisis ton mot de passe pour exporter tes données.": "Enter your password to export your data.",
    "Confirme ton mot de passe pour exporter tes données.": "Confirm your password to export your data.",
    'Créer mon profil': 'Create my profile',
    "J'ai déjà un profil sur cette app": 'I already have a profile on this app',
    'Retrouvez votre profil': 'Find your profile',
    'Créer un nouveau profil': 'Create a new profile',
    'Code': 'PIN',
    'Valider': 'Confirm',
    'Retour': 'Back',
    'Créez vos activités': 'Create your activities',
    // ---- Onboarding "à la iPhone" (15 septembre 2026, chantier
    // "Onboarding à la iPhone") : écran de bienvenue, choix du thème,
    // suggestions d'activités et mini-tour de 6 cartes. ----
    'Passer': 'Skip',
    'Terminer': 'Done',
    'Aide': 'Help',
    // Variante "dans Activité" : le texte HTML actuel dit désormais "Activité"
    // (renommage du volet de gestion des activités survenu après l'écriture
    // de la clé ci-dessus, qui est donc orpheline) — clé ci-dessus gardée
    // sans y toucher, celle-ci ajoutée pour correspondre au texte réel.
    // Trouvée et comblée le 10 septembre 2026 (audit des traductions
    // manquantes signalé par Emilien).
    "Nom de l'activité": 'Activity name',
    'Couleur': 'Colour',
    'Ajouter': 'Add',
    'Communauté et profil': 'Community and profile',
    'Horaire': 'Schedule',
    'Choisis tes modules': 'Choose your modules',
    'Choisis au moins un module.': 'Choose at least one module.',
    'L’Horaire planifie les quarts de ton personnel à partir des données importées de tes partenaires (Dayforce, OpenTable).': 'Schedule plans your staff shifts from data imported from your partners (Dayforce, OpenTable).',
    'Garde au moins un ensemble : « Chrono », « Feuille de route » ou « Horaire ».': 'Keep at least one: “Chrono”, “Roadmap” or “Schedule”.',
    'Gardez au moins un ensemble : « Chrono », « Feuille de route » ou « Horaire ».': 'Keep at least one: “Chrono”, “Roadmap” or “Schedule”.',
    // ---- Module Horaire (26 oct. 2026, public/js/horaire.js) ----
    'Générer': 'Generate', 'Paramètres': 'Settings',
    'Semaine du': 'Week of', 'Du': 'From', 'À vérifier': 'To check', 'max': 'max',
    'Aucun horaire pour cette semaine. Touche « Générer l’horaire ».': 'No schedule for this week. Tap “Generate schedule”.',
    'Employés': 'Employees', 'Postes': 'Positions', 'Besoins normaux': 'Usual needs', 'Disponibilités': 'Availability',
 'Nouvel employé': 'New employee', 'Ajouter un employé': 'Add an employee',
 'Importer un document': 'Import a document', 'Importer': 'Import', 'Ajoutés': 'Added', 'Ignorées': 'Skipped', 'ligne': 'line', 'lignes de plus': 'more lines',
 'ajouté': 'added', 'ajoutés': 'added', 'modifié': 'updated', 'modifiés': 'updated', 'Lecture du fichier impossible.': 'Could not read the file.',
 'Matricule': 'Employee ID',
 'Contrainte particulière': 'Special constraint',
    'Prompt pour l’IA': 'Prompt for AI', 'Prompt copié : colle-le dans ton IA.': 'Prompt copied: paste it into your AI.', 'Copie impossible.': 'Copy failed.',
 'Nom du poste': 'Position name',
    'Poste': 'Position', 'Fin': 'End', 'Nombre': 'Count',
 'besoin': 'need', 'besoins': 'needs',
    'créé(s)': 'created', 'mis à jour': 'updated', 'ligne(s) ignorée(s)': 'line(s) skipped', 'employé(s)': 'employee(s)',
    'Inconnus :': 'Unknown:',
 'Oui': 'Yes', 'Non': 'No', 'Événements': 'Events',
    'lun.': 'Mon', 'mar.': 'Tue', 'mer.': 'Wed', 'jeu.': 'Thu', 'ven.': 'Fri', 'sam.': 'Sat', 'dim.': 'Sun',
    'janv.': 'Jan', 'févr.': 'Feb', 'mars': 'Mar', 'avr.': 'Apr', 'mai': 'May', 'juin': 'Jun', 'juil.': 'Jul', 'août': 'Aug', 'sept.': 'Sep', 'oct.': 'Oct', 'nov.': 'Nov', 'déc.': 'Dec',
    // ---- Horaire : page semaine (maquette version 6, 28 oct. 2026) ----
    'Modifier le prompt': 'Edit the prompt',
    'couverts': 'covers', 
    'Ce nom existe déjà.': 'This name already exists.',
    'Heures cible': 'Target hours',
    'Création des horaires': 'Schedule creation', 'Général': 'General', 'Récupération': 'Retrieval', 'Envoi': 'Send', 'Colle d’abord les disponibilités de la semaine (Récupération).': 'Paste this week’s availability first (Retrieval).',
    'Planchers': 'Floors', 'Plancher': 'Floor', 'Supprimer le plancher': 'Delete the floor', 'Heure': 'Time',
    'remplace': 'replaces', 'du plancher': 'from floor', 'Nom de l’événement': 'Event name', 'Aucun': 'None', 'Bar': 'Bar', 
    'dépasse son max': 'goes over their max', 'pour un max de': 'for a max of', 'cible': 'target', 'au-delà du max': 'beyond max',
    'reçoit plus que sa cible': 'gets more than their target', 'pour une cible de': 'for a target of', 'au-delà de la cible': 'beyond target',
    'Prompt copié': 'Prompt copied', 'Horaire généré': 'Schedule generated',
    'à valider': 'to validate', 'confirmé probable': 'likely confirmed', 'événement à valider': 'event to validate', 'événements à valider': 'events to validate',
    'Types d’événements': 'Event types', 'Type': 'Type', '1 pour': '1 per', 'clients': 'guests', 'Supprimer le type': 'Delete the type', 'manuel': 'manual', 'prix manquant': 'price missing', 'Dollars': 'Dollars', 'La famille d’un type ne change pas : crée un autre type.': 'A type’s family does not change: create another type.', 'Famille requise (service ou bar).': 'Family required (service or bar).', 'Vider les cases': 'Clear the cells', 'Vider ou supprimer': 'Clear or delete', 'Nom du type': 'Type name', 'Ses chiffres partent avec lui ; les événements qui l’avaient le perdent et gardent leurs lignes.': 'Its numbers go with it; events that had it lose it and keep their lines.', 'Prix $': 'Price $', 'Prix par personne': 'Price per person',
    'Renommer': 'Rename', 'Retirer le poste': 'Remove the position', 'Ses besoins, qualifications et quarts partent avec lui.': 'Its needs, qualifications and shifts are removed with it.', 'Ce poste existe déjà.': 'This position already exists.', 'Il faut garder au moins un poste.': 'Keep at least one position.', 'Limite de postes atteinte.': 'Position limit reached.',
    'Calendrier des événements': 'Events calendar', 'Date passée.': 'Past date.', 'Précédent': 'Previous', 'Suivant': 'Next',
    'Supprimer ce besoin': 'Delete this need', 'Supprimer cette ligne': 'Delete this line', 'Supprimer cet événement ?': 'Delete this event?', 'Supprimer cette règle ?': 'Delete this rule?', 'Supprimer ce quart': 'Delete this shift', 'Supprimer le quart': 'Delete the shift',
    'Retirer l’événement': 'Remove the event', 'Ajouter un poste': 'Add a position', 'Prompt': 'Prompt', 'Serveur en redémarrage. Réessaie dans un instant.': 'Server restarting. Try again in a moment.', 'Serveur en redémarrage. Réessayez dans un instant.': 'Server restarting. Try again in a moment.', 'Générer l’horaire': 'Generate schedule',
    'Copier le prompt de récupération': 'Copy the retrieval prompt', 'Copier le prompt pour l’IA': 'Copy the prompt for AI', 'Colle ici le texte rendu par ton IA.': 'Paste here the text returned by your AI.',
    'Quarts': 'Shifts', 'Trous restants': 'Gaps left', 'Alertes': 'Alerts', 'Horaire pas encore généré': 'Schedule not generated yet',
    'Prompt de récupération': 'Retrieval prompt', 'Coller les disponibilités': 'Paste availability', 'congé': 'day off', 'congés': 'days off', 'nom inconnu': 'unknown name', 'noms inconnus': 'unknown names', 'ligne ignorée': 'line skipped', 'lignes ignorées': 'lines skipped',
    'Disponibilités : pas encore collées': 'Availability: not pasted yet', 'Disponibilités :': 'Availability:', 'employés lus': 'employees read', 'employé lu': 'employee read', 'le': 'on',
    'Horaire de la semaine': 'Schedule of the week', 'Tel qu’il sera inscrit. Clique un nom pour le changer.': 'As it will be entered. Click a name to change it.',
    'Besoins et événements': 'Needs and events', 'Groupe': 'Group', 'Serveurs en plus': 'Extra servers', 'Ajouter un groupe': 'Add a group',
    'Classification des employés': 'Employee classification', 'Regénérer ? Tes modifications manuelles seront remplacées.': 'Regenerate? Your manual changes will be replaced.', 'Regénérer': 'Regenerate', 'Ces disponibilités sont pour la semaine du': 'This availability is for the week of', 'va à cette semaine et colle-les à nouveau.': 'go to that week and paste it again.',
    'Matin': 'Morning', 'matin': 'morning', 'soir': 'evening', 'Événement': 'Event', 'Service': 'Service', 'Heure d’arrivée': 'Arrival time',
    'Sans catégorie': 'No category', 'quart': 'shift', 'Ajouter une règle': 'Add a rule', 'de la catégorie': 'from category',
    'Pas de matin': 'No morning', 'Pas de soir': 'No evening', 'Soirs d’abord': 'Evenings first', 'Matins d’abord': 'Mornings first',
    'indisponible': 'unavailable', 'à': 'to', 'au': 'to',
    'À combler': 'To fill', 'À vérifier :': 'To check:', 'personne': 'person', 'manquant': 'missing', 'manquants': 'missing',
    'Réservations': 'Reservations',
    'Prompts': 'Prompts', 'Revenir à la version de base': 'Back to the default version',
    'Revenir à la version de base de ce prompt ?': 'Go back to the default version of this prompt?', 'Revenir': 'Revert',
    'Jamais de double': 'Never a double', 'Repos après un quart': 'Rest after a shift',
    'déjà placé': 'already placed', 'Besoins': 'Needs', 'Événements de la semaine': 'Events of the week', 'Postes de la règle': 'Positions of the rule', 'Heures : il faut min ≤ cible ≤ max. Corrige la valeur ou appuie sur Échap.': 'Hours: min ≤ target ≤ max is required. Fix the value or press Escape.', 'Valeur refusée : corrige-la ou appuie sur Échap.': 'Value refused: fix it or press Escape.', 'note de': 'note of', 'à demander': 'to ask', 'À demander :': 'To ask:', 'demander à': 'ask', 's’il peut travailler': 'if they can work', 'Donne cette image à ton IA avec le prompt de récupération, puis colle sa réponse ici.': 'Give this image to your AI with the retrieval prompt, then paste its answer here.', 'Exporte-le en CSV ou colle le texte.': 'Export it as CSV or paste the text.',
    'a': 'has', 'quarts': 'shifts', 'minimum': 'minimum', 'Règles': 'Rules', 'Règle': 'Rule', 'Heures min': 'Min hours', 'Heures max': 'Max hours', 'de l’horaire ?': 'from the schedule?', 'Ajoute tes employés et tes besoins à l’étape 1.': 'Add your employees and needs in step 1.', 'priorité la plus haute': 'highest priority',
    'janvier': 'January', 'février': 'February', 'avril': 'April', 'juillet': 'July', 'septembre': 'September', 'octobre': 'October', 'novembre': 'November', 'décembre': 'December',
    'Règles du restaurant': 'Restaurant rules',
    'Règles strictes': 'Strict rules', 'Préférences': 'Preferences',
    'Jamais sur un service où l’employé est indisponible.': 'Never on a service where the employee is unavailable.', 'Jamais plus que son maximum d’heures.': 'Never more than their maximum hours.',
 'Exactement le nombre demandé à chaque heure d’arrivée.': 'Exactly the requested number at each arrival time.',
    'Le plus de soirs à la catégorie 1, puis 2, 3 et 4.': 'Most evenings to category 1, then 2, 3 and 4.', 'Éviter les doubles (matin et soir le même jour).': 'Avoid doubles (morning and evening the same day).',
    'Éviter fermeture puis ouverture le lendemain.': 'Avoid closing then opening the next day.', 'Au-delà de sa cible, jusqu’à son maximum, catégorie 1 d’abord.': 'Beyond their target, up to their maximum, category 1 first.',
    'Continuer': 'Continue',
    'Aucun profil trouvé.': 'No profile found.', 'Vous avez choisi de ne pas être trouvable ?': 'Did you choose not to be found?', 'Connectez-vous avec votre courriel.': 'Sign in with your email.',
    "Aucune activité ajoutée pour l'instant.": 'No activity added yet.',
    'Mon activité': 'My activity',
    "Aucune activité pour l'instant. Touchez « + » pour ajouter votre première activité.": 'No activity yet. Tap "+" to add your first one.',
    'Indique un prénom ou un pseudo.': 'Enter a first name or a nickname.',
    'Indique ton nom de famille.': 'Enter your last name.',
    'Indiquez un numéro de téléphone avec au moins 7 chiffres.': 'Enter a phone number with at least 7 digits.',
    'Indique un numéro de téléphone avec au moins 7 chiffres.': 'Enter a phone number with at least 7 digits.',
    'Indique une adresse courriel valide (ex. nom@domaine.com).': 'Enter a valid email address (e.g. name@domain.com).',
    'Indiquez une adresse courriel valide (ex. nom@domaine.com).': 'Enter a valid email address (e.g. name@domain.com).',
    'Choisis un code de 4 à 6 chiffres.': 'Choose a PIN with 4 to 6 digits.',
    'Les deux codes ne correspondent pas.': 'The two PINs do not match.',
    'Le code doit comporter 4 à 6 chiffres.': 'The PIN must have 4 to 6 digits.',
    "Ce profil n'a pas encore de code (créé avant l'ajout de cette protection). Définis-en un maintenant.": 'This profile has no PIN yet (it was created before this protection existed). Set one now.',

    // ---- Chrono ----
    // Même défaut que ci-dessus, même cause (renommage "Profil" → "Activité"
    // du volet de gestion des activités) : clé ci-dessus orpheline, celle-ci
    // ajoutée pour le texte réellement affiché. Trouvée et comblée le
    // 10 septembre 2026 (audit des traductions manquantes signalé par
    // Emilien).
    "Aucune activité pour l'instant — ajoutes-en une dans Réglages.": 'No activities yet — add one in Settings.',
    'Note': 'Note', 'Ajouter une note': 'Add a note', 'Note libre': 'Free note', 'Nouvelle note': 'New note', 'Supprimer la note': 'Delete the note', 'employés l’utilisent : elle leur sera retirée.': 'employees use it: it will be removed from them.', 'employé l’utilise : elle lui sera retirée.': 'employee uses it: it will be removed from them.', 'Aucun employé ne l’utilise.': 'No employee uses it.', 'semaine du': 'week of',
    'Envoyer à la communauté': 'Send to community',
    "Confirmer l'arrêt": 'Confirm stop',
    'Heure de début': 'Start time',
    'Heure de fin': 'End time',
    'Lien de mon calendrier': 'My calendar link',
    'Annuler': 'Cancel',
    'Autonome': 'Autonomous',
    'Partiel': 'Partial',
    'Absence': 'Off',
    'Publique': 'Public',
    'Confidentielle': 'Confidential',
    'Visibilité': 'Visibility',
    'Fusionner avec…': 'Merge with…',
    'Connecter Trade Tracker': 'Connect Trade Tracker',
    'Modifier cette activité': 'Edit this activity',
    'Absent': 'Off',
    'Gestion de l\'IA': 'AI management',
    'Modules': 'Modules',
    'Calendrier : désactivé dans Modules': 'Calendar: turned off in Modules',
    'Activités partagées': 'Shared activities',
    'Feuille de route': 'Roadmap',
    // Barre des volets (chantier B, 20 oct. 2026).
    'Ajouter un volet': 'Add a tab',
    'Modifier l’arbre': 'Edit the tree',
    'Assistant IA': 'AI assistant',
    'Temps': 'Time',
    'Optionnel': 'Optional',
    'Autres': 'Other',
    'Tâche': 'Task',
    'Tâche rangée': 'Task placed',
    'Ajouter cette tâche ?': 'Add this task?',
    'Confirmer': 'Confirm',
    'Confirmer la modification': 'Confirm the change', 'La durée de cette entrée change de plus de 4 h. Confirmer ?': 'This entry\'s duration changes by more than 4 h. Confirm?', 'Horloge défilante': 'Scrolling clock',
    'Modifier cette tâche': 'Edit this task',
    'Durée : —': 'Duration: —',
    'Durée : ': 'Duration: ',
    'Heures invalides.': 'Invalid times.',
    'Une entrée ne peut pas durer plus de 24 h.': 'An entry cannot last more than 24 h.',
    'Les heures ne peuvent pas être dans le futur.': 'Times cannot be in the future.',
    'Une entrée ne peut pas commencer plus de 48 h dans le passé.': 'An entry cannot start more than 48 hours in the past.',
    'Ces heures chevauchent une autre de tes entrées.': 'These times overlap another of your entries.',
    'Ces heures chevauchent une autre de vos entrées.': 'These times overlap another of your entries.',
    "L'heure de fin doit être après l'heure de début.": 'The end time must be after the start time.',
    'Supprimer': 'Delete',
    // Historique modifiable du Chrono (ajouté par la discussion Chrono le
    // 29 août 2026, traduit ici avec le reste de l'interface).
    'Historique': 'History',
    'Aucun enregistrement sur cette semaine.': 'No record for this week.',
    'Modifier': 'Edit',
    'Supprimer définitivement cet enregistrement ?': 'Permanently delete this record?',

    // Pièces jointes de note (photo prise à l'appareil, document) — ajoutées
    // par la discussion Chrono le 29 août 2026, traduites ici avec le reste.
    'Photo trop lourde (8 Mo max) — choisis-en une autre.': 'Photo too large (8 MB max) — choose another one.',
    'Fichier trop lourd (8 Mo max) — choisis-en un autre.': 'File too large (8 MB max) — choose another one.',
    'Envoi...': 'Sending...',
    'Impossible de traiter cette photo.': 'Could not process this photo.',
    'Impossible de lire ce fichier.': 'Could not read this file.',
    'Supprimer cette pièce jointe ?': 'Delete this attachment?',
    'Supprimer cette pièce jointe': 'Delete this attachment',
    'Voir en grand': 'View full size',
    'Ouvrir': 'Open',
    // Messages serveur correspondants (server/lib/attachments.js, timer.js,
    // history.js) — fixes ci-dessous, variables (avec un nombre) via
    // PATTERNS plus bas.
    'Fichier invalide.': 'Invalid file.',
    'Fichier vide.': 'Empty file.',
    "Ce n'est pas ta pièce jointe.": 'This is not your attachment.',
    'Ce n\'est pas votre pièce jointe.': 'This is not your attachment.',
    'Pièce jointe introuvable.': 'Attachment not found.',
    'Pièce jointe supprimée.': 'Attachment deleted.',
    // Menu "épingle" regroupant les types de pièce jointe (30 août 2026).
    'Ajouter une pièce jointe': 'Add an attachment',
    // Fil "Communauté" de la zone Discussion du Profil (31 août 2026) — voir
    // server/routes/profile.js.
    "Ce n'est pas ton message.": 'This is not your message.',
    'Ce n\'est pas votre message.': 'This is not your message.',

    // ---- Statistiques ----
    // 'Jour' : nouvelle option de granularité du Graphique (1er septembre
    // 2026, remplace le choix de plage Semaine/Mois/Année/Total de ce menu).
    'Jour': 'Day',
    'Semaine': 'Week',
    'Mois': 'Month',
    'Année': 'Year',
    'Feuille de temps': 'Timesheet',
    'Semaine précédente': 'Previous week',
    'Semaine suivante': 'Next week',
    'Recharger': 'Reload',
    // Feuille de temps / Graphique (Statistiques) uniquement : plus de
    // rotation forcée en paysage depuis le 1er septembre 2026 (demande
    // d'Emilien) — la Communauté (activité partagée) garde encore l'ancien
    // libellé ci-dessus pour l'instant.
    // Graphique (Statistiques) uniquement, 2 septembre 2026 : bouton révélé
    // par renderChart() une fois zoomé (pincement à deux doigts) — voir
    // #chartZoomResetBtn dans index.html et chartViewState dans app.js.
    'Répartition': 'Breakdown',
    'Aucune tâche sur cette période': 'No tasks in this period',
    'Aucun objectif sur cette période': 'No objectives in this period',
    'Déplier': 'Expand',
    'Rattachement': 'Link',
    'Placer': 'Place',
    'Avant': 'Before',
    'Après': 'After',
    'Replier': 'Collapse',
    'Arbre des objectifs': 'Objectives tree',
    // Module Comptabilité (15 déc. 2026)
    'Comptabilité': 'Accounting', 'Perso': 'Personal', 'Salarié': 'Employee', 'Projet': 'Project', 'Quel est le type de chaque activité ?': 'What is the type of each activity?', 'Quel est le type de cette activité ?': 'What is the type of this activity?',
    'Saisies': 'Entries',
    'Journal': 'Journal',
    'Résultats': 'Results',
    // Outils de la Comptabilité (17 déc. 2026)
    'Outils': 'Tools', 'Comparer avec la période précédente': 'Compare with the previous period', 'Saisie rapide': 'Quick entry', 'Montant · fournisseur…': 'Amount · supplier…', 'Exporter': 'Export',
    'Sem.': 'Wk', 'préc.': 'prev.', 'Enregistré': 'Saved', 'avant taxes': 'before tax',
    'Période précédente': 'Previous period', 'Période suivante': 'Next period', 'Saisies du mois': 'Entries this month', 'Aucune saisie sur cette période.': 'No entries in this period.', 'Aucune écriture sur cette période.': 'No journal entries in this period.',
    'Autorisez l’ouverture de la page pour enregistrer en PDF.': 'Allow the page to open to save it as a PDF.',
    'Mois précédent': 'Previous month',
    'Mois suivant': 'Next month',
    'Charges': 'Expenses',
    'Résultat': 'Result',
    'Taxes à remettre': 'Taxes to remit',
    'Taxes à recouvrer': 'Taxes to recover',
    'Vue d’ensemble': 'Overview',
    'Saisies du mois': 'Entries this month',
    'Verrouillé': 'Locked',
    'Ouvert': 'Open',
    'Mois verrouillé': 'Month locked',
    'Saisir': 'Add entry',
    'Achats': 'Purchases',
    'Encaissements': 'Receipts',
    'Sans justificatif': 'No receipt',
    'Aucune saisie ce mois-ci.': 'No entries this month.',
    'Aucune écriture ce mois-ci.': 'No journal entries this month.',
    'Débit': 'Debit',
    'Crédit': 'Credit',
    'Compte': 'Account',
    'Annulée': 'Cancelled',
    'Annulation': 'Cancellation',
    'Payée': 'Paid',
    'À payer': 'To pay',
    'N° de taxe absent': 'Tax no. missing',
    'Encaissement': 'Receipt',
    'Enregistrer le paiement': 'Record payment',
    'Annuler cette saisie': 'Cancel this entry',
    'Nouvelle saisie': 'New entry',
    'Achat': 'Purchase',
    'Fournisseur': 'Supplier',
    'Montant avant taxes': 'Amount before taxes',
    'Détaxé': 'Zero-rated',
    'TPS seulement': 'GST only',
    'TPS + TVQ': 'GST + QST',
    'Exonéré': 'Exempt',
    'N° de TPS': 'GST no.',
    'N° de TVQ': 'QST no.',
    'Déjà payée': 'Already paid',
    'Facture': 'Invoice',
    'Importer': 'Import',
    'Remplacer': 'Replace',
    'importée': 'imported',
    'Voir': 'View',
    'Toucher pour ouvrir': 'Tap to open',
    'Absente': 'None',
    'PHOTO': 'PHOTO',
    'PDF': 'PDF',
    'Fichier illisible.': 'Unreadable file.',
    'Ce fichier est trop lourd (5 Mo au plus).': 'This file is too large (5 MB at most).',
    'Ce type de fichier n’est pas accepté : choisissez une photo ou un PDF.': 'This file type is not accepted: choose a photo or a PDF.',
    'La saisie est enregistrée, mais la facture n’a pas pu être envoyée. Touchez Importer pour réessayer.': 'The entry is saved, but the invoice could not be sent. Tap Import to try again.',
    'Indiquez le fournisseur': 'Enter the supplier',
    'Indiquez le montant': 'Enter the amount',
    'Indiquez le montant encaissé': 'Enter the amount received',
    'Carte': 'Card',
    'Comptant': 'Cash',
    'Marge brute': 'Gross margin',
    'Produits': 'Revenue',
    'Coût des produits vendus': 'Cost of goods sold',
    'Charges d’exploitation': 'Operating expenses',
    'Futur': 'Future',
    'Zoom': 'Zoom',
    'objectifs': 'objectives',
    'Aucun objectif à cette échelle.': 'No objectives at this scale.',
    'Rattaché à': 'Attached to',
    'Détail de l’objectif': 'Objective details',
    'Un objectif ne peut pas être rattaché à l’un de ses propres objectifs.': 'An objective cannot be attached to one of its own objectives.',
    'Cet objectif est enregistré, mais il n’apparaît pas encore dans le calendrier : cette activité a atteint 10 secteurs par pôle. Retire un secteur dans « Gérer mes catégories », puis rouvre cet objectif.': 'This objective is saved, but it does not appear in the calendar yet: this activity has reached 10 sectors per pole. Remove a sector in “Manage my categories”, then reopen this objective.',
    'L’échéance doit être après aujourd’hui.': 'The deadline must be after today.',
    'L’échéance ne peut pas être dans le passé.': 'The deadline cannot be in the past.',
    'Modifications proposées': 'Proposed changes',
    'inchangé': 'unchanged',
    'Déplacé': 'Moved',
    'Automatique': 'Automatic',
    'Écrit par toi': 'Written by you',
    'Ton ajout': 'Your addition',
    'Place': 'Position',
    'Secteurs': 'Sectors',
    'resp.': 'mgr.',
    'Part des tâches (%)': 'Share of tasks (%)',
    'Ajuste ton temps': 'Adjust your time',
    'Écart de plus de 20 % : {h} planifiées par semaine pour {o} d’objectif (+{pct} %).': 'Gap of more than 20%: {h} planned per week for {o} of goal time (+{pct}%).',
    'Écart de plus de 20 % : {h} réelles par semaine pour {o} d’objectif (+{pct} %), 4 semaines de suite.': 'Gap of more than 20%: {h} actual per week for {o} of goal time (+{pct}%), 4 weeks in a row.',
    'Planifié': 'Planned', 'Réel': 'Actual', '/ semaine': '/ week',
    'Nature': 'Nature',
    'Maintenir': 'Maintain',
    'Développer': 'Develop',
    'Indiquez la date de l’échéance.': 'Enter the deadline date.',
    'Quitter sans enregistrer ?': 'Leave without saving?',
    'Êtes-vous sûr de vouloir supprimer cet objectif ?': 'Are you sure you want to delete this objective?',
    'Ses objectifs rattachés ne sont pas supprimés, ils deviennent des objectifs séparés :': 'Its attached objectives are not deleted, they become separate objectives:',
    'Un objectif ne se rattache qu’à un objectif de la même activité.': 'An objective can only be attached to an objective of the same activity.',
    'Aucun objectif pour l’instant.': 'No objectives yet.',
    'Pas assez d’historique pour estimer l’avancement.': 'Not enough history to estimate progress.',
    "Rien d'enregistré sur cette période.": 'Nothing recorded for this period.',
    'Graphique': 'Chart',
    'Répartition du temps par activité': 'Time breakdown by activity',
    'Total': 'Total',
    ' (en cours)': ' (current)',
    "Aujourd'hui": 'Today',
    'Cette semaine': 'This week',
    'Ce mois-ci': 'This month',
    'Cette année': 'This year',
    // Noms de jours renvoyés par le serveur (server/lib/dates.js) et
    // affichés tronqués à 3 lettres dans la Feuille de temps.
    'Lundi': 'Monday',
    'Mardi': 'Tuesday',
    'Mercredi': 'Wednesday',
    'Jeudi': 'Thursday',
    'Vendredi': 'Friday',
    'Samedi': 'Saturday',
    'Dimanche': 'Sunday',

    // ---- Communauté ----
    'En ce moment': 'Right now',
    'Rechercher des membres': 'Find members',
    'Communauté': 'Community',
    'Membres': 'Members',
    'Suivi': 'Following',
    'Mes activités partagées': 'My shared activities',
    'Partagée': 'Shared',
    'Fermer': 'Close', 'Jour précédent': 'Previous day', 'Jour suivant': 'Next day', 'rendez-vous': 'appointments',
    'Occupé': 'Busy',
    'Chargement…': 'Loading…',
    'Nouvel événement': 'New event',
    'Rattacher à': 'Attach to',
    'Événement créé': 'Event created',
    'Fin': 'End',
    'Titre requis.': 'Title required.',
    'Ne tient pas dans la journée': 'Does not fit in the day',
    'Rien de prévu ce jour.': 'Nothing planned this day.',
    'tâche': 'task',
    'tâches': 'tasks',
    'Journée entière': 'All day',
    'Voir les membres': 'View members',
    // ---- Fusion de deux activités (2 septembre 2026) ----
    'Fusionner': 'Merge',
    'Fusionner « {activity} » avec…': 'Merge "{activity}" with…',
    "Les enregistrements des deux activités seront additionnés. Une activité partagée avec d'autres personnes ne disparaît jamais : c'est elle qui recueille les enregistrements de l'autre.": 'The sessions of both activities will be added together. An activity shared with other people never disappears: it is the one that takes in the other\'s sessions.',
    'Choisir une autre activité': 'Pick another activity',
    'Partagée elle aussi — impossible de fusionner deux activités partagées.': 'Shared as well — two shared activities cannot be merged.',
    'Aucune autre activité à fusionner avec celle-ci.': 'No other activity to merge this one with.',
    'Ne se répète pas': 'Does not repeat',
    'Se répète': 'Repeats',
    'Tous les': 'Every',
    'Fois par': 'Times per',
    'semaine': 'week',
    'année': 'year',
    'jours ouvrables': 'weekdays',
    'jours': 'days',
    'semaines': 'weeks',
    'mois': 'months',
    'Arrêter la récurrence': 'Stop repeating',
    'Répéter': 'Repeat',
    'Choisissez un pôle ou un secteur.': 'Choose a pole or sector.',
    'Choisir…': 'Choose…',
    'URL enregistrées': 'Saved URLs',
    'Supprimer cette adresse': 'Delete this address',
    'Supprimer cette adresse ?': 'Delete this address?',
    'Noèsis ne lira plus cet agenda.': 'Noèsis will no longer read this calendar.',
    'Agenda enregistré.': 'Calendar saved.',
    'Enregistré.': 'Saved.',
    'Répartition selon mon agenda': 'Planning based on my calendar',
    'Exporter vers le calendrier': 'Export to the calendar',
    'Importer un calendrier dans l\'appli': 'Import a calendar into the app',
    "Collez l'adresse ICS d'un agenda (Google Agenda, Apple Calendar…) ; vous pouvez en ajouter plusieurs. Noèsis ne garde que les heures occupées et compare les titres à vos règles, rien d'autre.": "Paste the ICS address of a calendar (Google Calendar, Apple Calendar…); you can add several. Noèsis only keeps busy hours and compares titles with your rules, nothing else.",
    "Chaque règle s'applique aux jours où un événement a un titre contenant un de ses mots ; si plusieurs s'appliquent, la plus restrictive gagne. Seuls les titres sont comparés, rien n'est conservé.": "Each rule applies to days with an event whose title contains one of its words; if several apply, the strictest wins. Only titles are compared, nothing is kept.",
    'Si le titre contient': 'If the title contains',
    'vacances, congé': 'vacation, leave',
    'bureau': 'office',
    'Aucune tâche': 'No tasks',
    'Temps limité': 'Limited time',
    'max. h': 'max. h',
    'Supprimer cette règle': 'Delete this rule',
    'Vous pouvez créer 20 règles au maximum.': 'You can create up to 20 rules.',
    'Retirer': 'Remove',
    'Joindre un document ou une image': 'Attach a document or an image',
    'Image illisible.': 'Unreadable image.',
    '3 fichiers maximum.': '3 files maximum.',
    'Fichier trop lourd (5 Mo max).': 'File too large (5 MB max).',
    'Choisissez une seule activité pour un document.': 'Choose a single activity for a document.',
    'Propose les tâches à partir de ce document.': 'Suggest tasks from this document.',
    '« {removed} » disparaîtra avec ses pôles, secteurs, tâches et objectifs : seuls ses enregistrements de temps seront ajoutés à « {kept} », sans pôle. « {kept} » garde tout le reste, son nom et sa couleur.': '"{removed}" will disappear with its poles, sectors, tasks and goals: only its time entries will be added to "{kept}", without a pole. "{kept}" keeps everything else, its name and its colour.',
    'Choisis deux activités différentes.': 'Pick two different activities.',
    'Choisissez deux activités différentes.': 'Pick two different activities.',
    'Tu ne fais pas partie de ces deux activités.': 'You are not part of both of these activities.',
    'Vous ne faites pas partie de ces deux activités.': 'You are not part of both of these activities.',
    "Ces deux activités sont partagées avec d'autres personnes. Il faut qu'au moins une des deux soit personnelle pour pouvoir les fusionner.": 'Both of these activities are shared with other people. At least one of the two must be personal for them to be merged.',
    'Arrête le chrono en cours avant de fusionner ces activités.': 'Stop the running timer before merging these activities.',
    'Arrêtez le chrono en cours avant de fusionner ces activités.': 'Stop the running timer before merging these activities.',
    // ---- Suppression d'une activité (2 septembre 2026) ----
    'Supprimer « {activity} » ?': 'Delete "{activity}"?',
    "Elle disparaîtra de votre Chrono et de votre liste d'activités. Les autres personnes qui la partagent avec vous ne sont pas concernées. Conserver : vos heures restent comptées dans vos statistiques. Supprimer : tes enregistrements sont effacés définitivement.": 'It will disappear from your Timer and from your activity list. The other people sharing it with you are not affected. Keep: your hours stay counted in your statistics. Delete: your sessions are permanently erased.',
    'Conserver les anciens enregistrements': 'Keep the past sessions',
    'Supprimer les anciens enregistrements': 'Delete the past sessions',
    'Membres · ': 'Members · ',
    ' (vous)': ' (you)',
    'Chrono en cours sur cette activité': 'Timer running on this activity',
    'Aucun membre trouvé.': 'No member found.',
    'Se désabonner': 'Unfollow',
    'Demande envoyée': 'Request sent',
    'Annuler la demande': 'Cancel the request',
    'Suivre': 'Follow',
    // 10 septembre 2026 : phrase unique du panneau de l'avion en papier,
    // affichée seulement quand il n'y a NI invitation NI demande de suivi.
    // Les deux clés par liste ('Aucune demande en attente.',
    // 'Aucune invitation en attente.') et les deux titres de section retirés
    // ('Invitations reçues', 'Demandes de suivi reçues') sont VOLONTAIREMENT
    // conservés : un onglet PWA resté ouvert sur l'ancien code peut encore
    // les afficher. Une clé orpheline ne coûte rien, une clé manquante
    // affiche du français à un anglophone.
    'Aucune invitation ni demande de suivi.': 'No invitation or follow request.',
    ' souhaite vous suivre.': ' wants to follow you.',
    ' souhaite te suivre.': ' wants to follow you.',
    'Accepter': 'Accept',
    'Bloquer': 'Block',
    'Signaler cette publication': 'Report this post',
    'Bloquer cet auteur': 'Block this author',
    'Signaler cette publication à l\'équipe Noèsis ? Elle disparaîtra de votre fil.': 'Report this post to the Noèsis team? It will disappear from your feed.',
    'Bloquer {name} ? Ses publications disparaîtront de votre fil et cette personne ne pourra plus vous suivre tant que vous ne l\'aurez pas débloquée.': 'Block {name}? Their posts will disappear from your feed and they won\'t be able to follow you until you unblock them.',
    'Débloquer': 'Unblock',
    'Bloqués': 'Blocked',
    'Aucun utilisateur bloqué.': 'No blocked users.',
    'Refuser': 'Decline',
    'Membre': 'Member',
    'h / sem.': 'h / wk',
    'Abonnement': 'Following',

    // ---- Abonnés & Abonnements (Réglages, 30 août 2026) ----
    'Abonnés & Abonnements': 'Followers & Following',
    // Variante "et" au lieu de "&" : title/aria-label de #profileFollowsBtn
    // (icône Profil), jamais alignée avec le libellé ci-dessus — trouvée et
    // comblée le 10 septembre 2026 (audit des traductions manquantes).
    'Abonnés et abonnements': 'Followers & Following',
    'Abonnés': 'Followers',
    'Abonnements': 'Following',
    "Personne ne vous suit pour l'instant.": 'No one follows you yet.',
    "Vous ne suivez personne pour l'instant.": "You aren't following anyone yet.",

    // ---- Fil de discussion d'une activité partagée (Communauté > Membres,
    // et sa réutilisation dans la zone Discussion > Membres du Profil) ----
    "Aucun message pour l'instant — écrivez le premier ci-dessous.": 'No message yet — write the first one below.',
    // Variante « ci-dessus » : depuis le 3 septembre 2026, la liste des
    // messages du Profil est SOUS la zone d'écriture, pas au-dessus.
    "Aucun message pour l'instant — écrivez le premier ci-dessus.": 'No message yet — write the first one above.',
    'Envoyer': 'Send',
    // ---- Fil "Communauté" de la zone Discussion du Profil (31 août 2026) ----
    'Écrire...': 'Write...',
    // 'Publier' : titre ajouté au-dessus des DEUX composeurs jumeaux le
    // 3 septembre 2026 (#profileDiscussionBlock côté Profil,
    // #communityMyPostsBlock côté Communauté) — une seule entrée suffit, les
    // deux blocs affichent exactement le même mot.
    'Publier': 'Post',
    // Export de mes données personnelles (7 septembre 2026, candidate n°1 de
    // l'audit des sections manquantes du panneau Réglages).
    'Exporter mes données': 'Export my data',
    'Télécharger mes données': 'Download my data',
    "Conditions d'utilisation": 'Terms of use',
    "Lire les conditions d'utilisation": 'Read the terms of use',
    // Case à cocher obligatoire à la création de compte (11 septembre 2026,
    // demande directe d'Emilien, remplace l'ancien lien seul juste au-dessus
    // — "Lire les conditions d'utilisation avant de créer ton profil" — qui
    // n'imposait aucun consentement formel). Le texte de la case est réparti
    // sur plusieurs nœuds de texte distincts (avant/dans/entre/après les deux
    // liens #onbLegalTermsLink et #onbPrivacyPolicyLink) : translateStaticDom()
    // traduit nœud par nœud, donc chaque fragment a besoin de sa propre clé —
    // voir public/index.html. Mise à jour du 11 septembre 2026 (nuit, suite) :
    // la case couvre désormais aussi la politique de confidentialité, d'où
    // les clés "et la" et "politique de confidentialité" (minuscule, distincte
    // de la clé "Politique de confidentialité" déjà utilisée ailleurs comme
    // titre) ajoutées pour le nœud de texte intermédiaire et le second lien.
    "J'ai lu et j'accepte les": 'I have read and accept the',
    "conditions d'utilisation": 'terms of use',
    "et la": 'and the',
    "politique de confidentialité": 'privacy policy',
    "Tu dois accepter les conditions d'utilisation et la politique de confidentialité avant de créer ton profil.": 'You must accept the terms of use and the privacy policy before creating your profile.',
    // Documents légaux (10 septembre 2026, demande directe d'Emilien) :
    // sous-section déroulante regroupant politique de confidentialité,
    // mentions légales et conditions d'utilisation (auparavant seule, à part).
    'Documents légaux': 'Legal documents',
    "Comment Noèsis fonctionne, ce qu'il fait de vos renseignements, et les règles d'utilisation du service.": 'How Noèsis works, what it does with your information, and the rules for using the service.',
    'Lire la politique de confidentialité': 'Read the privacy policy',
    'Politique de confidentialité': 'Privacy policy',
    'Lire les mentions légales': 'Read the legal notices',
    'Mentions légales': 'Legal notices',
    // Aide et suggestions (8 septembre 2026, demande d'Emilien) : un seul
    // champ de texte libre envoyé par courriel, sans FAQ (voir app.js).
    'Aide et suggestions': 'Help & suggestions',
    'Suggestion': 'Suggestion',
    'Signaler un bug': 'Report a bug',
    'Signaler': 'Report',
    'Signaler ce message': 'Report this message',
    "Plus d'actions": 'More actions',
    'Harcèlement ou propos abusifs': 'Harassment or abusive remarks',
    'Pourriel ou publicité': 'Spam or advertising',
    'Contenu inapproprié': 'Inappropriate content',
    'Précision (facultatif)': 'Details (optional)',
    'Merci, le message est signalé et masqué pour toi.': 'Thanks, the message has been reported and hidden for you.',
    'Motif invalide.': 'Invalid reason.',
    'Trop de signalements en peu de temps. Réessaie plus tard.': 'Too many reports in a short time. Try again later.',
    'Trop de signalements en peu de temps. Réessayez plus tard.': 'Too many reports in a short time. Try again later.',
    'Tu as déjà signalé ce message.': 'You have already reported this message.',
    'Vous avez déjà signalé ce message.': 'You have already reported this message.',
    'Tu ne peux pas signaler ton propre message.': 'You cannot report your own message.',
    'Vous ne pouvez pas signaler votre propre message.': 'You cannot report your own message.',
    "Ce message contient un terme non autorisé dans la Communauté. Reformule-le pour l'envoyer.": 'This message contains a term that is not allowed in the Community. Rephrase it to send it.',
    'Votre message...': 'Your message...',
    "N'écrivez pas de mot de passe, de NIP, de numéro de carte ni d'autre renseignement sensible dans ce message ou dans une pièce jointe.": 'Do not write a password, PIN, card number or any other sensitive information in this message or in an attachment.',
    'Utilisation commerciale de mes données': 'Commercial use of my data',
    "Être trouvable dans la recherche de l'écran de connexion": 'Be findable in the sign-in screen search',
    'Afficher seulement le nom du responsable': 'Show only the manager’s name',
    'Joindre une photo ou un document': 'Attach a photo or document',
    'Message envoyé. Merci !': 'Message sent. Thank you!',
    // 'Écrire aux membres' : placeholder du composeur de Communauté
    // (#communityMyPostsInput), 3 septembre 2026, demande d'Emilien.
    'Écrire aux membres': 'Write to members',
    // Variante avec points de suspension : c'est en réalité le texte
    // exactement présent dans les 3 placeholders HTML actuels
    // (#communityMyPostsInput, #communityDiscussionInput,
    // #profileDiscussionCommunityInput) — la clé ci-dessus sans "..." ne
    // correspondait donc plus à rien depuis un ajout de ponctuation ultérieur
    // (comparaison stricte de translateStaticDom). Trouvée et comblée le
    // 10 septembre 2026 (signalé par Emilien — texte non traduit en anglais
    // dans le composeur "Écrire aux membres"), clé précédente gardée.
    'Écrire aux membres...': 'Write to members...',
    // 'Écrire dans ce sous-projet...' (#subProjectMessageInput, territoire
    // Sous-projets) : même défaut, jamais traduit du tout — ajoutée en
    // passant le 10 septembre 2026 pour ne pas laisser l'anglais afficher du
    // français, sans autre changement au fichier de Sous-projets.
    // ⚠️ Débordement signalé (Communauté, 3 septembre 2026) : "Écrire au
    // membre..." (#profileDiscussionCommunityInput, posé par Profil le même
    // jour) n'avait pas sa traduction non plus — ajoutée ici en passant pour
    // ne pas laisser l'anglais afficher du français, sans autre changement
    // au fichier de Profil.
    'Écrire au membre...': 'Write to member...',
    'Messages non lus': 'Unread messages',
    'Supprimer ce message': 'Delete this message',
    'Supprimer ce message ?': 'Delete this message?',
    "Écrivez un message avant d'envoyer.": 'Write a message before sending.',
    "Écris un message avant d'envoyer.": 'Write a message before sending.',
    'Message vide.': 'Empty message.',
    'Message trop long (2000 caractères maximum).': 'Message too long (2000 characters maximum).',
    'Message introuvable.': 'Message not found.',
    'Tu ne peux supprimer que tes propres messages.': 'You can only delete your own messages.',
    'Vous ne pouvez supprimer que vos propres messages.': 'You can only delete your own messages.',

    // ---- Profil ----
    'Changer la photo de profil': 'Change profile picture',
    'Retirer la photo': 'Remove photo',
    'Invitations et demandes de suivi': 'Invitations and follow requests',
    'Réglages': 'Settings',
    'Invitations reçues': 'Invitations received',
    'Demandes de suivi reçues': 'Follow requests received',
    'Activités': 'Activities',
    'Vos activités': 'Your activities',
    'Ajouter une activité': 'Add an activity',
    'Nouvelle activité': 'New activity',
    "Ajouter l'activité": 'Add activity',
    'Mes notes': 'My notes',
    'Déconnexion': 'Log out',
    // ---- Titres des groupes fusionnés du panneau Réglages (9 septembre
    // 2026, réorganisation demandée par Emilien — voir
    // noesis-timetracker-parametres.md). Les titres des sous-sections
    // qu'ils contiennent (Identité, Sécurité, Apparence, Langue, etc.)
    // gardent leurs entrées existantes plus bas, inchangées.
    // « Préférences d'affichage » renommé « Affichage » le 9 septembre 2026
    // à la demande d'Emilien. ----
    'Compte et sécurité': 'Account & security',
    'Affichage': 'Display',
    'Calendrier et export de données': 'Calendar & data export',
    'Calendrier et export': 'Calendar & export',
    'Identité': 'Identity',
    'Enregistrer': 'Save',
    'Nouveau': 'New',
    'Objectif de l’année': 'Year goal',
    'Êtes-vous sûr de vouloir supprimer le secteur ? Ses objectifs sont supprimés à partir de la période en cours (les périodes passées sont conservées) et ses tâches ouvertes passent aux autres secteurs.': 'Delete this sector? Its goals are removed from the current period onward (past periods are kept) and its open tasks move to the other sectors.',
    'Noèsis propose où placer les tâches de ce secteur — validez ou changez.': 'Noèsis suggests where to place this sector’s tasks — confirm or change.',
    'Choisissez où placer les tâches de ce secteur.': 'Choose where to place this sector’s tasks.',
    '{n} tâche': '{n} task',
    '{n} tâches': '{n} tasks',
    'Ce secteur contient {tasks}. Que faire de ces tâches ?': 'This sector contains {tasks}. What should happen to them?',
    'Le secteur et ses {tasks} seront supprimés définitivement. Cette action est irréversible.': 'The sector and its {tasks} will be permanently deleted. This cannot be undone.',
    'Choisissez le secteur qui recevra les {tasks}.': 'Choose the sector that will receive the {tasks}.',
    'Aucun autre secteur disponible.': 'No other sector available.',
    'Déplacer': 'Move',
    'Responsable': 'Assignee',
    'Exécutant': 'Assignee',
    'Changer l’exécutant': 'Change the assignee',
    'Date ou exécutant non enregistré.': 'Date or assignee not saved.',
    'Apparence': 'Appearance',
    // Option Contact (7 septembre 2026, demande d'Emilien : autoriser ses
    // abonnés à contacter par email/téléphone) : gap de traduction trouvé et
    // comblé le 10 septembre 2026 (signalé par Emilien — « certains
    // paramètres ne sont pas traduits »), aucune entrée n'existait avant.
    'Autoriser mes abonnés à me contacter par email': 'Allow my followers to contact me by email',
    'Autoriser mes abonnés à me contacter par téléphone': 'Allow my followers to contact me by phone',
    'Sécurité': 'Security',
    'Code actuel': 'Current PIN',
    'Nouveau code (4 à 6 chiffres)': 'New PIN (4 to 6 digits)',
    'Confirme le nouveau code': 'Confirm the new PIN',
    'Changer mon code': 'Change my PIN',

    // ---- Doublons d'import (30 août 2026, rétabli le 1er septembre) ----
    'Format non supporté — choisis une image PNG, JPEG ou WebP.': 'Unsupported format — choose a PNG, JPEG or WebP image.',
    'Image trop lourde (8 Mo max) — choisis-en une autre.': 'Image too large (8 MB max) — choose another one.',
    'Traitement de la photo...': 'Processing the photo...',
    'Photo mise à jour.': 'Photo updated.',
    'Impossible de mettre à jour la photo.': 'Could not update the photo.',
    'Retirer la photo de profil ?': 'Remove the profile picture?',
    'Photo retirée.': 'Photo removed.',
    'Profil mis à jour.': 'Profile updated.',
    'Le nouveau code doit comporter 4 à 6 chiffres.': 'The new PIN must have 4 to 6 digits.',
    'Code mis à jour.': 'PIN updated.',
    'Se déconnecter de ce profil sur cet appareil ?': 'Log out of this profile on this device?',
    'Glissez pour réordonner, touchez le nom ou la couleur pour les modifier.': 'Drag to reorder, tap the name or the colour to change them.',
    'Déplacer cette activité': 'Move this activity',
    'Déplacer ce projet': 'Move this project',
    'Changer la couleur': 'Change the colour',
    'Supprimer cette activité': 'Delete this activity',
    'Partager': 'Share',
    'Séparer': 'Split off',
    'Supprimer définitivement': 'Delete permanently',

    // ---- Phrases à emplacement variable ({nom} remplacé à l'affichage) ----
    'Code de {name}': 'PIN for {name}',
    'Définis un code pour {name}': 'Set a PIN for {name}',
    'Durée : {duration}': 'Duration: {duration}',
    'Confirmer le désabonnement ?': 'Confirm unfollow?',
    'Bloqué': 'Blocked',
    'Bloquer {name} ? Cette personne sera retirée de vos abonnés et ne pourra plus vous suivre tant que vous ne l\'aurez pas débloquée.': 'Block {name}? This person will be removed from your followers and won\'t be able to follow you again until you unblock them.',
    '{name} souhaite vous suivre.': '{name} wants to follow you.',
    'Membres · {name}': 'Members · {name}',
    // Actions sous la liste des membres (Activité solo, 5 septembre 2026).
    'Mes disponibilités': 'My availability', 'Mes liens de réservation': 'My booking links', 'Durée et créneaux offerts': 'Duration and offered slots', 'Disponibilités et liens': 'Availability and links', 'Découvrir': 'Discover', 'Laissez vos clients réserver un moment avec vous, sans compte.': 'Let your clients book a time with you, no account needed.', 'lien': 'link', 'cette semaine': 'this week',
    'Compte Noèsis': 'Noèsis account', 'Sans compte Noèsis': 'No Noèsis account', 'Courriel': 'Email', 'Réservé via': 'Booked via', 'Lien utilisé': 'Link used', 'Activité liée': 'Linked activity', 'Plus de détails': 'More details', 'Moins de détails': 'Fewer details', 'Note du client': 'Client note', 'Associé par le client (compte Noèsis seulement)': 'Linked by the client (Noèsis account only)',
    'Modifier le rendez-vous': 'Edit appointment', 'Modifier l’événement': 'Edit event', 'Le client reçoit un courriel avec le nouveau moment.': 'The client receives an email with the new time.', 'Sans activité': 'No activity',
    'Combien de personnes ouvrent votre lien, et combien réservent.': 'How many people open your link, and how many book.', 'Créer des tâches pour chaque rendez-vous': 'Create tasks for each appointment', 'Nombre de tâches': 'Number of tasks', 'Moment': 'When', 'Moins': 'Less', 'Plus': 'More',
    'la veille': 'the day before', 'le jour même': 'the same day', 'le lendemain': 'the day after', 'Préparer le rendez-vous': 'Prepare the appointment', 'Envoyer le compte rendu': 'Send the summary',
    'Ajouter un membre': 'Add a member',
    'Quitter la communauté': 'Leave the community',
    'Quitter "{activity}" ? Vous gardez votre propre activité personnelle du même nom, avec tout votre historique déjà enregistré. Les autres membres ne sont pas concernés.':
      'Leave "{activity}"? You keep your own personal activity with the same name and all your recorded history. The other members are not affected.',
    'Partagée par {owner}': 'Shared by {owner}',
    '{count} membres': '{count} members',
    // ---- Ajout de membre par recherche + exclusion par le propriétaire
    // (10 septembre 2026, demande d'Emilien — texte du champ et confirmation
    // revus au second passage : recherche seule à l'écran, une suggestion
    // cliquée ouvre directement Valider/Annuler) ----
    'Voulez-vous inviter {name} à rejoindre cette activité ?': 'Do you want to invite {name} to join this activity?',
    'Exclure': 'Exclude',
    'Paramètres du membre': 'Member settings',
    'Ajouter comme responsable': 'Add as manager',
    'Retirer comme responsable': 'Remove as manager',
    'Responsables': 'Managers',
    'Ajouter un responsable': 'Add a manager',
    'Cette heure est déjà offerte pour': 'This time is already offered for', 'Êtes-vous sûr de vouloir bloquer deux créneaux pour des activités différentes ? Si un rendez-vous est pris, l’heure sera bloquée pour les deux.': 'Are you sure you want to block two slots for different activities? If an appointment is booked, the time will be blocked for both.', 'Oui, bloquer les deux': 'Yes, block both',
    'Rendez-vous': 'Appointments', 'Un jour précis': 'A specific day', 'Semaine type': 'Typical week', 'Touchez une heure pour l’offrir ou la retirer. Une heure grisée est déjà prise.': 'Tap a time to offer or remove it. A greyed time is already taken.', 'pris': 'taken', 'Plateformes': 'Platforms', 'Nom (Zoom, Teams…)': 'Name (Zoom, Teams…)', 'Nom de la plateforme': 'Platform name', 'Adresse de la réunion': 'Meeting address', 'Ajouter une plateforme': 'Add a platform', 'Visites': 'Visits', 'Taux': 'Rate', 'Étape': 'Step', 'Terminer et activer': 'Finish and activate', 'Le lien apparaît dès que vous terminez et activez.': 'The link appears once you finish and activate.', 'Portée': 'Scope', 'Toute l’activité': 'Whole activity', 'Pôle': 'Pole', 'Secteur': 'Sector', 'Abandonner les changements non enregistrés ?': 'Discard unsaved changes?', 'Abandonner': 'Discard', 'Message du courriel': 'Email message', 'Bonjour, voici les détails de votre rendez-vous.': 'Hello, here are the details of your appointment.', 'Annuler le rendez-vous': 'Cancel appointment', 'Annuler ce rendez-vous ? Le client sera prévenu par courriel.': 'Cancel this appointment? The client will be notified by email.', 'Le courriel n’a pas pu partir. Écrivez vous-même à': 'The email could not be sent. Write to',
    'Le courriel n’a pas pu partir. Écrivez directement à': 'The email could not be sent. Write to', 'Le courriel de confirmation n’a pas pu partir. Écrivez vous-même à': 'The confirmation email could not be sent. Write to',
    'Le courriel de confirmation n’a pas pu partir. Écrivez directement à': 'The confirmation email could not be sent. Write to', 'Réserver': 'Book', 'Prise de rendez-vous': 'Appointment booking', 'Durée': 'Duration', 'Battement': 'Buffer', 'Copier': 'Copy', 'Copié': 'Copied', 'Reprendre l’héritage': 'Use inherited settings', 'Lien de réservation': 'Booking link', 'Réglages du pôle.': 'Pole settings.', 'Réglages de l’activité.': 'Activity settings.', 'de': 'from',
    'Voulez-vous vraiment retirer ce membre ?': 'Do you really want to remove this member?',
    'Pseudo': 'Username',
    'Voulez-vous vraiment retirer ce responsable ?': 'Do you really want to remove this manager?',
    'propriétaire': 'owner',
    'activité': 'activity',
    'Exclure {name} de "{activity}" ? Cette personne gardera son historique déjà enregistré, dans sa propre activité personnelle. Elle ne fait plus partie de "{activity}" ensuite.':
      'Exclude {name} from "{activity}"? This person will keep their already recorded history, in their own personal activity. They will no longer be part of "{activity}" afterwards.',
    '{from} t\'invite sur « {activity} ».': '{from} invites you to "{activity}".',
    'Fusionner avec une de vos activités existantes ?': 'Merge with one of your existing activities?',
    'Non, nouvelle activité': 'No, new activity',
    'Fusionner votre activité « {mine} » avec « {activity} » ? Votre historique déjà enregistré sur « {mine} » sera transféré dessus, et « {mine} » disparaîtra en tant qu\'activité séparée.': 'Merge your activity "{mine}" with "{activity}"? The history already recorded on "{mine}" will be transferred to it, and "{mine}" will disappear as a separate activity.',

    // ---- Langue (nouveau) ----
    'Langue': 'Language',
    'Français': 'French',
    'Anglais': 'English',
    'Langue mise à jour.': 'Language updated.',
    'Impossible de changer la langue pour le moment.': 'Unable to change the language right now.',

    // ---- Partage (30 août 2026, rétabli le 1er septembre après une
    // réécriture du dictionnaire qui l'avait fait disparaître ; revu le
    // 11 septembre 2026 — adresse détectée automatiquement, QR code, plus
    // aucune saisie manuelle : les anciennes entrées de saisie/enregistrement
    // d'adresse retirées avec elles) ----
    'Partage': 'Sharing',
    "Partager l'app": 'Share the app',
    'Partager mon profil': 'Share my profile',
    'Adresse locale : ce lien et ce QR code ne fonctionneront que depuis votre réseau.': 'Local address: this link and this QR code will only work from your own network.',
    'Partagé.': 'Shared.',
    'Copié — vous pouvez le coller où vous voulez.': 'Copied — paste it wherever you like.',
    'Impossible de copier automatiquement — sélectionne le texte à la main.': 'Could not copy automatically — select the text by hand.',
    'Noèsis, l’application partagée. Rejoignez-nous ici : {url}': 'Noèsis, the shared app. Join us here: {url}',
    "Le serveur n'a pas pris en compte le changement de langue : il tourne encore sur la version d'avant la mise à jour. Arrête-le (Ctrl+C) et relance `npm start`, puis réessaie.": 'The server did not apply the language change: it is still running the version from before the update. Stop it (Ctrl+C), start it again with `npm start`, then try once more.',

    // ---- Notifications push (1er septembre 2026, volet Communauté ; refonte
    // du 10 septembre 2026, demande d'Emilien : bascule "Communauté" + une
    // bascule par activité, plus de bouton "Activer"/"Envoyer un test") ----
    // Les textes des notifications elles-mêmes ne sont PAS ici : ils sont
    // construits côté serveur, déjà traduits (server/lib/push.js), parce que
    // le service worker qui les affiche n'a accès ni à ce fichier ni à la
    // langue du profil. Ci-dessous, uniquement l'interface de Réglages.
    'Notifications': 'Notifications',
    'Cet appareil ne gère pas les notifications.': 'This device does not support notifications.',
    "Les notifications ne sont pas configurées sur ce serveur.": 'Notifications are not configured on this server.',
    "Les notifications sont bloquées pour ce site dans les réglages de votre navigateur.": 'Notifications are blocked for this site in your browser settings.',
    "Impossible d'activer les notifications.": 'Could not turn on notifications.',
    "Abonnement aux notifications invalide.": 'Invalid notification subscription.',
    "Cet appareil n'est pas abonné avec ton profil.": 'This device is not subscribed with your profile.',
    'Cet appareil n\'est pas abonné avec votre profil.': 'This device is not subscribed with your profile.',

    // ---- Suppression de compte (nouveau) ----
    'Supprimer mon compte': 'Delete my account',
    'Cette action est définitive : votre profil, votre historique, vos notes, vos invitations et vos abonnements sont supprimés. Les activités que vous partagez avec d\'autres personnes continuent d\'exister pour elles.': 'This cannot be undone: your profile, history, notes, invitations and follows are deleted. Activities you share with other people keep existing for them.',
    'Saisis ton code pour confirmer': 'Enter your PIN to confirm',
    'Supprimer définitivement mon compte': 'Permanently delete my account',
    'Supprimer définitivement votre compte ? Cette action est irréversible.': 'Permanently delete your account? This cannot be undone.',
    'Dernière confirmation : tout votre historique et vos notes seront perdus. Continuer ?': 'Last confirmation: all your history and notes will be lost. Continue?',
    'Compte supprimé.': 'Account deleted.',
    'Saisis ton code pour confirmer la suppression.': 'Enter your PIN to confirm the deletion.',
    'Saisissez votre mot de passe pour confirmer la suppression.': 'Enter your password to confirm the deletion.',
    'Gardez au moins un volet.': 'Keep at least one tab.',
    'Seuls les responsables peuvent modifier les pôles et secteurs.': 'Only managers can change sectors and sub-sectors.',
    'Seules les adresses https sont acceptées.': 'Only https addresses are accepted.',
    // Étiquette d'auteur affichée à la place d'un nom absent (9 septembre
    // 2026, sur-effacement corrigé) : un message de sous-projet ou un
    // sondage 'profile' dont l'auteur a supprimé son compte. Distincte de
    // 'Compte supprimé.' ci-dessus (message de confirmation, avec point) :
    // celle-ci est une étiquette, jamais une phrase.
    'Compte supprimé': 'Deleted account',

    // ---- Barre d'onglets ----
    'Chrono': 'Timer',
    'Stats': 'Stats',
    'Statistiques': 'Statistics',
    // 'Activité' (singulier) : libellé de l'onglet du bas + aria-label du
    // bouton (data-tab="activity") — distinct de 'Activités' (pluriel, titre
    // de section, déjà traduit plus haut). N'avait jamais eu sa propre
    // entrée alors que 'Chrono'/'Stats'/'Communauté' juste à côté l'ont
    // toutes — trouvé et comblé le 10 septembre 2026 (signalé par Emilien —
    // « le titre du volet de activité n'est pas non plus traduit »).
    'Activité': 'Activity',
    'Profil': 'Profile',

    // ---- Messages renvoyés par le serveur (texte fixe) ----
    'Erreur serveur': 'Server error',
    'Connexion impossible. Réessayez.': 'Connection failed. Try again.',
    'Connexion impossible. Réessaie.': 'Connection failed. Try again.', 
    'userId requis.': 'userId is required.',
    'userId et activityId requis.': 'userId and activityId are required.',
    'Profil introuvable.': 'Profile not found.',
    'Activité introuvable.': 'Activity not found.',
    'Activité invalide.': 'Invalid activity.',
    "Le nom de l'activité est requis.": 'The activity name is required.',
    'Tu ne fais pas partie de cette activité.': 'You are not part of this activity.',
    'Vous ne faites pas partie de cette activité.': 'You are not part of this activity.',
    "Tu n'es pas membre de cette activité.": 'You are not a member of this activity.',
    'Vous n\'êtes pas membre de cette activité.': 'You are not a member of this activity.',
    'Seul le créateur de cette activité peut modifier son nom ou sa note.': 'Only the creator of this activity can change its name or its note setting.',
    'Cette couleur ne fait pas partie de la palette de ton thème actuel.': 'This colour is not part of your current theme palette.',
    'Cette couleur ne fait pas partie de la palette de votre thème actuel.': 'This colour is not part of your current theme palette.',
    'Le pseudo de la personne à inviter est requis.': 'The nickname of the person to invite is required.',
    "Tu ne peux pas t'inviter toi-même.": 'You cannot invite yourself.',
    'Vous ne pouvez pas vous inviter vous-même.': 'You cannot invite yourself.',
    "Choisis une autre activité que celle qu'on te partage.": "Pick a different activity than the one being shared with you.",
    'Choisissez une autre activité que celle qu\'on vous partage.': "Pick a different activity than the one being shared with you.",
    'Activité à fusionner introuvable.': 'Activity to merge not found.',
    'Tu ne fais pas partie de cette activité à fusionner.': 'You are not part of this activity to merge.',
    'Vous ne faites pas partie de cette activité à fusionner.': 'You are not part of this activity to merge.',
    "Arrête le chrono en cours sur l'activité à fusionner avant d'accepter.": 'Stop the running timer on the activity to merge before accepting.',
    'Arrêtez le chrono en cours sur l\'activité à fusionner avant d\'accepter.': 'Stop the running timer on the activity to merge before accepting.',
    "Cette activité n'est pas partagée, il n'y a rien à séparer.": 'This activity is not shared, there is nothing to split off.',
    "Cette activité n'est pas partagée.": 'This activity is not shared.',
    "Cette activité n'existe plus.": 'This activity no longer exists.',
    'Arrête le chrono en cours sur cette activité avant de la séparer.': 'Stop the running timer on this activity before splitting it off.',
    'Arrêtez le chrono en cours sur cette activité avant de la séparer.': 'Stop the running timer on this activity before splitting it off.',
    'Arrête le chrono en cours sur cette activité avant de la supprimer.': 'Stop the running timer on this activity before deleting it.',
    'Arrêtez le chrono en cours sur cette activité avant de la supprimer.': 'Stop the running timer on this activity before deleting it.',
    'Activité supprimée, ton historique a été conservé.': 'Activity deleted, your history was kept.',
    'Activité supprimée, votre historique a été conservé.': 'Activity deleted, your history was kept.',
    'Activité et historique supprimés.': 'Activity and history deleted.',
    'Tu ne peux pas te suivre toi-même.': 'You cannot follow yourself.',
    'Vous ne pouvez pas vous suivre vous-même.': 'You cannot follow yourself.',
    'Demande déjà en attente.': 'Request already pending.',
    'Demande introuvable ou déjà traitée.': 'Request not found, or already handled.',
    "Cette demande ne t'est pas destinée.": 'This request is not addressed to you.',
    'Cette demande ne vous est pas destinée.': 'This request is not addressed to you.',
    'Demande de suivi acceptée.': 'Follow request accepted.',
    'Demande de suivi refusée.': 'Follow request declined.',
    'Introuvable.': 'Not found.',
    'Tu ne peux retirer que tes propres abonnements ou demandes.': 'You can only remove your own follows or requests.',
    'Vous ne pouvez retirer que vos propres abonnements ou demandes.': 'You can only remove your own follows or requests.',
    'Désabonné.': 'Unfollowed.',
    'Demande annulée.': 'Request cancelled.',
    'Invitation introuvable ou déjà traitée.': 'Invitation not found, or already handled.',
    "Cette invitation ne t'est pas destinée.": 'This invitation is not addressed to you.',
    'Cette invitation ne vous est pas destinée.': 'This invitation is not addressed to you.',
    'Invitation refusée.': 'Invitation declined.',
    'Enregistrement introuvable.': 'Record not found.',
    "Ce n'est pas ton enregistrement.": 'This is not your record.',
    'Ce n\'est pas votre enregistrement.': 'This is not your record.',
    'Enregistrement mis à jour.': 'Record updated.',
    'Enregistrement supprimé.': 'Record deleted.',
    'Heures invalides (fin doit être après le début).': 'Invalid times (the end must be after the start).',
    'Heure de début invalide.': 'Invalid start time.',
    'Heure de fin invalide.': 'Invalid end time.',
    'Aucun chrono en cours.': 'No timer is running.',
    "Cette activité ne t'appartient pas.": 'This activity is not yours.',
    'Cette activité ne vous appartient pas.': 'This activity is not yours.',
    'Le prénom (ou pseudo) est requis.': 'The first name (or nickname) is required.',
    'Le nom de famille est requis.': 'The last name is required.',
    'Un numéro de téléphone valide est requis.': 'A valid phone number is required.',
    'Une adresse email valide est requise.': 'A valid email address is required.',
    'Le nom de famille ne peut pas être vide.': 'The last name cannot be empty.',
    'Numéro de téléphone invalide.': 'Invalid phone number.',
    'Adresse email invalide.': 'Invalid email address.',
    'Format de photo invalide.': 'Invalid photo format.',
    'Photo trop lourde — réessaie avec une image plus petite.': 'Photo too large — try again with a smaller image.',
    "Ce profil n'a pas encore de code.": 'This profile has no PIN yet.',
    'Code incorrect.': 'Wrong PIN.',
    'Code actuel incorrect.': 'Wrong current PIN.',
    'Non authentifié. Reconnecte-toi.': 'Not signed in. Please sign in again.', 'Non authentifié. Reconnectez-vous.': 'Not signed in. Please sign in again.',
    'Non authentifié. Reconnecte-toi.': 'Not signed in. Please sign in again.',
    'Non authentifié. Reconnectez-vous.': 'Not signed in. Please sign in again.',

    // ---- Sécurité (Réglages) : déconnexion de tous les appareils (7 septembre 2026) ----
    'Se déconnecter de tous les appareils': 'Sign out of all devices',
    'Se déconnecter de TOUS les appareils, y compris celui-ci ? Chacun redemandera votre code à la prochaine ouverture.': 'Sign out of ALL devices, including this one? Each one will ask for your PIN again next time it opens.',
    'weekOffset invalide.': 'Invalid weekOffset.',
    'Champ "csv" manquant.': 'Missing "csv" field.',
    'Fichier CSV vide ou illisible.': 'Empty or unreadable CSV file.',
    "Colonnes attendues introuvables (Date ISO / Activité / Durée (h)). Vérifie que le CSV vient bien de l'onglet Historique.": 'Expected columns not found (Date ISO / Activité / Durée (h)). Check that the CSV really comes from the "Historique" tab.',
    'Colonnes attendues introuvables (Date ISO / Activité / Durée (h)). Vérifiez que le CSV vient bien de l\'onglet Historique.': 'Expected columns not found (Date ISO / Activité / Durée (h)). Check that the CSV really comes from the "Historique" tab.',
    'Langue invalide.': 'Invalid language.',

    // ---- Profil : section "Projets" (1er septembre 2026) ----
    'Projets': 'Projects',
    'Ajouter un projet': 'Add a project',
    'Nouveau projet': 'New project',
    'Nom du projet': 'Project name',
    'Recherche (optionnel)': 'Looking for (optional)',
    'Lien externe (optionnel)': 'External link (optional)',
    'Date de début (optionnel)': 'Start date (optional)',
    'Catégorie / secteur (optionnel)': 'Category / field (optional)',
    'Ajouter le projet': 'Add project',
    "Aucun projet ajouté pour l'instant.": 'No project added yet.',
    "Aucun projet partagé pour l'instant.": 'No projects shared yet.',
    'Suivez ce profil pour voir ses projets.': 'Follow this profile to see its projects.',
    "Score d'exécution": 'Execution score',
    'Communautés': 'Communities', 'Créer une communauté': 'Create a community', "Aucune communauté pour l'instant.": 'No community yet.',
    'Nom': 'Name', 'Secteur': 'Sector', 'Propriétaire': 'Owner', 'Sans secteur': 'No sector', 'Liée à': 'Linked to', 'Réseau des communautés': 'Community network', 'Vous': 'You',
    'Toi': 'You', 'Pincez pour zoomer, glissez pour tourner. Touchez un point.': 'Pinch to zoom, drag to rotate. Tap a dot.', 'Globe': 'Globe', 'Dézoomer': 'Zoom out', 'Zoomer': 'Zoom in', 'Globe du réseau': 'Network globe', 'Habite à': 'Lives in', 'Travaille à': 'Works in', 'Touche un point pour voir les contacts de cette ville.': 'Tap a dot to see the contacts in that city.', 'sans ville reconnue': 'without a recognized city', 'Force 1': 'Strength 1', 'Force 2': 'Strength 2', 'Force 3': 'Strength 3', 'Force 4': 'Strength 4', 'Force 5': 'Strength 5', 'Accueil': 'Home', 'Toile': 'Web', 'Pistes': 'Leads', 'Contacts récents': 'Recent contacts', "Aucun contact pour l'instant.": 'No contact yet.', 'Aperçu du réseau': 'Network overview', 'Contacts': 'Contacts', 'Liens forts': 'Strong ties', 'Voir tout le réseau': 'View full network', 'Mode événement': 'Event mode', "Nom de l'événement": 'Event name', 'Ajouter un contact': 'Add a contact', 'Intérêt': 'Interest', 'Force': 'Strength', 'Compétence': 'Skill', 'Ville': 'City', 'Forte (4 et 5)': 'Strong (4 and 5)', 'Moyenne et plus (3 à 5)': 'Medium and above (3 to 5)', 'Toutes': 'All', 'Dernier contact': 'Last contact', 'Plus de 30 jours': 'More than 30 days', 'Plus de 90 jours': 'More than 90 days', 'Plus de 6 mois': 'More than 6 months', 'Toile du réseau personnel': 'Personal network web', 'Présentations possibles': 'Possible introductions', 'À relancer': 'To follow up', 'Ponts entre groupes': 'Bridges between groups', 'À mieux connecter': 'To connect better', "Rien à signaler pour l'instant.": 'Nothing to report for now.', 'Contact': 'Contact', 'Rôle': 'Role', 'Rencontré à': 'Met at', 'Intérêts, séparés par des virgules': 'Interests, separated by commas', 'Compétences, séparées par des virgules': 'Skills, separated by commas', 'Force du lien': 'Tie strength', 'Relance': 'Follow-up', 'Date de relance': 'Follow-up date', 'Connexions': 'Connections', 'Ajouter une connexion': 'Add a connection', 'Notes': 'Notes', 'Ajouter une note...': 'Add a note...', 'Supprimer le contact': 'Delete the contact', 'Réseau personnel': 'Personal network', 'jour': 'day', 'Aucun résultat.': 'No results.', 'ce mois': 'this month', "Touchez un contact : ses liens s'allument. Touchez-en un second pour voir le chemin entre eux.": 'Tap a contact: its links light up. Tap a second one to see the path between them.', 'Chemin': 'Path', 'Aucun chemin entre eux dans votre réseau.': 'No path between them in your network.', 'Connaît': 'Knows', 'Aucun lien avec un autre contact.': 'No link with another contact.', 'Connaissent': 'Both know', 'En commun': 'In common', 'Relance prévue': 'Follow-up due', 'Sans contact depuis': 'No contact for', 'liens': 'links', 'Retirer cette connexion ?': 'Remove this connection?', 'Supprimer cette note ?': 'Delete this note?', 'Supprimer ce contact et ses notes ?': 'Delete this contact and its notes?', 'Nouveau contact': 'New contact', 'Contacts, entreprises, intérêts': 'Contacts, companies, interests', 'Montrer mes autres communautés aux membres': 'Show my other communities to members', 'Membres de la communauté': 'Community members', 'Aussi dans': 'Also in', 'Ce membre ne montre pas ses autres communautés.': "This member doesn't show their other communities.", "Membres d'ici présents": 'Members from here', "Aucun membre d'ici": 'No member from here', 'Les membres qui cachent leurs communautés ne sont pas comptés.': 'Members who hide their communities are not counted.', 'autres membres': 'other members', 'Touchez un membre ou une communauté.': 'Tap a member or a community.', 'Sujet précis': 'Specific topic', 'Sujet précis, créateur': 'Specific topic, creator', 'Mes communautés': 'My communities', 'Tarif choisi, en $ (0 = gratuit)': 'Price you choose, in $ (0 = free)',
    "Le tarif est affiché aux membres. Aucun paiement n'est encaissé pour l'instant.": 'The price is shown to members. No payment is collected for now.',
    'Créer': 'Create', 'Gratuit': 'Free', 'membre': 'member', 'membres': 'members', 'Quitter': 'Leave', 'Rejoindre': 'Join',
    "Score d'exécution du créateur": "Creator's execution score", 'Supprimer la communauté': 'Delete the community',
    'Supprimer cette communauté et ses messages ?': 'Delete this community and its messages?',
    "Aucun message pour l'instant — écrivez le premier ci-dessous.": 'No messages yet — write the first one below.',
    'Calculé sur 12 semaines à partir du chrono, des objectifs et des tâches.': 'Calculated over 12 weeks from the timer, goals and tasks.',
    "Afficher mon score d'exécution sur mon profil": 'Show my execution score on my profile',
    'Suivez ce profil pour voir ses statistiques.': 'Follow this profile to see its statistics.',
    'Tu dois suivre ce profil pour voir ses projets.': 'You need to follow this profile to see its projects.',
    'Vous devez suivre ce profil pour voir ses projets.': 'You need to follow this profile to see its projects.',
    'Tu dois suivre ce profil pour voir ses statistiques.': 'You need to follow this profile to see its statistics.',
    'Vous devez suivre ce profil pour voir ses statistiques.': 'You need to follow this profile to see its statistics.',
    'Aucun détail supplémentaire pour ce projet.': 'No further details for this project.',
    'Le nom du projet est requis.': 'The project name is required.',
    'Supprimer ce projet ?': 'Delete this project?',
    // 'Monter'/'Descendre' retirées le 26 septembre 2026 : elles ne servaient
    // qu'aux boutons ▲▼ de réordonnancement des projets, remplacés par le
    // glisser-déposer à la poignée (voir bindProjectDrag, app.js).
    'Partenaires': 'Partners',
    'Clients': 'Clients',
    'Financement': 'Funding',
    'Description': 'Description',
    'Nombre recommandé': 'Recommended hours',
    'Périodes': 'Periods',
    'Tâches générées automatiquement': 'Tasks generated automatically',
    'Titre': 'Title',
    'Lien': 'Link',
    'Début': 'Started',
    'Catégorie': 'Category',
    "Ce n'est pas ton projet.": 'This is not your project.',
    'Ce n\'est pas votre projet.': 'This is not your project.',
    'Projet introuvable.': 'Project not found.',

    // ---- Découverte de membres + page de visite d'un profil (2 septembre
    // 2026) — voir GET /api/users/search (server/routes/follows.js) et les
    // routes /profile/:id/public|stats|posts (server/routes/profile.js).
    // L'ancienne clé "Tu dois suivre ce profil pour voir ses projets."
    // ci-dessus est conservée volontairement : le serveur ne l'envoie plus
    // (les projets sont devenus un aperçu public) mais un onglet PWA resté
    // ouvert avec l'ancien code peut encore l'afficher.
    'Pseudo, projet, secteur': 'Nickname, project, sector',
    'Pseudo, projet, secteur…': 'Nickname, project, sector…',
    'Ajouter un nouveau membre…': 'Add a new member…',
    '{n} projet(s)': '{n} project(s)',
    'Quelques profils à découvrir.': 'A few profiles to discover.',
    'Aucun projet': 'No project',
    "Rien d'enregistré pour l'instant.": 'Nothing recorded yet.',
    'Connecte-toi pour voir ce profil.': 'Sign in to view this profile.',
    'Connectez-vous pour voir ce profil.': 'Sign in to view this profile.',
    'Tu dois suivre ce profil pour voir ses messages.': 'You need to follow this profile to see its messages.',
    'Vous devez suivre ce profil pour voir ses messages.': 'You need to follow this profile to see its messages.',
    'Choisir la période': 'Choose the period',
    "Choisir l'année": 'Choose the year',

    // ---- Profil : Projets, formulaire en paliers + catégories fermées
    // (2 septembre 2026, chantier "Simplification du formulaire de saisie
    // Projets") ----
    'Ajouter des détails': 'Add details',
    'voir plus': 'see more',
    'Commerce & e-commerce': 'Retail & e-commerce',
    'Mode & habillement': 'Fashion & apparel',
    'Finance & investissement': 'Finance & investment',
    'Technologie & logiciel': 'Technology & software',
    'Services professionnels & conseil': 'Professional services & consulting',
    'Alimentation & restauration': 'Food & restaurants',
    'Santé & bien-être': 'Health & wellness',
    'Éducation & formation': 'Education & training',
    'Immobilier': 'Real estate',
    'Marketing & création de contenu': 'Marketing & content creation',
    'Artisanat & fabrication': 'Crafts & manufacturing',
    'Autre': 'Other',
    // Parcours d'arrivée (9 déc. 2026)
    'Continuer avec mon courriel': 'Continue with my email',
    'Pour créer un compte, accepte les conditions ci-dessus.': 'To create an account, accept the terms above.',
    'Mot de passe (10 caractères ou plus)': 'Password (10 characters or more)',
    // Connexion par code (10 déc. 2026)
    'Mon courriel': 'My email',
    'Code reçu par courriel': 'Code received by email',
    'Saisissez le code reçu par courriel.': 'Enter the code received by email.',
    'Créez votre mot de passe': 'Create your password',
    'Entrez le code': 'Enter the code',
    'Conditions et politiques': 'Terms and policies',
    'Code à 6 chiffres': '6-digit code',
    'Changer de courriel': 'Change email',
    'Renvoyer le code': 'Resend the code',
    'Renvoyer le code ({s} s)': 'Resend the code ({s} s)',
    'Un nouveau code a été envoyé.': 'A new code has been sent.',
    'Cellulaire': 'Cellphone',
    'Vérifiez votre numéro': 'Verify your number',
    'Entrez votre numéro de téléphone': 'Enter your phone number',
    'Entrez le code': 'Enter the code',
    'Contactez l’assistance.': 'Please contact support.',
    'Service indisponible.': 'Service unavailable.',
    'Indiquez un numéro de téléphone valide.': 'Enter a valid phone number.',
    'Ce numéro est déjà associé à un compte.': 'This number is already linked to an account.',
    'Vérifiez votre numéro de téléphone pour continuer.': 'Verify your phone number to continue.',
    'Connexion momentanément indisponible. Réessayez dans un instant.': 'Connection temporarily unavailable. Please try again in a moment.',
    'Un code a été envoyé à {email}. Il est valable 10 minutes.': 'A code was sent to {email}. It is valid for 10 minutes.',
    'Code bon. Entrez aussi votre mot de passe.': 'Code accepted. Also enter your password.',
    'Code incorrect, veuillez réessayer.': 'Incorrect code, please try again.',
    'Double vérification : mot de passe en plus du code': 'Two-step verification: password in addition to the code',
    'Saisissez votre mot de passe pour désactiver la double vérification.': 'Enter your password to turn off two-step verification.',
    'Désactiver': 'Turn off',
    'Activer': 'Turn on',
    'Double vérification désactivée.': 'Two-step verification turned off.',
    'Double vérification activée.': 'Two-step verification turned on.',
    // Feuille « Continuer avec » : courriel et code (10 déc. 2026)
    'Continuer avec': 'Continue with',
    'Mot de passe': 'Password',
    'Mot de passe oublié': 'Forgot password',
    'Un lien vient d’être envoyé.': 'A link has just been sent.',
    'Pas de connexion. Réessayez.': 'No connection. Try again.',
    'Réessayez': 'Try again',
    'Code incorrect ou expiré.': 'Incorrect or expired code.',
    'Confirmez votre courriel avec le code reçu.': 'Confirm your email with the code you received.',
    'Mot de passe incorrect.': 'Incorrect password.',
    'Trop de codes demandés, réessayez plus tard.': 'Too many codes requested, try again later.',
    'Courriel non envoyé, réessayez.': 'Email not sent, try again.',
    'Trop de tentatives. Réessayez dans quelques minutes.': 'Too many attempts. Try again in a few minutes.',
    'Dans quel domaine souhaitez-vous exceller ?': 'In which field do you want to excel?', 'Affaires': 'Business', 'Art': 'Art', 'Carrière': 'Career', 'Études': 'Studies', 'Famille': 'Family', 'Santé': 'Health', 'Quel est votre statut ?': 'What is your status?', 'Votre domaine': 'Your field', 'Saisissez votre domaine': 'Enter your field',
    'Quel est votre profil ?': 'What is your profile?',
    'Pour adapter la suite.': 'To tailor what comes next.',
    "J'accepte les": 'I accept the',
    'conditions': 'terms',
    'Étudiant': 'Student',
    'Indépendant': 'Self-employed',
    'Parent': 'Parent',
    'Connecter votre IA': 'Connect your AI',
    'Pour organiser vos tâches avec votre propre IA. Réglable plus tard.': 'To organize your tasks with your own AI. You can change this later.',

    // ---- Sous-projets d'une activité (discussion "Sous-projets", 3 septembre 2026) ----
    // ---- Page d'une activité (discussion "Activité — général", 3 septembre 2026) ----
    'Discussion': 'Discussion',
    // Période "Aujourd'hui", ajoutée au menu "⋮" de la Répartition d'une
    // activité le 3 septembre 2026. Le libellé renvoyé par periodRange est
    // "Aujourd'hui" lui aussi : une seule entrée couvre le bouton ET le
    // libellé affiché à côté du titre de section.
    // Titre de la section Statistiques d'une activité : jamais traduit
    // jusqu'ici, alors qu'il s'affiche pour tout compte en anglais.
    'Statistiques et activités des membres': 'Member statistics and activity',
    // 'Sous-projets' retiré le 16 septembre 2026 (discussion Objectifs — C) :
    // c'était la seule traduction de ce texte, remplacé par "Tâches" sur le
    // bouton de la fenêtre activité (clé 'Tâches' déjà présente plus bas).
    'Tâches': 'Tasks',
    'Tâches et objectifs': 'Tasks and goals',
    'Aucune tâche — ajoute la première ci-dessous.': 'No task yet — add the first one below.',
    'Ajouter une tâche...': 'Add a task...',
    'Ajouter une tâche': 'Add a task',
    'aucune tâche': 'no task',
    'Supprimer cette tâche': 'Delete this task',
    'Supprimer cette tâche ?': 'Delete this task?',
    'Supprimer la tâche': 'Delete the task',
    'Écrivez une consigne.': 'Write an instruction.',
    'Modifications proposées, nouvelles tâches et Drive': 'Proposed changes, new tasks and Drive',
    'Cette tâche existe déjà dans': 'This task already exists in',
    'Ajouter quand même ?': 'Add anyway?',
    'Ajouter quand même': 'Add anyway',
    'Pôle et secteur non trouvés — où placer cette tâche ?': 'Pole and sector not found — where should this task go?',
    'Sélection du pôle & secteur': 'Select pole & sector',
    'Autre…': 'Other…',
    // Messages d'erreur renvoyés par server/routes/subprojects.js
    'Sous-projet introuvable.': 'Sub-project not found.',
    'Intitulé de la tâche requis.': 'Task label required.',
    'Tâche introuvable.': 'Task not found.',

    // ---- Sondages (3 septembre 2026, 11ᵉ discussion "Sondages") ----
    // Textes statiques d'index.html (traduits par translateStaticDom), textes
    // dynamiques d'app.js (passés par t()), et messages d'erreur renvoyés par
    // server/routes/polls.js et server/lib/polls.js — français côté serveur
    // comme partout ailleurs dans le projet, traduits à l'affichage.
    'Sondages': 'Polls',
    'Créer un sondage': 'Create a poll',
    'Votre question...': 'Your question...',
    '+ Ajouter une réponse': '+ Add an answer',
    'Ajouter une réponse': 'Add an answer',
    // Bouton qui déplie le choix multiple et la date de clôture (3 septembre
    // 2026). Singulier en français, voulu tel quel par Emilien (« un bouton
    // option à droite de "+ajouter une réponse" ») ; pluriel en anglais, où
    // "Options" est la forme usuelle pour ce genre de bouton.
    'Option': 'Options',
    'Plusieurs réponses possibles': 'Multiple answers allowed',
    // Vote anonyme (3 septembre 2026). Sert deux fois : le libellé de la case
    // dans le panneau "Option", et l'étiquette portée par la carte du sondage.
    'Vote anonyme': 'Anonymous vote',
    'Clôture (facultatif)': 'Closing date (optional)',
    // Les deux versions de l'avertissement, échangées par syncPrivacyHint
    // selon la case "Vote anonyme".
    "Le vote n'est pas anonyme : le nom des votants est visible une fois qu'on a voté. Personne ne voit les résultats avant d'avoir voté.":
      'Voting is not anonymous: voter names are visible once you have voted. Nobody sees the results before voting.',
    "Vote anonyme : personne ne voit qui a voté quoi, pas même vous. Personne ne voit les résultats avant d'avoir voté.":
      'Anonymous vote: nobody sees who voted for what, not even you. Nobody sees the results before voting.',
    // Anciennement "Créer le sondage" — renommé par Emilien le 3 septembre
    // 2026, sur un bouton qui prend désormais toute la largeur.
    "Aucun sondage pour l'instant.": 'No polls yet.',
    'Réponse': 'Answer',
    'Retirer cette réponse': 'Remove this answer',
    'Écrivez une question.': 'Write a question.',
    'Voter': 'Vote',
    'Choisissez une réponse.': 'Choose an answer.',
    'Choisis une réponse.': 'Choose an answer.',
    'Vote pour voir les résultats.': 'Vote to see the results.',
    'Votre vote est définitif et ne pourra plus être modifié.': 'Your vote is final and cannot be changed afterwards.',
    'Confirmer ce vote ?': 'Confirm this vote?',
    '1 personne a voté': '1 person voted',
    'personnes ont voté': 'people voted',
    'Clos': 'Closed',
    "Ouvert jusqu'au": 'Open until',
    // Libellé du bouton encadré de clôture (3 septembre 2026) — l'ancien
    // pictogramme "⏹" ne disait pas ce qu'il faisait. Le title de survol
    // reste 'Clore ce sondage', plus explicite au survol.
    'Finir': 'Finish',
    'Clore ce sondage': 'Close this poll',
    'Clore ce sondage ? Plus personne ne pourra voter.': 'Close this poll? Nobody will be able to vote any more.',
    'Supprimer ce sondage': 'Delete this poll',
    'Supprimer ce sondage et tous ses votes ?': 'Delete this poll and all its votes?',
    // Messages renvoyés par le serveur
    'La question est obligatoire.': 'The question is required.',
    'Question trop longue (300 caractères maximum).': 'Question too long (300 characters maximum).',
    'Il faut au moins deux réponses possibles.': 'You need at least two possible answers.',
    'Dix réponses possibles au maximum.': 'Ten possible answers maximum.',
    'Réponse trop longue (120 caractères maximum).': 'Answer too long (120 characters maximum).',
    'Deux réponses possibles sont identiques.': 'Two possible answers are identical.',
    'Date de clôture invalide.': 'Invalid closing date.',
    'La date de clôture doit être dans le futur.': 'The closing date must be in the future.',
    'Sondage introuvable.': 'Poll not found.',
    'Ce sondage est clos.': 'This poll is closed.',
    'Tu as déjà voté à ce sondage.': 'You have already voted in this poll.',
    'Vous avez déjà voté à ce sondage.': 'You have already voted in this poll.',
    'Une seule réponse possible pour ce sondage.': 'Only one answer allowed for this poll.',
    'Réponse inconnue pour ce sondage.': 'Unknown answer for this poll.',
    "Seul l'auteur peut clore ce sondage.": 'Only the author can close this poll.',
    "Seul l'auteur peut supprimer ce sondage.": 'Only the author can delete this poll.',
    'Type de sondage inconnu.': 'Unknown poll type.',
    "Accès impossible à vérifier pour l'instant.": 'Access cannot be checked right now.',
    'Tu ne peux pas créer de sondage ici.': 'You cannot create a poll here.',
    'Vous ne pouvez pas créer de sondage ici.': 'You cannot create a poll here.',
    "Tu n'as pas accès à ce profil.": 'You do not have access to this profile.',
    'Vous n\'avez pas accès à ce profil.': 'You do not have access to this profile.',
    'scope et scopeId requis.': 'scope and scopeId are required.',
    'Accès refusé.': 'Access denied.',
    // ---- Sections d'un sous-projet (deuxième passage, 3 septembre 2026) ----
    'sondages': 'polls',
    'discussion': 'discussion',
    'vide': 'empty',
    // Messages d'erreur renvoyés par server/routes/subprojects.js


    // ---- Sous-projets : anneau d'avancement et mode édition (3 sept. 2026) ----
    'Avancement global': 'Overall progress',
    'Avancement quotidien': 'Daily progress',
    ' tâches complétées': ' tasks completed',
    ' tâches': ' tasks',
    'Journée surchargée': 'Overloaded day',
    'Cible peut-être irréaliste : il faudrait ': 'Target may be unrealistic: you would need ',
    '/sem, tu en fais ': '/wk, you do ',
    'Noèsis propose de recalculer tes objectifs': 'Noèsis suggests recalculating your goals',
    'Cible peut-être irréaliste': 'Target may be unrealistic',
    "Fermer pour aujourd'hui": 'Close for today',
    'ton rythme réel': 'your actual pace',
    '/sem au lieu de ': '/wk instead of ',
    'Nouvelle estimation proposée': 'Suggested new estimate',
    'Tes textes saisis ne changent pas.': 'The text you wrote stays unchanged.',
    'Appliquer': 'Apply',
    'Plus tard': 'Later',
    'Réduire la cible': 'Reduce the target',
    'Étaler sur la période suivante': 'Spread over the next period',
    'Garder tel quel': 'Keep as is',
    'Non réalisées': 'Not done',
    'Jour proposé selon ta capacité et tes plafonds. Rien ne bouge sans ton clic.': 'Day suggested from your capacity and caps. Nothing moves without your click.',
    'en retard de ': 'late by ',
    'date fixée': 'fixed date',
    'période suivante déjà remplie': 'next period already filled',
    'Erreur : la période suivante a déjà son propre objectif. Pour y reporter celui-ci sans l’écraser, modifie ou vide d’abord l’objectif de la période suivante.': 'Error: the next period already has its own goal. To carry this one over without overwriting it, first edit or clear the next period’s goal.',
    'Reporter': 'Carry over',
    'Tout reporter': 'Carry over all',
    'importance': 'importance',
    'haute': 'high',
    'normale': 'normal',
    'basse': 'low',
    'Charge du jour : ': "Today's load: ",
    ' pour une capacité moyenne de ': ' for an average capacity of ',
    ". Nouveau plan proposé (rien n'est modifié sans ta validation).": '. New plan proposed (nothing changes without your approval).',
    'Objectif hebdo': 'Weekly goal',
    'Objectif annuel': 'Annual goal', 'Échéance': 'Due date', 'Objectifs annuels': 'Annual goals', 'Cadre': 'Frame', 'Pluriannuel': 'Multi-year', 'Objectif pluriannuel': 'Multi-year goal', 'Un objectif pluriannuel se range sur l’activité.': 'A multi-year goal sits on the activity.', 'Choisis un secteur de cette activité.': 'Pick a sector of this activity.', 'Choisis un pôle de cette activité.': 'Pick a pole of this activity.', 'Précisions': 'Details', 'Limites': 'Limits', 'Emplacement': 'Placement', 'Type': 'Type', 'Type d’objectif': 'Goal type', 'Annuel': 'Annual', 'Un objectif annuel se range sur l’activité ou sur un pôle.': 'An annual goal sits on the activity or on a pole.', 'Un objectif périodique ou hebdomadaire se range sur un pôle ou un secteur : choisis-en un.': 'A period or weekly goal sits on a pole or a sector: pick one.', 'Objectifs périodiques': 'Period goals', 'Objectifs hebdomadaires': 'Weekly goals', 'Objectif hebdomadaire': 'Weekly goal', 'Objectif périodique': 'Period goal', 'Heures': 'Hours', 'Départ': 'Start',
    'sem': 'wk', 'Débutant': 'Beginner', 'Intermédiaire': 'Intermediate', 'Avancé': 'Advanced', 'Description pour Noèsis': 'Description for Noèsis', 'Sert à ranger vos tâches et à proposer des objectifs': 'Used to sort your tasks and suggest goals', 'Suite de la description pour Noèsis': 'More of the description for Noèsis', 'Résumé pour les membres': 'Summary for members', "Lu seulement par les responsables d'un niveau inférieur": 'Read only by managers of a lower level', 'Ton niveau': 'Your level', 'Ce que tu as déjà accompli': 'What you have already achieved', 'Ta régularité par semaine': 'Your weekly regularity', 'Ton ancienneté': 'How long you have been at it', 'Rien encore': 'Nothing yet', 'Un premier essai': 'A first try', 'Plusieurs résultats': 'Several results', 'Des résultats solides': 'Solid results', 'Aucune': 'None', '1 fois': 'Once', '2 ou 3 fois': '2 or 3 times', '4 fois ou plus': '4 or more times', 'Moins de 3 mois': 'Under 3 months', '3 à 12 mois': '3 to 12 months', '1 à 3 ans': '1 to 3 years', 'Plus de 3 ans': 'Over 3 years',
    'Objectif de période': 'Period goal', 'Objectif': 'Goal', 'Heures par semaine': 'Hours per week', 'Prévu': 'Planned', 'Passé': 'Past', 'Toutes vos activités': 'All your activities', 'D’où vient ce temps ?': 'Where does this time come from?', 'Reste de l’activité': 'Rest of the activity', 'Reste du pôle': 'Rest of the pole', 'Avancé': 'Advanced', 'Le total doit rester à {t} : retire {d} sur un jour.': 'The total must stay at {t}: remove {d} from a day.', 'Le total doit rester à {t} : ajoute {d} sur un jour.': 'The total must stay at {t}: add {d} to a day.', 'Le total doit rester à {t} : reprends encore {d} sur les lignes du dessus.': 'The total must stay at {t}: take {d} more from the lines above.', 'Le total doit rester à {t} : remets {d} sur une ligne.': 'The total must stay at {t}: put {d} back on a line.', 'Cet objectif est-il': 'Is this goal', 'Périodique': 'Periodic', 'années': 'years', 'Le travail': 'The work', 'Le contexte': 'The context', 'Les précisions': 'The details', 'Un objectif existe déjà à cette date. Le remplacer le supprimera définitivement.': 'A goal already exists at this date. Replacing it will delete it permanently.', 'Remplacer': 'Replace', 'période': 'period', 'sous': 'under', 'sans parent': 'no parent', 'Hebdomadaire': 'Weekly', 'Il te faut au moins une activité : celle-ci ne peut pas être supprimée.': 'You need at least one activity: this one cannot be deleted.', 'Proposé': 'Suggested', 'Faire': 'Do', 'Avec quoi': 'With what', 'Limites': 'Limits', 'Que faire ?': 'What to do?', 'Quel résultat ?': 'What result?', 'Comment ça avance ?': 'How is it progressing?', 'Avec qui ?': 'With whom?', 'Avec quoi ?': 'With what?', 'Où ?': 'Where?', 'Obstacle ?': 'Obstacle?', 'Hors sujet ?': 'Off topic?', 'Autre nom ?': 'Other name?', 'Avancement': 'Progress', 'Avec qui': 'With whom', 'Lieu': 'Place', 'Obstacle': 'Obstacle', 'Hors sujet': 'Off topic', 'Autre nom': 'Other name', 'Résultat': 'Result', 'Contacter': 'Contact', 'Organiser': 'Organize', 'Document': 'Document', 'Livraison': 'Delivery', 'Décision': 'Decision', 'Chiffre': 'Number', 'Terminé': 'Done', 'Habitude': 'Habit', 'Client': 'Client', 'Équipe': 'Team', 'Proches': 'Family and friends', 'Outils': 'Tools', 'Matériel': 'Equipment', 'Documents': 'Documents', 'En ligne': 'Online', 'Déplacement': 'Travel', 'Argent': 'Money', 'Quelqu’un': 'Someone', 'Autre projet': 'Other project', 'Autre domaine': 'Other area', 'Sigle': 'Acronym', 'Surnom': 'Nickname', 'Nom du client': 'Client name', 'Quelques mots': 'A few words',
    'Valider': 'Approve',
    '… et ': '… and ',
    ' autres tâches déplacées': ' more tasks moved',
    'Ignorer': 'Dismiss',
    'Objectifs hebdomadaires proposés': 'Suggested weekly objectives',
    'Modifiez ou videz une ligne, puis validez. Rien n’est enregistré avant votre validation.': 'Edit or clear a line, then confirm. Nothing is saved until you confirm.',
    'Nouvelle tâche': 'New task',
    'Nouvelle tâche…': 'New task…',
    'Glissez pour réordonner, touchez le nom pour le modifier.': 'Drag to reorder, tap the name to change it.',
    'Supprimer « ': 'Delete “',
    ' » ?': '”?',

    // ----- Chrono → sous-projets (4 septembre 2026) -----
    // Rattachement optionnel d'une session à un sous-projet de son activité.
    'Sous-projet': 'Sub-project',
    'clôturé': 'closed',
    // Activité solo, 5 septembre 2026. 'Sans sous-projet' était déjà
    // employée par la fenêtre de détail par sous-projet sans avoir jamais été
    // traduite : lacune corrigée au passage (débordement d'une ligne signalé).
    'Sans sous-projet': 'No sub-project',
    // Messages renvoyés par le serveur (server/lib/entrysubproject.js).

    // ---- Date de clôture sur la ligne d'un sous-projet (4 septembre 2026) ----
    'Clôture': 'Closing date',

    // ---- Flux calendrier des échéances (4 septembre 2026) ----
    'Calendrier': 'Calendar',
    'Créer mon lien de calendrier': 'Create my calendar link',
    "Copier l'adresse": 'Copy the address',
    'Régénérer': 'Regenerate',
    'Création du lien...': 'Creating the link...',
    'Lien créé. Collez-le dans votre calendrier comme un abonnement.': 'Link created. Paste it into your calendar as a subscription.',
    'Copié — collez-le dans votre calendrier.': 'Copied — paste it into your calendar.',
    "Régénérer l'adresse ? L'ancienne cessera immédiatement de fonctionner, et vous devrez refaire l'abonnement sur chaque appareil.": 'Regenerate the address? The old one stops working immediately, and you will have to set up the subscription again on every device.',
    'Désactiver le calendrier ? L\'adresse cesse de fonctionner et les échéances disparaîtront de votre agenda.': 'Turn the calendar off? The address stops working and the deadlines will disappear from your calendar.',
    'Calendrier désactivé.': 'Calendar turned off.',
    'Jamais relu par un calendrier pour le moment.': 'No calendar has read it yet.',
    'Dernière lecture par un calendrier : ': 'Last read by a calendar: ',
    'Ajouter à Apple Calendar': 'Add to Apple Calendar',
    'Ajouter à Google Agenda': 'Add to Google Calendar',

    // ----- Détail par sous-projet dans les statistiques (4 septembre 2026) -----
    // Chantier « Chrono — sous-projets », second passage.
    'Mon temps': 'My time',
    // ⚠️ 6 septembre 2026 : 'Sans sous-projet' était déclarée DEUX fois —
    // ici depuis le 4 septembre, et plus haut dans le bloc « sous-projets »
    // depuis le 5 (Activité solo), chacune sans voir l'autre. En JavaScript
    // c'est la DERNIÈRE qui gagne : la traduction réellement affichée était
    // celle-ci. On garde celle d'en haut, mieux placée avec le reste du
    // vocabulaire des sous-projets ; l'anglais passe donc de « No
    // sub-project attached » à « No sub-project ». Signalé à Activité solo.
    // ----- Filtre par sous-projet, section Statistiques d'une activité
    //       (4 septembre 2026, troisième passage) -----
    // Décalage de version entre index.html et app.js (6 septembre 2026).
    "L'application vient d'être mise à jour. Recharge la page.":
      'The app was just updated. Please reload the page.',
    'Chargement...': 'Loading...',
    // Message renvoyé par server/routes/subprojectstats.js
    // ('Activité invalide.' est déjà traduite plus haut — pas de doublon).
    'Période invalide.': 'Invalid period.',
    "Cette personne n'est pas membre de cette activité.": 'This person is not a member of this activity.',

    // ---- Entrées remises après une perte (7 septembre 2026) ----
    // ⚠️ Deuxième fois en quatre jours : des entrées de ce dictionnaire
    // disparaissent quand le fichier est réécrit depuis une copie périmée.
    // Celles-ci sont toutes encore employées littéralement par app.js ou
    // index.html d'aujourd'hui — leur absence ne se voit pas en français
    // (t(x) renvoie x quand la clé manque), seulement en anglais. Remises ici
    // sans leurs commentaires d'origine ; chaque discussion concernée peut
    // les replacer dans sa section. Signalé à Emilien.
    'Publications': 'Posts',
    'Aucune publication pour l\'instant.': 'No post yet.',
    'Suivez ce profil pour voir ses publications.': 'Follow this profile to see its posts.',
    'Chrono en cours': 'Timer running',
    'Chronomètre': 'Stopwatch',
    'Temps écoulé': 'Elapsed time',
    'Graphique du temps par jour': 'Chart of time per day',
    'Autoriser une autre réponse': 'Allow another answer',
    'Réponse libre autorisée': 'Free answer allowed',
    'Votre réponse...': 'Your answer...',
    'Écrivez votre réponse.': 'Write your answer.',
    'Annuler la création du sondage': 'Cancel poll creation',
    'Annuler la création': 'Cancel',
    ' sous-projet clôturé': ' closed sub-project',
    ' sous-projets clôturés': ' closed sub-projects',

    // ---- Objectifs (planning annuel) — Chantier 1, 12 septembre 2026 ----
    // 'Semaine' et 'Année' existent déjà plus haut (Statistiques) et sont
    // réutilisées telles quelles : DICT est un dictionnaire à plat, une
    // même clé française sert partout où le texte est identique.
    'Objectifs': 'Goals',
    // 29 septembre 2026 : libellé visible sous l'icône Objectifs de la barre des volets.
    // Ajoutée le 13 septembre 2026 : Objectifs devient un volet à part
    // entière (voir #tab-goals) — état vide quand aucune activité n'existe
    // encore (#goalsNoActivityHint dans index.html).
    'Ajoutez une activité pour commencer à vous fixer des objectifs.': 'Add an activity to start setting yourself goals.',
    'Période précédente': 'Previous period',
    'Début de la période': 'Period start',
    'Fin de la période': 'Period end',
    'Dates refusées.': 'Dates refused.',
    'Période suivante': 'Next period',
    'Non atteint': 'Not met',
    'Atteint': 'Met',
    'Pas encore assez d’historique pour estimer ce temps.': 'Not enough history yet to estimate this time.',
    'confiance': 'confidence',
    'justesse': 'accuracy',
    'Période': 'Period',
    'Tout': 'All',
    'Tâches par membre': 'Tasks by member',
    'Tâches faites': 'Tasks done',
    'Restantes': 'Remaining',
    'Faites à la date prévue': 'Done on the planned date',
    'En retard': 'Overdue',
    'Aucune tâche sur cette période.': 'No tasks in this period.',
    'Reporté automatiquement depuis une semaine précédente, non atteinte.': 'Automatically carried over from a previous, unmet week.',
    'Tous': 'All',
    'Public': 'Public',
    'Confidentiel': 'Confidential',
    'Titre de l’objectif': 'Goal title',
    'Supprimer cet objectif': 'Delete this goal',
    'Supprimer cet objectif hebdomadaire ?': 'Delete this weekly goal?',
    'Êtes-vous sûr de vouloir supprimer cet objectif hebdomadaire ?': 'Are you sure you want to delete this weekly goal?',
    'Supprimer cet objectif périodique ?': 'Delete this period goal?',
    'Êtes-vous sûr de vouloir supprimer cet objectif périodique ? Ses objectifs hebdomadaires seront également supprimés.': 'Are you sure you want to delete this period goal? Its weekly goals will be deleted too.',
    'Décris plus précisément cet objectif : ce que tu veux accomplir, comment tu sauras que c’est fait. Plus c’est précis, mieux Noèsis planifie pour vous.': 'Describe this goal more precisely: what you want to achieve, how you will know it is done. The more precise, the better Noèsis plans for you.',
    'Décrivez plus précisément cet objectif : ce que vous voulez accomplir, comment vous saurez que c’est fait. Plus c’est précis, mieux Noèsis planifie pour vous.': 'Describe this goal more precisely: what you want to achieve, how you will know it is done. The more precise, the better Noèsis plans for you.',
    'En cours': 'Current',
    'Bilan de la période': 'Period recap',
    'Analyse': 'Analysis', 'Prévision': 'Forecast', 'activités': 'activities', 'h/sem': 'h/wk', 'Mesure': 'Measure', 'Où': 'Where', 'Jours travaillés': 'Working days', 'Pauses / vacances': 'Breaks / vacations', 'Pauses par jour': 'Breaks per day', 'Vacances par an': 'Vacations per year', 'sem.': 'wk', 'Nouveau paramètre': 'New parameter', 'Appliquer aux objectifs': 'Apply to goals', 'Avant → après': 'Before → after', 'Rien à appliquer : les objectifs sont déjà alignés.': 'Nothing to apply: the goals are already aligned.', 'Aucune valeur pour cette mesure.': 'No value for this measure.', 'Choisissez une activité pour régler ses paramètres.': 'Choose an activity to adjust its parameters.', 'Impossible pour le moment : réessaie dans un instant.': 'Not possible right now: try again in a moment.', 'Arbre dans le temps': 'Goal tree over time', 'Aucun objectif.': 'No goals.',
    'sur': 'out of',
    'objectifs hebdomadaires atteints': 'weekly goals met',
    'Aujourd’hui': 'Today',
    'Pas de date dans le passé.': 'No date in the past.',
    'Le titre est obligatoire.': 'The title is required.',
    'La fin doit suivre le début.': 'The end must come after the start.',
    'Pas d’ajout dans un jour passé.': 'No new tasks on a past day.',
    'Impossible d’ajouter la tâche.': 'Could not add the task.',

    // ---- 20 septembre 2026 (discussion Objectifs — Logique métier, chantier
    // « Pôles & secteurs ») — renommage « catégorie » -> « pôle » côté
    // affichage + nouvelles chaînes de gestion des secteurs. Ne touche PAS
    // 'Catégorie'/'Catégorie / secteur (optionnel)' plus haut (feature
    // "Projets" du Profil, sans rapport — voir buildCategoryDropdown, app.js).
    'Aucun pôle': 'No division',
    'Pôle': 'Division',
    'Pôle ou secteur (facultatif)': 'Division or sector (optional)',
    'Pôle ou secteur': 'Division or sector',
    'Compta (facultatif)': 'Accounting (optional)',
    'Rentrée': 'Income',
    'Sortie': 'Outflow',
    'Arrêter': 'Stop',
    'Sélectionner un pôle': 'Select a pole',
    'Montant': 'Amount',
    'Montant invalide.': 'Invalid amount.',
    'Arrêt enregistré, mais la saisie de compta a échoué ({kind} {amount}).': 'Stop saved, but the accounting entry failed ({kind} {amount}).',
    'Tous les pôles': 'All divisions',
    'Tous les secteurs': 'All sectors',
    'Sans pôle': 'No division',
    'Par pôle': 'By division',
    'Changer de pôle': 'Change division',
    'Aucune tâche dans ce pôle.': 'No tasks in this division.',
    'Nouvelle tâche… Noèsis choisit son pôle': 'New task… Noèsis picks its division',
    // 22 sept. 2026 — capture hors ligne (zone « À classer »)
    'À classer': 'To sort',
    'non ajoutée': 'not added',
    'Hors ligne — connectez-vous à internet pour continuer.': 'Offline — connect to the internet to continue.',
    
    // 25 sept. 2026 — données hors ligne
    'la synchronisation se fera au retour du réseau': 'will sync when you are back online',
    'Hors ligne — données enregistrées du {date}': 'Offline — data saved on {date}',
    '{n} modification(s) en attente — la synchronisation se fera au retour du réseau.': '{n} change(s) pending — will sync when you are back online.',
    'secteur': 'sector',
    'pôle': 'division',
    'L\'ordre a été modifié pendant que vous étiez hors ligne. Souhaitez-vous appliquer vos modifications hors ligne ?': 'The order was changed while you were offline. Apply your offline changes?',
    'Le {type} « {label} » a été retiré ailleurs : votre modification hors ligne est ignorée.': 'The {type} “{label}” was removed elsewhere: your offline change was ignored.',
    'Le {type} « {label} » a été modifié pendant que vous étiez hors ligne. Souhaitez-vous appliquer vos modifications hors ligne ?': 'The {type} “{label}” was changed while you were offline. Apply your offline changes?',
    'Modification hors ligne non appliquée : {error}': 'Offline change not applied: {error}',
    'Modifications hors ligne synchronisées.': 'Offline changes synced.',
    // 23 sept. 2026 — chrono hors ligne
    'Hors ligne — le chrono sera synchronisé au retour du réseau.': 'Offline — the timer will sync when you are back online.',
    'Session enregistrée hors ligne — elle sera synchronisée au retour du réseau.': 'Session saved offline — it will sync when you are back online.',
    'Session hors ligne enregistrée ({activity}).': 'Offline session saved ({activity}).',
    'Un chrono tournait déjà sur un autre appareil : votre chrono hors ligne ({activity}, {time}) n\'a pas été repris.': 'A timer was already running on another device: your offline timer ({activity}, {time}) was not kept.',
    'Ce chrono avait déjà été arrêté sur un autre appareil : votre arrêt hors ligne n\'a pas été appliqué.': 'This timer was already stopped on another device: your offline stop was not applied.',
    'Arrêt hors ligne synchronisé ({activity}).': 'Offline stop synced ({activity}).',
    'Chrono hors ligne non synchronisé ({activity}, {from}–{to}) : {error}': 'Offline timer not synced ({activity}, {from}–{to}): {error}',
    'Déplacer ce pôle': 'Move this division',
    'Nom de pôle requis.': 'Division name required.',
    'Maximum de pôles atteint ({max}).': 'Maximum number of divisions reached ({max}).',
    'Nouveau pôle': 'New division',
    'Ajouter un pôle': 'Add a division',
    '+ Ajouter un pôle': '+ Add a division',
    'Cette activité n’a pas encore de pôle.': 'This activity has no division yet.',
    'Créez votre premier pôle pour organiser vos tâches et vos objectifs.': 'Create your first division to organise your tasks and goals.',
    'Nom de secteur requis.': 'Sector name required.',
    'Nouveau secteur…': 'New sector…',
    'Déplacer vers…': 'Move to…',
    'Nom du pôle': 'Division name',
    'Voir mes dossiers connectés': 'View my connected folders',
    'Déconnecter Drive': 'Disconnect Drive',
    'Nouvelles tâches': 'New tasks',
    'Modifications': 'Changes',
    'Rien à valider.': 'Nothing to review.',
    'Drive connecté': 'Drive connected',
    'Choisir un dossier': 'Choose a folder',
    'Aucun dossier connecté.': 'No connected folder.',
    'Réglages du dossier': 'Folder settings',
    'Modifier les réglages de ce dossier': 'Edit this folder’s settings',
    'Ajouter automatiquement les nouvelles tâches (sinon elles te sont proposées pour validation)': 'Add new tasks automatically (otherwise they are suggested for your approval)',
    'Consigne permanente (facultative)': 'Standing instruction (optional)',
    'Synchroniser maintenant': 'Sync now',
    '(en pause)': '(paused)',
    'Dossier introuvable.': 'Folder not found.',
    // ---- Stratégie d'une activité (19 oct. 2026) ----
    'Stratégie': 'Strategy', 'Allocation': 'Allocation', 'Capital': 'Capital', 'Client': 'Client', 'Team': 'Team',
    'Quel est ton but global ?': 'What is your overall goal?',
    'Pour quand ?': 'By when?',
    'Ta priorité n° 1': 'Your priority #1',
    'Ta priorité n° 2': 'Your priority #2',
    'Ta priorité n° 3': 'Your priority #3',
    'Ce qui ne doit PAS être fait / ignoré': 'What must NOT be done / is to be ignored',
    'L’IA suit ces consignes : elle n’ajoute pas de tâche qui s’en écarte.': 'The AI follows these guidelines: it will not add tasks that deviate from them.',
    'Enregistrement…': 'Saving…',
    'Enregistré': 'Saved',
    'Erreur d’enregistrement.': 'Could not save.',
    'Seul le propriétaire de l’activité peut modifier la stratégie.': 'Only the activity owner can edit the strategy.',
    'Retirer (hors stratégie)': 'Remove (outside strategy)',
  };

  // ------------------- Messages contenant une valeur variable -------------
  // Chaque règle : une expression régulière sur le texte français, et le
  // gabarit anglais correspondant ($1, $2… = groupes capturés).
  var PATTERNS = [
    // Pièces jointes de note (server/lib/attachments.js, server/routes/timer.js)
    [/^Fichier trop lourd \((\d+) Mo max\)\.$/, 'File too large ($1 MB max).'],
    [/^Maximum (\d+) pièces jointes par session\.$/, 'Maximum $1 attachments per session.'],
    [/^Maximum (\d+) pièces jointes par message\.$/, 'Maximum $1 attachments per message.'],
    [/^Vous avez déjà une activité "(.+)"\.$/, 'You already have an activity called "$1".'],
    [/^Tu as déjà une activité "(.+)"\.$/, 'You already have an activity called "$1".'],
    [/^Vous avez déjà une autre activité "(.+)" — renommez-la d'abord si vous voulez séparer celle-ci sous le même nom\.$/, 'You already have another activity called "$1" — rename it first if you want to split this one off under the same name.'],
    [/^Tu as déjà une autre activité "(.+)" — renomme-la d'abord si tu veux séparer celle-ci sous le même nom\.$/, 'You already have another activity called "$1" — rename it first if you want to split this one off under the same name.'],
    [/^Aucun profil avec le pseudo "(.+)"\.$/, 'No profile with the nickname "$1".'],
    [/^(.+) fait déjà partie de cette activité\.$/, '$1 is already part of this activity.'],
    [/^(.+) a déjà une invitation en attente pour cette activité\.$/, '$1 already has a pending invitation for this activity.'],
    [/^Invitation envoyée à (.+)\.$/, 'Invitation sent to $1.'],
    // Fusion de deux activités (server/routes/activities.js, 2 septembre 2026)
    [/^« (.+) » a été fusionnée dans « (.+) » : (\d+) enregistrement\(s\) y ont été ajoutés\.$/,
      '"$1" was merged into "$2": $3 session(s) were added to it.'],
    [/^"(.+)" a été séparée : tu as maintenant ta propre activité personnelle, avec ton historique\.$/, '"$1" was split off: you now have your own personal activity, with your history.'],
    // Exclusion d'un membre par le/la propriétaire (server/routes/activities.js, 10 septembre 2026)
    [/^Seul le ou la propriétaire de l'activité peut exclure un membre\.$/, "Only the activity's owner can exclude a member."],
    [/^Utilise « Quitter la communauté » pour te retirer toi-même de cette activité\.$/, 'Use "Leave the community" to remove yourself from this activity.'],
    [/^Cette personne ne fait pas partie de cette activité\.$/, 'This person is not part of this activity.'],
    [/^(.+) a un chrono en cours sur cette activité : impossible de l'exclure maintenant\.$/, "$1 has a timer running on this activity: can't exclude them right now."],
    [/^(.+) a déjà une autre activité "(.+)" — impossible de créer sa copie personnelle sous le même nom\.$/, '$1 already has another activity called "$2" — cannot create their personal copy under the same name.'],
    [/^(.+) a été exclu\(e\) de "(.+)" — son historique a été conservé dans une activité personnelle\.$/, '$1 was excluded from "$2" — their history was kept in a personal activity.'],
    [/^Vous suivez déjà (.+)\.$/, 'You already follow $1.'],
    [/^Tu suis déjà (.+)\.$/, 'You already follow $1.'],
    [/^Demande envoyée à (.+)\.$/, 'Request sent to $1.'],
    // Doit rester AVANT le pattern générique "Tu as rejoint « (.+) »." juste
    // en dessous : les deux se terminent par « X ».", et le pattern générique
    // matcherait sinon en premier (avec un $1 incorrect) par backtracking.
    [/^Vous avez rejoint « (.+) », fusionnée avec votre ancienne activité « (.+) »\.$/, 'You joined "$1", merged with your former activity "$2".'],
    [/^Tu as rejoint « (.+) », fusionnée avec ton ancienne activité « (.+) »\.$/, 'You joined "$1", merged with your former activity "$2".'],
    [/^Vous avez rejoint « (.+) »\.$/, 'You joined "$1".'],
    [/^Tu as rejoint « (.+) »\.$/, 'You joined "$1".'],
    [/^Import terminé : (\d+) ligne\(s\) importée\(s\), (\d+) déjà présente\(s\), (\d+) ignorée\(s\)\.$/, 'Import finished: $1 row(s) imported, $2 already there, $3 skipped.'],
    [/^Import terminé : (\d+) ligne\(s\) importée\(s\), (\d+) ignorée\(s\)\.$/, 'Import finished: $1 row(s) imported, $2 skipped.'],
    // 8 septembre 2026 (chantier "Connexion / Création de compte") : le
    // prénom seul n'est plus unique (voir server/db.js), le message inclut
    // désormais le nom de famille — motif mis à jour en conséquence.
    [/^"(.+) (.+)" existe déjà\. Choisis un autre prénom ou nom, ou récupère ton profil si c'est toi\.$/, '"$1 $2" already exists. Pick another first or last name, or restore your profile if that is you.'],
    [/^"(.+)" est déjà pris par un autre profil\.$/, '"$1" is already taken by another profile.'],
    [/^Semaine du (\S+) au (\S+)$/, 'Week of $1 to $2'],
    // (Le motif `Du $1 au $2`, ajouté ici le 1er septembre 2026 pour le
    // libellé du camembert quand la Feuille de temps défilait en continu, a
    // été retiré le 2 septembre avec ce défilement : plus aucun libellé de
    // cette forme n'est produit côté serveur.)
  ];

  var lang = 'fr';

  function hasKey(k) { return Object.prototype.hasOwnProperty.call(DICT, k); }

  function applyTemplate(tpl, m) {
    if (typeof tpl === 'function') return tpl(m);
    return tpl.replace(/\$(\d)/g, function (_, i) { return m[Number(i)] || ''; });
  }

  // Remplace les emplacements {nom} par les valeurs fournies. Utilisé pour
  // les phrases qui contiennent une valeur variable (un pseudo, un nom
  // d'activité...) : le français et l'anglais n'ayant pas le même ordre de
  // mots, on ne peut pas se contenter de concaténer des morceaux traduits.
  function fill(str, vars) {
    if (!vars) return str;
    return String(str).replace(/\{(\w+)\}/g, function (whole, key) {
      return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole;
    });
  }

  // Traduit une chaîne. En français, renvoie l'entrée telle quelle (après
  // remplacement éventuel des {emplacements}).
  function t(s, vars) {
    if (s === null || s === undefined) return s;
    var k = String(s);
    if (lang !== 'en') return fill(k, vars);
    if (hasKey(k)) return fill(DICT[k], vars);
    var trimmed = k.trim();
    if (trimmed && trimmed !== k && hasKey(trimmed)) {
      // Conserve les espaces autour (une chaîne peut arriver avec un espace
      // parasite en début ou en fin).
      return fill(k.replace(trimmed, DICT[trimmed]), vars);
    }
    for (var i = 0; i < PATTERNS.length; i++) {
      var m = PATTERNS[i][0].exec(k);
      if (m) return fill(applyTemplate(PATTERNS[i][1], m), vars);
    }
    return fill(k, vars);
  }

  function setLang(l) {
    lang = (l === 'en') ? 'en' : 'fr';
    try { document.documentElement.setAttribute('lang', lang); } catch (e) { /* ignore */ }
    return lang;
  }
  function getLang() { return lang; }

  // Parcourt le DOM statique et traduit ce qui est reconnu : nœuds de texte
  // dont le contenu exact est une clé, et attributs visibles par
  // l'utilisateur. Volontairement STRICT (correspondance exacte sur le texte
  // détouré) pour ne jamais toucher à une donnée saisie par quelqu'un (nom
  // d'activité, note...), qui ne figure évidemment pas dans le dictionnaire.
  var TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];

  function translateStaticDom(root) {
    if (lang !== 'en' || !root) return;

    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
    var textNodes = [];
    var node;
    while ((node = walker.nextNode())) textNodes.push(node);
    textNodes.forEach(function (n) {
      var raw = n.nodeValue;
      if (!raw) return;
      var trimmed = raw.trim();
      if (!trimmed || !hasKey(trimmed)) return;
      n.nodeValue = raw.replace(trimmed, DICT[trimmed]);
    });

    var all = root.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      for (var a = 0; a < TRANSLATABLE_ATTRS.length; a++) {
        var attr = TRANSLATABLE_ATTRS[a];
        if (!all[i].hasAttribute(attr)) continue;
        var v = all[i].getAttribute(attr);
        var tv = v && v.trim();
        if (tv && hasKey(tv)) all[i].setAttribute(attr, DICT[tv]);
      }
    }
  }

  // 30 septembre 2026 (chantier « i18n Feuille de route ») : chaînes du volet
  // Objectifs (Pages 1 à 3), de l'Offre 1 et de sa modale jusque-là restées en français.
  Object.assign(DICT, {
    "Quelle activité pour cette tâche ?": "Which activity for this task?",
    "Aucune tâche capturée cette semaine.": "No task captured this week.",
    "Écrivez une nouvelle tâche, Noèsis l'organise dans vos projets...": "Write a new task, Noèsis sorts it into your projects...",
    "Expansion": "Expansion",
    "J’ai un code": "I have a code",
    "Résilier mon abonnement": "Cancel my subscription",
    "Code d’accès": "Access code",
    "Entrez un code.": "Enter a code.",
    "Vérification…": "Checking…",
    "Erreur. Réessayez.": "Error. Try again.",
    "Code invalide.": "Invalid code.",
    "Trop d’essais. Réessaie dans quelques minutes.": "Too many attempts. Try again in a few minutes.",
    'Trop d’essais. Réessayez dans quelques minutes.': "Too many attempts. Try again in a few minutes.",
    "Entrez votre code d’accès gratuit à Expansion.": "Enter your free access code for Expansion.",
    "Aucun abonnement actif pour l'instant.": "No active subscription yet.",
    "paiement à régulariser": "payment to settle",
    "en attente de paiement": "awaiting payment",
    "résiliation programmée le {date}": "cancellation scheduled on {date}",
    "Souscrire à Expansion": "Subscribe to Expansion",
    "Pôle précédent": "Previous pole",
    "Pôle suivant": "Next pole",
    "Objectif périodique": "Periodic goal",
    "Les objectifs hebdomadaires vous seront ensuite proposés automatiquement.": "Weekly goals will then be suggested to you automatically.",
    "20 $/mois, par activité, résiliable à tout moment.": "$20/month, per activity, cancel anytime.",
    "Nom de la nouvelle activité": "New activity name",
    "J'ai 18 ans ou plus": "I am 18 or older",
    "J'ai 16 ou 17 ans": "I am 16 or 17",
    "La loi québécoise (art. 157 du Code civil du Québec) exige le consentement de votre représentant légal pour cet abonnement. Un courriel de confirmation lui sera envoyé — l'abonnement ne débute qu'une fois ce consentement confirmé.": "Quebec law (art. 157 of the Civil Code of Québec) requires your legal guardian's consent for this subscription. A confirmation email will be sent to them — the subscription only starts once this consent is confirmed.",
    "Nom du représentant légal": "Legal guardian's name",
    "Courriel du représentant légal": "Legal guardian's email",
    "Continuer vers le paiement": "Continue to payment",
    "Un courriel a été envoyé à": "An email was sent to",
    "pour recueillir le consentement de votre représentant légal.": "to collect your legal guardian's consent.",
    "pour recueillir le consentement de ton représentant légal.": "to collect your legal guardian's consent.",
    "Ce lien expire le": "This link expires on",
    ". Revenez ici une fois qu'il ou elle aura confirmé.": ". Come back here once they have confirmed.",
    ". Reviens ici une fois qu'il ou elle aura confirmé.": ". Come back here once they have confirmed.",
    "Vérifier maintenant": "Check now",
    "Toujours en attente de confirmation du représentant légal.": "Still waiting for the legal guardian's confirmation.",
    "Abonnement à Expansion activé. Merci !": "Expansion subscription activated. Thank you!",
    "Paiement annulé — aucun abonnement créé.": "Payment cancelled — no subscription created.",
    "modifié après la paie": "edited after payroll",
    "— Nouvelle activité —": "— New activity —",
    "Chargement…": "Loading…",
    "Ton profil doit avoir un email et un téléphone renseignés avant de t'abonner.": "Your profile must have an email and a phone number before you subscribe.",
    'Votre profil doit avoir un email et un téléphone renseignés avant de vous abonner.': "Your profile must have an email and a phone number before you subscribe.",
    "Paiement indisponible pour le moment.": "Payment unavailable at the moment.",
    "Nom du représentant légal requis.": "Legal guardian's name required.",
    "Courriel du représentant légal invalide.": "Legal guardian's email invalid.",
    "Tu es déjà abonné à Expansion pour cette activité.": "You are already subscribed to Expansion for this activity.",
    'Vous êtes déjà abonné à Expansion pour cette activité.': "You are already subscribed to Expansion for this activity.",
    "Il faut choisir une activité existante ou en nommer une nouvelle.": "Choose an existing activity or name a new one.",
    "Tu n'es pas membre de l'activité indiquée.": "You are not a member of the activity indicated.",
    'Vous n\'êtes pas membre de l\'activité indiquée.': "You are not a member of the activity indicated.",
    "Nom d'activité invalide.": "Invalid activity name.",
    "Sans date": "No date",
    "objectif lié": "linked goal",
    "Où": "Where",
    "Quand": "When",
    "Hors des périodes connues.": "Outside the known periods.",
    "aucun": "none",
    "Objectif hebdomadaire": "Weekly goal",
    "Intitulé requis.": "Title required.",
    "Sélection incomplète.": "Incomplete selection.",
    "Supprimer définitivement cette tâche ?": "Permanently delete this task?",
    "Aucun pôle pour le moment — ajoutez-en un depuis la fenêtre de l’activité, section Catégories.": "No pole yet — add one from the activity window, Categories section.",
    "Aucune tâche": "No tasks",
    "Génération en cours…": "Generating…",
    "par Noèsis": "by Noèsis",
    "Afficher/masquer les jours de cette semaine": "Show/hide this week's days",
    "semaine": "week",
    "Ajouter une tâche ce jour": "Add a task this day",
    "Marquer non faite": "Mark as not done",
    "Marquer faite": "Mark as done",
    "Nouvelle tâche ajoutée automatiquement": "New task added automatically",
    "Aucun pôle sélectionné...": "No pole selected...",
    "Aucun secteur sélectionné...": "No sector selected...",
    "Sans secteur": "No sector",
    "Déjà casée dans le planning hebdomadaire Objectifs": "Already placed in the weekly Goals planning",
    "Décrivez ce pôle en une ou deux phrases : à quoi il sert, quelles tâches il contient. Plus c’est précis, mieux Noèsis planifie pour vous.": "Describe this division in one or two sentences: what it is for, which tasks it contains. The more precise, the better Noèsis plans for you.",
    "Décrivez ce secteur en une ou deux phrases : à quoi il sert, quelles tâches il contient. Plus c’est précis, mieux Noèsis planifie pour vous.": "Describe this sector in one or two sentences: what it is for, which tasks it contains. The more precise, the better Noèsis plans for you.",
    "Maximum {max} pôles par activité": "Maximum {max} divisions per activity",
    "Nouveau pôle…": "New pole…",
    "Déplacer ce secteur": "Move this sector",
    "estimation": "estimate",
    "Estimation du temps par membre": "Estimated time per member",
    "Revenir à l’estimation calculée": "Back to the calculated estimate",
    "pas assez de données": "not enough data",
    "Retirer": "Remove",
    "Choisis quoi faire des tâches affiliées (les supprimer ou les conserver).": "Choose what to do with the linked tasks (delete or keep them).",
    'Choisissez quoi faire des tâches affiliées (les supprimer ou les conserver).': "Choose what to do with the linked tasks (delete or keep them).",
  });
  Object.assign(DICT, {
    "Pôles & secteurs": "Divisions & sectors",
    "Moyenne": "Average",
    "Maximum": "Maximum",
    "Cible": "Target",
    "Capacité": "Capacity",
    "Jour": "Day",
    "Semaine": "Week",
    "Heures": "Hours",
    "Minutes": "Minutes",
    "Fermer": "Close",
    "Valider": "Confirm",
    "Réinitialiser": "Reset",
    "Utiliser ma moyenne": "Use my average",
    "Gérer mon temps": "Manage my time",
    "Plafond atteint": "Limit reached",
    "Garder aujourd'hui": "Keep today",
    "Proposition de Noèsis": "Noèsis suggestion",
    "Garder le mien": "Keep mine",
    "Appliquer": "Apply",
    "Secteur": "Sector",
    "Ce plafond serait dépassé. Nouveau plan proposé (rien n'est modifié sans ta validation).": "This limit would be exceeded. New plan proposed (nothing changes without your approval).",
    "Modifier la tâche": "Edit task",
    "Nom de la tâche": "Task name",
    "Date": "Date",
    "Secteur / pôle": "Sector / pole",
    "Le nom ne peut pas être vide.": "The name cannot be empty.",
    "Enregistrement impossible.": "Could not save.",
  });
  Object.assign(DICT, {
    "Secteur dans « {name} »": "Sector in \"{name}\"",
    "+ Nouveau secteur": "+ New sector",
    "Nouveau secteur": "New sector",
    "Pièce jointe": "Attachment",
    "Quitter": "Leave",
    "Se déconnecter": "Sign out",
    "Clore": "Close poll",
    "Sondage": "Poll",
    "Modifier la description": "Edit description",
    "Déplacer « {name} » vers…": "Move \"{name}\" to…",
  });
  Object.assign(DICT, {
    "Tâches réalisées": "Completed tasks",
    "Tâches": "Tasks",
    "Objectifs": "Goals",
    "Période": "Period",
    "Chemin parcouru et à parcourir": "Path covered and ahead",
    "Périodiques": "Periodic",
    "Hebdomadaires": "Weekly",
    "Réalisé": "Done",
    "Prévu": "Planned",
    "À venir": "Upcoming",
    "Aujourd'hui": "Today",
    "Atteint": "Reached",
    "En cours": "In progress",
    "Aucune activité.": "No activity.",
    "Aucune activité partagée.": "No shared activity.",
    "Pôle (hors secteur)": "Pole (no sector)",
    "Chargement impossible.": "Could not load.",
    "En avance": "Ahead",
    "En retard": "Behind",
    "Tâches faites à la date prévue": "Tasks done on the planned date",
    "à temps": "on time",
    "retard": "late",
    "reportées": "postponed",
    "Durée estimée contre durée réelle": "Estimated vs actual duration",
    "Jours où vous travaillez vraiment": "Days you really work",
    "Charge restante par pôle": "Remaining load by pole",
    "tâche": "task",
    "tâches": "tasks",
    "Tâches reportées plusieurs fois": "Tasks postponed several times",
    "report": "postponement",
    "reports": "postponements",
    "Rythme de réalisation": "Completion pace",
    "Série en cours": "Current streak",
    "S{n}": "W{n}",
    "+ {n} autres": "+ {n} more",
    "+ {n} autre": "+ {n} more",
    "Semaine {n} · {p}": "Week {n} · {p}",
    "Période {n} · {a} – {b}": "Period {n} · {a} – {b}",
    "du temps prévu réalisé": "of planned time done",
    "des semaines atteintes": "of weeks reached",
    "Le chiffre = temps estimé des tâches liées à l’objectif de la semaine qui sont faites, divisé par le temps estimé de toutes ces tâches (même règle que le statut). 90 % ou plus : atteint (vert) · 75 % ou plus : partiel · sinon non atteint (rouge).": "The figure = estimated time of the tasks linked to the week's goal that are done, divided by the estimated time of all those tasks (same rule as the status). 90% or more: reached (green) · 75% or more: partial · otherwise not reached (red).",
    "Le chiffre = part des semaines atteintes dans la période (les semaines à venir ne comptent pas). Chaque case montre le temps fait de la semaine : vert si atteinte (90 % ou plus). Touche une semaine pour voir ses tâches.": "The figure = share of weeks reached in the period (upcoming weeks don't count). Each box shows the week's time done: green if reached (90% or more). Tap a week to see its tasks.",
    "Statut posé à la main : {s}.": "Status set manually: {s}.",
    "Réalisées": "Done",
    "Non accomplies": "Not done",
    "Ont glissé": "Slipped",
    "Avancées": "Done early",
    "Avancé": "Advanced",
    "Visible par les autres": "Visible to others",
    "→ semaine {n} · {d}": "→ week {n} · {d}",
    "→ {p} · {d}": "→ {p} · {d}",
    "prévue {a} → faite {b}": "planned {a} → done {b}",
    "jours de suite avec une tâche faite": "days in a row with a task done",
    "jour de suite avec une tâche faite": "day in a row with a task done",
    "Tout": "All",
    "tâche par jour travaillé": "tasks per worked day",
    "Agenda occupé": "Busy calendar",
    "pris aujourd'hui": "taken today",
    "Capacité par jour": "Capacity per day",
    "Graphique du temps par membre": "Time per member chart",
    "Répartition entre membres": "Split between members",
    "Répartition du temps": "Time breakdown",
    "Graphique du temps": "Time chart",
    "Part": "Share",
    "Aucun temps enregistré ici.": "No time recorded here.",
    "Urgente": "Urgent",
    "Récurrente": "Recurring",
    "Rien à afficher pour le moment.": "Nothing to show for now.",
    "libres en moyenne": "free on average",
    "Responsable habituel": "Usual assignee",
    "Urgence et échéances": "Urgency and deadlines",
    "tâches à échéance sous {n} jours": "tasks due within {n} days",
    "Temps cible contre temps fait": "Target time vs time done",
    "Objectifs atteints": "Goals reached",
    "Période précédente": "Previous period",
    "Période suivante": "Next period",
    "{a} / {b} tâches restantes": "{a} / {b} tasks remaining",
    "Charge restante par secteur": "Remaining load by sector",
    "Où ça glisse": "Where it slips",
    "Temps cible contre temps fait par secteur": "Target vs actual time by sector",
    "Objectifs atteints par secteur": "Goals achieved by sector",
    "atteint": "reached",
    "non atteint": "not reached",
    "partiel": "partial",
    "non": "not reached",
    "Objectifs reportés qui s’accumulent": "Carried-over goals piling up",
    "Tâches liées terminées avant la fin de semaine": "Linked tasks finished before the end of the week",
    "Pression entre pôles": "Pressure between poles",
    "Ajouter une information": "Add information",
    "Ajouter un projet": "Add a project",
    "Retirer cette information ?": "Remove this information?",
    "« {name} » ne sera plus affichée dans l’onglet {tab}. Vous pourrez la rajouter à tout moment.": "“{name}” will no longer be shown in the {tab} tab. You can add it back at any time.",
  });
  PATTERNS.push(
    [/^Nom d'activité trop long \((\d+) caractères maximum\)\.$/, 'Activity name too long ($1 characters maximum).'],
    [/^Intitulé trop long \((\d+) caractères maximum\)\.$/, 'Title too long ($1 characters maximum).'],
    [/^Nom trop long \((\d+) caractères maximum\)\.$/, 'Name too long ($1 characters maximum).'],
    [/^Note trop longue \((\d+) caractères maximum\)\.$/, 'Note too long ($1 characters maximum).'],
    [/^(Intitulé|Nom|Note|Message) invalide\.$/, 'Invalid text.'],
    [/^Vous avez déjà une activité "(.+)"\.$/, 'You already have an activity "$1".'],
    [/^Tu as déjà une activité "(.+)"\.$/, 'You already have an activity "$1".']
  );

  // 10 octobre 2026 (chantier « Anglais partout ») : chaînes restées en
  // français après l'audit complet de l'interface (HTML statique, gabarits JS,
  // libellés construits dans le code, messages serveur).
  Object.assign(DICT, {
    // ---- Mon IA (fusion Gestion de l'IA + Connecter mon IA, public/js/connexion-ia.js) ----
    "Mon IA": "My AI",
    "Mon IA : désactivé dans Modules": "My AI: disabled in Modules",
    "Erreur.": "Error.",
    "jamais utilisé": "never used",
    "dernière utilisation : ": "last used: ",
    "Copier": "Copy",
    "Copié": "Copied",
    "Connecter mon IA": "Connect my AI",
    "Facultatif : sans réponse, Noèsis lit la description de la catégorie.": "Optional: with no answer, Noèsis reads the category description.",
    "Répartition des tâches": "Task split",
    "Part des tâches de chaque membre. Sans réponse, la catégorie reprend celle du dessus.": "Each member's share of the tasks. With no answer, the category takes the one above.",
    "Reprendre celle du dessus": "Use the one above",
    "Nature": "Nature",
    "Personne": "Person",
    "Ajustement": "Adjustment",
    "Règles": "Rules",
    "Oui": "Yes",
    "Non": "No",
    "Unité": "Unit",
    "Structure": "Structure",
    "Linéaire": "Linear",
    "Libre": "Free",
    "Heures par semaine": "Hours per week",
    "Jours": "Days",
    "Lun": "Mon",
    "Mar": "Tue",
    "Mer": "Wed",
    "Jeu": "Thu",
    "Ven": "Fri",
    "Sam": "Sat",
    "Dim": "Sun",
    "Nombre par semaine": "Number per week",
    "Taille (min)": "Size (min)",
    "Phases": "Phases",
    "Réformer": "Reform",
    "Développer": "Develop",
    "Maintenance": "Maintenance",
    "Découpage": "Split",
    "Jalons": "Milestones",
    "Aucun": "None",
    "Périodes": "Periods",
    "Semaines": "Weeks",
    "Niveau": "Level",
    "Débutant": "Beginner",
    "Intermédiaire": "Intermediate",
    "Disponibilités (h/sem)": "Availability (h/wk)",
    "Contraintes": "Constraints",
    "Mode": "Mode",
    "Propose": "Suggest",
    "Auto": "Auto",
    "Révision": "Review",
    "Chaque semaine": "Every week",
    "Chaque mois": "Every month",
    "Chaque période": "Every period",
    "Ampleur max (%)": "Max change (%)",
    "Revenir à la valeur de Noèsis": "Back to Noèsis value",
    "À moi": "Mine",
    "pas encore active": "not active yet",
    "Pas encore active : enregistrée seulement.": "Not active yet: saved only.",
    "Auto : pas encore actif, Noèsis propose toujours.": "Auto: not active yet, Noèsis always suggests.",
    "Ajouter une règle": "Add a rule",
    "Active": "On",
    "Si": "If",
    "dépasse": "exceeds",
    "pendant (sem.)": "for (wk)",
    "alors": "then",
    "Chrono contre prévu": "Timer vs planned",
    "Tâches contre prévu": "Tasks vs planned",
    "Retard de la période": "Period delay",
    "Surcharge d’un jour": "One-day overload",
    "Tâches en retard": "Late tasks",
    "Tâches reportées": "Postponed tasks",
    "Régularité": "Regularity",
    "Durée réelle": "Actual duration",
    "Objectif non atteint": "Goal not met",
    "Difficulté déclarée": "Stated difficulty",
    "Objectif modifié": "Goal changed",
    "Proposer le temps": "Suggest the time",
    "Reporter à la suite": "Move to next",
    "Marquer": "Mark",
    "Proposer des tâches": "Suggest tasks",
    "Proposer moins": "Suggest less",
    "Proposer une révision": "Suggest a review",
    "Prévenir": "Warn",
    "Pour garder le total, ajuster :": "To keep the total, adjust:",
    "Changer la part de": "Change the share of",
    "l’activité": "the activity",
    "Hérité": "Inherited",
    "Construire": "Build",
    "Progresser": "Progress",
    "du pôle": "from the pole",
    "de l’activité": "from the activity",
    "Construire ou progresser ?": "Build or progress?",
    "Monter, descendre ou maintenir ?": "Go up, go down or maintain?",
    "Monter": "Go up",
    "Descendre": "Go down",
    "Maintenir": "Maintain",
    "Qu’est-ce qui progresse ?": "What is progressing?",
    "Quel rythme ?": "What pace?",
    "Régulier": "Steady",
    "Par paliers": "In steps",
    "À mon rythme": "At my own pace",
    "Construire ou progresser": "Build or progress",
    "Monter, descendre, maintenir": "Raise, lower, maintain",
    "Ce qui progresse": "What progresses",
    "Rythme": "Pace",
    "Réparer l’existant d’abord": "Fix what exists first",
    "Date d’arrivée fixe ?": "Fixed arrival date?",
    "Quelque chose à corriger avant de construire ?": "Something to fix before building?",
    "Effacer mes réponses": "Clear my answers",
    "Rangement proposé": "Suggested placement",
    "Où la tâche est rangée": "Where the task is placed",
    "Responsable": "Owner",
    "nouvelle": "new",
    "Ces tâches se décalent": "These tasks move",
    "Dépassements": "Overruns",
    "après sa date": "after its date",
    "reste dans son objectif, en dépassement (aucune heure transférée)": "stays in its goal, over time (no hours transferred)",
    "Changer le responsable": "Change the owner",
    "J'accepte et je connecte": "I accept and connect",
    "Votre IA range vos tâches avec les outils de Noèsis. En la connectant, vous acceptez que Noèsis lise ce qui passe par ces outils : la catégorie et l'objectif choisis, la nature, la raison et la confiance, et vos corrections.": "Your AI organizes your tasks with Noèsis tools. By connecting it, you agree that Noèsis reads what goes through these tools: the category and goal chosen, the nature, the reason and the confidence, and your corrections.",
    "Ces données servent, de façon anonyme et regroupée, à améliorer le classement de Noèsis. Noèsis ne voit jamais les instructions ni le modèle de votre IA.": "This data is used, anonymously and in aggregate, to improve how Noèsis sorts tasks. Noèsis never sees your AI’s instructions or model.",
    "Vous pouvez vous déconnecter à tout moment.": "You can disconnect at any time.",
    "Connectée": "Connected",
    "Non connectée": "Not connected",
    "Branchez Noèsis à votre IA (Claude, ChatGPT…) : elle lit vos tâches et vos objectifs ; en écriture (case ci-dessous), elle peut aussi les organiser.": "Connect Noèsis to your AI (Claude, ChatGPT…): it reads your tasks and goals; with writing on (box below), it can also organize them.",
    "Copiez cette adresse maintenant : elle ne sera plus affichée.": "Copy this address now: it will not be shown again.",
    "Collez-la dans claude.ai > Paramètres > Connecteurs > Ajouter un connecteur personnalisé. Elle contient votre accès : ne la partagez pas.": "Paste it in claude.ai > Settings > Connectors > Add custom connector. It contains your access: do not share it.",
    "J'ai copié": "I copied it",
    "Générer une nouvelle adresse": "Generate a new address",
    "Créer l'adresse de connexion": "Create the connection address",
    "Révoquer l'accès": "Revoke access",
    "Révoquer l'accès ?": "Revoke access?",
    "Votre IA ne pourra plus lire vos tâches ni vos objectifs. Vous pourrez recréer une adresse à tout moment.": "Your AI will no longer be able to read your tasks or goals. You can create a new address at any time.",
    "Détails": "Details",
    "Masquer les détails": "Hide details",
    "Vous pouvez révoquer l'accès à tout moment. Une nouvelle adresse remplace l'ancienne.": "You can revoke access at any time. A new address replaces the old one.",
    "écriture autorisée": "write allowed",
    "lecture seule": "read-only",
    "Autoriser l'IA à écrire (créer, modifier, ordonner, planifier, objectifs)": "Allow the AI to write (create, edit, order, plan, goals)",
    "Avec l'écriture, l'IA peut créer, modifier, ordonner et planifier vos tâches, définir vos objectifs et en retirer (de façon réversible). Chaque écriture est au journal et s'annule pendant 30 jours. Une nouvelle adresse applique votre choix.": "With writing, the AI can create, edit, order and schedule your tasks, set your goals and remove some (reversibly). Every write is logged and can be undone for 30 days. A new address applies your choice.",
    "Adresse du serveur": "Server address",
    // ---- Gestion de l'IA (public/js/objectifs-page1.js, AI_MODES) ----
    "Autonome": "Autonomous",
    "Partiel": "Partial",
    "Absent": "Off",
    "Noèsis range tes tâches seul, sans te demander ton avis.": "Noèsis sorts your tasks on its own, without asking for your opinion.",
    "Noèsis propose un rangement ; vous le reconfirmez et vous pouvez le modifier.": "Noèsis suggests where each task goes; you reconfirm it and can change it.",
    "Noèsis ne range rien : vous choisissez vous-même où va chaque tâche.": "Noèsis sorts nothing: you choose where each task goes yourself.",
    "Comment Noèsis gère vos tâches ?": "How should Noèsis handle your tasks?",
    "Tu pourras changer ce choix à tout moment dans Réglages › Mon IA.": "You can change this choice at any time in Settings › My AI.",
    "Pas encore choisi : il vous sera demandé à votre première tâche.": "Not chosen yet: you will be asked at your first task.",
    "Choisissez un pôle ou un secteur pour chaque activité.": "Choose a division or a sector for each activity.",
    "Pôle et secteur": "Division and sector",
    // ---- Page Objectifs (gabarits) ----
    "Jour précédent": "Previous day", "Trier": "Sort", "Aucune tâche ce jour-là.": "No task that day.", "Ajouter un objectif périodique": "Add a periodic goal", "Ajouter un objectif": "Add a goal", "Ajouter un objectif hebdomadaire": "Add a weekly goal", "Impossible pour le moment.": "Not possible right now.", "Mois précédent": "Previous month", "Mois suivant": "Next month", "Échéance": "Due date", "Objectif": "Goal", "Durée": "Duration",
    "Écrivez une tâche avant d'ajouter.": 'Write a task before adding it.',
    
    "Jour suivant": "Next day",
    "Faites ce jour-là": "Done that day",
    "Rien ce jour-là.": "Nothing that day.",
    "Expansion — à venir.": "Expansion — coming soon.",
    "Elle n’est pas encore disponible.": "It is not available yet.",
    "Compris": "Got it",
    "Générez automatiquement vos objectifs et tâches tous les mois en passant à Expansion.": "Automatically generate your goals and tasks every month by moving to Expansion.",
    
    "20 $/mois par activité · résiliable à tout moment": "$20/month per activity · cancel anytime",
    "Découvrir Expansion": "Discover Expansion",
    "Archives": "Archive",
    "Aucune tâche terminée aujourd’hui.": "No task completed today.",
    "Discussion": "Discussion",
    "Mensuel": "Monthly",
    "Annuel": "Yearly",
    "Aucun objectif périodique": "No periodic goal",
    "Aucun objectif périodique · Ajouter": "No periodic goal · Add",
    "+ Ajouter": "+ Add",
    "Objectifs hebdomadaires": "Weekly goals",
    "Titre de l'objectif": "Goal title",
    "Calculé par Noèsis d’après les tâches réalisées": "Calculated by Noèsis from the completed tasks",
    "en plus, ajoutées à la période": "extra, added to the period",
    "tâches faites en moins de temps": "tasks done in less time",
    "Modifier l’objectif": "Edit the goal",
    "estimées pour la période": "estimated for the period",
    "Temps estimé : à définir": "Estimated time: to be defined",
    "Temps estimé des tâches de ce jour": "Estimated time of this day's tasks",
    // ---- Libellés construits dans app.js ----
    "retirée": "removed",
    "rangée dans": "filed in",
    "contribue peut-être à": "may contribute to",
    "Maximum {max} secteurs par pôle": "Maximum {max} sectors per division",
    "Supprimer le pôle « {name} » ?": "Delete the division \"{name}\"?",
    "Supprimer le secteur « {name} » ?": "Delete the sector \"{name}\"?",
    "Êtes-vous sûr de vouloir supprimer le pôle ? Les secteurs affiliés ainsi que les tâches seront également supprimés.": "Are you sure you want to delete the division? Its linked sectors and tasks will also be deleted.",
    "Répartition du temps par membre": "Time breakdown by member",
    "Votre accord est retiré. Vos données ne servent plus qu'au fonctionnement de l'application.": "Your consent is withdrawn. Your data is now used only to run the app.",
    "L'envoi a échoué, réessayez plus tard": "Sending failed, try again later",
    "L'envoi a échoué, réessaie plus tard": "Sending failed, try again later",
    "Repliez les projets pour pouvoir les réordonner": "Collapse the projects to be able to reorder them",
    "Glissez pour réordonner.": "Drag to reorder.",
    // ---- Index.html statique ----
    "Chargement de Noèsis": "Loading Noèsis",
    "Ouvrir le profil": "Open profile",
    "Choisir la granularité": "Choose the granularity",
    "Joindre un fichier": "Attach a file",
    "Joindre une image ou un PDF": "Attach an image or a PDF",
    ", et j'ai 16 ans ou plus.": ", and I am 16 or older.",
    "Être trouvable à la connexion": "Be findable at sign-in",
    "J'accepte que Noesis utilise les données que je saisis pour analyser l'usage, produire des statistiques, m'envoyer des communications commerciales et cibler ses propres campagnes publicitaires. Mon code PIN et mes messages privés ne sont jamais utilisés. Je peux retirer mon accord à tout moment dans Réglages, section Sécurité. (Politique de confidentialité,": "I agree that Noesis may use the data I enter to analyse usage, produce statistics, send me commercial communications and target its own advertising campaigns. My PIN code and private messages are never used. I can withdraw my consent at any time in Settings, Security section. (Privacy policy,",
    "J'accepte que mon prénom et mon nom puissent être trouvés dans la recherche de membres de l'écran de connexion. (Politique de confidentialité, section 4.1)": "I agree that my first and last name may be found in the member search on the sign-in screen. (Privacy policy, section 4.1)",
    "Analyse de l'usage, statistiques, communications commerciales et campagnes publicitaires de Noesis.": "Usage analysis, statistics, commercial communications and advertising campaigns by Noesis.",
    "Gouvernance des renseignements personnels": "Personal information governance",
    "Rien à afficher pour l'instant : soit personne ne partage encore son profil avec vous, soit personne n'a encore écrit.": "Nothing to show yet: either nobody is sharing their profile with you yet, or nobody has written yet.",
    "Catégories": "Categories",
    "+ Ajouter des détails": "+ Add details",
    "Activités exportées": "Exported activities",
    "URL enregistrées": "Saved URLs",
    "Une question sur vos données": "A question about your data",
    "J'accepte": "I agree",
    "Non merci": "No thanks",
    // ---- Messages serveur ----
    "Seules les années futures peuvent être supprimées.": "Only future years can be deleted.",
    "Supprimez d’abord les années suivantes.": "Delete the following years first.",
    "Cette année contient déjà des objectifs.": "This year already contains goals.",
    "Une année passée ne se modifie plus.": "A past year can no longer be edited.",
    "Catégorie invalide.": "Invalid category.",
    "Catégorie invalide pour cette activité.": "Invalid category for this activity.",
    "Nom de catégorie requis.": "Category name required.",
    "Pôle introuvable pour ce secteur.": "Division not found for this sector.",
    "Catégorie introuvable.": "Category not found.",
    "Liste de catégories invalide.": "Invalid category list.",
    "Pôle introuvable.": "Division not found.",
    "Liste de secteurs invalide.": "Invalid sector list.",
    "Secteur introuvable pour ce pôle.": "Sector not found for this division.",
    "Pôle cible introuvable.": "Target division not found.",
    "Catégorie ou secteur invalide pour cette activité.": "Invalid category or sector for this activity.",
    "Statut invalide.": "Invalid status.",
    "Ce membre n'appartient pas à cette activité.": "This member does not belong to this activity.",
    "Jour cible invalide.": "Invalid target day.",
    "Tâche introuvable ou déjà terminée.": "Task not found or already completed.",
    "Tâche hors du pôle affiché.": "Task outside the displayed division.",
    "Objectif de période introuvable ou déjà reporté.": "Period goal not found or already carried over.",
    "Objectif hors du pôle affiché.": "Goal outside the displayed division.",
    "Choix invalide.": "Invalid choice.",
    "La période suivante a déjà un objectif.": "The next period already has a goal.",
    "Le plan a changé depuis son affichage.": "The plan has changed since it was displayed.",
    "Proposition déjà traitée.": "Proposal already handled.",
    "Cette période n'est plus d'actualité.": "This period is no longer current.",
    "Texte requis.": "Text required.",
    "Aucune catégorie sur cette activité.": "No category on this activity.",
    "Cette activité n'a pas encore de pôle. Vide le champ, puis touche son nom pour en créer un.": "This activity has no division yet. Clear the field, then tap its name to create one.",
    "Catégorie choisie invalide pour cette activité.": "Chosen category invalid for this activity.",
    "Au moins une activité doit être sélectionnée.": "At least one activity must be selected.",
    "Cette tâche existe déjà dans cette activité.": "This task already exists in this activity.",
    "Pôle et secteur non trouvés.": "Division and sector not found.",
    "Ce pôle a des secteurs : ajoutez la tâche à l'un d'eux.": "This division has sectors: add the task to one of them.",
    "Date d'échéance invalide.": "Invalid due date.",
    "Ce pôle a des secteurs : choisissez-en un.": "This division has sectors: choose one.",
    "Cette tâche n'appartient pas à cette activité.": "This task does not belong to this activity.",
    "Période introuvable.": "Period not found.",
    "Date invalide.": "Invalid date.",
    "Type de fichier non autorisé (images ou PDF seulement).": "File type not allowed (images or PDF only).",
    "Pôle ou secteur invalide pour cette activité.": "Invalid division or sector for this activity.",
    "Pôle invalide pour cette activité.": "Invalid division for this activity.",
    "Envoi de courriel indisponible : RESEND_API_KEY n'est pas configurée côté serveur.": "Email sending unavailable: RESEND_API_KEY is not configured on the server.",
    "Génération indisponible pour le moment.": "Generation unavailable at the moment.",
    "Ce sondage n'accepte pas de réponse libre.": "This poll does not accept free-text answers.",
    "Ce sondage a déjà le nombre maximum de réponses.": "This poll already has the maximum number of answers.",
    "Récurrence invalide.": "Invalid recurrence.",
    "URL invalide.": "Invalid URL.",
    "Non connecté.": "Not signed in.",
    "Deux pièces jointes maximum (une photo et un document).": "Two attachments maximum (one photo and one document).",
    "Tu ne peux pas suivre cette personne.": "You cannot follow this person.",
    'Vous ne pouvez pas suivre cette personne.': "You cannot follow this person.",
    "Tu ne peux pas te bloquer toi-même.": "You cannot block yourself.",
    'Vous ne pouvez pas vous bloquer vous-même.': "You cannot block yourself.",
    "Tu ne peux retirer que tes propres blocages.": "You can only remove your own blocks.",
    'Vous ne pouvez retirer que vos propres blocages.': "You can only remove your own blocks.",
    "Débloqué.": "Unblocked.",
    "Période ou semaine invalide.": "Invalid period or week.",
    "Semaine invalide (1 à 4).": "Invalid week (1 to 4).",
    "Choisis d'abord comment Noèsis gère tes tâches.": "First choose how Noèsis handles your tasks.",
    'Choisissez d\'abord comment Noèsis gère vos tâches.': "First choose how Noèsis handles your tasks.",
    "Tâche refusée.": "Task refused.",
    "Lien invalide": "Invalid link",
    "Lien expiré": "Link expired",
    "Déjà utilisé": "Already used",
    "Trop de recherches. Réessayez dans une minute.": "Too many searches. Try again in a minute.",
    "Cette adresse courriel est déjà associée à un profil. Récupérez votre profil (« J'ai déjà un profil sur cette app ») ou utilisez une autre adresse.": "This email address is already linked to a profile. Recover your profile (\"I already have a profile on this app\") or use another address.",
    "Vous devez accepter les conditions d'utilisation et la politique de confidentialité.": "You must accept the terms of use and the privacy policy.",
    "Trop de recherches. Réessaie dans une minute.": "Too many searches. Try again in a minute.",
    "Cette adresse courriel est déjà associée à un profil. Récupère ton profil (« J'ai déjà un profil sur cette app ») ou utilise une autre adresse.": "This email address is already linked to a profile. Recover your profile (\"I already have a profile on this app\") or use another address.",
    "Tu dois accepter les conditions d'utilisation et la politique de confidentialité.": "You must accept the terms of use and the privacy policy.",
    "Couleur invalide.": "Invalid colour.",
    "Valeur invalide.": "Invalid value.",
    "Tu ne peux modifier que ton propre profil.": "You can only edit your own profile.",
    'Vous ne pouvez modifier que votre propre profil.': "You can only edit your own profile.",
    "Tu ne peux lire que ton propre profil.": "You can only read your own profile.",
    'Vous ne pouvez lire que votre propre profil.': "You can only read your own profile.",
    "Mode invalide.": "Invalid mode.",
    "Trop de tentatives. Réessayez dans une minute.": "Too many attempts. Try again in a minute.",
    "Tu ne peux supprimer que ton propre profil.": "You can only delete your own profile.",
    'Vous ne pouvez supprimer que votre propre profil.': "You can only delete your own profile.",
    "Non authentifié.": "Not authenticated.",
    "Activité non accessible.": "Activity not accessible.",
    "Profil introuvable. Réinitialise ton profil dans Paramètres.": "Profile not found. Reset your profile in Settings.",
    'Profil introuvable. Réinitialisez votre profil dans Paramètres.': "Profile not found. Reset your profile in Settings.",
  });
  PATTERNS.push(
    [/^(Nom|Secteur|Texte|Description|Titre|Intitulé|Message|Question|Réponse) trop (?:long|longue) \((\d+) caractères maximum\)\.$/, function (m) { return ({ 'Nom': 'Name', 'Secteur': 'Sector', 'Texte': 'Text', 'Description': 'Description', 'Titre': 'Title', 'Intitulé': 'Title', 'Message': 'Message', 'Question': 'Question', 'Réponse': 'Answer' })[m[1]] + ' too long (' + m[2] + ' characters maximum).'; }],
    [/^(\d+) secteurs maximum par pôle\.$/, '$1 sectors maximum per division.'],
    [/^Maximum (\d+) pôles par activité\.$/, 'Maximum $1 divisions per activity.'],
    [/^Tu peux enregistrer (\d+) adresses au maximum\.$/, 'You can save $1 addresses at most.'],
    [/^Plafond invalide \((.+)\) : entier de minutes >= 0 ou vide\.$/, 'Invalid limit ($1): whole number of minutes >= 0 or empty.'],
    [/^(.+) a été bloqué\(e\)\.$/, '$1 was blocked.'],
    [/^Un courriel a été envoyé à (.+) pour recueillir le consentement de votre représentant légal\. Revenez ici une fois qu'il ou elle aura confirmé\.$/, 'An email was sent to $1 to collect your legal guardian\'s consent. Come back here once they have confirmed.'],
    [/^Un courriel a été envoyé à (.+) pour recueillir le consentement de ton représentant légal\. Reviens ici une fois qu'il ou elle aura confirmé\.$/, 'An email was sent to $1 to collect your legal guardian\'s consent. Come back here once they have confirmed.'],
    [/^Impossible d'envoyer le courriel de consentement : (.+)$/, 'Could not send the consent email: $1'],
    [/^Noèsis n'a pas pu (?:faire l'évaluation entre secteurs|générer les objectifs hebdomadaires|générer le plan) \(HTTP (\d+)\)(.*)$/, 'Noèsis could not complete the request (HTTP $1)$2'],
    [/^Anthropic a refusé l'appel \(HTTP (\d+)\)(.*)$/, 'Anthropic refused the call (HTTP $1)$2'],
    [/^(.+) requis\.$/, function (m) { return m[1] + ' required.'; }],
    [/^Limite d'utilisation de l'IA atteinte pour (cette semaine|ce mois)\. Elle reprend le (1er|\d+) (\S+)\.$/, function (m) {
      var fr = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
      var en = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      var i = fr.indexOf(m[3]);
      return 'AI usage limit reached for ' + (m[1] === 'ce mois' ? 'this month' : 'this week') + '. It resumes on ' + (i >= 0 ? en[i] : m[3]) + ' ' + (m[2] === '1er' ? '1' : m[2]) + '.';
    }]
  );

  Object.assign(DICT, {
    "Suggéré": "Suggested",
    "semaine du": "week of",
    "objectif": "goal",
    "Rechercher": "Search",
    "Semaine en cours": "Current week",
    "En savoir plus": "Learn more",
    "Temps": "Time",
    "Fréquence": "Frequency",
    "Images ou PDF seulement.": "Images or PDF only.",
    "Inviter": "Invite",
    "Nom du secteur": "Sector name",
    "Visualiser": "View",
    "discussion": "discussion",
    "importance": "importance",
    "Partenaires": "Partners",
    "Financement": "Funding",
    "Depuis le début": "Since the beginning",
    "Trop d'essais. Réessayez dans 30 minutes.": "Too many attempts. Try again in 30 minutes.",
    "Trop d'essais. Réessaie dans 30 minutes.": "Too many attempts. Try again in 30 minutes.",
    'Trop d\'essais. Réessayez dans 30 minutes.': "Too many attempts. Try again in 30 minutes.",
    "Aucun objectif lié": "No linked goal",
    "Objectif lié lointain": "Linked goal is far off",
    "Tâche longue, à avancer": "Long task, to move forward",
    "Tâche assez longue": "Fairly long task",
    "Journée déjà chargée": "Day already full",
    "Journée bien remplie": "Day well filled",
  });
  var MONTHS_FR_EN = { 'Janvier': 'January', 'Février': 'February', 'Mars': 'March', 'Avril': 'April', 'Mai': 'May', 'Juin': 'June', 'Juillet': 'July', 'Août': 'August', 'Septembre': 'September', 'Octobre': 'October', 'Novembre': 'November', 'Décembre': 'December' };
  PATTERNS.push(
    [/^(Janvier|Février|Mars|Avril|Mai|Juin|Juillet|Août|Septembre|Octobre|Novembre|Décembre) (\d{4})$/, function (m) { return MONTHS_FR_EN[m[1]] + ' ' + m[2]; }],
    [/^Objectif hebdo en retard de (\d+) j$/, 'Weekly goal $1 d late'],
    [/^Objectif hebdo se termine dans (\d+) j$/, 'Weekly goal ends in $1 d'],
    [/^Objectif de période dépassé de (\d+) j$/, 'Period goal overdue by $1 d'],
    [/^Objectif de période se termine dans (\d+) j$/, 'Period goal ends in $1 d']
  );

  // 10 octobre 2026 (chantier « Anglais partout ») : noms de pôles/secteurs
  // PAR DÉFAUT (créés par le système, pas saisis par l'utilisateur). Ils sont
  // traduits à l'AFFICHAGE seulement (jamais dans les données ni dans les
  // comparaisons : ce sont des clés de logique) ; un pôle/secteur renommé par
  // l'utilisateur a un autre nom et s'affiche donc tel quel.
  var DEFAULT_NAMES = {
    'Entreprise': 'Business', 'Communauté': 'Community', 'Produit': 'Product',
    'Gouvernance': 'Governance', 'Finance': 'Finance', 'Juridique': 'Legal',
    'RH': 'HR', 'Processus': 'Processes', 'Nouveau pôle': 'New division'
  };
  Object.assign(DICT, DEFAULT_NAMES);

  // 19 oct. 2026 : Trade Tracker (module optionnel).
  Object.assign(DICT, {
    "Trade Tracker": "Trade Tracker",
    "Trade": "Trade",
    "Ouvrir à part": "Open separately",
    "Chargement…": "Loading…",
    "Trade Tracker n’est pas configuré sur ce serveur.": "Trade Tracker is not configured on this server.",
    "Trade Tracker est indisponible.": "Trade Tracker is unavailable.",
    "Module désactivé : « Trade Tracker ».": "Module disabled: “Trade Tracker”.",
    "Trade Tracker n'est pas disponible pour ce compte.": "Trade Tracker is not available for this account.",
    "Nouvel achat :": "New purchase:",
    // 20 oct. 2026 (Basic n°19, bascule de langue) : chaînes passées à t() sans traduction.
    "Collez d’abord l’adresse de votre agenda.": "Paste your calendar address first.",
    "Rejoignez-moi sur Noèsis : {url}\nMon pseudo est « {pseudo} » — retrouvez-moi dans Communauté > Rechercher des membres pour vous abonner.": "Join me on Noèsis: {url}\nMy username is “{pseudo}” — find me in Community > Find members to follow me."
  });

  function translateNameText(raw) {
    var tv = raw && raw.trim();
    if (!tv) return raw;
    var parts = tv.split(/( → | · | › )/);
    var changed = false;
    for (var i = 0; i < parts.length; i += 2) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_NAMES, parts[i])) { parts[i] = DEFAULT_NAMES[parts[i]]; changed = true; }
    }
    return changed ? raw.replace(tv, parts.join('')) : raw;
  }
  function translateNamesIn(node) {
    if (node.nodeType === 3) {
      var out = translateNameText(node.nodeValue);
      if (out !== node.nodeValue) node.nodeValue = out;
      return;
    }
    if (node.nodeType !== 1) return;
    var tag = node.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA') return;
    if (tag === 'OPTGROUP' && node.label) {
      var l = translateNameText(node.label);
      if (l !== node.label) node.label = l;
    }
    var w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null, false);
    var list = [], n;
    while ((n = w.nextNode())) list.push(n);
    list.forEach(translateNamesIn);
    var groups = node.querySelectorAll ? node.querySelectorAll('optgroup[label]') : [];
    for (var g = 0; g < groups.length; g++) translateNamesIn(groups[g]);
  }
  var namesObserver = null;
  // Surveille le DOM (textes ajoutés ou modifiés après coup) et traduit les
  // noms par défaut. Sans effet en français.
  function watchDefaultNames(root) {
    if (lang !== 'en' || namesObserver || typeof MutationObserver !== 'function' || !root) return;
    translateNamesIn(root);
    namesObserver = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        if (m.type === 'characterData') translateNamesIn(m.target);
        else if (m.type === 'attributes') {
          var el = m.target;
          if (el.tagName === 'OPTGROUP') translateNamesIn(el);
        } else m.addedNodes.forEach(translateNamesIn);
      });
    });
    namesObserver.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['label'] });
  }

  global.NoesisI18n = { t: t, setLang: setLang, getLang: getLang, translateStaticDom: translateStaticDom, watchDefaultNames: watchDefaultNames };
  global.t = t;
})(window);
