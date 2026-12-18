# PosMarket — Type Service : plan de la version 2

Document de cadrage : **design** et **fonctionnalités** de la deuxième version de
l'espace Services (boutiques `business_type = 'service'`), côté prestataire,
côté client et vitrine publique.

Rédigé à partir de l'état réel du dépôt (commit `4d31215`), pas d'une intention.

> **Avancement au 16/12/2026** — **les cinq lots sont livrés**, testés et en
> production (`posmarket-eight.vercel.app`, migrations `0049` à `0054`) :
> notifications de demande, contre-proposition de date, motif d'annulation,
> rappel J-1, export `.ics`, filtre des demandes, anti-spam (lot 1) ;
> horaires d'ouverture, absences, créneaux réels dans la vitrine (lot 2) ;
> avis par prestation, réponse du prestataire, note publique (lot 3) ;
> branche Services du webhook FedaPay, réconciliation quotidienne (plan Hobby),
> acompte calculé côté serveur, reçu PDF (lot 4) ;
> annuaire `/prestations`, JSON-LD `Service`/`Offer` + `ItemList`, partage
> WhatsApp, statistiques 30/90 jours, collaborateurs d'agenda, catégories et
> visuel par prestation (lot 5).
>
> **S23 (remboursement) n'est pas implémenté** : l'API FedaPay ne l'expose pas
> ici et aucune interface ne le promet. Les textes restent ceux du paiement
> direct au prestataire.
>
> Le partage produit → Service est également livré : fiche prestation calquée
> sur la fiche produit (fil d'Ariane, en-tête de boutique, description riche
> partagée, cartes « autres prestations »), et les migrations sont désormais
> appliquées automatiquement au build Vercel
> (`scripts/apply-pending-migrations.mjs`, sondes `0047` à `0054`).

---

## 1. Point de départ : ce que la V1 fait vraiment

| Domaine | Livré | Limite assumée aujourd'hui |
| --- | --- | --- |
| Catalogue | `service_offerings` : nom, description, inclus/exclus, durée, lieu (`provider`/`customer`/`remote`/`agreed`), prix fixe / « dès » / devis, politique d'annulation, actif/en pause | Aucune image, aucune catégorie, aucun ordre manuel |
| Vitrine | `/store/<slug>/services` avec l'en-tête boutique partagé, cartes `ProductCard`, grille 1/2/3, compteur de vues | Pas de filtre, pas de recherche, pas de note |
| Demande | Date proposée + note, snapshot figé des conditions, statuts `pending → confirmed/declined`, `completed`, annulations, `disputed` | Pas de contre-proposition, pas de message, pas de relance |
| Agenda | Créneaux réservés par trigger SQL (`service_reserved_minutes`, protection concurrence), liste des rendez-vous confirmés | Pas de disponibilités déclarées, pas d'export, pas de rappel |
| Paiement | FedaPay, prix fixe + demande confirmée, états `creating/pending/paid/failed/cancelled`, vérification manuelle | Le webhook FedaPay (`api/fedapay/webhook`) gère abonnements et commandes boutique mais **aucune branche prestations** ; pas de réconciliation ; **ni séquestre ni remboursement** |
| Litige | Motif côté client/prestataire, décision admin (`service_dispute_resolutions`) | Aucune notification, aucun effet automatique sur l'argent |
| Notifications | — | Une demande n'envoie **rien** au prestataire |
| Avis | — | Les avis n'existent que pour les produits |
| Espace vendeur | `/services`, `/services/demandes`, `/services/agenda`, tableau de bord Service (demandes, rendez-vous, catalogue, vues) | Pas de revenus, pas de taux de confirmation, pas de congés |

**Conséquence directe pour la V2** : la priorité n'est pas d'ajouter des écrans,
c'est de rendre le parcours fiable (notifications, créneaux réels, litiges
traités, avis) puis d'ouvrir la croissance (annuaire, SEO, statistiques).

---

