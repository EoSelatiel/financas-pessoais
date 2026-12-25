import {
  ArrowLeftRight,
  Home,
  MoreHorizontal,
  TrendingUp,
  Users,
} from 'lucide-react';

export type NavTab = 'home' | 'transactions' | 'investments' | 'debts' | 'more';

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Início', icon: Home },
  { id: 'transactions', label: 'Lançamentos', icon: ArrowLeftRight },
  { id: 'investments', label: 'Investimentos', icon: TrendingUp },
  { id: 'debts', label: 'Dívidas', icon: Users },
  { id: 'more', label: 'Mais', icon: MoreHorizontal },
];

interface NavigationProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
}

export function Navigation({ activeTab, onSelect }: NavigationProps) {
  return (
    <>
      <aside className="desktop-sidebar" aria-label="Navegação principal">
        <div className="brand-mark">
          <div className="brand-icon">R$</div>
          <div className="brand-text">
            <strong>Finanças Pessoais</strong>
            <span>100% local e offline</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nav-item-desktop ${activeTab === id ? 'active' : ''}`}
              onClick={() => onSelect(id)}
              aria-current={activeTab === id ? 'page' : undefined}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          Seus dados ficam salvos apenas neste aparelho (IndexedDB). Faça backup mensal na aba <strong>Mais</strong>.
        </div>
      </aside>

      <nav className="mobile-bottom-nav" aria-label="Navegação inferior">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={`nav-item-mobile ${activeTab === id ? 'active' : ''}`}
            onClick={() => onSelect(id)}
            aria-current={activeTab === id ? 'page' : undefined}
          >
            <span className="nav-icon-wrap">
              <Icon size={18} />
            </span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
