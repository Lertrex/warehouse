import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { ordersApi, inventoryApi, settingsApi, productsApi, type Order, type StockItem, type Warehouse } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Черновик', CONFIRMED: 'Подтверждён', DELIVERED: 'Доставлен', CANCELLED: 'Отменён',
};
const STATUS_COLORS: Record<string, string> = {
  DRAFT:     'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  CONFIRMED: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  DELIVERED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  CANCELLED: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};
const TYPE_LABELS: Record<string, string> = {
  INCOMING: 'Приход', OUTGOING: 'Расход',
};

interface OrderFormItem {
  productId: string;
  productSku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}

interface StockProductEntry {
  productId: string;
  productName?: string;
  productSku?: string;
  quantity: number;
  unitPrice?: number;
}

const fmtDate = (s?: string | null) => s ? new Date(s).toLocaleString('ru') : null;
const fmtMoney = (n: number) => n.toLocaleString('ru', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });

export default function Orders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterWh, setFilterWh] = useState('');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stockMap, setStockMap] = useState<Record<string, StockProductEntry[]>>({});
  const [companyName, setCompanyName] = useState('Моя компания');
  const [selected, setSelected] = useState<Order | null>(null);
  const [showForm, setShowForm] = useState(false);

  const PAGE_SIZE = 20;

  useEffect(() => {
    inventoryApi.getWarehouses().then(setWarehouses).catch(() => {});
    settingsApi.get('company_name').then(s => setCompanyName(s.value || 'Моя компания')).catch(() => {});
  }, []);

  // Load stock warehouse when form opens
  const loadStockForWarehouse = useCallback(async (warehouseId: string) => {
    if (stockMap[warehouseId]) return;
    try {
      const items = await inventoryApi.getStock({ warehouseId });
      setStockMap(prev => ({
        ...prev,
        [warehouseId]: items.map(si => ({
          productId: si.productId,
          quantity: si.quantity,
        }))
      }));
    } catch {}
  }, [stockMap]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await ordersApi.getAll({
        orderType: filterType || undefined,
        status: filterStatus || undefined,
        warehouseId: filterWh || undefined,
        page, pageSize: PAGE_SIZE,
      });
      setOrders(r.items ?? []);
      setTotal(r.totalCount ?? 0);
    } catch { toast.error('Ошибка загрузки заказов'); }
    finally { setLoading(false); }
  }, [page, filterType, filterStatus, filterWh]);

  useEffect(() => { load(); }, [load]);

  const handleConfirm = async (id: string) => {
    try {
      await ordersApi.confirm(id, user?.username);
      toast.success('Заказ подтверждён');
      load();
      if (selected?.id === id) {
        const updated = await ordersApi.getById(id);
        setSelected(updated);
      }
    } catch (e: any) { toast.error(e.message); }
  };
  const handleDeliver = async (id: string) => {
    try {
      await ordersApi.deliver(id, user?.username);
      toast.success('Заказ доставлен');
      load();
      if (selected?.id === id) {
        const updated = await ordersApi.getById(id);
        setSelected(updated);
      }
    } catch (e: any) { toast.error(e.message); }
  };
  const handleCancel = async (id: string) => {
    if (!confirm('Отменить заказ?')) return;
    try {
      await ordersApi.cancel(id, user?.username);
      toast.success('Заказ отменён');
      load();
      if (selected?.id === id) {
        const updated = await ordersApi.getById(id);
        setSelected(updated);
      }
    } catch (e: any) { toast.error(e.message); }
  };

  const cls = {
    card: 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700',
    input: 'px-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500',
    label: 'block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5',
    th: 'px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider',
    td: 'px-4 py-3 text-sm text-slate-700 dark:text-slate-200',
    primaryBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-medium rounded-xl transition-all disabled:opacity-50',
    ghostBtn: 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-1.5 text-sm rounded-lg transition-all',
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Заказы</h1>
        <button onClick={() => setShowForm(true)} className={cls.primaryBtn}>+ Создать заказ</button>
      </div>

      {/* Filters */}
      <div className={`${cls.card} p-4 flex flex-wrap gap-3`}>
        <select value={filterType} onChange={e => { setFilterType(e.target.value); setPage(1); }}
          className={cls.input}>
          <option value="">Все типы</option>
          {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setPage(1); }}
          className={cls.input}>
          <option value="">Все статусы</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={filterWh} onChange={e => { setFilterWh(e.target.value); setPage(1); }}
          className={cls.input}>
          <option value="">Все склады</option>
          {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </div>

      {/* Table */}
      <div className={cls.card}>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className={cls.th}>Номер</th>
                <th className={cls.th}>Тип</th>
                <th className={cls.th}>Статус</th>
                <th className={cls.th}>Контрагент</th>
                <th className={cls.th}>Склад</th>
                <th className={cls.th}>Сумма</th>
                <th className={cls.th}>Дата</th>
                <th className={cls.th}>Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {loading ? (
                <tr><td colSpan={8} className="text-center py-10 text-slate-400">Загрузка...</td></tr>
              ) : orders.length === 0 ? (
                <tr><td colSpan={8} className="text-center py-10 text-slate-400">Нет заказов</td></tr>
              ) : orders.map(o => {
                const wh = warehouses.find(w => w.id === o.warehouseId)?.name ?? o.warehouseId.slice(0,8);
                const counterpart = o.orderType === 'INCOMING' ? o.supplierName : o.customerName;
                return (
                  <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 cursor-pointer"
                    onClick={() => setSelected(o)}>
                    <td className={cls.td + ' font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400'}>
                      {o.orderNumber || '—'}
                    </td>
                    <td className={cls.td}>
                      <span className="text-xs font-medium">{TYPE_LABELS[o.orderType] ?? o.orderType}</span>
                    </td>
                    <td className={cls.td}>
                      <span className={`px-2 py-1 text-xs rounded-full font-medium ${STATUS_COLORS[o.status]}`}>
                        {STATUS_LABELS[o.status] ?? o.status}
                      </span>
                    </td>
                    <td className={cls.td}>{counterpart ?? '—'}</td>
                    <td className={cls.td}>{wh}</td>
                    <td className={cls.td}>{fmtMoney(o.totalAmount)}</td>
                    <td className={cls.td + ' text-xs text-slate-500 dark:text-slate-400'}>
                      {new Date(o.createdAt).toLocaleDateString('ru')}
                    </td>
                    <td className={cls.td} onClick={e => e.stopPropagation()}>
                      <div className="flex gap-1">
                        {o.status === 'DRAFT' && (
                          <button onClick={() => handleConfirm(o.id)}
                            className="text-xs bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 px-2 py-1 rounded-lg hover:opacity-80">
                            ✓ Подтвердить
                          </button>
                        )}
                        {o.status === 'CONFIRMED' && (
                          <button onClick={() => handleDeliver(o.id)}
                            className="text-xs bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 px-2 py-1 rounded-lg hover:opacity-80">
                            ✓ Доставить
                          </button>
                        )}
                        {(o.status === 'DRAFT' || o.status === 'CONFIRMED') && (
                          <button onClick={() => handleCancel(o.id)}
                            className="text-xs bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 px-2 py-1 rounded-lg hover:opacity-80">
                            ✗ Отменить
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-700">
            <span className="text-sm text-slate-500 dark:text-slate-400">
              Всего: {total}
            </span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage(p => p-1)} className={cls.ghostBtn}>←</button>
              <span className="text-sm text-slate-600 dark:text-slate-300 self-center">{page} / {totalPages}</span>
              <button disabled={page >= totalPages} onClick={() => setPage(p => p+1)} className={cls.ghostBtn}>→</button>
            </div>
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {selected && (
        <OrderDetailModal
          order={selected}
          warehouses={warehouses}
          onClose={() => setSelected(null)}
          onConfirm={handleConfirm}
          onDeliver={handleDeliver}
          onCancel={handleCancel}
          cls={cls}
        />
      )}

      {/* Create Form Modal */}
      {showForm && (
        <CreateOrderModal
          warehouses={warehouses}
          companyName={companyName}
          loadStockForWarehouse={loadStockForWarehouse}
          stockMap={stockMap}
          user={user}
          onClose={() => setShowForm(false)}
          onCreated={() => { load(); setShowForm(false); }}
          cls={cls}
        />
      )}
    </div>
  );
}

//  Order Detail Modal 

function OrderDetailModal({ order, warehouses, onClose, onConfirm, onDeliver, onCancel, cls }: {
  order: Order; warehouses: Warehouse[];
  onClose: () => void;
  onConfirm: (id: string) => void;
  onDeliver: (id: string) => void;
  onCancel: (id: string) => void;
  cls: Record<string, string>;
}) {
  const wh = warehouses.find(w => w.id === order.warehouseId)?.name ?? order.warehouseId.slice(0,8);
  const fmtMoney = (n: number) => n.toLocaleString('ru', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
  const fmtDate = (s?: string | null) => s ? new Date(s).toLocaleString('ru') : null;

  const timeline = [
    { label: 'Создан', date: order.createdAt, by: order.createdBy },
    order.confirmedAt ? { label: 'Подтверждён', date: order.confirmedAt, by: order.updatedBy } : null,
    order.shippedAt ? { label: 'Отгружен', date: order.shippedAt, by: order.updatedBy } : null,
    order.deliveredAt ? { label: 'Доставлен', date: order.deliveredAt, by: order.updatedBy } : null,
    order.status === 'CANCELLED' ? { label: 'Отменён', date: order.updatedAt, by: order.updatedBy } : null,
  ].filter(Boolean) as { label: string; date: string; by?: string | null }[];

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-2xl mt-8 mb-8 border border-slate-200 dark:border-slate-700">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-700">
          <div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-sm font-bold text-indigo-600 dark:text-indigo-400">
                {order.orderNumber}
              </span>
              <span className={`px-2 py-1 text-xs rounded-full font-medium ${STATUS_COLORS[order.status]}`}>
                {STATUS_LABELS[order.status]}
              </span>
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {TYPE_LABELS[order.orderType]} · {wh}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xl">✕</button>
        </div>

        <div className="p-6 space-y-6">
          {/* Info */}
          <div className="grid grid-cols-2 gap-4">
            {order.supplierName && (
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Поставщик</p>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{order.supplierName}</p>
              </div>
            )}
            {order.customerName && (
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Покупатель</p>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{order.customerName}</p>
              </div>
            )}
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Сумма</p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{fmtMoney(order.totalAmount)}</p>
            </div>
            {order.note && (
              <div className="col-span-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">Примечание</p>
                <p className="text-sm text-slate-700 dark:text-slate-300">{order.note}</p>
              </div>
            )}
          </div>

          {/* Timeline */}
          <div>
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-3">История изменений</h3>
            <div className="space-y-2">
              {timeline.map((t, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="w-2 h-2 rounded-full bg-indigo-500 mt-1.5 flex-shrink-0" />
                  <div>
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{t.label}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-2">{fmtDate(t.date)}</span>
                    {t.by && <span className="text-xs text-slate-400 dark:text-slate-500 ml-1">· {t.by}</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Items */}
          <div>
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-3">Позиции</h3>
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
              <table className="w-full">
                <thead className="bg-slate-50 dark:bg-slate-700/50">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-medium text-slate-500 dark:text-slate-400">Товар</th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-slate-500 dark:text-slate-400">Кол-во</th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-slate-500 dark:text-slate-400">Цена</th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-slate-500 dark:text-slate-400">Сумма</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                  {order.items.map(item => (
                    <tr key={item.id}>
                      <td className="px-3 py-2">
                        <p className="text-sm text-slate-800 dark:text-slate-100">{item.productName ?? '—'}</p>
                        {item.productSku && <p className="text-xs text-slate-400">{item.productSku}</p>}
                      </td>
                      <td className="px-3 py-2 text-right text-sm text-slate-700 dark:text-slate-200">{item.quantity}</td>
                      <td className="px-3 py-2 text-right text-sm text-slate-700 dark:text-slate-200">{fmtMoney(item.unitPrice)}</td>
                      <td className="px-3 py-2 text-right text-sm font-medium text-slate-800 dark:text-slate-100">{fmtMoney(item.totalPrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-2 pt-2">
            {order.status === 'DRAFT' && (
              <button onClick={() => onConfirm(order.id)}
                className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-sm rounded-xl font-medium">
                ✓ Подтвердить
              </button>
            )}
            {order.status === 'CONFIRMED' && (
              <button onClick={() => onDeliver(order.id)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm rounded-xl font-medium">
                ✓ Доставить
              </button>
            )}
            {(order.status === 'DRAFT' || order.status === 'CONFIRMED') && (
              <button onClick={() => onCancel(order.id)}
                className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-sm rounded-xl font-medium">
                ✗ Отменить
              </button>
            )}
            <button onClick={onClose} className="ml-auto text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2 text-sm rounded-xl">
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

//  Create Order Modal 

function CreateOrderModal({ warehouses, companyName, loadStockForWarehouse, stockMap, user, onClose, onCreated, cls }: {
  warehouses: Warehouse[];
  companyName: string;
  loadStockForWarehouse: (wId: string) => Promise<void>;
  stockMap: Record<string, { productId: string; quantity: number }[]>;
  user: any;
  onClose: () => void;
  onCreated: () => void;
  cls: Record<string, string>;
}) {
  const [orderType, setOrderType] = useState('INCOMING');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [supplierName, setSupplierName] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<OrderFormItem[]>([
    { productId: '', productSku: '', productName: '', quantity: 1, unitPrice: 0 }
  ]);
  const [saving, setSaving] = useState(false);
  const [allProducts, setAllProducts] = useState<Array<{id:string;sku:string;name:string;unitPrice:number}>>([]);

  useEffect(() => {
    // Load all products from catalog (use already-imported productsApi)
    productsApi.getAll({ pageSize: 9999, activeOnly: true })
      .then(r => setAllProducts(r.items.map(p => ({ id: p.id, sku: p.sku, name: p.name, unitPrice: p.unitPrice }))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (warehouseId) loadStockForWarehouse(warehouseId);
  }, [warehouseId]);

  // Auto-fill counterpart with company name
  useEffect(() => {
    if (orderType === 'INCOMING') { setSupplierName(''); setCustomerName(companyName); }
    else { setSupplierName(companyName); setCustomerName(''); }
  }, [orderType, companyName]);

  // For OUTGOING/TRANSFER: products that exist on this warehouse
  const warehouseStock = stockMap[warehouseId] ?? [];
  const availableProducts = allProducts.filter(p =>
    orderType === 'INCOMING'
      ? true  // all products for INCOMING
      : warehouseStock.some(s => s.productId === p.id && s.quantity > 0)
  );

  const updateItem = (idx: number, field: keyof OrderFormItem, value: string | number) => {
    setItems(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: value };
      return next;
    });
  };

  const selectProduct = (idx: number, productId: string) => {
    const p = allProducts.find(x => x.id === productId);
    if (p) {
      setItems(prev => {
        const next = [...prev];
        next[idx] = { ...next[idx], productId: p.id, productSku: p.sku, productName: p.name, unitPrice: p.unitPrice };
        return next;
      });
    } else {
      updateItem(idx, 'productId', '');
    }
  };

  const totalAmount = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);

  const handleSubmit = async () => {
    if (!warehouseId) { toast.error('Выберите склад'); return; }
    if (items.some(i => !i.productId)) { toast.error('Выберите товар в каждой позиции'); return; }
    if (items.some(i => i.quantity <= 0)) { toast.error('Количество должно быть > 0'); return; }
    // Проверка доступного остатка для расхода
    if (orderType === 'OUTGOING') {
      for (const item of items) {
        const stockEntry = warehouseStock.find(s => s.productId === item.productId);
        const available = stockEntry?.quantity ?? 0;
        if (item.quantity > available) {
          toast.error(`«${item.productName}»: нужно ${item.quantity}, доступно ${available}`);
          return;
        }
      }
    }

    setSaving(true);
    try {
      await ordersApi.create({
        orderType,
        supplierName: supplierName || undefined,
        customerName: customerName || undefined,
        warehouseId,
        note: note || undefined,
        createdBy: user?.username,
        items: items.map(i => ({
          productId: i.productId,
          productSku: i.productSku,
          productName: i.productName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
        })),
      });
      toast.success('Заказ создан');
      onCreated();
    } catch (e: any) { toast.error(e.message ?? 'Ошибка'); }
    finally { setSaving(false); }
  };

  const inputCls = `w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500`;

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-2xl mt-8 mb-8 border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-700">
          <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">Новый заказ</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xl">✕</button>
        </div>

        <div className="p-6 space-y-5">
          {/* Type + Warehouse */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={cls.label}>Тип заказа *</label>
              <select value={orderType} onChange={e => setOrderType(e.target.value)} className={inputCls}>
                <option value="INCOMING">Приход</option>
              <option value="OUTGOING">Расход</option>
              </select>
            </div>
            <div>
              <label className={cls.label}>Склад *</label>
              <select value={warehouseId} onChange={e => setWarehouseId(e.target.value)} className={inputCls}>
                <option value="">— Выберите склад —</option>
                {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
          </div>

          {/* Counterparts */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={cls.label}>
                {orderType === 'OUTGOING' ? 'Поставщик (отправитель)' : 'Поставщик'}
              </label>
              <input className={inputCls} value={supplierName}
                onChange={e => setSupplierName(e.target.value)}
                placeholder={companyName} />
            </div>
            <div>
              <label className={cls.label}>
                {orderType === 'INCOMING' ? 'Покупатель (получатель)' : 'Покупатель'}
              </label>
              <input className={inputCls} value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                placeholder={companyName} />
            </div>
          </div>

          {/* Note */}
          <div>
            <label className={cls.label}>Примечание</label>
            <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} placeholder="Необязательно" />
          </div>

          {/* Items */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className={cls.label + ' mb-0'}>Позиции</label>
              <button
                onClick={() => setItems(p => [...p, { productId: '', productSku: '', productName: '', quantity: 1, unitPrice: 0 }])}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
              >+ Добавить позицию</button>
            </div>

            <div className="space-y-3">
              {items.map((item, idx) => (
                <div key={idx} className="p-3 bg-slate-50 dark:bg-slate-700/50 rounded-xl space-y-2">
                  {/* Product select */}
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Товар *</label>
                    <select
                      value={item.productId}
                      onChange={e => selectProduct(idx, e.target.value)}
                      className={inputCls}
                    >
                      <option value="">— Выберите товар —</option>
                      {availableProducts.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.sku})
                          {orderType !== 'INCOMING' && ` · ост. ${warehouseStock.find(s => s.productId === p.id)?.quantity ?? 0}`}
                        </option>
                      ))}
                    </select>
                    {availableProducts.length === 0 && orderType !== 'INCOMING' && warehouseId && (
                      <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                        ⚠️ На этом складе нет товаров. Сначала оформите приход или создайте товар в разделе «Товары».
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Кол-во *</label>
                      <input type="number" min={1}
                        className={inputCls}
                        value={item.quantity}
                        onChange={e => updateItem(idx, 'quantity', Number(e.target.value))}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Цена *</label>
                      <input type="number" min={0} step={0.01}
                        className={inputCls}
                        value={item.unitPrice}
                        onChange={e => updateItem(idx, 'unitPrice', Number(e.target.value))}
                        placeholder="Из карточки товара"
                      />
                    </div>
                    <div className="flex items-end">
                      <div className="flex-1">
                        <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">Итого</label>
                        <div className="px-3 py-2 text-sm bg-slate-100 dark:bg-slate-600 rounded-xl text-slate-700 dark:text-slate-200 font-medium">
                          {(item.quantity * item.unitPrice).toLocaleString('ru')} ₽
                        </div>
                      </div>
                      {items.length > 1 && (
                        <button onClick={() => setItems(p => p.filter((_,i) => i !== idx))}
                          className="ml-2 text-red-400 hover:text-red-600 text-lg mb-0.5">✕</button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <p className="text-xs text-slate-400 dark:text-slate-500 mt-2">
              💡 Если нужного товара нет в списке — создайте его в разделе «Товары».
            </p>
          </div>

          {/* Total */}
          <div className="flex items-center justify-between p-3 bg-indigo-50 dark:bg-indigo-900/20 rounded-xl">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Итого по заказу:</span>
            <span className="text-lg font-bold text-indigo-700 dark:text-indigo-300">
              {totalAmount.toLocaleString('ru')} ₽
            </span>
          </div>

          {/* Buttons */}
          <div className="flex gap-2 pt-2">
            <button onClick={handleSubmit} disabled={saving}
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 text-sm font-medium rounded-xl disabled:opacity-50 transition-all">
              {saving ? 'Создание...' : 'Создать заказ'}
            </button>
            <button onClick={onClose}
              className="px-4 py-2.5 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl">
              Отмена
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
