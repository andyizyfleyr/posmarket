# E-mails transactionnels — socle visuel

Tous les e-mails de la plateforme passent par `renderEmailEvent()` (`src/lib/email.ts`) : il n'existe
aucun gabarit ailleurs. Un événement = un « document » (`EmailDoc`) — titre, état, contexte, articles,
données, montant, bouton, lien secondaire, note — et un seul compositeur décide de la mise en forme.
Ajouter un e-mail, c'est décrire des données, jamais réécrire du HTML.

Aperçu : `docs/previews/emails.html` (rendu réel, régénérable). Envoi de contrôle :
`/pam/settings → E-mails de test` (un par événement, ou tous d'un coup).

## Les règles

| Règle | Pourquoi |
| --- | --- |
| Une colonne, 600 px, tables, styles en ligne | Outlook (moteur Word) ne connaît ni flexbox ni grille ni media query. 600 px est la largeur qui rend partout. |
| Pré-en-tête de 85–130 caractères sur **chaque** gabarit | La boîte de réception affiche cette ligne sous l'objet ; sans elle, Gmail et Apple Mail prennent le premier texte du corps — ici, un logo. |
| 16 px pour le corps, 13 px pour les notes, 12 px en pied | En dessous de 14 px, un texte se lit mal sur un téléphone. |
| Un seul bouton par e-mail | Un second bouton dilue le premier. Les actions secondaires sont des liens texte. |
| Objet = objet + repère | « Reçu — Commande 1042 », pas « Notification ». Les reçus des plateformes contiennent presque toujours le mot « reçu » : c'est le terme qui fait ouvrir. |
| État écrit, pas seulement coloré | Une pastille dit « À récupérer », « Rupture »… ; la couleur ne fait que l'accentuer. |
| Mode sombre explicite (`prefers-color-scheme`) | Apple Mail inverse, Gmail assombrit, Outlook ignore : les trois comportements sont couverts par des classes `pm-*`. |
| Version texte construite depuis le document | La partie `text/plain` est lue par les montres, les terminaux et les lecteurs d'écran. Dépouiller le HTML produisait un mur de texte sans liens. |
| Bouton VML pour Outlook | `v:roundrect` dans un commentaire conditionnel : les clients modernes voient l'ancre arrondie, Outlook voit un vrai bouton plein. |

Palette : encre `#0d2b2f` (bouton, titres), corps `#3d5054`, discret `#6a7b7f`, filet `#e4e7e7`,
accent marque `#d64000` réservé à l'état et aux liens. Le bleu `#1A73E8` a disparu : il faisait
ressembler les e-mails de la place de marché à des notifications Google.

## Quand un e-mail de commande part (et quand il ne part pas)

Un e-mail est une **affirmation**. « Commande confirmée » envoyé alors que le
guichet SasPay est encore ouvert affirme une vente qui n'a pas eu lieu : le
client croit avoir payé, le vendeur prépare un colis pour rien.

La règle vit dans `src/lib/order-notices.ts` (`notifyOrderPlaced`), et nulle
part ailleurs :

| État de la commande | Annonce vendeur + confirmation acheteur |
| --- | --- |
| `PAID` (fournisseur vérifié côté serveur) | envoyées immédiatement |
| `cod` / `ussd` (à encaisser à la livraison) | envoyées : la commande est réelle, l'argent arrive à la remise |
| guichet en ligne encore ouvert (`saspay` en `PENDING`) | **aucune** — elles partiront de `markStorePaymentPaid`, au retour du fournisseur |
| `FAILED` / annulée | aucune |

L'idempotence ne dépend pas du processus : chaque envoi porte le marqueur
`order:<id>` et `notification_outbox.dedupe_key` est unique. Un webhook rejoué,
le retour du guichet, la confirmation manuelle et le suivi automatique peuvent
appeler la fonction en parallèle — un seul e-mail sort.

Corollaire côté chiffres : `src/lib/sale-truth.ts` (`countsAsSale`) décide de ce
qui est une vente. Le tableau de bord ne compte que les ventes réelles et
affiche à part les commandes « en attente de paiement » — jamais additionnées au
chiffre d'affaires. Le même crédit s'applique au client (`total_spent`,
`orders_count`) : il n'augmente qu'à l'encaissement, pas à la création du panier.

## Ajouter un événement

1. Ajouter la clé dans `SUBJECTS` et dans `renderers` :

```ts
MON_EVENEMENT: {
  subject: (d) => (d.order ? `Commande ${d.order} payée` : 'Commande payée'),
  build: (d) => ({
    title: 'Commande payée',
    status: { text: 'Payé', tone: 'success' },
    meta: [ref(d), d.store],
    intro: 'Une phrase, pas un paragraphe.',
    preheader: ids([money(d.total), 'Ce message vaut reçu.']),
    products: d.products,
    total: { label: 'Total payé', value: money(d.total) },
    cta: { href: account(), label: 'Voir ma commande' },
  }),
},
```

2. Ajouter un échantillon dans `EMAIL_TEST_EVENTS` (il sert au test admin **et** à l'aperçu).

Le composeur applique toujours le même ordre : titre → articles → données → montant → bouton → lien
→ note. Un champ absent ne laisse pas de trou.

## Sources

- Stripe (reçus) : logo discret, événement en une phrase, données scannables, un bouton, petits
  caractères en pied — jamais d'image d'illustration ni de promotion.
- Litmus / Email on Acid (guides accessibilité et dark mode) : `color-scheme`, fonds explicites sur
  chaque cellule, contraste 4.5:1, éviter le PNG transparent, texte ≥ 14 px.
- Guides 2026 sur les largeurs : 600 px reste le seul maximum qui tient dans Outlook Windows.
- Relevé de 465 reçus réels (nitrosend) : 87 % mettent « reçu » dans l'objet, et les reçus hébergés
  par Stripe tiennent dans une colonne de 480 px pour que montant et lignes se lisent d'un coup.