## 2. Principes non négociables

1. **Design = composants boutique.** Aucun nouveau langage visuel Services :
   `StoreProfileHeader`, `ProductCard`, panneaux `border-[#e4e6eb]`, badges
   `rounded-full border px-2 py-0.5 text-[10px]`, boutons orange `bg-orange-600`,
   grille 1 colonne mobile / 3 colonnes desktop. Une nouveauté Services n'entre
   pas si elle n'existe pas déjà côté boutique.
2. **Pas de promesse sans implémentation.** Tant qu'il n'y a ni branche
   prestations dans le webhook, ni réconciliation, ni API de remboursement :
   l'interface ne dit jamais « séquestre », « remboursé », « garanti ». Le mot
   « acompte » n'apparaît qu'avec le lot 4 livré.
3. **Le serveur décide.** Montants, durées et conditions viennent du snapshot
   `service_requests.snapshot`, jamais du navigateur. Toute transition passe par
   `canTransitionServiceRequest` + une action serveur.
4. **Concurrence d'abord.** Un créneau ne peut pas être vendu deux fois : la clé
   primaire `service_reserved_minutes(store_id, minute_at)` reste la vérité,
   même en multi-instance.
5. **Pas de bandeau décoratif.** Pas de surtitre, pas de hero, pas de phrase
   d'introduction : l'écran s'ouvre sur ses données (décision déjà appliquée).
6. **Mobile d'abord, sans débordement.** Pièces ≥ 44 px, aucun texte tronqué par
   `...`, tableaux remplacés par des cartes.

---

## 3. Design V2

### 3.1 Système visuel (inchangé, appliqué partout)

| Élément | Règle |
| --- | --- |
| Fond page | `bg-gray-50/50` (tableau de bord), `bg-stone-50` (prestations) |
| Panneau | `rounded-xl border border-[#e4e6eb] bg-white p-3 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.06)]` |
| Titre de section | `text-base font-bold sm:text-lg` + sous-titre `text-sm text-[#65676b]` |
| Titre de carte | `text-xs font-semibold sm:text-sm`, prix `text-sm font-bold` |
| Badge statut | `rounded-full border px-2 py-0.5 text-[10px] font-bold` (couleurs de `statusTones`) |
| Bouton primaire | `rounded-xl bg-orange-600 px-3.5 text-sm font-bold text-white` |
| Bouton secondaire | `border border-[#d8dadf] bg-white text-[#4b4f56]` |
| Barre segmentée | `rounded-xl border bg-white p-1`, actif `bg-orange-600 text-white` — réservée aux filtres, pas à la navigation |
| Icônes | `lucide-react`, 14–20 px, `aria-hidden` quand décoratives |

### 3.2 Règles de composition

- **Un seul titre par écran**, porté par la barre supérieure ou l'onglet actif.
- **Une seule action primaire** visible : « Nouvelle prestation » (catalogue),
  « Confirmer » (demande en attente), rien sur l'agenda.
- **Aucun bandeau de navigation ni de compteurs dans l'espace prestataire** :
  les quatre destinations vivent dans les barres de l'application (rail bureau :
  Prestations, Demandes, Agenda, Horaires ; barre mobile : Prestations, Demandes,
  Agenda, « Plus » → Horaires, Clients) et les indicateurs sur le tableau de bord.
  L'écran d'origine affichait les deux, en double du rail.
- **États systématiques** : chargement (squelette du dossier `skeletons`),
  vide (titre + une phrase + action), erreur (`role="alert"` + message serveur),
  succès (`role="status"`, 2 s, sans modale).
- **Accessibilité** : `aria-current` sur l'onglet actif, `aria-label` sur les
  liens de carte, focus visible orange, contrastes ≥ 4.5:1.

### 3.3 Écrans et gabarits de la V2

