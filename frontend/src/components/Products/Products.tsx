import { useEffect, useState, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import { productsApi, categoriesApi, type Product, type Category } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

//  Shared styles 
const cls = {
  card: 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700',
  input: 'w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500',
  label: 'block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5',
  th: 'px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider',
  td: 'px-4 py-3 text-sm text-slate-700 dark:text-slate-200',
  primaryBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-medium rounded-xl transition-all disabled:opacity-50',
  ghostBtn: 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-2 text-sm rounded-xl transition-all',
};

//  Product Modal 
function ProductModal({ product, categories, onClose, onSaved }: {
  product?: Product | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    sku: product?.sku ?? '',
    name: product?.name ?? '',
    description: product?.description ?? '',
    categoryId: product?.categoryId ?? '',
    unitPrice: product?.unitPrice ?? 0,
    unitOfMeasure: product?.unitOfMeasure ?? 'шт',
    weightKg: product?.weightKg ?? '',
    isActive: product?.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);

  const set = (field: string) => (e: any) =>
    setForm(prev => ({ ...prev, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const handleSave = async () => {
    if (!form.sku.trim() || !form.name.trim()) {
      toast.error('Артикул и название обязательны'); return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        unitPrice: Number(form.unitPrice),
        weightKg: form.weightKg ? Number(form.weightKg) : undefined,
        categoryId: form.categoryId || undefined,
      };
      if (product) await productsApi.update(product.id, payload);
      else await productsApi.create(payload as any);
      toast.success(product ? 'Товар обновлён' : 'Товар создан');
      onSaved();
    } catch (e: any) { toast.error(e.message ?? 'Ошибка'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-lg mt-8 mb-8 border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-700">
          <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
            {product ? 'Редактировать товар' : 'Новый товар'}
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xl">✕</button>
        </div>
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={cls.label}>Артикул (SKU) *</label>
              <input className={cls.input} value={form.sku} onChange={set('sku')} placeholder="ART-001" />
            </div>
            <div>
              <label className={cls.label}>Ед. измерения *</label>
              <select className={cls.input} value={form.unitOfMeasure} onChange={set('unitOfMeasure')}>
                {['шт','кг','г','л','мл','м','км','уп','ящ','пал'].map(u => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className={cls.label}>Название *</label>
            <input className={cls.input} value={form.name} onChange={set('name')} placeholder="Название товара" />
          </div>
          <div>
            <label className={cls.label}>Описание</label>
            <textarea className={cls.input + ' resize-none'} rows={2}
              value={form.description} onChange={set('description')} placeholder="Необязательно" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={cls.label}>Категория</label>
              <select className={cls.input} value={form.categoryId} onChange={set('categoryId')}>
                <option value="">— Без категории —</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className={cls.label}>Цена (₽) *</label>
              <input type="number" min={0} step={0.01} className={cls.input}
                value={form.unitPrice} onChange={set('unitPrice')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={cls.label}>Вес (кг)</label>
              <input type="number" min={0} step={0.001} className={cls.input}
                value={form.weightKg} onChange={set('weightKg')} placeholder="Необязательно" />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.isActive} onChange={set('isActive')}
                  className="w-4 h-4 rounded text-indigo-600" />
                <span className="text-sm text-slate-600 dark:text-slate-300">Активен</span>
              </label>
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <button onClick={handleSave} disabled={saving} className={cls.primaryBtn + ' flex-1'}>
              {saving ? 'Сохранение...' : 'Сохранить'}
            </button>
            <button onClick={onClose} className={cls.ghostBtn}>Отмена</button>
          </div>
        </div>
      </div>
    </div>
  );
}

//  Main Products Page 
export default function Products() {
  const { isAdmin } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [loading, setLoading] = useState(false);
  const [modalProduct, setModalProduct] = useState<Product | null | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const PAGE_SIZE = 20;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await productsApi.getAll({
        page, pageSize: PAGE_SIZE,
        search: search || undefined,
        categoryId: catFilter || undefined,
        activeOnly,
      });
      setProducts(r.items);
      setTotal(r.totalCount);
    } catch { toast.error('Ошибка загрузки товаров'); }
    finally { setLoading(false); }
  }, [page, search, catFilter, activeOnly]);

  useEffect(() => {
    categoriesApi.getAll().then(setCategories).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async (id: string, name: string, sku?: string) => {
    const label = sku ? `"${name}" (${sku})` : `"${name}"`;
    if (!confirm(`Удалить товар ${label}?\n\nИстория движений и заказы с этим товаром будут сохранены.`)) return;
    try {
      await productsApi.delete(id);
      toast.success(`Товар ${label} удалён`);
      load();
    } catch (e: any) {
      const msg = e?.response?.data?.message ?? e.message ?? 'Ошибка удаления';
      toast.error(msg);
    }
  };

  //  CSV Export 
  const exportCsv = async () => {
    try {
      const all = await productsApi.getAll({ pageSize: 9999, activeOnly: false });
      const rows = [
        ['Артикул', 'Название', 'Описание', 'Категория', 'Цена', 'Ед.изм.', 'Вес(кг)', 'Активен'],
        ...all.items.map(p => [
          p.sku, p.name, p.description ?? '', p.categoryName ?? '',
          p.unitPrice, p.unitOfMeasure, p.weightKg ?? '', p.isActive ? 'Да' : 'Нет'
        ])
      ];
      const csv = rows.map(r =>
        r.map(String).map(v => `"${v.replace(/"/g, '""')}"`).join(',')
      ).join('\n');
      const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `товары_${new Date().toISOString().slice(0,10)}.csv`;
      a.click(); URL.revokeObjectURL(url);
      toast.success('Товары выгружены в CSV');
    } catch { toast.error('Ошибка экспорта'); }
  };

  //  CSV Parser: handles standard CSV, Excel-wrapped, and BOM 
  const parseCsvLine = (line: string): string[] => {
    const parseRaw = (s: string): string[] => {
      const result: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === '"') {
          if (inQuotes && s[i + 1] === '"') { cur += '"'; i++; }
          else inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          result.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      result.push(cur.trim());
      return result;
    };

    const cols = parseRaw(line);
    if (cols.length === 1 && cols[0].includes(',')) {
      return parseRaw(cols[0]);
    }
    return cols;
  };

  //  CSV Import 
  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      // Normalize line endings
      const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim());
      if (lines.length < 2) { toast.error('Файл пуст или содержит только заголовок'); return; }

      const header = parseCsvLine(lines[0]).map(h => h.toLowerCase());
      const idx = (terms: string[]) => header.findIndex(h => terms.some(t => h.includes(t)));

      const skuIdx = idx(['артикул', 'sku']);
      const nameIdx = idx(['название', 'name']);
      const descIdx = idx(['описание', 'desc']);
      const catIdx = idx(['категор', 'categ']);
      const priceIdx = idx(['цена', 'price']);
      const unitIdx = idx(['ед.', 'ед ', 'unit', 'измер']);
      const weightIdx = idx(['вес', 'weight']);
      const activeIdx = idx(['активен', 'active']);

      if (skuIdx < 0 || nameIdx < 0) {
        toast.error('Не найдены обязательные колонки: Артикул, Название'); return;
      }

      // Load categories for lookup
      let catList: Category[] = [...categories];
      if (catList.length === 0) catList = await categoriesApi.getAll().catch(() => []);

      const toImport = lines.slice(1).map(line => {
        const cols = parseCsvLine(line);
        const get = (i: number) => (i >= 0 ? cols[i] ?? '' : '');

        const sku = get(skuIdx);
        const name = get(nameIdx);
        if (!sku || !name) return null;

        const priceStr = get(priceIdx).replace(/\s/g, '').replace(',', '.');
        const unitPrice = priceStr ? parseFloat(priceStr) || 0 : 0;

        const unitRaw = get(unitIdx);
        const unitOfMeasure = unitRaw || 'шт';

        const weightStr = get(weightIdx).replace(',', '.');
        const weightKg = weightStr ? parseFloat(weightStr) || undefined : undefined;

        const activeStr = get(activeIdx).toLowerCase();
        const isActive = !['нет', 'no', 'false', '0', 'n'].includes(activeStr);

        const description = get(descIdx) || undefined;

        // Match category by name (case-insensitive)
        const catName = get(catIdx).trim();
        const skipCatNames = ['', 'отсутствует', 'нет', 'none', '-', '—', 'без категории'];
        const cat = catName && !skipCatNames.includes(catName.toLowerCase())
          ? catList.find(c => c.name.toLowerCase() === catName.toLowerCase())
          : null;
        const categoryId = cat?.id ?? null;

        return { sku, name, description, categoryId, unitPrice, unitOfMeasure, weightKg, isActive, _catName: cat ? null : catName };
      }).filter(Boolean) as any[];

      if (toImport.length === 0) { toast.error('Нет корректных строк для импорта'); return; }

      // Auto-create missing categories
      for (const p of toImport) {
        const skipCatNames = ['', 'отсутствует', 'нет', 'none', '-', '—', 'без категории'];
        if (p._catName && !skipCatNames.includes(p._catName.toLowerCase())) {
          try {
            const newCat = await categoriesApi.create({ name: p._catName });
            p.categoryId = newCat.id;
            catList = [...catList, newCat];
          } catch {
            const fresh = await categoriesApi.getAll().catch(() => catList);
            const found = fresh.find((c: any) => c.name.toLowerCase() === p._catName.toLowerCase());
            if (found) p.categoryId = found.id;
          }
        }
        delete p._catName;
      }

      const results = await Promise.allSettled(
        toImport.map((p: any) => productsApi.create(p))
      );
      const ok   = results.filter(r => r.status === 'fulfilled').length;
      const fail = results.filter(r => r.status === 'rejected');
      if (ok > 0) toast.success(`Импортировано: ${ok} товаров${fail.length > 0 ? `, ошибок: ${fail.length}` : ''}`);
      else toast.error(`Все строки завершились ошибкой (${fail})`);
      if (ok > 0) load();
    } catch (e: any) { toast.error(e.message ?? 'Ошибка импорта'); }
    finally {
      setImporting(false);
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Товары</h1>
        <div className="flex gap-2 flex-wrap">
          <button onClick={exportCsv}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-medium rounded-xl">
            📥 Экспорт CSV
          </button>
          {isAdmin && (
            <>
              <button onClick={() => csvInputRef.current?.click()} disabled={importing}
                className="bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 text-sm font-medium rounded-xl disabled:opacity-50">
                {importing ? 'Импорт...' : '📤 Импорт CSV'}
              </button>
              <input ref={csvInputRef} type="file" accept=".csv" className="hidden" onChange={handleImportCsv} />
              <button onClick={() => setModalProduct(null)}
                className={cls.primaryBtn}>
                + Добавить товар
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className={`${cls.card} p-4 flex flex-wrap gap-3`}>
        <input
          className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 flex-1 min-w-40"
          placeholder="🔍 Поиск по названию или артикулу..."
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
        />
        <select value={catFilter} onChange={e => { setCatFilter(e.target.value); setPage(1); }}
          className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100">
          <option value="">Все категории</option>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
          <input type="checkbox" checked={activeOnly} onChange={e => { setActiveOnly(e.target.checked); setPage(1); }}
            className="w-4 h-4 rounded text-indigo-600" />
          Только активные
        </label>
      </div>

      {/* Table */}
      <div className={cls.card}>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className={cls.th}>Артикул</th>
                <th className={cls.th}>Название</th>
                <th className={cls.th}>Категория</th>
                <th className={cls.th}>Цена</th>
                <th className={cls.th}>Ед.изм.</th>
                <th className={cls.th}>Статус</th>
                {isAdmin && <th className={cls.th}>Действия</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
              {loading ? (
                <tr><td colSpan={7} className="text-center py-10 text-slate-400">Загрузка...</td></tr>
              ) : products.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-10 text-slate-400">Нет товаров</td></tr>
              ) : products.map(p => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                  <td className={cls.td + ' font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400'}>{p.sku}</td>
                  <td className={cls.td}>
                    <p className="font-medium text-slate-800 dark:text-slate-100">{p.name}</p>
                    {p.description && <p className="text-xs text-slate-400 truncate max-w-xs">{p.description}</p>}
                  </td>
                  <td className={cls.td}>
                    {p.categoryName
                      ? <span className="px-2 py-1 text-xs bg-slate-100 dark:bg-slate-700 rounded-full text-slate-600 dark:text-slate-300">{p.categoryName}</span>
                      : <span className="text-slate-300 dark:text-slate-600">—</span>}
                  </td>
                  <td className={cls.td + ' font-medium'}>
                    {p.unitPrice.toLocaleString('ru')} ₽
                  </td>
                  <td className={cls.td}>{p.unitOfMeasure}</td>
                  <td className={cls.td}>
                    {p.isActive
                      ? <span className="px-2 py-1 text-xs rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Активен</span>
                      : <span className="px-2 py-1 text-xs rounded-full bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">Неактивен</span>}
                  </td>
                  {isAdmin && (
                    <td className={cls.td}>
                      <div className="flex gap-2">
                        <button onClick={() => setModalProduct(p)}
                          className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline">✏️</button>
                        <button onClick={() => handleDelete(p.id, p.name, p.sku)}
                          className="text-xs text-red-500 hover:underline">🗑️</button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-700">
            <span className="text-sm text-slate-500 dark:text-slate-400">Всего: {total}</span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage(p => p-1)} className={cls.ghostBtn}>←</button>
              <span className="text-sm text-slate-600 dark:text-slate-300 self-center">{page} / {totalPages}</span>
              <button disabled={page >= totalPages} onClick={() => setPage(p => p+1)} className={cls.ghostBtn}>→</button>
            </div>
          </div>
        )}
      </div>

      {/* Modal */}
      {modalProduct !== undefined && (
        <ProductModal
          product={modalProduct}
          categories={categories}
          onClose={() => setModalProduct(undefined)}
          onSaved={() => { load(); setModalProduct(undefined); }}
        />
      )}
    </div>
  );
}
