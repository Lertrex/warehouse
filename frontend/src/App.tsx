import { useState, useEffect, Component, type ReactNode } from 'react';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { settingsApi } from './services/api';
import Layout from './components/Layout/Layout';
import LoginPage from './components/Auth/LoginPage';
import Dashboard from './components/Dashboard/Dashboard';
import Products from './components/Products/Products';
import Inventory from './components/Inventory/Inventory';
import Orders from './components/Orders/Orders';
import Reports from './components/Reports/Reports';
import AdminPage from './components/Admin/AdminPage';
import SettingsPage from './components/Settings/SettingsPage';

class ErrorBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: any) {
    console.error('[ErrorBoundary]', error, info);
  }
  render() {
    if (this.state.error) {
      return this.props.fallback ?? (
        <div className="p-8 text-center">
          <p className="text-red-500 font-medium mb-2">Ошибка при загрузке</p>
          <p className="text-sm text-slate-500">{this.state.error.message}</p>
          <button
            className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm"
            onClick={() => this.setState({ error: null })}
          >Попробовать снова</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppContent() {
  const { user, loading } = useAuth();
  const [section, setSection] = useState('dashboard');

  useEffect(() => {
    if (user) {
      settingsApi.get('company_name')
        .then(s => { if (s?.value) document.title = s.value + ' — Складской учёт'; })
        .catch(() => {});
    } else {
      document.title = 'WarehouseMS — Система складского учёта';
    }
  }, [user]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
        <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) return <LoginPage />;

  const renderSection = () => {
    switch (section) {
      case 'dashboard': return <Dashboard />;
      case 'products':  return <Products />;
      case 'inventory': return (user.role === 'Admin' || user.role === 'Warehouse') ? <Inventory /> : <Dashboard />;
      case 'orders':    return (user.role === 'Admin' || user.role === 'Manager')   ? <Orders />    : <Dashboard />;
      case 'reports':   return (user.role === 'Admin' || user.role === 'Manager')   ? <Reports />   : <Dashboard />;
      case 'admin':     return user.role === 'Admin' ? <AdminPage />    : <Dashboard />;
      case 'settings':  return user.role === 'Admin' ? <SettingsPage /> : <Dashboard />;
      default:          return <Dashboard />;
    }
  };

  return (
    <Layout section={section} onNav={setSection}>
      <ErrorBoundary key={section}>
        {renderSection()}
      </ErrorBoundary>
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Toaster position="top-right" toastOptions={{
        duration: 4000,
        style: { borderRadius: '12px', fontSize: '14px' }
      }} />
      <AppContent />
    </AuthProvider>
  );
}