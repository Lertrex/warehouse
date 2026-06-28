import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { reportsApi, inventoryApi, productsApi, stockAlertsApi, type StockAlert, type StockItem, type Product } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const MONTH_NAMES = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];

function getLast6Months() {
  const now = new Date();
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    return { label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`, month: d.getMonth(), year: d.getFullYear(), revenue: 0, orders: 0 };
  });
}

export default function Reports() {
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [stockSearch, setStockSearch] = useState('');
  const [alerts, setAlerts] = useState<StockAlert[]>([]);
  const { user } = useAuth();
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'revenue'|'stock'|'alerts'>('revenue');
  const [alertSearch, setAlertSearch] = useState('');
  const [alertSeverity, setAlertSeverity] = useState<'all' | 'LOW' | 'OUT'>('all');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [snaps, al, stock, prods] = await Promise.all([
          reportsApi.getSnapshots().catch(() => []),
          stockAlertsApi.getAll(true).catch(() => []),
          inventoryApi.getStock(),
          productsApi.getAll({ pageSize: 9999, activeOnly: false }).then(r => r.items),
        ]);
        setSnapshots(Array.isArray(snaps) ? snaps : []);
        setAlerts(Array.isArray(al) ? al : []);
        setStockItems(stock);
        setProducts(prods);
      } catch { toast.error('Ошибка загрузки отчётов'); }
      finally { setLoading(false); }
    };
    load();
  }, []);

  // Build monthly revenue from snapshots
  const months = getLast6Months();
  snapshots.forEach((s: any) => {
    const d = s.Data ?? s.data;
    const rev = d?.TotalRevenue ?? d?.totalRevenue ?? 0;
    const orders = d?.DeliveredOrders ?? d?.deliveredOrders ?? 0;
    if (!rev) return;
    const dt = new Date(s.GeneratedAt ?? s.generatedAt ?? Date.now());
    const idx = months.findIndex(m => m.month === dt.getMonth() && m.year === dt.getFullYear());
    if (idx !== -1) {
      months[idx].revenue = Math.max(months[idx].revenue, rev);
      months[idx].orders = Math.max(months[idx].orders, orders);
    }
  });
  const maxRev = Math.max(...months.map(m => m.revenue), 1);
  const isIgnored = (s: StockItem) => alerts.some(
    a => a.productId === s.productId && a.warehouseId === s.warehouseId && a.ignored);

  const fmtMoney = (n: number) => n.toLocaleString('ru', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });

  // Export stock to CSV
  const exportStockCsv = () => {
    const prodMap = Object.fromEntries(products.map(p => [p.id, p]));
    const rows = [
      ['Товар', 'SKU', 'Склад', 'Остаток', 'Резерв', 'Доступно', 'Мин.порог', 'Статус'],
      ...stockItems.map(s => {
        const p = prodMap[s.productId];
        return [
          p?.name ?? s.productId,
          p?.sku ?? '',
          s.warehouseName,
          s.quantity,
          s.reservedQty,
          s.availableQty,
          s.minThreshold,
          s.isLow && !isIgnored(s) ? 'Низкий остаток' : s.isLow ? 'Скрыто (низкий)' : 'В норме',
        ];
      })
    ];
    const csv = rows.map(r => r.map(String).map(v => `"${v.toString().replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `остатки_${new Date().toISOString().slice(0,10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
    toast.success('Остатки выгружены в CSV');
  };

  const cls = {
    card: 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6',
    th: 'px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider',
    td: 'px-4 py-3 text-sm text-slate-700 dark:text-slate-200',
  };

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Отчёты</h1>
        <div className="flex gap-2">
          <button onClick={exportStockCsv}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-medium rounded-xl">
            📥 Выгрузить остатки CSV
          </button>

        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
        {(['revenue', 'stock', 'alerts'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-all
              ${tab === t
                ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}`}
          >
            {{ revenue: '📈 Выручка', stock: '📦 Остатки', alerts: '⚠️ Тревоги' }[t]}
          </button>
        ))}
      </div>

      {/* Revenue chart */}
      {tab === 'revenue' && (
        <div className={cls.card}>
          <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100 mb-5">
            Динамика выручки — последние 6 месяцев
          </h2>
          {months.every(m => m.revenue === 0) ? (
            <div className="h-48 flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 text-sm gap-2">
              <p>Нет данных о выручке</p>
              <p className="text-xs">Нажмите «Сохранить снимок» после создания заказов</p>
            </div>
          ) : (
            <>
              <div className="flex items-end gap-3 h-48 mb-4">
                {months.map((m, i) => (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1">
                    <span className="text-xs text-slate-500 dark:text-slate-400 text-center">
                      {m.revenue > 0 ? fmtMoney(m.revenue).replace('₽','').trim() : ''}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className="w-full rounded-t-lg bg-indigo-500 dark:bg-indigo-600 transition-all min-h-0"
                        style={{ height: `${Math.max(m.revenue / maxRev * 100, m.revenue > 0 ? 3 : 0)}%` }}
                        title={fmtMoney(m.revenue)}
                      />
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{m.label.split(' ')[0]}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {months.filter(m => m.revenue > 0).map((m, i) => (
                  <div key={i} className="p-3 bg-slate-50 dark:bg-slate-700/50 rounded-xl">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{fmtMoney(m.revenue)}</p>
                    {m.orders > 0 && <p className="text-xs text-slate-400">{m.orders} заказов</p>}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Stock report */}
      {tab === 'stock' && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">Текущие остатки</h2>
            <input
              type="text"
              value={stockSearch}
              onChange={e => setStockSearch(e.target.value)}
              placeholder="🔎 Поиск по товару, SKU или складу..."
              className="flex-1 max-w-md px-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <span className="text-sm text-slate-500 dark:text-slate-400">
              {(() => {
                const q = stockSearch.trim().toLowerCase();
                const n = !q ? stockItems.length : stockItems.filter(s => {
                  const p = products.find(x => x.id === s.productId);
                  const name = (p?.name ?? s.productName ?? '').toLowerCase();
                  const sku  = (p?.sku  ?? s.productSku  ?? '').toLowerCase();
                  const wh   = (s.warehouseName ?? '').toLowerCase();
                  return name.includes(q) || sku.includes(q) || wh.includes(q);
                }).length;
                return `${n} позиций`;
              })()}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className={cls.th}>Товар</th>
                  <th className={cls.th}>SKU</th>
                  <th className={cls.th}>Склад</th>
                  <th className={cls.th}>Остаток</th>
                  <th className={cls.th}>Доступно</th>
                  <th className={cls.th}>Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {(() => {
                  const q = stockSearch.trim().toLowerCase();
                  const filtered = !q ? stockItems : stockItems.filter(s => {
                    const p = products.find(x => x.id === s.productId);
                    const name = (p?.name ?? s.productName ?? '').toLowerCase();
                    const sku  = (p?.sku  ?? s.productSku  ?? '').toLowerCase();
                    const wh   = (s.warehouseName ?? '').toLowerCase();
                    return name.includes(q) || sku.includes(q) || wh.includes(q);
                  });
                  if (filtered.length === 0) {
                    return (
                      <tr><td colSpan={6} className="text-center py-10 text-slate-400">
                        {q ? 'Ничего не найдено' : 'Нет остатков'}
                      </td></tr>
                    );
                  }
                  return filtered.map(s => {
                    const p = products.find(x => x.id === s.productId);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                        <td className={cls.td}>{p?.name ?? s.productName ?? `ID: ${s.productId.slice(0,8)}`}</td>
                        <td className={cls.td + ' font-mono text-xs'}>{p?.sku ?? s.productSku ?? '—'}</td>
                        <td className={cls.td}>{s.warehouseName}</td>
                        <td className={cls.td + ' font-medium'}>{s.quantity}</td>
                        <td className={cls.td}>{s.availableQty}</td>
                        <td className={cls.td}>
                          {s.isLow && !isIgnored(s)
                            ? <span className="px-2 py-1 text-xs rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">⚠️ Низкий</span>
                            : s.isLow && isIgnored(s)
                            ? <span className="px-2 py-1 text-xs rounded-full bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">🔕 Скрыто</span>
                            : <span className="px-2 py-1 text-xs rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">✓ Норма</span>
                          }
                        </td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Alerts */}
      {tab === 'alerts' && (
        <div className={cls.card}>
          <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100 mb-4">
            Тревоги по запасам
          </h2>
          {alerts.filter(a => !a.ignored).length === 0 ? (
            <div className="text-center py-10 text-slate-400 dark:text-slate-500">
              <p className="text-2xl mb-2">✅</p>
              <p>Критических остатков нет</p>
            </div>
          ) : (
            <div className="space-y-2">
              {alerts.filter(a => !a.ignored).map((a) => {
                const p = products.find(x => x.id === a.productId);
                return (
                  <div key={a.id} className="flex items-center justify-between p-3 bg-red-50 dark:bg-red-900/20 rounded-xl">
                    <div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                        {p?.name ?? a.productName ?? `ID: ${a.productId.slice(0,12)}`}
                      </p>
                      {(p?.sku ?? a.productSku) && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {p?.sku ?? a.productSku}
                        </p>
                      )}
                      <p className="text-xs text-slate-400 mt-0.5">🏭 {a.warehouseName ?? '—'}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-red-600 dark:text-red-400">
                        {a.quantity} / {a.minThreshold} мин.
                      </p>
                      <p className="text-xs text-slate-400">{new Date(a.occurredAt).toLocaleDateString('ru')}</p>
                      <button onClick={async () => {
                        await stockAlertsApi.ignore(a.id, user?.username);
                        setAlerts(prev => prev.map(x => x.id === a.id ? {...x, ignored: true} : x));
                        }} className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 mt-1">
                        🔕 Скрыть
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {/* Скрытые */}
          {alerts.filter(a => a.ignored).length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-700">
              <p className="text-xs text-slate-400 dark:text-slate-500 mb-2">
                Скрытые уведомления ({alerts.filter(a => a.ignored).length}):
              </p>
              <div className="space-y-1">
                {alerts.filter(a => a.ignored).map(a => {
                  const p = products.find(x => x.id === a.productId);
                  return (
                    <div key={a.id} className="flex items-center justify-between p-2 bg-slate-50 dark:bg-slate-700/30 rounded-lg">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {p?.name ?? a.productId.slice(0,8)} · {a.warehouseName ?? '—'}
                      </span>
                      <button onClick={async () => {
                        await stockAlertsApi.unignore(a.id, user?.username);
                        setAlerts(prev => prev.map(x => x.id === a.id ? {...x, ignored: false} : x));
                        }} className="text-xs text-indigo-500 hover:underline ml-2">
                        🔔 Включить
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
