# AI_WORKFLOW — Utilisation de l'IA sur DocBot

Ce projet est développé avec **Claude Code** (modèle Claude Opus 5.5) comme assistant de développement, piloté par un humain qui valide chaque étape. Ce document trace, PR par PR, ce que l'IA a produit, ce que l'humain a décidé ou corrigé, et les vérifications effectuées.

## Méthode

1. **Cadrage avant code** : l'IA vérifie l'environnement, reformule le besoin ([SPEC.md](SPEC.md)), fixe les règles du projet ([CLAUDE.md](CLAUDE.md)) et propose une architecture + un découpage en PR. Rien n'est implémenté avant validation humaine.
2. **Une branche / une PR par feature**, CI verte obligatoire.
3. **Revue critique avant merge** : l'IA relit chaque PR comme un reviewer exigeant et liste les problèmes ; les bloquants sont corrigés avant merge.
4. **Garde-fous** : aucun secret dans le repo, tests obligatoires, provider LLM mock pour les tests et la CI.

## Bilan

**Répartition des rôles**
- **Humain** : décisions de produit et d'architecture (provider sélectionnable avec `mock` par défaut, déploiement dès la première PR, seed sans identifiants en dur, revue avant chaque merge), configuration de Railway (variables, port), validation de chaque étape.
- **IA** : cadrage écrit, code, tests, CI, documentation, revues ; diagnostic des incidents.

**Ce qui a fonctionné**
- **Lire la documentation de la version installée avant d'écrire** : Next.js 16 et Prisma 7 ont des changements cassants (`middleware` → `proxy`, API de requête asynchrones, `prisma.config.ts`, adapters). La doc embarquée et la référence API Claude ont évité du code « de mémoire » obsolète.
- **La CI comme filet, surtout sans base locale** (réseau instable, image Postgres impossible à télécharger) : elle a attrapé six vrais bugs que les tests locaux ne voyaient pas — client Prisma absent du build Docker, `tsx` hors du `PATH`, formulaire vidé par React 19, dérive Prisma sur la colonne générée, « les » absent des mots vides PostgreSQL, ordre des messages indéterminé.
- **Vérifier le résultat, pas seulement les tests** : les tests du découpage passaient du premier coup ; l'inspection de la sortie sur un document réaliste a révélé des chunks trop gros.
- **Revues avant merge** : chaque PR a eu au moins un correctif issu de la relecture (smoke test Docker, vérification du compte en session, `createMany`, limiteur de débit…) — y compris sur un correctif de revue lui-même (limiteur contournable via `X-Forwarded-For`).
- **Diagnostiquer par les preuves** : traces Playwright téléchargées depuis la CI, statuts de déploiement Railway lus via l'API GitHub, vrai navigateur plutôt que requête artisanale.

**Ce qui aurait pu être mieux**
- Plusieurs allers-retours CI auraient été évités avec une base locale ; le diagnostic réseau (clé Wi-Fi USB) a été posé tôt mais n'était pas corrigeable côté IA.
- L'IA a d'abord attribué le 502 de production à des variables manquantes ; la vraie cause (port) n'a été trouvée qu'en lisant les statuts de déploiement — il aurait fallu commencer par là.
- Une fausse alerte (500 sur une requête `curl` reconstituée à la main) a coûté une vérification supplémentaire : tester dans un vrai client avant de conclure.

## Journal

### Étape 0 — Cadrage (commit initial)

