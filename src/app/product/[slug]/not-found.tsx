import React from 'react';
import Link from 'next/link';
import { ShoppingBag, Home, Package, ArrowRight } from 'lucide-react';

export default function ProductNotFound() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-[#f5f5f5] via-white to-[#f8fafc] flex flex-col justify-between selection:bg-brand/20 selection:text-brand">
      {/* Header */}
      <header className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-brand to-[#444444] flex items-center justify-center text-white shadow-lg shadow-brand/25 group-hover:scale-105 transition-transform duration-300">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div className="flex flex-col">
            <span className="font-semibold text-xl tracking-tight text-gray-950 flex items-center gap-1">
              Pos<span className="text-brand">Market</span>
            </span>
            <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest -mt-1">
              Express Marketplace
            </span>
          </div>
        </Link>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 bg-white border border-gray-200/80 rounded-full shadow-sm transition-all"
        >
          <Home className="w-3.5 h-3.5" />
          <span>Accueil</span>
        </Link>
      </header>

      {/* Main Content */}
      <main className="flex-grow flex items-center justify-center px-4 sm:px-6 py-12">
        <div className="w-full max-w-md mx-auto text-center">
          <div className="relative bg-white rounded-3xl border border-[#e5e5e5]/90 shadow-brand/10 p-8 sm:p-10 overflow-hidden">
            <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-gradient-to-tr from-[#fafafa] to-[#f0f0f0]/80 border border-[#e5e5e5]/70 flex items-center justify-center text-brand shadow-inner">
              <Package className="w-9 h-9" />
            </div>

            <h1 className="text-2xl font-semibold text-gray-900 tracking-tight mb-2">
              Produit introuvable
            </h1>
            <p className="text-sm text-gray-500 font-normal leading-relaxed max-w-xs mx-auto mb-8">
              Cet article a été retiré de la vente, est en rupture définitive, ou le lien est erroné.
            </p>

            <Link
              href="/"
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-gradient-to-r from-brand to-[#333333] hover:from-[#e45a19] hover:to-brand text-white text-sm font-semibold rounded-2xl shadow-lg shadow-brand/30 hover:shadow-xl transition-all cursor-pointer"
            >
              <span>Découvrir les autres articles</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full max-w-7xl mx-auto px-4 py-6 text-center text-xs font-medium text-gray-400">
        © {new Date().getFullYear()} PosMarket
      </footer>
    </div>
  );
}
