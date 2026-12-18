'use client';

import React from 'react';
import { ShoppingBasket, Package, Users, Settings, LogOut, LayoutDashboard, CreditCard, ShoppingBag, CalendarDays, CalendarCheck, CalendarRange, Clock } from 'lucide-react';
import { ViewType, StaffRole } from '@/types';

interface SidebarItemProps {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
}

const SidebarItem: React.FC<SidebarItemProps & { id?: string }> = ({ icon, label, active = false, onClick, id }) => (
  <div
    id={id}
    onClick={onClick}
    className={`flex flex-col items-center justify-center py-4 px-2 cursor-pointer transition-all relative group ${active ? 'text-white bg-brand/20' : 'text-slate-400 hover:text-white hover:bg-slate-800'
      }`}
  >
    {active && <div className="absolute left-0 top-1/4 bottom-1/4 w-1 bg-brand rounded-r-md" />}
    <div className="mb-1">{icon}</div>
    <span className="text-[10px] font-semibold uppercase tracking-tighter text-center">{label}</span>

    <div className="absolute left-full ml-2 px-2 py-1 bg-slate-800 text-white text-xs rounded opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity whitespace-nowrap z-50 shadow-xl border border-slate-700">
      {label}
    </div>
  </div>
);

interface SidebarProps {
  currentView: ViewType;
  onViewChange: (view: ViewType) => void;
  onLogout?: () => void;
  userRole?: StaffRole;
  businessType?: string;
  /** Chemin courant : les écrans Services vivent sous `/services/...`. */
  currentPath?: string;
  /** Navigation par URL, nécessaire pour `/services/demandes` et `/services/agenda`. */
  onNavigate?: (href: string) => void;
}

const Sidebar: React.FC<SidebarProps> = ({ currentView, onViewChange, onLogout, userRole, businessType, currentPath, onNavigate }) => {
  const isSeller = userRole === 'SELLER';
  const isService = businessType === 'service';
  const path = currentPath || `/${currentView}`;
  const goPath = (href: string) => {
    if (onNavigate) onNavigate(href);
    else onViewChange(href.replace(/^\//, '').split('/')[0] as ViewType);
  };

  return (
    <aside className="w-20 flex flex-col items-stretch border-r z-40 hidden md:flex transition-all duration-500 bg-slate-900 border-slate-800">
      <div className="flex-grow flex flex-col pt-4">
        <SidebarItem
          id="tour-sidebar-dashboard"
          icon={<LayoutDashboard size={22} />}
          label="Accueil"
          active={currentView === 'dashboard'}
          onClick={() => onViewChange('dashboard')}
        />
        {isService ? (
          <>
            {/* Boutique Services : le menu ne parle que de prestations. */}
            <SidebarItem
              id="tour-sidebar-services"
              icon={<CalendarDays size={22} />}
              label="Prestations"
              active={path === '/services'}
              onClick={() => goPath('/services')}
            />
            <SidebarItem
              icon={<CalendarCheck size={22} />}
              label="Demandes"
              active={path === '/services/demandes'}
              onClick={() => goPath('/services/demandes')}
            />
            <SidebarItem
              icon={<Clock size={22} />}
              label="Agenda"
              active={path === '/services/agenda'}
              onClick={() => goPath('/services/agenda')}
            />
            {/* Les horaires ne figuraient que dans les onglets de l'écran
                Prestations : sans eux, la page devenait inatteignable. */}
            <SidebarItem
              id="tour-sidebar-services-hours"
              icon={<CalendarRange size={22} />}
              label="Horaires"
              active={path === '/services/disponibilites'}
              onClick={() => goPath('/services/disponibilites')}
            />
          </>
        ) : (
          <>
            <SidebarItem
              id="tour-sidebar-pos"
              icon={<ShoppingBasket size={22} />}
              label="Vente"
              active={currentView === 'pos'}
              onClick={() => onViewChange('pos')}
            />
            <SidebarItem
              id="tour-sidebar-orders"
              icon={<ShoppingBag size={22} />}
              label="Commandes"
              active={currentView === 'orders'}
              onClick={() => onViewChange('orders')}
            />
            <SidebarItem
              id="tour-sidebar-inventory"
              icon={<Package size={22} />}
              label="Stocks"
              active={currentView === 'inventory'}
              onClick={() => onViewChange('inventory')}
            />
          </>
        )}
        <SidebarItem
          id="tour-sidebar-customers"
          icon={<Users size={22} />}
          label="Clients"
          active={currentView === 'customers'}
          onClick={() => onViewChange('customers')}
        />
        {!isSeller && (
          <SidebarItem
            id="tour-sidebar-subscription"
            icon={<CreditCard size={22} />}
            label="Abonnement"
            active={currentView === 'subscription'}
            onClick={() => onViewChange('subscription')}
          />
        )}
      </div>

      <div className="pb-4 flex flex-col gap-2">
        {!isSeller && (
          <SidebarItem
            id="tour-sidebar-settings"
            icon={<Settings size={22} />}
            label="Réglages"
            active={currentView === 'settings'}
            onClick={() => onViewChange('settings')}
          />
        )}

        {onLogout && (
          <SidebarItem
            icon={<LogOut size={22} className="text-red-400" />}
            label="Sortir"
            onClick={onLogout}
          />
        )}
      </div>
    </aside>
  );
};

export default Sidebar;

