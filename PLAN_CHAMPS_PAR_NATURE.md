# Les champs suivent la nature de l'offre

## Le défaut constaté

Nature « Accès » choisie → l'étape 1 demande quand même **Fichier du produit**
(« Déposer le fichier », avertissement « l'acheteur paierait sans rien pouvoir
télécharger »).

Cause exacte, dans `src/views/InventoryView.tsx` :

```ts
function digitalKindDeliversFile(kind: unknown): boolean {
  const value = normalizeDigitalKind(kind);
  return value === 'file' || value === 'access' || value === 'rental' || value === 'preorder';
}
```

`access`, `rental` et `preorder` sont rangés dans le tiroir « fichier ». Or un
accès, c'est le plus souvent **un lien** (espace membre, vidéo, dossier) ; une
location aussi. Le formulaire n'a donc qu'un seul moyen de livraison pour huit
natures : un dépôt de fichier en R2.

Aggravant : **aucun champ ne permet de saisir un lien** pour ces trois natures.
Le seul lien existant, `digitalJoinUrl`, n'apparaît qu'en Session et Communauté,
et à l'étape 2.

## La règle à appliquer

**La nature décide de ce que l'acheteur reçoit, donc des champs affichés.**

Une nature = un moyen de livraison, et un seul bloc de champs :

| Nature | Ce que reçoit l'acheteur | Champs affichés (étape 2, carte « Ce qu'il reçoit ») | Obligatoire pour publier |
|---|---|---|---|
| Fichier | Un fichier | Dépôt de fichier + conditions (version, quota) | 1 fichier |
| Accès | Un lien, pendant une durée | Liste de liens (libellé + URL) **ou** fichier | 1 lien ou 1 fichier |
| Location | Un lien, pour 24/48/72 h | Liste de liens **ou** fichier + durées | 1 lien ou 1 fichier |
| Précommande | Un lien ou un fichier, à la sortie | Liste de liens **ou** fichier + date de sortie | 1 lien ou 1 fichier + date |
| Rendez-vous | Un créneau | Horaires + lien de visio **optionnel** | 1 jour coché |
| Session | Une place à une date | Date + lien de session + places | date + lien |
| Licence | Une clé | Stock de clés | 1 clé libre |
| Communauté | Une invitation | Lien d'invitation + places | lien |

Corollaire : **l'étape 1 ne demande plus rien à livrer.** Elle ne contient que
nature, nom, catégorie, description, photos. Tout ce qui est livré, son prix et
ses conditions passent à l'étape 2, qui devient « Contenu » au sens plein :
*prix → ce qu'il reçoit → conditions / formules / horaires*.

## Ce que ça change dans le code

### 1. Un seul arbitre : `digitalDeliveryMedium(kind)`

Dans `src/lib/digital-cta.ts`, remplacer les tests épars
(`digitalKindDeliversFile` dans la vue, `requires` dans les métadonnées) par :

```ts
type DeliveryMedium = 'file' | 'link' | 'slot' | 'keys' | 'invite';
```

| Nature | Moyens acceptés |
|---|---|
| file | `['file']` |
| access, rental, preorder | `['file', 'link']` |
| booking | `['slot']` |
| event | `['link']` (le lien de session) |
| license | `['keys']` |
| community | `['invite']` (lien + places) |

La vue lit ce tableau pour décider quoi afficher ; le serveur le relit pour
refuser une offre incomplète. Une seule source, donc l'écran et la validation
ne peuvent pas diverger.

### 2. Les liens : une colonne, pas huit

`products.digital_links jsonb default '[]'`, forme `{ label: string; url: string }[]`
(même convention que `images`, `options`, `variants`).

- 5 liens maximum, libellé 40 caractères, URL `http(s)` uniquement (refus de
  `javascript:` et `data:` au serveur, pas seulement dans le champ).
- Une migration `0076_digital_delivery_links.sql`, idempotente, déclarée dans
  `_journal.json` et `apply-pending-migrations.mjs`.
- `digitalJoinUrl` ne bouge pas : Session et Communauté gardent leur lien unique,
  déjà branché sur les réservations et la page d'accès.

### 3. L'acheteur reçoit ses liens

