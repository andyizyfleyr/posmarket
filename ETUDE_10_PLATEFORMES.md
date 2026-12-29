# État de l'art : 10 plateformes, 8 natures d'offre

Recherche faite pour ne rien inventer. Chaque ligne s'appuie sur la
documentation publique de la plateforme. Ensuite : ce que nous en gardons, et
ce qui change dans le formulaire.

---

## 1. Ce que font les plateformes

### Offre de fichier

| Plateforme | Champs minima | Ce qu'elle ajoute |
|---|---|---|
| **Lemon Squeezy** | nom, prix, fichier | jusqu'à 10 images (4:3), fichiers illimités (5 Go au total), **3 liens externes**, variantes (prix + fichiers propres), clés de licence, prix libre, brouillon avant publication |
| **Gumroad** | type d'offre, prix, description, fichiers | types explicites (produit numérique, cours, e-book, abonnement, lot, service), **prix libre** (« + » après le montant), fichiers rangés en dossiers, champs personnalisés collectés à l'achat |
| **Payhip** | fichier, prix | clés de licence générées ou importées, produits gratuits, page boutique |
| **Teachable** | titre, auteur, description, miniature, **type de prix** (unique / gratuit) | leçon publiée obligatoire avant publication |

Convergence : **nom + prix + fichier** suffisent ; tout le reste est optionnel.
Le prix libre est un **mode de prix**, pas un second bouton.

### Accès à durée / abonnement

| Plateforme | Champs | Bouton |
|---|---|---|
| **Podia** | plan : nom, description, image, prix (mensuel/annuel), **durée d'accès** ou date de début, **limite d'inscriptions**, statut/visibilité/accès | **Join** |
| **Patreon** | palier : montant mensuel, nom, description, avantages, **limite de places** | **Join** / « Become a member » |
| **Whop** | titre, accroche, prix, applications incluses | « Get access » / Join |

Convergence : un accès = **une durée** (ou une date de fin) + éventuellement un
**nombre de places**. Le bouton dit « rejoindre », jamais « s'abonner » quand il
n'y a aucun prélèvement récurrent. Podia envoie un e-mail **7 jours avant la fin
d'accès**.

### Rendez-vous

| Plateforme | Champs |
|---|---|
| **Calendly** | nom, **durée**, **lieu** (Zoom/Meet/téléphone/adresse), disponibilités, hôte(s), questions à l'invité, tampons avant/après, délai minimum, fenêtre maximale (30-60 jours) |

Convergence : **durée + disponibilités + lieu**. Le lieu est souvent un lien
visio ; il part avec la confirmation.

### Session / événement daté

| Plateforme | Champs |
|---|---|
| **Eventbrite** | titre, date & heure, lieu **ou « en ligne »**, billets (nom, **quantité**, prix, fenêtre de vente), **capacité totale**, formulaire d'inscription minimal (nom + e-mail) |
| **Calendly (groupe)** | **limite d'invités** par créneau |

Convergence : **date + capacité + lieu/lien**. La date est fixée par le vendeur,
l'acheteur ne choisit pas d'heure.

### Location

| Plateforme | Champs |
|---|---|
| **Shopify + app de location** | mode de location (jour, jour + heure, **durées fixes**, départs), prix (par jour / heure / réservation / **tableau de durées**), **unités possédées**, tampon avant/après, délai de prévenance |

Convergence : des **durées fixes avec un prix par durée** (24/48/72 h), pas un
calendrier libre — c'est exactement notre modèle.

### Clé de licence

| Plateforme | Champs |
|---|---|
| **Lemon Squeezy** | activer la génération, **durée de validité de la clé**, **limite d'activations** (1 = un poste), clé visible dans le reçu |

Convergence : stock de clés + limite d'activations. **Nous n'avons pas la limite
d'activations** (voir §3).

### Communauté

| Plateforme | Champs |
|---|---|
| **Podia** | espaces réservés aux membres, **lien d'invitation**, plan payant, places |
| **Whop** | accès à une appli (Discord, cours) |

Convergence : **un lien d'invitation + un nombre de places**.

### Précommande

Aucune des dix ne fait de précommande native comparable ; le modèle retenu
(date de sortie + acompte) suit Kickstarter : **prix, date de livraison,
pourcentage encaissé maintenant**.

---

## 2. Ce que la recherche a changé chez nous

| Décision | Avant | Après | Pourquoi |
|---|---|---|---|
| Verbe par nature | 2 à 3 boutons au choix (ex. « S'abonner » / « Acheter ») | **un seul verbe, imposé** | Aucune plateforme ne laisse choisir entre deux verbes : le type de l'offre décide |
| Bouton d'un accès | « S'abonner » | **« Rejoindre »** | Aucun prélèvement récurrent ici : Podia, Patreon, Whop disent Join |
| Prix libre | un troisième bouton « Payer ce que je veux » | **une bascule « Prix libre »** à côté du prix | Gumroad et Lemon Squeezy le traitent comme un mode de prix |
| Rendez-vous | disponibilités seulement | **+ lien de réunion facultatif**, recopié sur la réservation | Calendly : la « location » fait partie de l'événement |
| Session | la date servait de créneau implicite | la date devient **le début réel** de la session, capacité vérifiée | Eventbrite : date fixe + capacité |
| Accès livré par liens | fiche bloquée faute de fichier | **plus bloquée** | Un accès peut n'être qu'une URL |

---

## 3. Ce qui reste différent — et pourquoi

| Sujet | Marché | Nous | Raison |
|---|---|---|---|
| Variantes de fichier (PDF / PDF+vidéo) | Lemon Squeezy, Gumroad | une offre = un fichier + jusqu'à 5 liens | Périmètre : pas de variantes numériques pour l'instant |
| Limite d'activations d'une clé | Lemon Squeezy | clé unique, 1 activation implicite | Colonne `max_activations` existe en base, aucun champ vendeur |
| Choix des dates de location | Shopify + apps | durées fixes 24/48/72 h | Plus simple sur mobile ; le calendrier libre est un chantier |
| Abonnement récurrent | Patreon, Podia | période payée d'avance, sans débit auto | Aucun mandat de prélèvement Mobile Money |
| E-mail J-7 avant fin d'accès | Podia | non | Nécessite un cron de relance ; à cadrer |
| Questions à l'acheteur | Calendly, Gumroad | non | À cadrer (champs personnalisés) |
| Brouillon / publié | Lemon Squeezy, Teachable | pas d'état de brouillon | Le produit est publié à l'enregistrement |

Ces écarts sont assumés, pas oubliés : chacun demande une décision produit.

---

## Sources

- Lemon Squeezy — *Adding Products* (docs.lemonsqueezy.com/help/products/adding-products)
- Lemon Squeezy — *Generating License Keys* (docs.lemonsqueezy.com/help/licensing/generating-license-keys)
- Gumroad — aide produit (types, prix libre, dossiers, champs personnalisés)
- Payhip — clés de licence et produits gratuits
- Podia — *Creating a plan*, *Joining your community*, *Setting an access duration period*
- Patreon — *Enabling paid memberships*, *Joining a creator as a paid member*
- Whop — création de produit et d'accès
- Calendly — *Event type editor overview*, *How to set up an event type*, questions invité
- Eventbrite — création d'événement, billets, capacité
- Teachable — *Create and Set Up Your Course*, *School and Course Enrollment*
- Shopify + apps de location (Rentshelf, Dress Rental) — modes de location, prix par durée, tampons
