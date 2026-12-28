'use client'

/**
 * Rappels marketing dans le panier : palier à atteindre et remises en cours.
 *
 * Les montants viennent de `quoteCartTotalsAction`, donc **du serveur** : la
 * jauge ne promet jamais une remise que la commande n'appliquerait pas. Le
 * composant est en lecture seule ; il ne modifie ni le panier ni le total.
 */

import { useEffect, useMemo, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { quoteCartTotalsAction, type CartTotalsQuote } from '@/app/actions/checkout'

type CartItemLike = {
  product?: { id?: string; storeId?: string | null } | null
  quantity?: number
  variantId?: string | null
  selectedOptions?: Record<string, string> | null
}

export default function MarketingCartHints({
  cart,
  customerInfo,
  storeFulfillment,
  getEffectiveItemPrice,
  formatCurrency,
}: {
  cart: CartItemLike[]
  customerInfo?: { city?: string; phone?: string; name?: string } | null
  storeFulfillment?: Record<string, 'PICKUP' | 'DELIVERY'>
  getEffectiveItemPrice: (item: never) => number
  formatCurrency: (value: number) => string
}) {
  const [quotes, setQuotes] = useState<CartTotalsQuote[]>([])
  const [failed, setFailed] = useState(false)

  const order = useMemo(() => {
    const grouped: Record<string, { items: Array<Record<string, unknown>>; subtotal: number; total: number; fulfillment?: 'PICKUP' | 'DELIVERY' }> = {}
    for (const item of cart) {
      const storeId = item.product?.storeId
      const productId = item.product?.id
      if (!storeId || !productId) continue
      const unitPrice = Number(
        (getEffectiveItemPrice as unknown as (line: CartItemLike) => number)(item),
      )
      if (!grouped[storeId]) {
        grouped[storeId] = {
          items: [],
          subtotal: 0,
          total: 0,
          fulfillment: storeFulfillment?.[storeId] || 'PICKUP',
        }
      }
      grouped[storeId].items.push({
        product: { id: productId, price: unitPrice },
        price: unitPrice,
        quantity: item.quantity || 1,
        variantId: item.variantId ?? null,
        selectedOptions: item.selectedOptions ?? null,
      })
    }
    return grouped
  }, [cart, storeFulfillment, getEffectiveItemPrice])

  const key = JSON.stringify(order)

  useEffect(() => {
    if (Object.keys(order).length === 0) {
      setQuotes([])
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      void (async () => {
        const result = await quoteCartTotalsAction(order, customerInfo || undefined)
        if (cancelled) return
        if (result.success && result.stores) {
          setQuotes(result.stores)
          setFailed(false)
        } else {
          setFailed(true)
        }
      })()
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // `key` résume le panier : une nouvelle commande de devis par changement réel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const visible = quotes.filter(
    (quote) => quote.marketingDiscount > 0 || quote.tierNext || quote.marketingLabels.length > 0,
  )
  if (visible.length === 0 || failed) return null

  return (
    <div className="space-y-2">
      {visible.map((quote) => {
        const next = quote.tierNext
        const missing = quote.tierMissing
        const progress = next && next.min > 0 ? Math.min(100, Math.round((100 * (next.min - missing)) / next.min)) : 0
        return (
          <div key={quote.storeId} className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
            {quote.marketingDiscount > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="flex items-center gap-1 font-semibold text-emerald-900">
                  <Sparkles size={13} /> Offres boutique appliquées
                </span>
                <span className="font-semibold text-emerald-800">
                  −{formatCurrency(quote.marketingDiscount)}
                </span>
              </div>
            ) : null}
            {quote.marketingLabels.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {quote.marketingLabels.map((label) => (
                  <span
                    key={label}
                    className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                  >
                    {label}
                  </span>
                ))}
              </div>
            ) : null}
            {next && missing > 0 ? (
              <div className="mt-2">
                <p className="text-[11px] font-medium text-emerald-900">
                  Plus que {formatCurrency(missing)} pour −{next.pct} %
                </p>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress}%` }} />
                </div>
              </div>
            ) : null}
            {quote.freeDeliveryFrom > 0 && quote.shipping > 0 ? (
              <p className="mt-1 text-[11px] text-emerald-800">
                Livraison offerte dès {formatCurrency(quote.freeDeliveryFrom)} d’achat.
              </p>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
