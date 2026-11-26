import type { FC } from 'react';
import { Compass, Ticket, CalendarPlus, User } from 'lucide-react';
import type { NavTab } from '../context/NavigationContext';

export type { NavTab };

interface BottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  hidden?: boolean;
}

export const BottomNav: FC<BottomNavProps> = ({ activeTab, onSelectTab, hidden = false }) => {
  if (hidden) {
    return null;
  }

  const items = [
    { id: 'explore' as const, label: 'Explore', icon: Compass },
    { id: 'activity' as const, label: 'My Activity', icon: Ticket },
    { id: 'host' as const, label: 'Host', icon: CalendarPlus },
    { id: 'profile' as const, label: 'Profile', icon: User },
  ];

  return (
    <nav
      aria-label="Bottom Navigation"
      role="tablist"
      className="fixed bottom-0 inset-x-0 z-40 bg-[#131127]/90 backdrop-blur-xl border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 px-3 shadow-2xl transition-all"
    >
      <div className="max-w-md mx-auto grid grid-cols-4 items-center justify-between">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          return (
            <button
              key={item.id}
              role="tab"
              aria-selected={isActive}
              aria-label={item.label}
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center justify-center min-h-[48px] min-w-[48px] py-1 gap-1 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-lg ${
                isActive
                  ? 'text-cyan-400 font-semibold'
                  : 'text-slate-400 hover:text-slate-200 active:text-cyan-400'
              }`}
            >
              <div className="relative">
                <Icon
                  className={`w-5 h-5 transition-transform duration-150 ${
                    isActive ? 'text-cyan-400 scale-105' : 'text-slate-400'
                  }`}
                />
                {isActive && (
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.8)]" />
                )}
              </div>
              <span className="leading-tight">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
