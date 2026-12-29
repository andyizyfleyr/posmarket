# Les champs suivent la nature de l'offre

Règle appliquée, avec son historique — pour ne pas la défaire par erreur.

## Le défaut d'origine

Nature « Accès » choisie → le formulaire demandait quand même un **fichier du
produit**, avec l'avertissement « l'acheteur paierait sans rien pouvoir
télécharger ». Un accès livre un **lien** (groupe, espace, session) : il n'a
rien à déposer.

Cause : `digitalKindDeliversFile()` rangeait `access`, `rental` et `preorder`
dans le tiroir « fichier », et deux natures (`community`, `event`) dupliquaient
le même geste.

## La règle

1. **La nature se choisit d'abord.** Tous les autres champs en découlent.
2. **Une nature = une liste de champs**, déclarée une seule fois dans
   `DIGITAL_FIELDS` (`src/lib/digital-cta.ts`).
3. **Ce qui n'est pas dans la liste est vidé à l'enregistrement**, pas seulement
   masqué : une requête fabriquée à la main ne peut pas déposer un fichier sur
   un accès ni des conditions de fichier sur un rendez-vous.
4. **Six natures** : fichier, accès, rendez-vous, précommande, location,
   licence. Communauté et Session sont des options de l'accès (date, places,
   durée), plus des natures séparées.
5. **Le vocabulaire suit la nature** : `DIGITAL_KINDS[kind]` fournit le verbe
   possédé, le titre, l'onglet et la phrase « ce que je reçois ».

## Où c'est appliqué

| Couche | Fichier |
|---|---|
| Table des champs | `src/lib/digital-cta.ts` (`DIGITAL_FIELDS`, `digitalFields`, `digitalHasField`) |
| Formulaire vendeur | `src/views/InventoryView.tsx`, `src/components/inventory/DigitalOfferEditor.tsx` |
| Écriture produit | `src/app/actions/inventory.ts` (nettoyage des champs hors nature) |
| Fiche et feuille d'achat | `ProductDetailsView.tsx`, `StorefrontView.tsx` |
| Paiement | `src/app/actions/checkout.ts` (contenu livrable, prix, places) |

## Critères d'acceptation

- Un accès n'affiche ni dépôt de fichier, ni conditions de fichier.
- Un fichier n'affiche aucune question à l'acheteur.
- Un rendez-vous n'affiche ni fichier, ni date de sortie, ni acompte.
- Une offre déjà payée ne dit jamais « Télécharger » si elle n'a rien à
  télécharger.
- Les tests `tests/security/digital-kinds.test.mjs` figent ces règles.