```
TABLEAU DE BORD SERVICE
┌ Vue d'ensemble ────────────────────────────────────────┐
│ [À confirmer]  [Rendez-vous]  [En ligne]  [Vues]       │  2 col mobile / 4 desktop
└────────────────────────────────────────────────────────┘
┌ Prochains rendez-vous ────┐ ┌ Demandes récentes ──────┐
│ date · heure · prestation │ │ prestation · client · ⬤ │  2 col desktop
│ …            Voir l'agenda│ │ …    Traiter les demandes│
└───────────────────────────┘ └─────────────────────────┘
┌ Votre catalogue ───────────────────────────────────────┐
│ [carte] [carte] [carte]                               │  1 / 3 col
└────────────────────────────────────────────────────────┘
```

```
MES PRESTATIONS (navigation portée par le rail / la barre mobile)
┌ Catalogue ──────────────────────────── [+ Nouvelle prestation] ┐
│ [cover + statut] nom · durée · lieu · prix · Modifier / Pause   │  1 / 3 col
└─────────────────────────────────────────────────────────────────┘
```

```
FORMULAIRE PRESTATION — /services/new  et  /services/<id>/edit
[← Retour au catalogue]
Nouvelle prestation
┌ Essentiel ─────────────────────────────────────────────┐
│ nom · durée · lieu · description · catégorie · publiée │  2 col desktop / 1 col mobile
└────────────────────────────────────────────────────────┘
┌ Tarif ────────────────┐ ┌ Contenu ─────────────────────┐
│ type · prix · acompte  │ │ inclus · exclus · annulation │
└───────────────────────┘ │ description riche (blocs)    │
┌ Visuel ───────────────┐ └──────────────────────────────┘
│ aperçu · choisir · retirer                            │
└───────────────────────────────────────────────────────┘
[ Enregistrer les modifications ]            [ Annuler ]
```

```
DEMANDES                    [Prestations] [Demandes] [Agenda]
[À confirmer] [Confirmées] [Terminées] [Annulées]   ← segmenté (V2)
│ prestation · client · date · montant · badge statut             │
│ [Confirmer] [Proposer une autre date] [Refuser] [Signaler]      │
```

```
AGENDA (V2)
[ Liste ] [ Semaine ]                        [Exporter .ics]
lun 22 déc · 09:00–10:30 · Shooting · Koffi
```

### 3.4 Fiche prestation publique (V2)

Reste **la même carte** que la boutique, enrichie sans changer le gabarit :
image optionnelle (`mediaOverlay` déjà supporté), badge de note, et une page
`/store/<slug>/services/<prestation>` en 2 colonnes desktop (détail à gauche,
réservation collante à droite), 1 colonne mobile.

---

## 4. Fonctionnalités V2

Priorités : **P0** = sans quoi le parcours casse, **P1** = confiance et
conversion, **P2** = croissance. Estimations en jours-ingénieur (j·h).

### Lot 1 — Parcours fiable (P0) · ~6 j·h

| # | Fonctionnalité | Détail technique | Critère d'acceptation |
| --- | --- | --- | --- |
| S1 | Notification de demande | e-mail + push au prestataire à `createServiceRequestAction` (réutilise `lib/notifications.ts`, `push-templates.ts`) | Une demande déclenche 1 e-mail et 1 push, jamais deux |
| S2 | Notification de décision | au client : confirmée / refusée / annulée / terminée | Le client reçoit l'état final sans ouvrir l'app |
| S3 | Contre-proposition de date | colonne `proposed_at` + action `proposeAlternativeAction`, statut inchangé, événement historisé | Le client accepte en 1 clic ; les minutes réservées ne bougent qu'à la confirmation |
| S4 | Annulation motivée | champ `cancellation_reason` (client et prestataire), affiché dans l'historique | Motif obligatoire, visible des deux côtés |
| S5 | Rappel J-1 | cron `api/cron/service-reminders` (dedup par `request_id`) | Un rappel unique, 24 h avant, annulé si la demande change d'état |
| S6 | Export agenda | `GET /api/services/agenda.ics` signé par session | Fichier valide, importable Google/Apple |
| S7 | Filtres demandes | segmenté par statut + période, côté serveur | Aucun chargement complet, pas de `...` sur mobile |
| S8 | Anti-spam demandes | 3 demandes / client / heure, 1 par prestation / 24 h | 4ᵉ demande bloquée avec message clair |

