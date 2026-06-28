import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { reportsApi, productsApi, settingsApi, stockAlertsApi, type DashboardMetrics, type StockAlert, type Product } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const MONTH_NAMES = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];

function buildMonthlyData(snapshots: any[]) {
  const now = new Date();
  const months: { label: string; month: number; year: number; revenue: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`, month: d.getMonth(), year: d.getFullYear(), revenue: 0 });
  }
  if (snapshots?.length) {
    snapshots.forEach((s: any) => {
      const d = s.Data ?? s.data;
      const rev = d?.TotalRevenue ?? d?.totalRevenue ?? 0;
      if (!rev) return;
      const dt = new Date(s.GeneratedAt ?? s.generatedAt ?? Date.now());
      const idx = months.findIndex(m => m.month === dt.getMonth() && m.year === dt.getFullYear());
      if (idx !== -1) months[idx].revenue = Math.max(months[idx].revenue, rev);
    });
  }
  return months;
}

export default function Dashboard() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const { user } = useAuth();
  const [alerts, setAlerts] = useState<StockAlert[]>([]);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAlerts = useCallback(async () => {
    try {
      const a = await stockAlertsApi.getAll(true); // загружаем все включая скрытые
      setAlerts(Array.isArray(a) ? a : []);
    } catch {}
  }, []);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [m, snaps, prods] = await Promise.all([
          reportsApi.getDashboard(),
          reportsApi.getSnapshots().catch(() => []),
          productsApi.getAll({ pageSize: 9999, activeOnly: false }).then(r => r.items).catch(() => []),
        ]);
        setMetrics(m);
        setSnapshots(Array.isArray(snaps) ? snaps : []);
        setProducts(prods);
      } catch { toast.error('Ошибка загрузки дашборда'); }
      finally { setLoading(false); }
    };
    load();
    loadAlerts();
    // Обновляем алерты каждые 30 секунд
    const interval = setInterval(loadAlerts, 30_000);
    return () => clearInterval(interval);
  }, [loadAlerts]);

  const handleIgnore = async (alert: StockAlert) => {
    try {
      await stockAlertsApi.ignore(alert.id, user?.username);
      toast.success('Уведомление отключено');
      loadAlerts();
    } catch { toast.error('Ошибка'); }
  };

  const handleUnignore = async (alert: StockAlert) => {
    try {
      await stockAlertsApi.unignore(alert.id, user?.username);
      toast.success('Уведомление включено');
      loadAlerts();
    } catch { toast.error('Ошибка'); }
  };

  const monthlyData = buildMonthlyData(snapshots);
  const maxRev = Math.max(...monthlyData.map(m => m.revenue), 1);
  const fmtMoney = (n: number) => n.toLocaleString('ru', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });

  const cls = {
    card: 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6',
    statCard: 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5',
  };

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  const stats = [
    { label: 'Всего заказов', value: metrics?.totalOrders ?? 0,    icon: '📋', color: 'text-indigo-600 dark:text-indigo-400' },
    { label: 'Доставлено', value: metrics?.deliveredOrders ?? 0, icon: '✅', color: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Отменено', value: metrics?.cancelledOrders ?? 0, icon: '❌', color: 'text-red-600 dark:text-red-400' },
    { label: 'Выручка (всего)', value: fmtMoney(metrics?.totalRevenue ?? 0), icon: '💰', color: 'text-amber-600 dark:text-amber-400', isStr: true },
  ];

  // Фильтруем алерты: только активные товары, не проигнорированные
  const activeAlerts = alerts.filter(a => {
    const prod = products.find(x => x.id === a.productId);
    return (!prod || prod.isActive) && !a.ignored;
  });

  const ignoredAlerts = alerts.filter(a => a.ignored);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Дашборд</h1>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map(s => (
          <div key={s.label} className={cls.statCard}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">{s.label}</p>
              <span className="text-xl">{s.icon}</span>
            </div>
            <p className={`text-2xl font-bold ${s.color}`}>
              {s.isStr ? s.value : (s.value as number).toLocaleString('ru')}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Revenue chart */}
        <div className={cls.card}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">Оборот по месяцам</h2>
            <span className="text-xs text-slate-400 dark:text-slate-500">последние 6 мес.</span>
          </div>
          {monthlyData.every(m => m.revenue === 0) ? (
            <div className="h-40 flex items-center justify-center text-slate-400 dark:text-slate-500 text-sm text-center">
              <div>
                <p>Нет данных</p>
                <p className="text-xs mt-1">Снимки сохраняются автоматически раз в 30 минут</p>
              </div>
            </div>
          ) : (
            <div className="flex items-end gap-2 h-40">
              {monthlyData.map((m, i) => (
                <div key={i} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {m.revenue > 0 ? (m.revenue / 1000).toFixed(0) + 'k' : ''}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div className="w-full rounded-t-lg bg-indigo-500 dark:bg-indigo-600 transition-all"
                      style={{ height: `${Math.max((m.revenue / maxRev) * 100, m.revenue > 0 ? 4 : 0)}%` }} />
                  </div>
                  <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap">{m.label.split(' ')[0]}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Alerts */}
        <div className={cls.card}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">
              ⚠️ Критический остаток
            </h2>
            {ignoredAlerts.length > 0 && (
              <span className="text-xs text-slate-400 dark:text-slate-500">{ignoredAlerts.length} скрыто</span>
            )}
          </div>

          {activeAlerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-slate-400 dark:text-slate-500 text-sm gap-2">
              <span>✅ Нет тревог</span>
              {ignoredAlerts.length > 0 && (
                <button onClick={() => setAlerts(a => a.map(x => x.ignored ? {...x, _show: true} as any : x))}
                  className="text-xs text-indigo-500 hover:underline">
                  Показать скрытые ({ignoredAlerts.length})
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {activeAlerts.map((a) => {
                const prod = products.find(x => x.id === a.productId);
                return (
                  <div key={a.id} className="flex items-start justify-between p-2 bg-red-50 dark:bg-red-900/20 rounded-xl gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                        {prod?.name ?? a.productId.slice(0, 8)}
                      </p>
                      {prod?.sku && <p className="text-xs text-slate-400 font-mono">{prod.sku}</p>}
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        🏭 {a.warehouseName ?? '—'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 flex-shrink-0">
                      <span className="text-xs font-bold text-red-600 dark:text-red-400 whitespace-nowrap">
                        {a.quantity} / {a.minThreshold} мин.
                      </span>
                      <button onClick={() => handleIgnore(a)}
                        className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 whitespace-nowrap">
                        🔕 Скрыть
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Ignored alerts section */}
          {ignoredAlerts.length > 0 && (
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700">
              <p className="text-xs text-slate-400 dark:text-slate-500 mb-2">Скрытые уведомления:</p>
              <div className="space-y-1">
                {ignoredAlerts.map(a => {
                  const prod = products.find(x => x.id === a.productId);
                  return (
                    <div key={a.id} className="flex items-center justify-between p-1.5 bg-slate-50 dark:bg-slate-700/30 rounded-lg">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {prod?.name ?? a.productId.slice(0,8)} · {a.warehouseName ?? '—'}
                        </p>
                      </div>
                      <button onClick={() => handleUnignore(a)}
                        className="text-xs text-indigo-500 hover:underline flex-shrink-0 ml-2">
                        🔔 Включить
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Top products */}
      {metrics?.topProducts && metrics.topProducts.length > 0 && (
        <div className={cls.card}>
          <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100 mb-4">🏆 Топ товаров</h2>
          <div className="space-y-2">
            {metrics.topProducts.slice(0, 5).map((p, i) => {
              const prod = products.find(x => x.id === p.productId);
              return (
                <div key={i} className="flex items-center gap-3">
                  <span className="w-6 text-xs font-bold text-slate-400">{i + 1}.</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-slate-700 dark:text-slate-200 truncate">{prod?.name ?? p.productId.slice(0, 12)}</p>
                    {prod?.sku && <p className="text-xs text-slate-400 font-mono">{prod.sku}</p>}
                  </div>
                  <span className="text-sm font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">{p.totalQuantity} шт.</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