`/telechargement/[token]` (et le mail « votre accès est prêt ») affiche la liste
des liens en boutons, sous le titre de la nature. Le lien n'apparaît **jamais**
sur la fiche produit : `ProductDetailsView` ne lit pas `digitalLinks`.

Les liens sont lus à l'ouverture de la page, pas recopiés dans le droit
d'achat : un vendeur qui change son lien d'espace membre corrige tous les
acheteurs d'un coup.

### 4. Blocage à la publication, pas un avertissement rouge

Aujourd'hui : un encadré rose « l'acheteur paierait sans rien pouvoir
télécharger » qui n'empêche rien.

Après : `saveProduct` / `saveDigitalOfferConfigAction` refusent l'enregistrement
si la livraison exigée par la nature manque, avec un message qui dit quoi
ajouter (« Accès : ajoutez un lien ou un fichier »). Et la fiche produit reste
invisible sur la boutique tant que ce n'est pas rempli.

## Les lots

| Lot | Contenu | Poids |
|---|---|---|
| **H1** | `digitalDeliveryMedium` dans `digital-cta.ts` ; `digitalKindDeliversFile` supprimé ; étape 1 allégée de la carte fichier | S |
| **H2** | Colonne `digital_links`, migration, éditeur de liens (ajout / suppression / libellé), câblage formulaire + action d'enregistrement | M |
| **H3** | Page `/telechargement/[token]` + mail : liste des liens ; bloc « conditions du fichier » seulement si un fichier est livré | S |
| **H4** | Validation serveur : nature → livraison exigée, refus à l'enregistrement et à la publication, message par nature | S |
| **H5** | Étape 2 réordonnée : prix → ce qu'il reçoit → formules / horaires / sortie ; titres par nature conservés | S |

Ordre : **H1 → H2 → H4 → H3 → H5**. H1+H4 seuls rendent déjà l'écran honnête ;
H2 est le cœur (c'est ce qui manque pour vendre un accès sans fichier).

## Critères d'acceptation

1. Nature « Accès » : l'étape 1 n'affiche plus aucun champ de fichier ; l'étape 2
   propose « Vos liens d'accès » (libellé + URL, plusieurs possibles) et la durée.
2. Nature « Fichier » : le dépôt reste, les conditions (version, quota) restent,
   et les liens n'apparaissent pas.
3. Nature « Rendez-vous » : ni fichier ni liens, seulement les horaires.
4. Publier une offre « Accès » sans lien ni fichier est refusé, avec un message
   qui nomme le manque.
5. Un acheteur qui paie une offre « Accès » voit ses liens sur
   `/telechargement/<jeton>` après paiement, et pas avant.
6. Une offre « Fichier » existante continue de fonctionner sans migration de
   données (colonne vide = aucun lien).

## Non couvert

Lecteur vidéo intégré, DRM, compteur de vues, expiration d'un lien saisi par le
vendeur (il le gère lui-même), plusieurs fichiers par offre (un seul emplacement
de dépôt aujourd'hui).

---

## État au 2026-12-29

Livré dans ce lot :

- **H1** — `digitalDelivery()` / `DIGITAL_DELIVERY` dans `digital-cta.ts` ; le
  formulaire ne décide plus par `digitalKindDeliversFile`.
- **H2** — colonne `products.digital_links` (migration `0076`), éditeur de liens
  (libellé + URL, 5 max), assainissement serveur (`src/lib/digital-links.ts`).
- **H3** — la page `/telechargement/<jeton>` liste les liens en boutons ; le
  blocage « rien à livrer » tient compte des liens, côté boutique et au tunnel.
- **H5** — formulaire en **trois étapes** pour toutes les natures :
  1. **Nature** (les huit tuiles, un mot chacune, la phrase de la tuile choisie) ;
  2. **Fiche** (nom, catégorie, description, photos) ;
  3. **Contenu** (prix, bouton, liens ou fichier selon la nature, formules /
     horaires / clés, conditions du fichier).

Reste **H4** : refus serveur à l'enregistrement (aujourd'hui le refus est au
tunnel de paiement et à l'écran, ce qui suffit à ne pas encaisser pour rien).
