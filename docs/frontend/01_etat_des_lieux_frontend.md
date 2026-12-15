# État des lieux du front-end

> Branche `feature/update-frontend-design`, 15 décembre 2026. Aucun code n'a été modifié : ce document constate, critique et propose. Il sert de base de discussion avant la refonte, et peut être relu et contesté (par exemple par Codex).

## 1. Résumé

L'interface fonctionne, mais elle ressemble à un modèle de départ shadcn/ui posé tel quel : fond gris ardoise, une seule couleur turquoise, la police Inter, des boîtes à bord arrondi imbriquées dans d'autres boîtes, et la mise en page « barre latérale / chat / panneau » de n'importe quelle démo de copilote IA. Rien ne dit *assurance*, *risque de résiliation* ou *conseiller au travail*.

Le problème n'est pas seulement esthétique. L'objet central du métier (un portefeuille de clients à risque, classés, avec une action à mener) n'a pas d'écran à lui : il disparaît dans l'historique du chat. Et la partie la plus intéressante du produit, plusieurs agents qui collaborent, n'apparaît qu'après coup, sous forme de liste figée et de JSON brut.

**Score d'utilisabilité : 17/40 (« faible »)** sur les 10 heuristiques de Nielsen. **50 défauts** relevés, dont 1 bloquant (P0), 21 majeurs (P1), 24 mineurs (P2) et 4 finitions (P3).

## 2. Comment le front-end est construit aujourd'hui