**IA**
- Vérification de l'environnement : Node 24, npm 11, git, gh (authentifié), Docker + Compose. Absents : pnpm (→ npm), Railway CLI (→ intégration GitHub). Git Bash inutilisable (erreur de fork) → commandes via PowerShell.
- Rédaction de SPEC.md (exigences F1–F6, parcours e2e de référence, hors périmètre, critères d'acceptation) et CLAUDE.md.
- Proposition d'architecture : pipeline chat recherche FTS → garde-fou « aucun chunk = refus sans LLM » → provider ; session par cookie signé plutôt qu'Auth.js (un seul admin) ; requête FTS en OU plutôt que `websearch_to_tsquery` (trop stricte pour des questions en langage naturel).

**Décisions humaines**
- Provider Claude, sélectionnable via `LLM_PROVIDER=mock|anthropic`, `mock` par défaut tant qu'il n'y a pas de clé.
- Branche `master` renommée en `main` ; identité git configurée.
- Railway via intégration GitHub, et **Dockerfile + premier déploiement avancés en PR 1** (version en ligne dès le début).
- Seed admin uniquement depuis `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
- AI_WORKFLOW.md tenu à jour à chaque PR ; revue critique avant chaque merge.

### PR 1 — `chore/setup` : socle, CI, Docker, Railway

**IA**
- Génération du squelette avec `create-next-app` (dans un dossier temporaire, puis copie) → Next.js **16.3** et Tailwind 4. Le fichier `AGENTS.md` livré par Next 16 avertit de changements cassants : lecture de la doc embarquée (`node_modules/next/dist/docs/`) avant d'écrire du code, et notes reportées dans CLAUDE.md (`middleware` → `proxy`, API de requête asynchrones).
- Prisma **7** (nouvelle config `prisma.config.ts`, client généré dans `src/generated`, driver adapter `pg`) ; modèle de données complet (`users`, `documents`, `chunks`, `conversations`, `messages`) et migration initiale.
- Validation de l'environnement avec zod (`src/lib/env.ts`, lue paresseusement pour que le build ne dépende pas des variables runtime) + tests unitaires.
- Route `/api/health` (vérifie la base) pour le healthcheck Railway.
- Dockerfile multi-étapes, docker-compose (db + app), `railway.json`, CI GitHub Actions (migrations + contrôle de synchronisation schéma/migrations, lint, typecheck, test, build, build Docker).

**Problèmes rencontrés et contournements**
- Réseau local instable (clé Wi-Fi USB) : les gros téléchargements TLS échouaient (`ERR_SSL_CIPHER_OPERATION_FAILED`, `bad record MAC`) pour npm, curl et Docker. Contournement npm : script de téléchargement avec retries + vérification d'intégrité, injecté dans le cache npm. Docker : impossible de récupérer l'image Postgres localement → migration initiale générée hors ligne (`prisma migrate diff --from-empty`) et **validée par la CI** contre un vrai Postgres (application + contrôle de dérive).
- Conflit de peer dependency `vitest@5` / `@types/node@20` → passage à `@types/node@24` (cohérent avec Node 24 utilisé partout).
- `tsc --noEmit` seul échoue sur un checkout propre (types de routes Next générés) → script `typecheck` = `next typegen && tsc --noEmit`.

**Revue critique avant merge**
- CI rouge au premier passage (job Docker) : le client Prisma, généré dans `src/generated`, n'était pas recopié dans l'étape de build → `prisma generate` ajouté à l'étape `builder`. Bug attrapé par la CI, invisible en local.
- Bloquant : l'image était *construite* mais jamais *démarrée* en CI → ajout d'un smoke test `docker compose up` + attente de `/api/health` (vérifie migrations + démarrage + accès DB, en non-root).
- Bloquant : `npm` en PID 1 ne relaie pas SIGTERM (arrêts lents sur Railway) → `sh -c "migrate deploy && exec next start"`.
- Mineurs acceptés : URL vide en fallback dans `prisma.config.ts` (nécessaire pour `generate` au build) ; image lourde ; `Conversation.updatedAt` à rafraîchir explicitement à l'ajout d'un message (PR 4).

**Choix assumé (PR 1)**
- Image Docker non « standalone » : elle garde `node_modules` pour pouvoir lancer `prisma migrate deploy` au démarrage. Image plus lourde, mais un seul chemin de démarrage, identique en local (compose) et sur Railway.

### PR 2 — `feat/admin-auth` : authentification admin

**IA**
- Lecture préalable de la doc Next 16 embarquée : `middleware` est devenu `proxy.ts` (runtime Node), et le guide d'authentification recommande un contrôle *optimiste* dans le proxy (cookie seulement) + une vraie vérification côté serveur (Data Access Layer).
- Session : JWT HS256 signé avec `jose`, cookie `httpOnly` / `sameSite=lax` / `secure` en prod, 8 h. Logique pure (`session-token.ts`) séparée des cookies (`session.ts`, `server-only`).
- Défense en profondeur : `proxy.ts` redirige les visiteurs non connectés, **et** le layout du groupe `(protected)` appelle `requireAdmin()`.
- Mots de passe : bcrypt (coût 12) ; comparaison avec un hash factice si l'email est inconnu (pas d'énumération de comptes par mesure du temps) ; message d'erreur unique.
- Seed idempotent (`upsert`) lisant `ADMIN_EMAIL` / `ADMIN_PASSWORD` validés par zod (échec explicite si absents) ; exécuté au démarrage du conteneur.
- Aucun identifiant dans le repo : `docker-compose.yml` exige les variables (`${VAR:?}`), la CI génère des secrets jetables avec `openssl rand`.
- Tests unitaires : token (aller-retour, falsification, mauvais secret, expiration), hash, règles de redirection, validation des identifiants du seed, env.

**Bug trouvé par les tests**
- Un `ADMIN_EMAIL` entouré d'espaces était rejeté : la validation `z.email()` passait avant la normalisation → `trim().toLowerCase().pipe(z.email())`.

**Revue critique avant merge**
- Bloquant : le parcours de connexion n'avait jamais été exécuté (pas de Postgres local) → **test Playwright login/logout ajouté dès cette PR** (infra e2e avancée), exécuté en CI contre un build de prod, une base migrée et seedée.
- Bloquant : `requireAdmin()` faisait confiance au seul jeton → vérifie aussi que le compte existe encore.
- Bug trouvé par la CI (smoke Docker) : `prisma db seed` lance `tsx`, absent du `PATH` hors npm → `node_modules/.bin` ajouté au `PATH` de l'image.
- Bug trouvé par l'e2e : après un échec de connexion, React 19 réinitialise le formulaire et **vide le champ email** ; la seconde tentative n'était même pas soumise (`required`). Diagnostic fait en téléchargeant la trace Playwright de la CI. Correctif : l'action renvoie l'email, réinjecté en `defaultValue` ; l'e2e vérifie désormais ce comportement.
- Faux positif corrigé dans le test : Next.js rend son propre `role="alert"` (annonceur de route) → sélecteur filtré par texte.
- Mineurs acceptés : pas de limitation de tentatives de connexion (hors périmètre v1, bcrypt coût 12 ralentit le brute force) ; session JWT non révocable avant expiration (8 h) hors suppression du compte ; cookie `secure` en prod — Safari peut le refuser sur `http://localhost` en Docker local (Chrome/Firefox OK).

### PR 4 — `feat/documents` : gestion des documents et découpage

> La PR #3 est une PR de documentation (URL de production + dépannage Railway), d'où la numérotation.

**IA**
- `chunkText()` pure et déterministe (SPEC F3) : normalisation (BOM, fins de ligne, espaces), découpage par paragraphes, sections Markdown (chaque chunk d'une section commence par son titre, pour rester compréhensible et trouvable seul), redécoupage des paragraphes trop longs par phrases puis par mots, chevauchement de ~100 caractères à l'intérieur d'une section, jamais au-delà de 1 200 caractères.
- Validation pure des entrées (`readDocumentInput`) : texte collé ou fichier `.txt`/`.md`, 1 Mo max, UTF-8 strict (`TextDecoder` en mode `fatal`), titre par défaut tiré du nom de fichier.
- Service Prisma : création du document et de ses chunks en une seule écriture imbriquée (atomique), liste avec nombre de chunks, détail, suppression (cascade).
- UI admin : formulaire d'ajout (`useActionState`, titre et texte conservés en cas d'erreur), liste, page de détail avec les chunks, suppression avec confirmation. Chaque Server Action rappelle `requireAdmin()`.
- `serverActions.bodySizeLimit` relevé à 3 Mo (le défaut de Next, 1 Mo, aurait refusé un fichier de 1 Mo une fois l'enveloppe multipart ajoutée) — trouvé en lisant la doc Next 16 avant d'écrire l'upload.

**Vérification humaine du résultat, pas seulement des tests**
- Les 52 tests unitaires passaient du premier coup ; sortie du chunker inspectée sur un document réaliste → défaut trouvé : un paragraphe trop long était redécoupé à la taille *maximale* (chunk de 1 057 caractères) au lieu de la taille *cible*. Corrigé (751) + test ajouté.

**Revue critique avant merge**
- Performance : la création imbriquée faisait un INSERT par chunk (~1 300 pour un fichier de 1 Mo) → `createMany` (un seul INSERT multi-lignes).
- Robustesse : un texte collé > 3 Mo était coupé par la limite des Server Actions avant la validation → page d'erreur générique. `maxLength` côté client sur la zone de texte (constantes partagées dans `limits.ts` pour ne pas embarquer zod dans le bundle client).
- Mineurs acceptés : le fichier l'emporte silencieusement sur le texte collé ; type de fichier contrôlé par extension + UTF-8 strict ; service couvert par l'e2e, l'infra de tests d'intégration arrive avec la recherche.

### Incident — premier déploiement Railway (502)

**Symptôme** : après connexion du repo à Railway, toutes les routes publiques renvoyaient 502 « Application failed to respond ».

**Diagnostic (IA, sans accès aux logs Railway)**
1. Première hypothèse : variables manquantes (`main` contenait déjà la PR 2, dont le seed exige `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `SESSION_SECRET`). Variables ajoutées → toujours 502 : hypothèse insuffisante.
2. Lecture des *deployment statuses* que Railway publie sur GitHub (`gh api repos/…/deployments/…/statuses`) : le dernier déploiement était en **`success`**, donc le healthcheck interne `/api/health` passait. App saine + domaine public en 502 ⇒ **le domaine public ciblait un autre port que celui où écoute Next.js**.

**Cause** : le domaine avait été généré vers le port 3000 (le `EXPOSE` du Dockerfile) alors que Railway injecte sa propre valeur de `PORT`, utilisée par `next start`.

**Correctif (humain, dans Railway)** : variable `PORT=3000`. Le README (section Dépannage) documente les deux causes de 502 et leur correctif.

**Vérification de la prod (IA)**
- `/api/health` → `{"status":"ok","db":"ok"}` ; `/admin` et `/admin/documents` → 307 vers `/admin/login`.
- Connexion testée **sans le mot de passe de prod** : Playwright pilote le navigateur Edge local (aucun téléchargement de navigateur, réseau instable) avec de mauvais identifiants → message d'erreur générique, POST 200 ; idem JavaScript désactivé (amélioration progressive OK). Ce test exerce la Server Action, la vérification d'origine, la lecture en base et bcrypt.
- Fausse alerte écartée : une première tentative en `curl` (requête multipart reconstituée à la main) renvoyait 500 ; le même scénario dans un vrai navigateur, avec et sans JavaScript, fonctionne → la requête artisanale était malformée, pas l'application. Leçon : vérifier dans un vrai client avant de conclure à un bug.
- La connexion **réussie** en prod nécessite le mot de passe admin, que l'IA n'a pas : vérification laissée à l'humain.

### PR 5 — `feat/search-chat` : recherche full-text, providers LLM, chat public

**IA**
- Lecture préalable de la référence API Claude (skill `claude-api`) avant d'écrire le provider : modèle `claude-opus-5-5` (sa réflexion ne se désactive pas, on la règle avec `effort: low` pour un chat), `fallbacks: "default"` (relance serveur en cas de refus), gestion de `stop_reason: "refusal"`, erreurs typées de la SDK.
- Recherche : configuration PostgreSQL `docbot_fr` (racinisation française + `unaccent`), colonne `tsvector` **générée** (toujours synchronisée), index GIN. Chaque mot passe par `plainto_tsquery` et les mots sont combinés en **OU** ; classement `ts_rank_cd`, top 5. Les mots de la question sont réduits à lettres/chiffres avant d'atteindre SQL (aucune syntaxe tsquery injectable), et la requête reste paramétrée.
- Garde-fous anti-invention en couches : (1) aucun chunk → refus **sans appel au LLM** ; (2) prompt strict (extraits numérotés et balisés, citations `[n]`, phrase de refus exacte, extraits traités comme des données) ; (3) réponse « non trouvée » → aucune source affichée.
- Provider `mock` déterministe : extrait les phrases des chunks, les cite, et refuse si les mots-clés de la question ne sont pas assez couverts — il se comporte comme un LLM prudent, ce qui rend l'e2e du refus significatif.
- Provider Anthropic testé **sans clé ni réseau** grâce à un `fetch` factice injecté dans la SDK (requête envoyée, absence de `fallbacks` sur les modèles qui ne les acceptent pas, erreurs, refus).
- Pipeline testé avec un faux search et un faux LLM (le LLM n'est pas appelé quand rien ne correspond).
- Nouvelle couche de **tests d'intégration** contre PostgreSQL en CI, et e2e du parcours SPEC §5 (étapes 1 à 5).

**Bugs trouvés par la CI (invisibles en local, faute de Postgres)**
- Contrôle de dérive : Prisma voit la colonne générée comme un `DEFAULT dbgenerated(...)` → expression déclarée dans le schéma.
- La liste de mots vides français de PostgreSQL **ne contient pas « les »** : la question « le la les de du ? » trouvait un document. Ajout d'une petite liste côté application (« les », interrogatifs, formules de politesse), testée.
- Dans une transaction, `CURRENT_TIMESTAMP` est figé : la question et la réponse avaient le même `createdAt`, donc un ordre indéterminé (l'historique admin aurait pu afficher la réponse avant la question). Horodatages explicites.

**Revue critique avant merge**
- Bloquant : `/api/chat` est public et peut consommer des crédits LLM → limiteur en mémoire, 20 requêtes/minute par client (une seule instance sur Railway).
- En relisant ce correctif : la première version identifiait le client par la *première* adresse de `X-Forwarded-For`, que le client peut forger. Corrigé : `X-Real-IP`, puis la *dernière* adresse (celle ajoutée par le proxy), avec un test dédié.
- Mineurs acceptés : appel Anthropic jusqu'à ~3 min dans le pire cas (timeout 60 s, 2 retries) ; conversation perdue au rechargement de la page ; recherche sur la seule question courante (pas de reformulation à partir de l'historique) ; en production sans clé, le provider `mock` répond par extraction de phrases.

### PR 6 — `feat/admin-history` : historique des conversations

**IA**
- Service `history.ts` : liste paginée (20 par page) triée par dernière activité, avec nombre de messages et première question ; détail d'une conversation avec ses messages dans l'ordre.
- Les sources sont stockées en JSON : lecture par une fonction pure tolérante (`parseStoredSources`, zod) qui ignore les entrées invalides au lieu de faire planter la page.
- Pages `/admin/conversations` et `/admin/conversations/[id]` (questions, réponses, sources citées), liens dans la navigation et le tableau de bord.
- Tests : unitaires (lecture des sources), intégration PostgreSQL (tri par activité, comptage, pagination, ordre des messages), et **étape 6 de l'e2e** : le parcours SPEC §5 est désormais couvert de bout en bout.
- Le tri par activité et l'ordre question → réponse reposent sur deux correctifs de la PR 5 (mise à jour de `updatedAt`, horodatages explicites), notés dès la revue de la PR 1.

**Revue critique avant merge**
- Corrigé : `?page=99` affichait « Page 99 / 2 » avec une liste vide et des liens incohérents → page bornée entre 1 et le nombre de pages (test d'intégration ajouté, `NaN` compris).
- Mineur, documenté dans le README : les questions des visiteurs peuvent contenir des données personnelles et aucune durée de conservation n'est définie.

### PR 7 — `chore/final` : documentation finale

**IA**
- README final : fonctionnalités rapportées au cahier des charges, schéma du pipeline, providers, variables, tests (avec ce que chaque niveau couvre), CI, déploiement et dépannage, sécurité, **limites connues**.
- SPEC.md : critères d'acceptation cochés avec la preuve de chacun ; nuance explicite sur le refus avec le provider réel (prompt) par rapport au garde-fou déterministe.
- CLAUDE.md réaligné sur le code (PostgreSQL 17, `proxy.ts`, pas de dossier `components/`).
- Bilan en tête de ce journal.

**Non fait par l'IA (hors de sa portée)**
- Passage de la production sur Claude : nécessite de créer une clé API et de la saisir dans Railway (`LLM_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`). Le provider est prêt et testé sans clé (requêtes vérifiées via un `fetch` factice) ; un essai réel reste à faire une fois la clé ajoutée.

### PR 8 — `fix/haiku-model` : modèle par défaut et retrait du fallback

**Décision humaine** : modèle par défaut `claude-haiku-4-5-20251001` (au lieu de `claude-opus-5-5`) et **pas de relance sur un autre modèle**. L'IA avait appliqué par défaut les recommandations de la référence API (modèle Opus, fallbacks serveur) ; c'est un choix de coût et de maîtrise qui revient à l'humain. La demande initiale n'avait pas été appliquée : l'humain l'a relevée en relisant le README.

**IA**
- Provider : appel standard `messages.create` (plus d'API bêta ni de `fallbacks`) ; `effort: low` envoyé seulement aux modèles qui l'acceptent (Haiku 4.5 le rejette), le modèle restant configurable par `ANTHROPIC_MODEL`.
- Tests du provider mis à jour : modèle par défaut, absence de fallback et d'en-tête bêta, `effort` selon le modèle.
- Valeur par défaut alignée partout (env, `.env.example`, docker-compose, README).
- Scénario « Livraison » signalé par l'humain reproduit en **test d'intégration** (vraie recherche PostgreSQL + provider mock, comme l'API en production sans clé) : « Quel est le délai de livraison ? » → réponse sourcée ; sans document correspondant → refus sans source. Un cas supplémentaire écrit d'abord a été retiré en relecture : il aurait validé une réponse hors sujet du mock (« les délais peuvent varier… » au lieu de « 48 heures »).
- Description et site du dépôt GitHub renseignés via `gh repo edit`.

### PR 9 — `feat/chat-design` : refonte visuelle du chat public

**Décisions humaines** : périmètre limité au chat public (l'espace admin viendra ensuite), style « chaleureux » (crème et vert sauge) choisi parmi trois propositions de l'IA.

**IA**
- Palettes `sage` et `cream` déclarées dans le thème Tailwind 4 (`@theme` dans `globals.css`), mode sombre via `dark:`.
- Chat : en-tête avec logo, état vide avec exemples de questions cliquables (envoi direct), bulles de questions, réponses en cartes avec avatar, réponse « non trouvée » visuellement distincte, indicateur de saisie animé (désactivé avec `prefers-reduced-motion`), zone de saisie en pilule avec compteur près de la limite, focus rendu au champ après chaque réponse.
- Citations `[n]` affichées en pastilles ; les crochets restent dans le texte (masqués visuellement) pour les lecteurs d'écran, le copier-coller et les sélecteurs de l'e2e. Découpage dans une fonction pure `splitCitations()` (`src/lib/chat/segments.ts`, sans import serveur pour rester dans le bundle client) + tests unitaires.
- Sources en cartes repliables (`<details>`), numéro + titre + extrait.
- Libellés et noms accessibles utilisés par l'e2e conservés (« Votre question », « Envoyer », « Réponse de DocBot », liste « Sources »).
- Correctif au passage : `globals.css` imposait Arial au lieu de la police Geist chargée par le layout (effet visible aussi sur l'admin).

**Vérification du résultat**
- Captures Playwright (Edge local, `/api/chat` simulé, pas de base locale) en clair / sombre, bureau / mobile : état vide, chargement, réponse sourcée, refus.
- Défaut trouvé sur les captures : en sombre, texte blanc sur `sage-500` sous le seuil de contraste AA (~4,4:1) → `sage-600` (~6:1) dans les deux modes.
- lint, typecheck, tests unitaires (101) et build passent en local ; e2e exécutés par la CI.

**Extension demandée par l'humain : refonte de tout le design** (même PR)
- Fond crème sur tout le site ; éléments partagés : icônes (`src/app/icons.tsx`), pastilles de citation (`src/app/citations.tsx`), classes de l'admin (`src/app/admin/styles.ts`).
- Admin : en-tête avec logo et section active surlignée, connexion en carte, tableau de bord avec compteurs (documents, chunks, conversations — fonctions de service existantes), formulaire d'ajout et tableaux en cartes, détail d'un document avec ses chunks en cartes, détail d'une conversation affiché comme un fil de discussion.
- Extraits de sources : marqueurs de titre Markdown retirés à l'affichage (`cleanExcerpt()`, testée ; la donnée stockée est inchangée) — remplace le « mineur accepté » ci-dessus.
- Bug existant corrigé : texte mal encodé en production depuis la PR 6 (`AjoutÃ© le`, `â† Documents`, `Â·`) sur la liste et le détail des documents.

**Vérification du résultat**
- Environnement local monté pendant la PR : PostgreSQL Windows déjà installé (Docker toujours impossible : `bad record MAC`), rôle et base créés par un script que l'humain a lancé avec le mot de passe `postgres` (que l'IA n'a pas) ; premier essai en échec à cause du BOM ajouté par Windows PowerShell au fichier SQL, corrigé.
- Captures Playwright de chaque page (clair / sombre, bureau / mobile) et mesure automatique du débordement horizontal à 390 px. Défauts trouvés et corrigés : la page Documents faisait 430 px de large (libellé `sr-only` en position absolue qui sortait du conteneur défilant du tableau → `relative`) ; en-tête admin sur trois lignes sur mobile → deux lignes, déconnexion en icône (libellé conservé pour les lecteurs d'écran).
- Fausse alerte écartée : avertissement d'hydratation `caret-color` causé par Playwright lui-même (masquage du curseur pendant les captures), pas par l'application.
- **e2e exécutés en local pour la première fois** (4/4), avec Edge via une configuration temporaire (navigateur Playwright non téléchargeable) ; lint, typecheck, unitaires (103) et build passent.

**Deuxième demande de l'humain : un design « plus dynamique et original »** (même PR)
- Identité : police de titres Fraunces (serif chaleureuse) ; second accent terre cuite (`clay`) ; logo en dégradé avec pastille.
- Fond vivant : taches de couleur floues qui dérivent lentement + grain papier (`src/app/backdrop.tsx`), atténué dans l'admin.
- Chat : accueil remplacé par un grand titre « Vos documents ont *réponse* à tout. » avec un trait dessiné à l'apparition, engagements, exemples qui apparaissent en cascade ; l'accueil s'efface dès la première question. Messages et sources qui glissent à l'apparition, bouton d'envoi animé.
- Admin : fondu à chaque navigation (`template.tsx`, re-monté à chaque page contrairement au layout), compteurs du tableau de bord qui défilent (`CountUp`), cartes qui se soulèvent au survol, chunks en cascade.
- Accessibilité : toutes les animations sont coupées avec `prefers-reduced-motion` (règle globale) ; `CountUp` affiche directement la valeur finale dans ce cas, et le HTML serveur contient déjà la bonne valeur.
- Défaut trouvé sur les captures : le dégradé derrière la zone de saisie formait un rectangle de la largeur de la colonne sur le fond animé → étendu à tout l'écran, avec `overflow-x: clip` sur `body` (pas `hidden`, qui casserait le `sticky`) ; largeur vérifiée à 390 px sur toutes les pages.
- lint, typecheck, unitaires (103), build et e2e (4/4, en local) passent.

### PR 10 — `feat/pdf-upload` : import de PDF

**Demande humaine** : « si j'insère un PDF, il ne marche pas » (le PDF était hors périmètre v1 et refusé).

**IA**
- Extraction du texte côté serveur avec `unpdf` (PDF.js sans dépendance native), isolée dans `src/lib/documents/pdf.ts` ; la validation (`readDocumentInput`) reçoit l'extracteur en dépendance, pour rester légère et testable avec un faux.
- Limites : PDF de 2 Mo max, texte extrait de 1 Mo max ; `bodySizeLimit` des Server Actions relevé de 3 à 4 Mo (PDF + texte collé + enveloppe multipart).
- Messages explicites : PDF illisible ou protégé, PDF sans texte (scan : pas d'OCR), type non pris en charge (`.docx`…).
- PDF de test générés dans le code (`tests/fixtures/pdf.ts`, offsets xref calculés, accents en WinAnsi) : aucun binaire versionné, partagés par les tests unitaires et l'e2e.
- Tests : extraction réelle (accents, page sans texte, fichier non PDF), validation (taille, erreurs, octets transmis), e2e (vrai PDF accepté et découpé, faux PDF refusé, `.docx` refusé). SPEC et README mis à jour.

**Vérification du résultat**
- Risque principal : PDF.js une fois empaqueté par Next.js → vérifié par l'e2e sur le build de production.
- Parcours réel sur localhost : PDF « politique de retour » ajouté dans l'admin, puis « Sous combien de jours puis-je retourner un article ? » sur le chat → réponse sourcée.
- Fausse alerte écartée : accents cassés lors de la première démo, dus au script de démo (relu en Windows-1252 par Windows PowerShell), pas à l'application.
- lint, typecheck, unitaires (115) et build passent ; e2e 4/4 en local.

### PR 11 — `feat/hybrid-search` : recherche hybride (full-text + embeddings)

**Décisions humaines** : 100 % gratuit et local (aucune API ni clé pour les embeddings) ; Transformers.js + `Xenova/multilingual-e5-small` validé ; travail uniquement en local (Railway abandonné faute de crédit, pgvector documenté comme prérequis de tout déploiement) ; avancer étape par étape avec validation et commit à chaque étape ; document de test Markdown fictif à 10 sections plutôt que le PDF découpé grossièrement ; ajout de 7 questions hors sujet proches du domaine hospitalier avant de figer le seuil ; seuil prudent 0,853 ; dictionnaire d'abréviations dans une étape séparée pour montrer l'avant/après ; stratégie de tests (faux modèle en CI, vrai modèle en local).

**IA**
- Vérification de l'environnement avant tout code : pgvector absent (local, CI, Docker), conflit avec la règle « aucun test ne nécessite de réseau », document existant découpé en 3 chunks mêlant plusieurs sections — signalés et tranchés par l'humain.
- Installation de Transformers.js malgré le réseau instable : résolution des dépendances sans téléchargement (`--package-lock-only`), archives récupérées avec reprise + vérification sha512, injectées dans le cache npm ; script `npm run model:download` (reprise HTTP Range, SHA-256) ; modèle chargé uniquement depuis `.models/` (`allowRemoteModels = false`).
- Migration pgvector (`vector(384)`, index HNSW cosinus) ; Prisma n'ayant pas de type HNSW, l'index est créé en SQL et déclaré dans le schéma pour que le contrôle de dérive de la CI ne le supprime pas (vérifié : « No difference detected »).
- Embeddings calculés avant l'écriture et stockés dans la même transaction (un échec du modèle n'enregistre rien) ; rattrapage idempotent ; mode `fulltext` sans chargement du modèle (CI, e2e).
- Logique pure séparée et testée avec un faux modèle déterministe : fusion RRF, seuil, intervalle de seuil, dictionnaire, évaluation. `searchChunks()` garde son interface.
- Outils de mesure : `eval:search` (tableau avant/après), `measure:similarity` (similarités et intervalle de seuil), `test:search-quality` (vrai modèle, local).

**Mesures et résultats (honnêtes)**
- Similarités E5 tassées (0,78–0,91) : 0,81 tenait sur 2 questions hors sujet, plus sur 9 (« prendre un rendez-vous » à 0,850). Score relatif (écart à la moyenne, z-score) testé : ne sépare pas non plus. Seuil 0,853 retenu comme choix de sécurité, marge ≈ 0,003.
- IDM : le modèle ne relie pas l'abréviation à « infarctus du myocarde » (bonne section 3e) ; mesuré et dit, pas contourné par une règle de test ; corrigé par un dictionnaire général de 24 abréviations.
- `eval:search` : full-text 9/17 → hybride 12/17 → hybride + dictionnaire 13/17, aucune régression (vérifié aussi par `test:search-quality`).

**Problèmes rencontrés et corrections**
- pgvector non « trusted » : le rôle applicatif ne peut pas l'activer ; activé une fois par l'administrateur (commande fournie), la migration reste `IF NOT EXISTS`.
- Ancien protocole PDF puis 5 documents laissés par les e2e en base de démo : ils faussaient l'évaluation (repérés grâce à la note « autres documents en concurrence » du script) ; supprimés.
- E2E locaux en parallèle : connexion admin au-delà du délai ; reproduit à l'identique sur `main` (pas une régression), passent avec un seul worker et en CI.
- Erreur de l'IA : un mot de passe local affiché en lisant une capture d'échec Playwright ; captures supprimées, signalé à l'humain.

**Dernière fonctionnalité de la PR 11 : provider `extractive`**
- Constat humain en testant le chat : trois questions que `eval:search` donnait réussies étaient refusées. Diagnostic de l'IA, étape par étape : pour « IDM » et « femme enceinte », la recherche trouve la bonne section mais le provider `mock` refuse (il compare les **mots** de la question, 0/4 et 1/5) ; pour « **J'ai** peur d'être enfermé… », la cause est en amont : la reformulation fait passer la bonne section de 0,857 à 0,842, sous le seuil vectoriel, et le full-text met une mauvaise section en tête (mot « être »).
- Décision humaine : un provider local `extractive` qui choisit les phrases par le sens (même modèle), seuil mesuré, `mock` inchangé pour la CI, garde-fou inchangé.
- Mesure (`npm run measure:extractive`) : en notant les phrases de tous les passages, aucun seuil possible (marge −0,031 : pour « pacemaker », phrase choisie dans la section Infarctus). Limité au 1er passage (celui que la recherche a classé premier) : marge +0,030. Décisions humaines : 1er passage uniquement, 2 phrases maximum remises dans l'ordre du document, seuil 0,836.
- Résultat : 6 réponses justes citées, 11 refus, aucune mauvaise réponse sur les 17 questions ; le provider refuse aussi les 4 cas où la recherche avait mis un mauvais passage en tête. Limite dite : citation partielle quand la section contient plus de 2 phrases utiles (pacemaker).
- Correctif après test humain sur un PDF de fiches question/réponse : réponses coupées en plein milieu (« …montre à la phase [1] ») et question de la fiche citée comme réponse. Cause trouvée par l'IA en extrayant le texte du PDF : les retours à la ligne de mise en page étaient pris pour des fins de phrase. Corrigé : lignes recollées dans un paragraphe (sauf listes et tableaux, mots coupés par un tiret recollés), phrases interrogatives jamais citées. Second défaut repéré par l'humain (question SEP) : une phrase de la fiche précédente, présente dans le même passage, était citée ; chaque question ouvre désormais un bloc question/réponse et une réponse ne cite qu'un seul bloc. Tests unitaires sur le texte réel du PDF ; test de qualité avec le vrai modèle inchangé (9/9).
- Relecture de la PR par l'IA avant ouverture : pas de bloquant dans le code (SQL paramétré, transaction, modèle chargé paresseusement, entrées validées par zod). Deux points corrigés : `.models/` (135 Mo) absent de `.dockerignore`, donc copié dans l'image ; limite non documentée de l'image Docker (Alpine/musl : runtime ONNX sans binaire, modèle absent), qui ne sert que les modes par défaut — ajoutée au README. Mineur laissé : en mode hybride sans fichiers du modèle, le chat répond « Une erreur est survenue » (500, cause dans les logs). Intégration et e2e non relancés en local faute de base de test séparée (ils videraient la base de démo) : laissés à la CI, qui les exécute sur une base pgvector vierge.

### PR 13 — `fix/extractive-inline-bullets` : listes à puces aplaties par le PDF

**Demande humaine** : après avoir remplacé le document de radiologie par un brevet (PDF), cinq questions posées sur le chat, dont « Qui est le déposant du brevet, et qui sont les inventeurs ? » refusée alors que la réponse est dans le document.

**IA**
- Diagnostic mesuré avec le vrai modèle (recherche hybride + score de chaque phrase du 1er passage) : la recherche trouvait le bon passage, mais tout le bloc « Données bibliographiques » (déposant, inventeurs, dates…) était une seule ligne, avec des puces « • » au milieu du texte. Le découpage ne coupant une puce qu'en début de ligne, le bloc formait une « phrase » de 797 caractères au score flou : 0,830 (refus, seuil 0,836) pour le déposant, 0,839 (bloc entier recopié) pour les dates.
- Correctif essayé avant de toucher au code (puces recoupées dans le script de diagnostic) : déposant 0,840 et inventeurs 0,854, cités séparément. Décision humaine : appliquer ce seul correctif.
- `splitInlineBullets()` (pure) : une puce « • » entourée d'espaces ouvre une nouvelle ligne ; tirets et astérisques au milieu d'une ligne restent du texte. La puce n'est pas recopiée dans la citation. Tests unitaires sur le texte réel du brevet.

**Vérification du résultat**
- Chat local : déposant et inventeurs cités exactement ; date de priorité citée (avec la délivrance) au lieu du bloc entier.
- Limites mesurées et dites, non corrigées : aucun seuil ne sépare bonnes et mauvaises citations sur ce brevet (l'en-tête du PDF répond à « étendu aux États-Unis ? » à 0,844, au-dessus des bonnes réponses à 0,837–0,840) ; « revendication 1 » ramène la revendication 2 (« selon la revendication 1… »), le modèle ne distingue pas les numéros ; l'expiration (0,822) reste sous le seuil. Seul un vrai LLM répondrait « le document ne le dit pas » sur ces cas.
- lint, typecheck, unitaires (194) et build passent. `test:search-quality` : 3 échecs, identiques sans le correctif (vérifié en le retirant) : le brevet présent dans la base concurrence le document de démo ; le document de démo ne contient aucune « • », ses réponses ne changent pas. Document de démo rechargé par ces tests retiré ensuite de la base de l'humain.

### PR 14 — `feat/structured-answers` : réponses structurées

**Demande humaine** : « je veux que les réponses soient bien structurées » (les phrases citées s'affichaient à la suite, sur une ligne).

**Décision humaine** : entre « une phrase par ligne » et « liste à puces avec intitulés en gras » (maquettes proposées par l'IA), la liste à puces.

**IA**
- Provider `extractive` : une phrase citée reste un paragraphe ; plusieurs deviennent une liste `- …`, une citation par élément, toujours dans l'ordre du document.
- Affichage : `splitBlocks()` (pure, testée) découpe une réponse en paragraphes et listes (lignes `-` ou `•` consécutives) ; `splitLabel()` met en gras un intitulé court en tête d'élément (« Inventeurs : »), limité à 40 caractères sans virgule ni ponctuation de phrase, pour ne pas couper une longue phrase qui contient « : ». Même composant pour le chat et l'historique admin ; une réponse `anthropic` en liste s'affichera aussi.
- Pas de Markdown complet (pas de bibliothèque ajoutée) : seuls les paragraphes et les listes sont interprétés.
- Point mineur relevé à la relecture de la PR 13, corrigé ici car c'est le format liste qui le rend visible : les puces Markdown (`-`, `*`, `+`) sont retirées des citations comme `•`, sinon un élément de liste cité s'afficherait « - - élément ».

**Vérification du résultat**
- Capture du chat local (Edge piloté par Playwright) : déposant / inventeurs et dates en liste, intitulés en gras, badges de citation conservés.
- Limite rendue plus visible, non corrigée : pour « revendication 1 », un élément de la liste ne contient que « Revendication 2. ». Les anciennes réponses enregistrées restent en paragraphe.
- lint, typecheck, unitaires (204) et build passent ; test de qualité « IDM en 2 phrases » adapté au format liste.

### PR 15 — `feat/numbered-references` : éléments numérotés (« la revendication 1 »)

**Demande humaine** : « je veux que les réponses soient bien structurées et que la question 1 s'affiche » (la revendication 1 : le bot citait la revendication 2), avec permission de faire le travail nécessaire, PR et merge compris.

**IA**
- Cause trouvée en lisant les passages du brevet : le PDF met chaque intitulé à la fin de la ligne précédente (« …thermiques. Revendication 2.\n\nProcédé selon la revendication 1… »). La recherche (plein texte comme sens) classait premier le passage qui contient deux fois « revendication 1 », c'est-à-dire la revendication 2 ; « Revendication 2. » était ensuite cité comme une phrase.
- `references.ts` (pur) : références numérotées d'une question (« revendication n° 9 », pluriel et accents ignorés ; « 1er », « 48h » exclus) ; intitulé reconnu seulement en début de ligne ou de phrase et suivi de « . » ou « : » (« Version 2.5 », « Délai 48 heures », « selon la revendication 1 » ne le sont pas) ; choix du passage qui contient le plus de texte après l'intitulé (pas celui qui finit par l'intitulé).
- Recherche : requête paramétrée (mot via `plainto_tsquery`, numéro via `strpos`), vérification exacte en JS, passage mis en tête dans les deux modes, en parallèle de la recherche habituelle. Aucun intitulé trouvé → résultats inchangés.
- Provider `extractive` : un intitulé seul n'est jamais cité et rattache les phrases suivantes à son élément ; une question qui nomme un élément du 1er passage reçoit l'élément entier (6 phrases max), intitulé en gras, sans seuil (l'intitulé exact est une preuve plus forte qu'un score). Le recollage des lignes PDF ne colle plus un intitulé à la ligne voisine (cas réel : « …Page 6\nRevendication 9. Procédé… »).
- Défaut trouvé par ses propres tests et corrigé : « Page 6 » était lu comme un intitulé et aurait coupé un élément à cheval sur deux pages ; un numéro de page n'est plus jamais cité mais ne change pas d'élément.
- Bloquant trouvé à la relecture de la PR par l'IA et corrigé avant merge : une ligne PDF commençant par « type 2. » au milieu d'une phrase (« diabète de\ntype 2. ») aurait été prise pour un intitulé, la phrase coupée et « type 2 » retiré de la citation — cas plausible dans un document médical. Un intitulé de document doit désormais commencer par une majuscule (les questions, elles, ne sont pas soumises à cette règle).

**Vérification du résultat**
- Chaîne complète dans un processus neuf, puis capture du build de production (port 3001, arrêté ensuite) : revendications 1, 2, 3, 9 (avec « n° »), 10, 11, 12 citées exactement, intitulé en gras ; « revendication 99 » refusée ; déposant / inventeurs inchangés.
- Le serveur de dev de l'humain gardait l'ancien provider en mémoire (instance mise en cache) : la revendication 9 y restait refusée ; à redémarrer.
- Limite non corrigée : une référence absente du document (« l'article 3 » dans un brevet) repasse par la recherche par le sens, qui peut citer une phrase voisine (comportement d'avant).
- lint, typecheck, unitaires (225) et build passent ; test d'intégration ajouté (PostgreSQL réel) laissé à la CI, les tests d'intégration vidant la base locale ; `test:search-quality` : les 3 mêmes échecs qu'avant (brevet en base), document de démo retiré ensuite.
