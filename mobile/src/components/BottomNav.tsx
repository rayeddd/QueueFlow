import type { FC } from 'react';
import { Compass, Ticket, User } from 'lucide-react';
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
    { id: 'profile' as const, label: 'Profile', icon: User },
  ];

  return (
    <nav
      aria-label="Bottom Navigation"
      role="tablist"
      className="fixed bottom-0 inset-x-0 z-40 bg-slate-900/95 backdrop-blur-md border-t border-slate-800/80 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="max-w-md mx-auto grid grid-cols-3 pt-1.5 px-2">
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
              className={`flex flex-col items-center justify-center py-1 transition-all duration-150 min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-lg mx-1 ${
                isActive
                  ? 'text-indigo-400 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  className={`w-5 h-5 transition-transform duration-150 ${
                    isActive ? 'text-indigo-400 scale-105' : 'text-slate-400'
                  }`}
                />
                {isActive && (
                  <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-4 h-0.5 bg-gradient-to-r from-indigo-500 to-cyan-400 rounded-full" />
                )}
              </div>
              <span className="text-[11px] mt-1.5 tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