| Élément | Ce qui est en place | Constat |
| --- | --- | --- |
| Framework | React 18 + TypeScript 5, Vite 6 | Bon socle, à garder |
| Style | Tailwind CSS 3 + variables CSS shadcn | Seul l'échafaudage de couleurs shadcn existe ; `secondary`, `muted` et `accent` ont la même valeur ; pas d'échelle de risque, de typographie, d'élévation ni de mouvement ; `darkMode` déclaré mais jamais défini |
| Composants | `Button` et `Card` (shadcn) | Tout le reste (tableaux, puces, métriques, étapes, accordéons) est écrit à la main |
| Structure | `App.tsx` : **987 lignes**, 1 seul fichier | Source directe des incohérences (mêmes actions avec des libellés différents selon l'endroit) |
| Police | Inter, chargée par `@import` Google Fonts | Bloque le rendu, télécharge 6 graisses, police la plus générique qui soit ; pas de chiffres tabulaires pour les scores et les montants |
| Graphiques | `recharts` installé | **Jamais importé.** L'API renvoie des graphiques Plotly (`figure`) que l'interface **n'affiche jamais** |
| Animation | `framer-motion` installé | Utilisé seulement pour un fondu de 10 px sur les messages |
| Icônes | Lucide (`Bot`, `Sparkles`, `UserRound`) | Les clichés visuels les plus reconnaissables des « apps IA » |
| Données de démo | `sample-data.ts` | Jamais utilisé, alors que l'interface affiche « Mode demo » |
| Appels API | `fetch` direct dans `api.ts` | Pas d'annulation, pas de nouvelle tentative, erreurs brutes affichées à l'utilisateur |
| Accessibilité | — | `lang="en"` sur une interface en français, champ de saisie sans libellé, aucune zone `aria-live` |

## 3. Ce qui fonctionne (à garder)

1. **La traçabilité des agents.** Chaque étape porte un libellé métier, un statut, l'agent et l'outil utilisés, et le détail se déplie. La mention « déterministe vs LLM » est un vrai gage de confiance : il faut la mettre en avant, pas la cacher.
2. **Un rendu par type de réponse.** Les réponses sont typées (`business_type`) et ont chacune leur composant (stratégie, risque client, comptage, tableau, email). C'est la bonne architecture pour une interface soignée.
3. **Des actions de suite contextuelles.** « Expliquer », « Stratégie », « Email » avec l'identifiant client injecté : c'est l'amorce d'un vrai parcours « prochaine meilleure action ».

## 4. Les problèmes, par ordre d'importance

### 4.1 Rien n'est reconnaissable (P1)
- **Quatre noms pour un seul produit :** « Retention Copilot », « Agentic Customer Retention Platform », « Analyse Churn Retention AI Agents », et le logo **« RF »**, un reste de RetainFlow (`App.tsx:230-233`, `index.html:6`).
- **Palette shadcn d'origine**, aucune identité ; les niveaux de risque reprennent les couleurs Tailwind par défaut (`App.tsx:88-94`).
- **L'en-tête est une page d'accueil marketing** (titre en `font-black` 30 px centré, slogan) au lieu d'une barre d'outils de travail (`App.tsx:276-292`). Sur mobile, il occupe environ 200 px.

### 4.2 Le français est abîmé (P1)
- **Tous les accents ont été retirés** : « a risque », « tres eleve », « Strategie », « Redige ». Pour une équipe de rétention française, l'outil paraît cassé ou généré par une machine.
- **Mélange anglais/français** : « System Ready », « COMPLETED », « Request Routing », messages d'erreur du backend en anglais.
- **Tutoiement et vouvoiement mélangés** (« Pose une question » / « Priorisez »).

### 4.3 L'interface ne vit pas (P1)
- **Chargement figé** : une icône qui tourne et la phrase « L'activité exacte sera affichée dès que le backend retourne sa trace ». Pendant plusieurs secondes de travail des agents, on ne voit rien (`App.tsx:789-804`).
- **Pas de défilement automatique** : la réponse arrive sous la ligne de flottaison, on croit qu'il ne s'est rien passé (`App.tsx:294-311`).
- **Aucun graphique** dans un produit d'aide à la décision, alors que l'agent de visualisation en produit.

### 4.4 Le métier est enterré dans le chat (P1)
- Le portefeuille de clients à risque n'a **pas d'écran propre** : chaque liste se perd dans l'historique.
- Le diagnostic d'un client empile **9 blocs de même poids** (`App.tsx:642-747`) et répète trois fois la probabilité de churn. La valeur en jeu (`expected_saved_value`) existe dans les données mais **n'est jamais affichée**.
- L'email rédigé n'a **ni bouton Copier, ni Modifier, ni Valider**, alors que le titre dit « Email prêt à relire ».
- Le jargon technique arrive tel quel chez le conseiller : JSON brut dans un bloc noir, noms de classes Python (`CustomerProfileAgent`), « Contexte SHAP utilisé », « Score 0.11 », Markdown brut (`# Strategie Retention ...`).

### 4.5 L'utilisateur n'a pas le contrôle (P1)
- **« Nouvelle analyse » efface tout** sans confirmation ni retour possible, et laisse un écran vide sans message d'accueil.
- **Impossible d'annuler** une requête en cours.
- **Le client actif est invisible** près de la zone de saisie : « ce client » est réécrit en silence en `(CUST_x)`, ou envoyé tel quel s'il n'y a pas de client sélectionné.
- **Les « Analyses récentes » sont fausses** : codées en dur, cliquables en apparence, sans effet.
- **Les erreurs** s'affichent en texte brut (« Failed to fetch »), sans bouton « Réessayer ».
- **L'état du système ment** : « System Ready » reste vert alors que les sources de données sont en panne ; « Mode demo » annonce un mode qui n'existe pas.

### 4.6 Inutilisable sous 1280 px (P0)
Sous 1280 px de large (la plupart des portables, tous les mobiles), **les deux panneaux latéraux disparaissent** sans menu de remplacement : plus de « Nouvelle analyse », plus de trace des agents, plus de fiche client. Les tableaux ont une largeur minimale de 640 px dans un conteneur qui coupe au lieu de défiler. Sur mobile, l'en-tête et les puces de suggestion laissent environ 40 % de l'écran à la conversation.

### 4.7 Accessibilité (P1)
`lang="en"`, champ sans libellé, réponses non annoncées aux lecteurs d'écran, message cliquable non atteignable au clavier, anneaux de focus incohérents, texte à 11 px trop pâle, placeholder à 2,5:1 de contraste (minimum 4,5:1).

### 4.8 Détails qui trahissent l'IA générique (P2-P3)
- Les puces de suggestion sont coupées au 5ᵉ mot en plein milieu d'une phrase (« Donne-moi les 10 clients les »).
- **Plus de 11 sur-titres** en majuscules grasses minuscules, au point de ne plus rien signifier.
- Des avatars robot et utilisateur sur chaque message, qui n'apportent aucune information.
- Des champs vides affichés « -- · -- · -- ».

## 5. Propositions

### 5.1 Repenser l'organisation de l'écran

Proposition principale : **le portefeuille d'abord, le chat comme barre de commande.**

```text
┌────────┬──────────────────────────────────┬───────────────────────┐
│ Rail   │  Portefeuille à risque           │  Fiche client         │
│ (nav)  │  liste classée, triable, filtres │  risque · valeur ·    │
│        │  sélection multiple, actions     │  échéance · raisons · │
│        │  groupées                        │  action recommandée · │
│        │                                  │  email · trace agents │
│        ├──────────────────────────────────┴───────────────────────┤
│        │  ⌘K  Demandez quelque chose…  [client actif ×]   Envoyer │
└────────┴──────────────────────────────────────────────────────────┘
```

- Les réponses du chat **alimentent** la liste et la fiche, au lieu de s'empiler dans un fil.
- La fiche client met **un chiffre en héros** (risque sur une échelle), puis la valeur en jeu et les jours avant échéance ; les explications SHAP, les fiches stratégie et les sources se déplient à la demande.
- **La trace des agents se déroule en direct** pendant le traitement : c'est le moment « dynamique » qui manque aujourd'hui.
- Sous 1280 px, le rail devient un menu et la fiche client un tiroir latéral ou une feuille en bas d'écran.

### 5.2 Trois directions visuelles possibles

| Direction | Ambiance | Pour qui |
| --- | --- | --- |
| **A. Salle de pilotage** | Sombre, dense, chiffres en police à chasse fixe, l'échelle de risque comme seule couleur vive | Un responsable rétention qui surveille un portefeuille |
| **B. Dossier conseiller** | Clair et éditorial, neutres chauds façon papier, nom du client en grand dans une police à caractère, chiffres tabulaires | Un conseiller qui prépare un appel |
| **C. Hybride** | Interface claire pour le travail, mode sombre soigné, une signature colorée réservée au risque | Les deux, au prix d'un travail double sur les thèmes |

Dans les trois cas : **une échelle de risque calibrée devient le système de couleur principal** (graduée, lisible par les daltoniens, doublée d'une position ou d'une forme), et le reste de l'interface s'efface.

### 5.3 Bibliothèques

| Besoin | Recommandation | Pourquoi |
| --- | --- | --- |
| Composants | **shadcn/ui complet** (Radix : Sheet, Dialog, Tooltip, Tabs, ScrollArea, Command) | Déjà la base du projet ; apporte tiroirs, infobulles et palette de commandes |
| Palette ⌘K et sélection de client | **cmdk** (via le composant Command de shadcn) | Recherche de client par identifiant ou par nom, raccourcis clavier |
| Tableaux | **TanStack Table** | Tri, filtres, sélection multiple, colonnes choisies par type de requête |
| Appels API | **TanStack Query** | Annulation, nouvelle tentative, cache, états de chargement propres |
| Graphiques | **react-plotly.js** avec `plotly.js-basic-dist-min`, chargé à la demande | Affiche directement les figures que l'API envoie déjà ; sinon, convertir côté backend vers des données brutes et utiliser Recharts, déjà installé |
| Texte riche | **react-markdown + remark-gfm** | Les fiches stratégie et certaines réponses sont en Markdown |
| Animation | **Motion** (nouveau nom de framer-motion) | Déjà installé : chronologie des étapes, jauge de risque, transitions de panneaux, avec respect de `prefers-reduced-motion` |
| Polices | **Fontsource** (auto-hébergées) | Fin du chargement bloquant Google Fonts ; choix de la paire de polices selon la direction retenue |
| Tailwind | Passage à **Tailwind 4** (jetons dans `@theme`) | Jetons de couleur, typographie, espacements et mouvement définis à un seul endroit ; optionnel, peut attendre |

Côté backend, une seule évolution est vraiment utile : **diffuser les étapes des agents en direct** (Server-Sent Events depuis FastAPI), pour que la trace s'anime pendant le traitement.

### 5.4 Ordre de travail proposé

1. **Fondations** : `lang="fr"`, accents, un seul nom de produit, suppression du « RF » et des fausses analyses récentes, jetons de design (couleurs, échelle de risque, typographie), polices auto-hébergées, découpage de `App.tsx` en composants.
2. **Organisation de l'écran** : rail, portefeuille, fiche client, barre de commande, tiroirs sous 1280 px.
3. **Les moments forts** : fiche client avec risque en héros, email modifiable avec Copier / Valider, graphiques Plotly, état vide utile.
4. **Le côté vivant** : trace des agents en direct (SSE), défilement automatique, annulation, animations utiles.
5. **Finitions** : accessibilité, états d'erreur avec « Réessayer », historique des conversations, raccourcis clavier.

## 6. Liste complète des défauts

`P` = priorité (P0 bloquant → P3 finition), `H` = heuristique de Nielsen concernée.

| ID | P | H | Où | Problème | Correction |
| --- | --- | --- | --- | --- | --- |
| F1 | P1 | 8 | `App.tsx:276-292` | En-tête façon page marketing | Barre d'outils compacte de 48-56 px |
| F2 | P1 | 8 | `App.tsx:513-518, 547, 575, 762` | Boîtes dans des boîtes, sur-titre « REPONSE METIER » partout | Texte directement sur le message ; cadres réservés aux tableaux, emails, fiches |
| F3 | P1 | 4 | `App.tsx:230-233, 97, 107, 188, 281`, `index.html:6` | Quatre noms, logo « RF » | Un seul nom, une seule voix, nouveau monogramme |
| F4 | P1 | 8 | `styles.css:8-28`, `App.tsx:88-94` | Palette shadcn d'origine, risque en couleurs Tailwind | Échelle de risque en jetons, interface en retrait |
| F5 | P1 | 1 | `App.tsx:294-311` | Pas de défilement vers la nouvelle réponse | Défilement automatique + bouton « nouvelle réponse » |
| F6 | P1 | 1 | `App.tsx:789-804` | Chargement figé, aucune étape visible | Étapes des agents en direct |
| F7 | P1 | 1 | `App.tsx:264-271, 287-290` | Deux indicateurs d'état contradictoires, « Mode demo » fictif | Un seul indicateur, basé sur la santé réelle des sources |
| F8 | P1 | 2 | Tout le texte | Accents supprimés | Typographie française complète |
| F9 | P1 | 2 | `App.tsx:268, 858, 942` + backend | Anglais et statuts bruts | Traduction des statuts et messages |
| F10 | P1 | 2, 9 | `App.tsx:855-859, 964-965` | JSON brut et noms de classes Python | Chronologie métier ; technique derrière « Détails techniques » |
| F11 | P2 | 2, 10 | `App.tsx:554, 695-698, 714, 776` | Jargon (SHAP, Knowledge Base, Score 0.11, dim_customer) | « Pourquoi le modèle le signale », « Fiches stratégie », rangs au lieu de scores |
| F12 | P1 | 2 | `App.tsx:779` | Markdown brut affiché | Rendu Markdown + résumé |
| F13 | P1 | 3 | `App.tsx:146-202` | Requête impossible à annuler | Bouton Stop (AbortController) |
| F14 | P1 | 3, 5 | `App.tsx:238-251` | « Nouvelle analyse » efface tout | Nouveau fil, l'ancien gardé dans l'historique |
| F15 | P1 | 9 | `App.tsx:179-198`, `api.ts:53-56` | Erreurs brutes, pas de nouvelle tentative | Erreurs classées, texte en français, « Réessayer » |
| F16 | P2 | 3 | `App.tsx:120, 204-214` | Client sélectionné impossible à retirer | Puce client actif avec × |
| F17 | P2 | 4 | `App.tsx:39-43, 255-260` | Fausses « Analyses récentes » | Vrai historique ou suppression |
| F18 | P2 | 4 | `App.tsx:478-490, 519-528, 735-744, 898-905` | Mêmes actions, libellés différents | Un composant d'actions unique |
| F19 | P2 | 4 | `App.tsx:810-818, 940-943` | Deux rendus différents des étapes | Un composant d'étape unique |
| F20 | P1 | 5, 6 | `App.tsx:110-115, 159` | « ce client » réécrit en silence | Client explicite dans la zone de saisie (puce ou @mention) |
| F21 | P2 | 1 | `App.tsx:373-376, 387` | Le panneau suit une sélection invisible | Titre « Trace de : … » ou trace dans le message |
| F22 | P2 | 5 | `App.tsx:497-511` | Email sans Copier / Modifier / Valider | Brouillon modifiable avec ces trois actions et le coût de l'offre |
| F23 | P2 | 6 | `App.tsx:316-321` | Suggestions coupées au 5ᵉ mot | Libellés courts écrits à la main |
| F24 | P2 | 6, 7 | Toute l'app | Aucun historique, tout est perdu au rechargement | Fils sauvegardés (localStorage au minimum) |
| F25 | P2 | 7 | `App.tsx:330-339` | Seulement Entrée au clavier | ⌘K, ↑ pour rappeler, Échap pour annuler |
| F26 | P2 | 7 | `App.tsx:441-477` | Pas de tri, filtre, sélection multiple ni export | Tableau complet + actions groupées |
| F27 | P3 | 7 | `App.tsx:497-511` | Pas de bouton Copier | Copier objet et corps de l'email |
| F28 | P2 | 8 | `App.tsx:642-747` | Risque répété trois fois, 9 blocs | Un affichage héros, le reste repliable |
| F29 | P2 | 8 | `App.tsx:225-346` | 70 % de vide à l'arrivée | Vrai état vide, panneau repliable |
| F30 | P2 | 8 | `App.tsx:253, 501, 505, 516, 670…` | Plus de 11 sur-titres en majuscules | Hiérarchie par taille et graisse |
| F31 | P3 | 8 | `App.tsx:378-381, 400-404` | Avatars inutiles, bulle utilisateur trop lourde | Question en ligne discrète, réponse en surface principale |
| F32 | P2 | 9 | `App.tsx:880-884` | Erreur de chargement de fiche parfois invisible | Erreur affichée là où on a cliqué, avec « Réessayer » |
| F33 | P2 | 10 | `App.tsx:127` | Aucune aide | État vide listant les capacités + infobulles |
| F34 | **P0** | 6 | `App.tsx:226-227, 845` | Panneaux invisibles sous 1280 px | Rail repliable, tiroir pour la fiche et la trace |
| F35 | P1 | — | `App.tsx:444-445, 579-580` | Tableaux coupés sur petit écran | `overflow-x-auto` ou liste en cartes |
| F36 | P1 | — | `App.tsx:313-341` | Mobile : 40 % d'écran pour la conversation | Une ligne de suggestions défilante, en-tête compact |
| F37 | P1 | — | `App.tsx:330-335` | Champ sans libellé | `aria-label="Votre question"` |
| F38 | P1 | — | `App.tsx:294-311, 789` | Réponses non annoncées | `role="log"` + `aria-live="polite"` |
| F39 | P1 | — | `index.html:2` | `lang="en"` | `lang="fr"` |
| F40 | P2 | — | `App.tsx:369-377` | Message cliquable inaccessible au clavier | Vrai bouton « Voir la trace » |
| F41 | P2 | — | `App.tsx:462-464` | Identifiant client = seul élément cliquable, sans indication | Ligne entière sélectionnable |
| F42 | P2 | — | `App.tsx:256`, `button.tsx:8` | Anneaux de focus incohérents | Un seul style de focus |
| F43 | P2 | — | `App.tsx:696, 940, 946` | Texte à 11 px trop pâle | 12 px minimum, gris plus foncé |
| F44 | P1 | — | `App.tsx:432-438` | Graphiques et « client introuvable » jamais affichés | Rendu Plotly + état « introuvable » dédié |
| F45 | P2 | — | `App.tsx:440-495` | Source en panne = paragraphe gris | État dégradé dédié, avec « Réessayer » |
| F46 | P2 | — | `App.tsx:650, 889` | « -- · -- · -- » | Masquer les champs vides |
| F47 | P2 | — | `App.tsx:455-460` | Clés React en double, colonnes en snake_case | Colonnes choisies et nommées par type de requête |
| F48 | P3 | — | `App.tsx:296, 369-372` | Aucune animation utile, pas de `prefers-reduced-motion` | Chronologie, jauge, transitions |
| F49 | P2 | — | Toute l'app | Pas d'écran « Portefeuille à risque » | Vue portefeuille permanente alimentée par le chat |
| F50 | P3 | — | `App.tsx:127` | Tu et vous mélangés | Vouvoiement partout |

## 7. Méthode et limites

- Deux revues indépendantes : une revue de design (lecture du code + captures d'écran à 1440×900 et 390×844 + parcours scriptés) et un détecteur automatique (4 alertes : police Inter surutilisée, contraste du placeholder, boîtes imbriquées, titre déséquilibré sur mobile).
- Pendant les captures, les sources PostgreSQL ne répondaient pas à l'API : le tableau des clients, la fiche de risque, l'email et le panneau client ont été jugés **d'après le code**, pas à l'écran.
- Non vérifié : affichage entre 1024 et 1279 px (déduit du code), contrastes exacts hors placeholder, mode sombre (inexistant).
