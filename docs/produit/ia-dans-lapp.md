# IA dans l'app — qui paie, quoi sur l'appareil (décidé le 9 déc. 2026)

## Décision d'Émilien
- **Gratuit** : l'IA de l'appareil, sur iPhone (Apple Intelligence, iOS 26+) et sur Android compatible (Gemini Nano). Aucun coût pour Noèsis, données qui restent sur l'appareil.
- **Premium** : tout le reste = IA intégrée d'Expansion (payante).
- **Jamais** : un palier gratuit d'API avec notre clé (Gemini gratuit et Mistral Experiment utilisent les données ; contraire à la promesse de confidentialité).

## Usages de l'IA de l'appareil (tâches simples)
Aider à rédiger le but principal, nettoyer une tâche. Les suggestions informent, l'utilisateur valide.

## Limites vérifiées (déc. 2026, sources officielles)
- iPhone : français pris en charge, hors ligne ; aucun plugin Capacitor trouvé → petit pont natif à écrire.
- Android : API en alpha, surtout Pixel 10 et quelques modèles ; actif seulement au premier plan, quota par app.
- Appareil non compatible : retombe sur le connecteur « Connecter mon IA » ou Expansion.

## Sign in with ChatGPT
Formulaire d'intérêt envoyé à OpenAI le 8 déc. 2026, sans réponse. Relancer après 3 semaines. Claude : interdit sans approbation d'Anthropic. Gemini : pas de programme pour abonnés. Mistral, Grok, Perplexity, Copilot : non vérifiés.
L'écran de connexion d'IA est prévu pour plusieurs fournisseurs : un bouton par IA, actif seulement si l'accès est confirmé officiellement.

## À faire
1. Pont natif iPhone (Foundation Models) puis test sur appareil.
2. Détection de compatibilité Android.
3. Placer l'IA dans le parcours « Commencer » : après le but principal.
