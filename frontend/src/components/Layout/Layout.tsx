import { useState, useEffect } from 'react';
import { settingsApi } from '../../services/api';
import { useAuth, ROLE_LABELS, ROLE_COLORS } from '../../context/AuthContext';

interface NavItem { label: string; icon: string; section: string; roles?: string[]; }

const NAV: NavItem[] = [
  { label: 'Дашборд', icon: '📊', section: 'dashboard' },
  { label: 'Товары', icon: '📦', section: 'products' },
  { label: 'Остатки', icon: '🏪', section: 'inventory',  roles: ['Admin','Warehouse'] },
  { label: 'Заказы', icon: '📋', section: 'orders',     roles: ['Admin','Manager'] },
  { label: 'Отчёты', icon: '📈', section: 'reports',    roles: ['Admin','Manager'] },
  { label: 'Администрирование', icon: '⚙️', section: 'admin',  roles: ['Admin'] },
  { label: 'Настройки', icon: '🔧', section: 'settings',   roles: ['Admin'] },
];

export default function Layout({
  section, onNav, children
}: { section: string; onNav: (s: string) => void; children: React.ReactNode }) {
  const { user, logout, isAdmin, darkMode, toggleDark } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [companyName, setCompanyName] = useState('WarehouseMS');

  useEffect(() => {
    settingsApi.get('company_name')
      .then(s => { if (s?.value) setCompanyName(s.value); })
      .catch(() => {});
  }, []);

  const visible = NAV.filter(n => !n.roles || n.roles.includes(user?.role ?? ''));

  const NavLink = ({ item }: { item: NavItem }) => (
    <button
      onClick={() => { onNav(item.section); setMobileOpen(false); }}
      className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all
        ${section === item.section
          ? 'bg-indigo-600 text-white shadow-md'
          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60'}`}
    >
      <span>{item.icon}</span>
      <span>{item.label}</span>
    </button>
  );

  const Sidebar = () => (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="px-5 py-5 border-b border-slate-200 dark:border-slate-700">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-indigo-600 rounded-xl flex items-center justify-center text-white text-lg">🏭</div>
          <div>
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{companyName}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Складской учёт</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {visible.map(item => <NavLink key={item.section} item={item} />)}
      </nav>

      {/* Footer */}
      <div className="px-3 py-4 border-t border-slate-200 dark:border-slate-700 space-y-2">
        {/* Dark mode toggle */}
        <button
          onClick={toggleDark}
          className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium
            text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-all"
        >
          <span>{darkMode ? '☀️' : '🌙'}</span>
          <span>{darkMode ? 'Светлая тема' : 'Тёмная тема'}</span>
        </button>

        {/* User info */}
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-700/50 rounded-xl">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{user?.fullName}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">@{user?.username}</p>
          <span className={`inline-block mt-1.5 text-xs px-2 py-0.5 rounded-full font-medium ${ROLE_COLORS[user?.role as keyof typeof ROLE_COLORS ?? 'Manager']}`}>
            {ROLE_LABELS[user?.role as keyof typeof ROLE_LABELS ?? 'Manager']}
          </span>
        </div>

        <button
          onClick={logout}
          className="w-full flex items-center gap-3 px-4 py-2 rounded-xl text-sm font-medium
            text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all"
        >
          <span>🚪</span> Выйти
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-slate-900 overflow-hidden">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex w-64 bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 flex-col flex-shrink-0">
        <Sidebar />
      </aside>

      {/* Mobile sidebar overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 bg-white dark:bg-slate-800 flex flex-col">
            <Sidebar />
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar (mobile) */}
        <header className="lg:hidden flex items-center justify-between px-4 py-3
          bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
          <button onClick={() => setMobileOpen(true)} className="text-slate-600 dark:text-slate-300 text-xl">☰</button>
          <span className="font-bold text-slate-800 dark:text-slate-100">{companyName}</span>
          <button onClick={toggleDark} className="text-slate-600 dark:text-slate-300">
            {darkMode ? '☀️' : '🌙'}
          </button>
        </header>

        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