### Lot 2 — Créneaux réels (P0/P1) · ~8 j·h

| # | Fonctionnalité | Détail technique | Critère d'acceptation |
| --- | --- | --- | --- |
| S9 | Disponibilités | `service_availability` (jour de semaine, début, fin, durée de créneau) + `service_time_off` (congés, dates bloquées) | Le prestataire règle ses horaires en 2 minutes |
| S10 | Sélection de créneau | la réservation n'accepte plus une date libre mais un créneau calculé : dispo − réservé − congés − tampon | Impossible de choisir un créneau occupé (test concurrent inclus) |
| S11 | Tampon et fuseau | `buffer_minutes`, stockage UTC, affichage `Africa/Porto-Novo` | Un rendez-vous 09:00 reste 09:00 côté client et prestataire |
| S12 | Blocage ponctuel | le prestataire bloque une journée depuis l'agenda | Les créneaux disparaissent immédiatement de la vitrine |
| S13 | Vue semaine | agenda en colonnes 7 jours desktop, accordéon mobile | Aucun défilement horizontal sur 360 px |

### Lot 3 — Confiance (P1) · ~7 j·h

| # | Fonctionnalité | Détail technique | Critère d'acceptation |
| --- | --- | --- | --- |
| S14 | Avis prestation | `service_reviews(request_id unique, rating 1–5, comment, provider_reply)` ; uniquement si `completed` | 1 avis par demande terminée, modifiable 7 jours |
| S15 | Note agrégée | note + nombre d'avis sur la carte et l'en-tête prestataire | Affichée seulement à partir de 3 avis |
| S16 | Réponse du prestataire | réponse publique unique par avis | Visible sous l'avis, non supprimable par le client |
| S17 | Litiges traités | file PAM : ouvrir, qualifier, décider (`service_dispute_resolutions`), notifier les deux parties | Chaque litige a un état lisible et une décision datée |
| S18 | Blocage abus | 2 litiges perdus → demandes du client soumises à validation manuelle | Décision admin tracée, jamais automatique |

### Lot 4 — Argent réel (P1, sous décision produit) · ~6 j·h

| # | Fonctionnalité | Condition | Critère d'acceptation |
| --- | --- | --- | --- |
| S19 | Branche Services du webhook FedaPay | route et vérification HMAC déjà en place (`lib/fedapay.ts`) : ajouter le règlement de `service_payments` idempotent | Paiement `paid` sans clic du client, rejeu sans doublon |
| S20 | Réconciliation cron | toutes les 15 min, transactions `pending` ouvertes | Aucun `pending` de plus de 24 h sans trace |
| S21 | Acompte | `deposit_pct` sur la prestation, montant calculé côté serveur | Le solde reste hors plateforme, écrit noir sur blanc |
| S22 | Reçu PDF | génération depuis le snapshot | Montant, prestation, date, mention « paiement direct au prestataire » |
| S23 | Remboursement | **uniquement si** l'API FedaPay l'expose et si le prestataire l'active | Sinon : aucune mention de remboursement dans l'interface |

> ⚠️ Tant que S19–S22 ne sont pas livrés, les textes restent ceux de
> `docs/service-payments.md` : paiement direct au prestataire, pas de séquestre,
> litige traité manuellement.

### Lot 5 — Croissance (P2) · ~7 j·h

