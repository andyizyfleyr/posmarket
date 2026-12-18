'use client';

import React, { useState } from 'react';
import { ShoppingBasket, Package, Users, LayoutDashboard, ShoppingBag, MoreHorizontal, CalendarDays, CalendarCheck, CalendarRange, Clock } from 'lucide-react';
import { ViewType, StaffRole } from '@/types';

interface BottomNavItemProps {
  id?: string;
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
}

const BottomNavItem: React.FC<BottomNavItemProps> = ({ id, icon, label, active = false, onClick }) => (
  <button
    id={id}
    onClick={onClick}
    aria-label={label}
    aria-current={active ? 'page' : undefined}
    className={`relative flex flex-col items-center justify-center flex-1 min-h-[52px] py-1.5 transition-all duration-200 ${
      active ? 'text-brand' : 'text-gray-400 active:text-gray-600'
    }`}
  >
    <div className={`relative flex items-center justify-center w-8 h-8 rounded-xl transition-all duration-200 ${
      active ? 'scale-110' : 'scale-100 active:scale-95'
    }`}>
      {React.isValidElement(icon) ? React.cloneElement(icon as React.ReactElement<{ size?: number; strokeWidth?: number }>, {
        size: 20,
        strokeWidth: active ? 2.5 : 1.8
      }) : icon}
    </div>
    <span className={`text-[9px] mt-0.5 font-semibold transition-all duration-200 ${
      active ? 'opacity-100 font-bold' : 'opacity-60'
    }`}>{label}</span>
    {/* Active indicator pill */}
    {active && (
      <div className="nav-active-pill absolute -top-0.5 left-1/2 -translate-x-1/2 w-5 h-[3px] bg-brand rounded-full shadow-brand/40" />
    )}
  </button>
);

type NavEntry = { id?: string; icon: React.ReactNode; label: string; view: ViewType; href?: string };

interface OverflowMenuProps {
  items: NavEntry[];
  isActive: (item: NavEntry) => boolean;
  onSelect: (item: NavEntry) => void;
  onClose: () => void;
}

const OverflowMenu: React.FC<OverflowMenuProps> = ({ items, isActive, onSelect, onClose }) => (
  <>
    <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-40" onClick={onClose} />
    <div className="fixed bottom-[72px] right-4 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden animate-slide-up min-w-[180px]">
      {items.map(item => (
        <button
          key={item.href || item.label}
          onClick={() => { onSelect(item); onClose(); }}
          className={`w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors ${
            isActive(item)
              ? 'bg-orange-50 text-brand'
              : 'text-gray-600 active:bg-gray-50'
          }`}
        >
          {item.icon}
          <span className="text-sm font-semibold">{item.label}</span>
        </button>
      ))}
    </div>
  </>
);

interface BottomNavProps {
  currentView: ViewType;
  onViewChange: (view: ViewType) => void;
  userRole?: StaffRole;
  businessType?: string;
  /** Chemin courant : les écrans Services vivent sous `/services/...`. */
  currentPath?: string;
  /** Navigation par URL, nécessaire pour `/services/demandes` et `/services/agenda`. */
  onNavigate?: (href: string) => void;
}

const BottomNav: React.FC<BottomNavProps> = ({ currentView, onViewChange, businessType, currentPath, onNavigate }) => {
  const isService = businessType === 'service';
  const path = currentPath || `/${currentView}`;
  const [showOverflow, setShowOverflow] = useState(false);

  const go = (item: NavEntry) => {
    if (item.href && onNavigate) onNavigate(item.href);
    else onViewChange(item.view);
  };
  const isActive = (item: NavEntry) => (item.href ? path === item.href : currentView === item.view);

  // Primary items (always visible, max 5)
  // Boutique Services : le menu mobile ne parle que de prestations.
  const primaryItems: NavEntry[] = isService
    ? [
        { id: 'tour-mobile-dashboard', icon: <LayoutDashboard />, label: 'Accueil', view: 'dashboard', href: '/dashboard' },
        { icon: <CalendarDays />, label: 'Prestations', view: 'services', href: '/services' },
        { icon: <CalendarCheck />, label: 'Demandes', view: 'services', href: '/services/demandes' },
        { icon: <Clock />, label: 'Agenda', view: 'services', href: '/services/agenda' },
        { icon: <Users />, label: 'Clients', view: 'customers', href: '/customers' },
      ]
    : [
        { id: 'tour-mobile-dashboard', icon: <LayoutDashboard />, label: 'Accueil', view: 'dashboard' },
        { id: 'tour-mobile-pos', icon: <ShoppingBasket />, label: 'Vente', view: 'pos' },
        { icon: <ShoppingBag />, label: 'Commandes', view: 'orders' },
        { id: 'tour-mobile-inventory', icon: <Package />, label: 'Stocks', view: 'inventory' },
        { icon: <Users />, label: 'Clients', view: 'customers' },
      ];

  // Overflow items (hidden behind "More" button)
  // Plus d'éléments débordant dans « Plus » depuis la suppression de la page Rapports.
  // Une boutique Services a six destinations pour cinq places : « Horaires » et
  // « Clients » vivent dans « Plus », de sorte que la page des horaires reste
  // joignable depuis le téléphone.
  const overflowItems: NavEntry[] = isService
    ? [
        { icon: <CalendarRange />, label: 'Horaires', view: 'services', href: '/services/disponibilites' },
        { icon: <Users />, label: 'Clients', view: 'customers', href: '/customers' },
      ]
    : [];

  // If there are overflow items and we'd have 6+ total, show max 4 primary + More
  const showOverflowButton = overflowItems.length > 0;
  const visiblePrimary = showOverflowButton ? primaryItems.slice(0, 4) : primaryItems;

  // Check if current view is in overflow
  const isOverflowActive = overflowItems.some(isActive);

  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-xl border-t border-gray-100 pb-safe"
      role="navigation"
      aria-label="Navigation principale"
    >
      <div className="flex items-center justify-around px-1">
        {visiblePrimary.map(item => (
          <BottomNavItem
            key={item.href || item.view}
            id={item.id}
            icon={item.icon}
            label={item.label}
            active={isActive(item)}
            onClick={() => go(item)}
          />
        ))}
        {showOverflowButton && (
          <button
            onClick={() => setShowOverflow(!showOverflow)}
            aria-label="Plus d'options"
            aria-expanded={showOverflow}
            className={`relative flex flex-col items-center justify-center flex-1 min-h-[52px] py-1.5 transition-all duration-200 ${
              isOverflowActive ? 'text-brand' : 'text-gray-400 active:text-gray-600'
            }`}
          >
            <div className={`flex items-center justify-center w-8 h-8 rounded-xl transition-all duration-200 active:scale-95 ${
              showOverflow ? 'bg-orange-50 scale-110' : ''
            }`}>
              <MoreHorizontal size={20} strokeWidth={isOverflowActive ? 2.5 : 1.8} />
            </div>
            <span className={`text-[9px] mt-0.5 font-semibold transition-all ${
              isOverflowActive ? 'opacity-100 font-bold' : 'opacity-60'
            }`}>Plus</span>
            {isOverflowActive && (
              <div className="nav-active-pill absolute -top-0.5 left-1/2 -translate-x-1/2 w-5 h-[3px] bg-brand rounded-full shadow-brand/40" />
            )}
          </button>
        )}
      </div>

      {showOverflow && (
        <OverflowMenu
          items={overflowItems}
          isActive={isActive}
          onSelect={go}
          onClose={() => setShowOverflow(false)}
        />
      )}
    </nav>
  );
};

export default BottomNav;
