import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { inventoryApi, productsApi, stockAlertsApi, type StockAlert, type StockItem, type StockMovement, type Product, type Warehouse } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const cls = {
  card: 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700',
  input: 'w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500',
  label: 'block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5',
  th: 'px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider',
  td: 'px-4 py-3 text-sm text-slate-700 dark:text-slate-200',
  primaryBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-medium rounded-xl transition-all disabled:opacity-50',
  ghostBtn: 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-2 text-sm rounded-xl transition-all',
};

//  Adjust Modal 
function AdjustModal({ warehouses, products, onClose, onSaved }: {
  warehouses: Warehouse[];
  products: Product[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!warehouseId || !productId) { toast.error('Выберите склад и товар'); return; }
    setSaving(true);
    try {
      await inventoryApi.adjust(productId, {
        warehouseId, quantity: qty,
        note: note || undefined,
        createdBy: user?.username,
      });
      toast.success('Остаток скорректирован');
      onSaved();
    } catch (e: any) { toast.error(e.message ?? 'Ошибка'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md mt-16 border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-700">
          <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">Корректировка остатка</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xl">✕</button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className={cls.label}>Склад *</label>
            <select value={warehouseId} onChange={e => setWarehouseId(e.target.value)} className={cls.input}>
              <option value="">— Выберите —</option>
              {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
          <div>
            <label className={cls.label}>Товар *</label>
            <select value={productId} onChange={e => setProductId(e.target.value)} className={cls.input}>
              <option value="">— Выберите —</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
            </select>
          </div>
          <div>
            <label className={cls.label}>Изменение количества</label>
            <input type="number" className={cls.input} value={qty}
              onChange={e => setQty(Number(e.target.value))}
              placeholder="Положительное — приход, отрицательное — списание" />
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
              Например: +50 добавит 50 единиц, -10 спишет 10
            </p>
          </div>
          <div>
            <label className={cls.label}>Примечание</label>
            <input className={cls.input} value={note} onChange={e => setNote(e.target.value)} placeholder="Необязательно" />
          </div>
          <div className="flex gap-2 pt-2">
            <button onClick={handleSave} disabled={saving} className={cls.primaryBtn + ' flex-1'}>
              {saving ? 'Сохранение...' : 'Применить'}
            </button>
            <button onClick={onClose} className={cls.ghostBtn}>Отмена</button>
          </div>
        </div>
      </div>
    </div>
  );
}

//  Transfer Modal 
function TransferModal({ warehouses, products, user, onClose, onSaved }: {
  warehouses: Warehouse[];
  products: Product[];
  user: any;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [fromId, setFromId] = useState(warehouses[0]?.id ?? '');
  const [toId, setToId] = useState(warehouses[1]?.id ?? '');
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!fromId || !toId || !productId) { toast.error('Заполните все поля'); return; }
    if (fromId === toId) { toast.error('Нельзя перемещать на тот же склад'); return; }
    if (qty <= 0) { toast.error('Количество должно быть > 0'); return; }
    setSaving(true);
    try {
      await inventoryApi.transfer(productId, {
        fromWarehouseId: fromId, toWarehouseId: toId,
        quantity: qty, note: note || undefined,
        createdBy: user?.username,
      });
      toast.success('Перемещение выполнено');
      onSaved();
    } catch (e: any) { toast.error(e.message ?? 'Ошибка'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md mt-16 border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-700">
          <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">Перемещение между складами</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xl">✕</button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className={cls.label}>Товар *</label>
            <select value={productId} onChange={e => setProductId(e.target.value)} className={cls.input}>
              <option value="">— Выберите —</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={cls.label}>Откуда *</label>
              <select value={fromId} onChange={e => setFromId(e.target.value)} className={cls.input}>
                {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className={cls.label}>Куда *</label>
              <select value={toId} onChange={e => setToId(e.target.value)} className={cls.input}>
                {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={cls.label}>Количество *</label>
            <input type="number" min={1} className={cls.input} value={qty}
              onChange={e => setQty(Number(e.target.value))} />
          </div>
          <div>
            <label className={cls.label}>Примечание</label>
            <input className={cls.input} value={note} onChange={e => setNote(e.target.value)} placeholder="Необязательно" />
          </div>
          <div className="flex gap-2 pt-2">
            <button onClick={handleSave} disabled={saving} className={cls.primaryBtn + ' flex-1'}>
              {saving ? 'Перемещение...' : 'Переместить'}
            </button>
            <button onClick={onClose} className={cls.ghostBtn}>Отмена</button>
          </div>
        </div>
      </div>
    </div>
  );
}

//  Main Inventory Page 
export default function Inventory() {
  const { user } = useAuth();
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [stockAlerts, setStockAlerts] = useState<StockAlert[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [filterWh, setFilterWh] = useState('');
  const [filterLow, setFilterLow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [showAdjust, setShowAdjust] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [movSearch, setMovSearch] = useState('');
  const [movType, setMovType] = useState<'all' | 'IN' | 'OUT' | 'TRANSFER' | 'ADJUSTMENT'>('all');
  const [movWarehouse, setMovWarehouse] = useState<string>('all');

  const filteredMovements = movements.filter(m => {
    if (movType !== 'all' && m.movementType !== movType) return false;
    if (movWarehouse !== 'all' && m.warehouseId !== movWarehouse) return false;
    if (movSearch.trim()) {
      const q = movSearch.toLowerCase();
      const p = products.find(pp => pp.id === m.productId);
      const w = warehouses.find(ww => ww.id === m.warehouseId);
      const hay = `${p?.name ?? ''} ${p?.sku ?? ''} ${w?.name ?? ''} ${m.note ?? ''} ${m.createdBy ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const loadStock = useCallback(async () => {
    setLoading(true);
    try {
      const items = await inventoryApi.getStock({
        warehouseId: filterWh || undefined,
        lowOnly: filterLow || undefined,
      });
      setStockItems(items);
    } catch { toast.error('Ошибка загрузки остатков'); }
    finally { setLoading(false); }
  }, [filterWh, filterLow]);

  const loadMovements = useCallback(async () => {
    try {
      const m = await inventoryApi.getMovements({ limit: 100 });
      setMovements(m);
    } catch {}
  }, []);

  useEffect(() => {
    inventoryApi.getWarehouses().then(setWarehouses).catch(() => {});
    productsApi.getAll({ pageSize: 9999, activeOnly: false }).then(r => setProducts(r.items)).catch(() => {});
    stockAlertsApi.getAll(true).then(setStockAlerts).catch(() => {});
  }, []);

  useEffect(() => { loadStock(); }, [loadStock]);
  useEffect(() => { if (tab === 'movements') loadMovements(); }, [tab, loadMovements]);

  const productMap = Object.fromEntries(products.map(p => [p.id, p]));

  const isIgnored = (s: StockItem) => stockAlerts.some(
    a => a.productId === s.productId && a.warehouseId === s.warehouseId && a.ignored);

  const searchLower = movSearch.trim().toLowerCase();
  const filteredStock = !searchLower ? stockItems : stockItems.filter(s => {
    const p = productMap[s.productId];
    const name = (p?.name ?? s.productName ?? '').toLowerCase();
    const sku  = (p?.sku  ?? s.productSku  ?? '').toLowerCase();
    const wh   = (s.warehouseName ?? '').toLowerCase();
    return name.includes(searchLower) || sku.includes(searchLower) || wh.includes(searchLower);
  });

  const lowCount = filteredStock.filter(s => s.isLow && !isIgnored(s)).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Остатки</h1>
          {lowCount > 0 && (
            <span className="px-2.5 py-1 text-xs bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 rounded-full font-medium">
              ⚠️ {lowCount} критических
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowTransfer(true)}
            className="bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 text-sm font-medium rounded-xl">
            🔄 Переместить
          </button>
          <button onClick={() => setShowAdjust(true)} className={cls.primaryBtn}>
            ✏️ Корректировка
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
        {(['stock', 'movements'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-all
              ${tab === t
                ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}`}
          >
            {t === 'stock' ? '📦 Остатки' : '📋 Движения'}
          </button>
        ))}
      </div>

      {/* Filters (stock tab) */}
      {tab === 'stock' && (
        <div className={`${cls.card} p-4 flex flex-wrap gap-3 items-center`}>
          <input
            type="text"
            value={movSearch}
            onChange={e => setMovSearch(e.target.value)}
            placeholder="🔎 Поиск по названию или SKU..."
            className="flex-1 min-w-[220px] px-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <select
            value={filterWh}
            onChange={e => setFilterWh(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
          >
            <option value="">Все склады</option>
            {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={filterLow}
              onChange={e => setFilterLow(e.target.checked)}
              className="w-4 h-4 rounded text-red-600"
            />
            Только критические
          </label>
          {movSearch && (
            <button
              onClick={() => setMovSearch('')}
              className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
            >Сбросить</button>
          )}
        </div>
      )}

      {/* Stock Table */}
      {tab === 'stock' && (
        <div className={cls.card}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className={cls.th}>Товар</th>
                  <th className={cls.th}>SKU</th>
                  <th className={cls.th}>Склад</th>
                  <th className={cls.th}>Остаток</th>
                  <th className={cls.th}>Резерв</th>
                  <th className={cls.th}>Доступно</th>
                  <th className={cls.th}>Мин.</th>
                  <th className={cls.th}>Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {loading ? (
                    <tr><td colSpan={8} className="text-center py-10 text-slate-400">Загрузка...</td></tr>
                  ) : filteredStock.length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-10 text-slate-400">
                      {movSearch ? 'Ничего не найдено' : 'Нет данных об остатках'}
                    </td></tr>
                  ) : filteredStock.map(s => {
                  const p = productMap[s.productId];
                  const productName = p?.name ?? s.productName ?? `ID: ${s.productId.slice(0,8)}`;
                  const productSku  = p?.sku  ?? s.productSku  ?? null;
                  return (
                    <tr key={s.id} className={`hover:bg-slate-50 dark:hover:bg-slate-700/30 ${s.isLow && !isIgnored(s) ? 'bg-red-50/50 dark:bg-red-900/10' : ''}`}>
                      <td className={cls.td}>
                        <p className="font-medium text-slate-800 dark:text-slate-100">{productName}</p>
                      </td>
                      <td className={cls.td + ' font-mono text-xs'}>{productSku ?? '—'}</td>
                      <td className={cls.td}>{s.warehouseName}</td>
                      <td className={cls.td + ' font-bold text-slate-800 dark:text-slate-100'}>{s.quantity}</td>
                      <td className={cls.td + ' text-slate-500 dark:text-slate-400'}>{s.reservedQty}</td>
                      <td className={cls.td}>{s.availableQty}</td>
                      <td className={cls.td + ' text-slate-500 dark:text-slate-400'}>{s.minThreshold}</td>
                      <td className={cls.td}>
                        {s.isLow && !isIgnored(s)
                          ? <span className="px-2 py-1 text-xs rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 font-medium">⚠️ Низкий</span>
                          : s.isLow && isIgnored(s)
                          ? <span className="px-2 py-1 text-xs rounded-full bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">🔕 Скрыто</span>
                          : <span className="px-2 py-1 text-xs rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">✓ Норма</span>
                        }
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Movements Table */}
      {tab === 'movements' && (
        <div className={cls.card}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className={cls.th}>Тип</th>
                  <th className={cls.th}>Товар</th>
                  <th className={cls.th}>Склад</th>
                  <th className={cls.th}>Количество</th>
                  <th className={cls.th}>Кем</th>
                  <th className={cls.th}>Примечание</th>
                  <th className={cls.th}>Дата</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {filteredMovements.length === 0 ? (
                  <tr><td colSpan={7} className="text-center py-10 text-slate-400">Нет движений</td></tr>
                ) : filteredMovements.map(m => {
                  const p = productMap[m.productId];
                  const movName = p?.name ?? m.productName ?? `ID: ${m.productId.slice(0,8)}`;
                  const movSku  = p?.sku  ?? m.productSku  ?? null;
                  const isIn = m.movementType === 'IN' || m.quantity > 0;
                  return (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                      <td className={cls.td}>
                        <span className={`px-2 py-1 text-xs rounded-full font-medium
                          ${isIn
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'}`}>
                          {isIn ? '↑ Приход' : '↓ Расход'}
                        </span>
                      </td>
                      <td className={cls.td}>
                        <p>{movName}</p>
                        {movSku && <p className="text-xs text-slate-400 font-mono">{movSku}</p>}
                      </td>
                      <td className={cls.td}>{m.warehouseName ?? warehouses.find(w => w.id === m.warehouseId)?.name ?? '—'}</td>
                      <td className={cls.td}>
                        <span className={`font-bold ${isIn ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                          {isIn ? '+' : ''}{m.quantity}
                        </span>
                      </td>
                      <td className={cls.td + ' text-slate-500 dark:text-slate-400'}>{m.createdBy ?? '—'}</td>
                      <td className={cls.td + ' text-slate-500 dark:text-slate-400 max-w-xs truncate'}>{m.note ?? '—'}</td>
                      <td className={cls.td + ' text-xs text-slate-400'}>{new Date(m.createdAt).toLocaleString('ru')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showAdjust && (
        <AdjustModal warehouses={warehouses} products={products}
          onClose={() => setShowAdjust(false)}
          onSaved={() => { loadStock(); setShowAdjust(false); }} />
      )}
      {showTransfer && (
        <TransferModal warehouses={warehouses} products={products} user={user}
          onClose={() => setShowTransfer(false)}
          onSaved={() => { loadStock(); setShowTransfer(false); }} />
      )}
    </div>
  );
}