| # | Fonctionnalité | Détail | Critère |
| --- | --- | --- | --- |
| S24 | Annuaire `/prestations` | liste inter-boutiques, recherche, filtres lieu / prix / durée / note | 1 service par ligne mobile, 3 par ligne desktop |
| S25 | SEO | JSON-LD `Service` + `Offer`, canonical, images partagées | Rich result valide (test Google) |
| S26 | Partage | bouton WhatsApp + lien court de la prestation | Lien ouvert sans session |
| S27 | Statistiques prestataire | taux de confirmation, no-show, revenus encaissés (si lot 4), vue → demande | Chiffres sur 30/90 jours, sans nouvelle page |
| S28 | Équipe agenda | plusieurs collaborateurs par boutique, assignation d'un rendez-vous | Conflit de créneau détecté par collaborateur |
| S29 | Catégories | `service_categories` (réutilise l'arbre de catégories) | Filtre visible sur la vitrine |
| S30 | Images | upload R2 par prestation, recadrage 4:3 | 1 image, 5 Mo max, supprimable |

### Transversal — sécurité et fraude

- validation zod stricte côté action (aucun champ libre non borné) ;
- rate limiting partagé (`api_rate_limits`) sur création de demande, litige, avis ;
- vérification du prestataire (NINEA / pièce) avant badge « Vérifié » ;
- journal d'audit immuable : `service_request_events` existe, l'étendre aux
  avis et litiges ;
- aucune donnée personnelle dans les snapshots publics.

---

## 5. Planning proposé

| Sprint | Contenu | Sortie |
| --- | --- | --- |
| 1 (semaine 1) | Lot 1 complet | Une demande ne se perd plus : notification, rappel, contre-proposition, export |
| 2 (semaine 2) | Lot 2 | Réservation sur créneaux réels, agenda semaine |
| 3 (semaine 3) | Lot 3 | Avis, note, litiges traités dans PAM |
| 4 (semaine 4) | Lot 4 (si validé) puis Lot 5 P1 | Paiement suivi sans clic, annuaire `/prestations` |

Migrations prévues : `0047_service_availability`, `0048_service_buffers_timeoff`,
`0049_service_reviews`, `0050_service_reminders`,
`0051_service_payment_webhook` (lot 4).

---

## 6. Métriques de succès de la V2

| Indicateur | Aujourd'hui | Cible V2 |
| --- | --- | --- |
| Délai de réponse à une demande | inconnu | < 12 h (notifications S1) |
| Taux de demandes confirmées | non mesuré | > 70 % |
| Doublons de créneau | 0 (trigger) | 0 maintenu |
| Litiges sans décision | tous | 0 après 7 jours |
| Avis déposés / prestations terminées | 0 | > 25 % |
| Demandes abouties depuis la vitrine | non mesuré | conversion suivie (S27) |

---

## 7. Hors périmètre V2 (assumé)

- séquestre, garantie, remboursement automatique ;
- paiement intégral en ligne des prestations « sur devis » ;
- visioconférence intégrée pour les prestations `remote` ;
- facturation fiscale certifiée ;
- abonnement prestataire spécifique (les plans actuels s'appliquent).

Ces points restent des décisions produit : ils n'entrent pas dans une version
tant qu'ils ne sont pas réellement implémentés et testés.

---

## 8. Décisions à trancher avant le sprint 2

1. **Créneaux** : pas de créneau (création libre) ou créneaux imposés par les
   horaires du prestataire ? *Recommandé : créneaux imposés (S9–S10).*
2. **Annulation** : le client peut-il annuler une prestation confirmée à moins
   de 24 h ? *Recommandé : oui, avec motif, sans mouvement d'argent.*
3. **Avis** : note publique obligatoire ou optionnelle ? *Recommandé :
   optionnelle, affichée à partir de 3 avis.*
4. **Annuaire `/prestations`** : global ou réservé aux boutiques vérifiées ?
   *Recommandé : global, badge « Vérifié » mis en avant.*
5. **Paiement** : ouvre-t-on l'acompte (lot 4) avant les avis (lot 3) ?
   *Recommandé : non — les avis et les litiges rendent le paiement crédible.*
