'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { OnboardingProvider } from '@/components/Onboarding/OnboardingContext';

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            gcTime: 5 * 60 * 1000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  // 📲 Capture le prompt d'installation PWA (banner custom côté storefront)
  useEffect(() => {
    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      (window as unknown as { __pwaInstallPrompt?: Event }).__pwaInstallPrompt = e;
      window.dispatchEvent(new Event('pwa:install-available'));
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    return () =>
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  }, []);

  // 🚀 Register Service Worker (Caching Manager)
  useEffect(() => {
    if (!('serviceWorker' in navigator) || window.location.hostname === 'localhost') return;

    // Aucun rechargement forcé au `controllerchange`. Le SW est network-first
    // pour les documents et les bundles : la version à jour est donc servie
    // dès la navigation suivante. Recharger ici provoquait un F5 surprise
    // (retour en haut de page, formulaires/modales fermés) dès qu'un nouveau
    // worker prenait le contrôle — surtout sur mobile après un passage en
    // arrière-plan, où le reload était différé.
    const register = () => {
      navigator.serviceWorker.register('/sw.js').then(
        (registration) => {
          console.log('ServiceWorker registration successful:', registration.scope);
          // Vérifie périodiquement les mises à jour du SW
          setInterval(() => registration.update(), 60 * 60 * 1000);
        },
        (err) => {
          console.log('ServiceWorker registration failed:', err);
        }
      );
    };

    // L'hydratation peut arriver après l'événement `load` : dans ce cas un
    // écouteur `load` ne se déclencherait jamais et le SW ne serait pas
    // enregistré. On enregistre tout de suite si la page est déjà chargée.
    if (document.readyState === 'complete') {
      register();
      return;
    }
    window.addEventListener('load', register, { once: true });
    return () => window.removeEventListener('load', register);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <OnboardingProvider 
        storesCount={0} 
        productsCount={0} 
        ordersCount={0} 
        settingsConfigured={false}
      >
        {children}
      </OnboardingProvider>
    </QueryClientProvider>
  );
}
