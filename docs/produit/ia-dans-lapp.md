# IA dans l'app — qui paie, quoi sur l'appareil (décidé le 9 déc. 2026)

## Décision d'Émilien (recommandation suivie)
- **iPhone** : IA de l'appareil (Apple Intelligence, iOS 26+). Gratuit, aucun coût, données sur l'appareil.
- **Android et le reste** : connecteur « Connecter mon IA » (gratuit pour nous) et, si OpenAI accepte, « Sign in with ChatGPT ».
- **Premium** : IA intégrée d'Expansion.
- **Jamais** : un palier gratuit d'API avec notre clé (Gemini gratuit et Mistral Experiment utilisent les données).

## Usages de l'IA de l'appareil (tâches simples)
Aider à rédiger le but principal, nettoyer une tâche. Les suggestions informent, l'utilisateur valide.

## Limites vérifiées (déc. 2026, sources officielles)
- iPhone : français pris en charge, hors ligne ; aucun plugin Capacitor trouvé → petit pont natif à écrire.
- Android : Gemini Nano en alpha, surtout Pixel 10 ; trop limité, donc écarté pour l'instant.
- Appareil non compatible : retombe sur le connecteur « Connecter mon IA » ou Expansion.

## Sign in with ChatGPT
Formulaire d'intérêt envoyé à OpenAI le 8 déc. 2026, sans réponse. Relancer après 3 semaines. Claude : interdit sans approbation d'Anthropic. Gemini : pas de programme pour abonnés. Mistral, Grok, Perplexity, Copilot : non vérifiés.
L'écran de connexion d'IA est prévu pour plusieurs fournisseurs : un bouton par IA, actif seulement si l'accès est confirmé officiellement.

## À faire
1. Pont natif iPhone (Foundation Models) puis test sur appareil.
2. Détection de compatibilité iPhone (sinon connecteur ou Expansion).
3. Placer l'IA dans le parcours « Commencer » : après le but principal.
