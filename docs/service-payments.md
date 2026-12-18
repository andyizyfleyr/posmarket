# Paiements des prestations Services (FedaPay)

Ce document décrit l'encaissement en ligne d'une **prestation confirmée à prix fixe**. Il est distinct des paiements de commandes (`docs/store-payments.md`) : une prestation n'a ni panier, ni stock, ni livraison.

## Périmètre réel

- Seules les demandes **confirmées** et **à prix fixe** sont payables. Les tarifs « à partir de » et « sur devis » restent réglés hors plateforme.
- L'argent va **directement sur le compte FedaPay du prestataire**. PosMarket ne détient pas les fonds : il n'y a **ni séquestre, ni remboursement automatique**. Un litige est traité manuellement dans l'espace PAM, sans mouvement d'argent déclenché par l'application.
- Le montant et la transaction sont décidés **côté serveur** à partir de la copie figée des conditions (`service_requests.snapshot`). Aucune référence fournie par le navigateur n'est acceptée.
- Un seul paiement par demande (`service_payments.request_id` est la clé primaire).

## Activation

1. Le prestataire configure FedaPay dans **Paramètres → Moyens de paiement** (clés live ou sandbox, mode cohérent avec les clés).
2. `NEXT_PUBLIC_SITE_URL` doit être une URL `https` : elle sert d'adresse de retour vers `/mes-prestations`.
3. Activer la fonctionnalité côté serveur avec `SERVICE_PAYMENTS_ENABLED=true`. **Absente, l'option de paiement n'apparaît pas** ; les paiements déjà enregistrés restent vérifiables.
4. La variable doit être ajoutée en Production sur Vercel avec redéploiement. Tant qu'elle n'est pas posée, le bouton « Payer avec FedaPay » ne s'affiche pas.

## États d'une ligne `service_payments`

| État | Sens | Un nouvel essai est-il possible ? |
| --- | --- | --- |
| `creating` | Verrou posé avant l'appel au fournisseur. La réponse n'est pas connue. | **Non.** Une seconde transaction pourrait débiter deux fois. |
| `pending` | Transaction créée ; le client peut payer (un lien est régénéré à la demande). | Le lien existant est réutilisé, jamais recréé. |
| `paid` | Encaissement confirmé par l'API FedaPay (statut `approved` ou `transferred`), montant et devise revérifiés. | Sans objet. |
| `failed` | FedaPay a **refusé** la création (HTTP 4xx). Aucune transaction n'existe. | Oui, un nouvel essai est proposé. |
| `cancelled` | Demande annulée alors qu'un paiement était ouvert : plus aucun lien n'est remis au client. | Un encaissement tardif reste possible et sera enregistré (`paid`). |

Règles de sûreté :

- un **refus explicite** (4xx) libère un nouvel essai ; une **panne ambiguë** (réseau, 5xx, réponse illisible) laisse la ligne en `creating` ;
- si la demande est annulée **pendant** la création, le lien n'est pas transmis et la ligne passe en `cancelled` ;
- **une prestation payée ne peut plus être annulée** par le client ni par le prestataire : l'application renvoie vers le signalement de litige ;
- annuler une demande avec un paiement `pending` libère la ligne (`cancelled`) pour qu'aucun lien payable ne reste actif ;
- si FedaPay confirme un paiement après annulation, la ligne repasse en `paid` : l'argent reçu reste visible, jamais effacé.

## Vérification

- Le client clique « Vérifier le paiement » depuis `/mes-prestations`. Le serveur interroge FedaPay avec **sa** transaction : identifiant, montant et devise `XOF` doivent correspondre.
- Aucun webhook n'est branché pour les prestations : la vérification est manuelle. Un encaissement peut donc apparaître avec un retard tant que le client n'a pas vérifié.
- Le vendeur voit l'état du paiement dans « Demandes récentes » ; il ne peut pas le modifier.

## Récupération d'un incident

Les lignes `creating` sans identifiant de transaction sont volontairement bloquées. Procédure :

```sql
-- 1. Constater
SELECT request_id, amount_xof, environment, status, provider_transaction_id, created_at
FROM service_payments
WHERE status = 'creating'
ORDER BY created_at;
```

2. Vérifier dans le tableau de bord FedaPay (même environnement) s'il existe une transaction au montant indiqué pour ce client.
   - **Aucune transaction** : la création a échoué avant d'atteindre FedaPay. Débloquer la ligne :
     ```sql
     UPDATE service_payments SET status = 'failed', updated_at = now()
     WHERE request_id = '<id>' AND status = 'creating';
     ```
     Le client peut alors relancer un paiement.
   - **Une transaction existe** : renseigner son identifiant, puis laisser le client vérifier.
     ```sql
     UPDATE service_payments
     SET status = 'pending', provider_transaction_id = '<id_fedapay>', updated_at = now()
     WHERE request_id = '<id>' AND status = 'creating';
     ```
   - **Déjà payée** : enregistrer l'encaissement.
     ```sql
     UPDATE service_payments SET status = 'paid', paid_at = now(), updated_at = now()
     WHERE request_id = '<id>' AND status <> 'paid';
     ```

3. Un changement de clés ou de mode (sandbox ↔ live) après création rend la vérification impossible : l'empreinte de configuration stockée ne correspond plus. Il faut vérifier côté FedaPay, puis appliquer l'une des requêtes ci-dessus.

## Tests

```bash
npm run test:services      # domaine, migrations PGlite, actions, paiements
npm run db:check:sql       # rejoue les migrations
```

Les tests FedaPay sont **simulés** (réponses HTTP factices). Aucun encaissement réel n'a encore été validé : avant activation en production, faire un essai de bout en bout avec des clés sandbox, un montant minimal, puis vérifier la ligne correspondante en base.
