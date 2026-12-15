# Direction retenue : B · Dossier conseiller

> Décision du 15 décembre 2026, prise sur les maquettes : https://claude.ai/artifact/VNKbcybNeQXQMdUTDcKJ9S (écran « B · Dossier conseiller »). Fait suite à [01_etat_des_lieux_frontend.md](01_etat_des_lieux_frontend.md).

## L'idée

L'outil s'adresse d'abord au **conseiller qui prépare ses appels, client par client**. L'écran principal est la **fiche d'un client**, pas un fil de chat ni un tableau de bord. Le chat devient une barre de question en bas de la fiche.

## Organisation de l'écran

```text
┌──────────────────────────────────────────────────────────────────┐
│ Churn Retention AI Agents · date · nb de clients à contacter · état des données │
├──────────────┬───────────────────────────────────────────────────┤
│ À appeler    │  Identifiant · segment · agence                   │
│ aujourd'hui  │  NOM DU CLIENT (grand, police à empattements)     │
│              │                                                   │
│ liste triée  │  Risque de départ (gros chiffre + jauge 3 zones)  │
│ nom, produit │  Valeur annuelle · Valeur à sauver · Priorité ·   │
│ agence, %    │  Échéance                                         │
│              │                                                   │
│              │  Pourquoi il pourrait partir │ Ce que je recommande│
│              │  (facteurs + barres)        │ (action, canal,     │
│              │                             │ budget, boutons)    │
│              │                                                   │
│              │  « Préparé par N agents en X s · voir comment »   │
├──────────────┴───────────────────────────────────────────────────┤
│ Une question sur <client> ?  [                        ] Demander │
└──────────────────────────────────────────────────────────────────┘
```

- **« Voir comment »** ouvre la trace des agents, en langage métier ; le détail technique reste replié.
- **Les réponses du chat** s'affichent dans la fiche, ou dans un panneau qui glisse par-dessus, pas dans un fil qui s'allonge.
- **Sous 1280 px** : la liste des clients devient un menu déroulant en haut ; sur mobile, la fiche passe en une seule colonne.

## Identité visuelle

| Élément | Valeur |
| --- | --- |
| Fond | `#F5F1EA` (papier chaud) |
| Surface (cartes) | `#FFFDF9` |
| Texte | `#1F1D1A` |
| Texte secondaire | `#6B655C` (5,4:1 sur le fond) |
| Bordures | `#E4DDD1` |
| Action principale | `#23408E` (bleu encre) |
| Risque faible / moyen / élevé | `#5B7DB1` / `#D98A1E` / `#C2471B` (texte : `#3F5F94` / `#A86410` / `#C2471B`) |
| État OK | `#3E8E63` |
| Titres, noms de clients | **Fraunces** (police à empattements) |
| Texte courant | **Source Sans 3**, chiffres tabulaires pour les montants et pourcentages |
| Rayons | 8 px (boutons), 10 px (liste), 14 px (cartes) |

Règles : la couleur vive est réservée au risque et à l'action principale ; pas de boîtes dans des boîtes ; pas de sur-titres en majuscules ; texte en français correct (accents, espace insécable avant `?` et `:`), vouvoiement.

## Ce qui reste valable de l'état des lieux

Toutes les corrections de [01_etat_des_lieux_frontend.md](01_etat_des_lieux_frontend.md) (section 6) restent à faire. La direction B règle en priorité F1, F2, F4, F28, F29, F30, F31 et F49. L'ordre de travail de la section 5.4 est conservé.

## Points ouverts

- Les facteurs « Pourquoi il pourrait partir » doivent être **propres à chaque client** (SHAP local). Aujourd'hui l'API ne fournit que les facteurs globaux du modèle.
- La date de renouvellement existe dans la base PostgreSQL ; il reste à vérifier que l'API la renvoie avec la fiche client, pour afficher une vraie date au lieu de « renouvellement proche ».
- Le flux de validation par un responsable (« validation responsable requise ») n'existe pas encore côté backend.
