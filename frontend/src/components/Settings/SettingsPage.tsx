import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { settingsApi, warehousesApi, type Warehouse } from '../../services/api';

export default function SettingsPage() {
  const [tab, setTab] = useState<'general' | 'warehouses'>('general');

  //  General settings 
  const [companyName, setCompanyName] = useState('');
  const [savingCompany, setSavingCompany] = useState(false);

  //  Warehouses 
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [whLoading, setWhLoading] = useState(false);
  const [whForm, setWhForm] = useState<{ id?: string; name: string; address: string } | null>(null);
  const [whSaving, setWhSaving] = useState(false);
  const [whDeleting, setWhDeleting] = useState<string | null>(null);

  useEffect(() => {
    settingsApi.get('company_name').then(s => setCompanyName(s.value)).catch(() => {});
  }, []);

  const loadWarehouses = () => {
    setWhLoading(true);
    warehousesApi.getAll()
      .then(list => {
        setWarehouses(Array.isArray(list) ? list : []);
      })
      .catch(err => {
        console.error('❌ Failed to load warehouses:', err);
        toast.error('Не удалось загрузить склады');
      })
      .finally(() => setWhLoading(false));
  };

  useEffect(() => {
    if (tab === 'warehouses') loadWarehouses();
  }, [tab]);

  const saveCompany = async () => {
    setSavingCompany(true);
    try {
      await settingsApi.set('company_name', companyName.trim());
      toast.success('Название компании сохранено');
    } catch { toast.error('Ошибка сохранения'); }
    finally { setSavingCompany(false); }
  };

  const saveWarehouse = async () => {
    if (!whForm || !whForm.name.trim()) return;
    setWhSaving(true);
    try {
      if (whForm.id) {
        await warehousesApi.update(whForm.id, { name: whForm.name.trim(), address: whForm.address.trim() || undefined });
        toast.success('Склад обновлён');
      } else {
        await warehousesApi.create({ name: whForm.name.trim(), address: whForm.address.trim() || undefined });
        toast.success('Склад создан');
      }
      setWhForm(null);
      loadWarehouses();
    } catch (e: any) { toast.error(e.message ?? 'Ошибка'); }
    finally { setWhSaving(false); }
  };

  const deleteWarehouse = async (id: string) => {
    if (!confirm('Удалить склад?')) return;
    setWhDeleting(id);
    try {
      await warehousesApi.delete(id);
      toast.success('Склад удалён');
      loadWarehouses();
    } catch (e: any) { toast.error(e.message ?? 'Нельзя удалить'); }
    finally { setWhDeleting(null); }
  };

  const cls = {
    card: 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6',
    input: 'w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500',
    btn: 'px-4 py-2 text-sm font-medium rounded-xl transition-all',
    primaryBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white',
    dangerBtn: 'bg-red-600 hover:bg-red-700 text-white',
    ghostBtn: 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700',
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Настройки</h1>

      {/* Tabs */}
      <div className="flex gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
        {(['general', 'warehouses'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-all
              ${tab === t
                ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}`}
          >
            {t === 'general' ? '⚙️ Общие' : '🏭 Склады'}
          </button>
        ))}
      </div>

      {tab === 'general' && (
        <div className={cls.card}>
          <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100 mb-4">Информация о компании</h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Название компании
              </label>
              <input
                className={cls.input}
                value={companyName}
                onChange={e => setCompanyName(e.target.value)}
                placeholder="Моя компания"
              />
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Используется в заказах как название вашей организации
              </p>
            </div>
            <button
              onClick={saveCompany}
              disabled={savingCompany}
              className={`${cls.btn} ${cls.primaryBtn} disabled:opacity-50`}
            >
              {savingCompany ? 'Сохранение...' : 'Сохранить'}
            </button>
          </div>
        </div>
      )}

      {tab === 'warehouses' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">Склады</h2>
            <button
              onClick={() => setWhForm({ name: '', address: '' })}
              className={`${cls.btn} ${cls.primaryBtn}`}
            >
              + Добавить склад
            </button>
          </div>

          {/* Form */}
          {whForm && (
            <div className={cls.card}>
              <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100 mb-4">
                {whForm.id ? 'Редактировать склад' : 'Новый склад'}
              </h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1">Название *</label>
                  <input className={cls.input} value={whForm.name}
                    key="warehouse-name"
                    onChange={e => setWhForm({ ...whForm, name: e.target.value })}
                    placeholder="Главный склад"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1">Адрес</label>
                  <input className={cls.input} value={whForm.address}
                    key="warehouse-address"
                    onChange={e => setWhForm({ ...whForm, address: e.target.value })}
                    placeholder="г. Москва, ул. Примерная, 1"
                  />
                </div>
                <div className="flex gap-2 pt-2">
                  <button onClick={saveWarehouse} disabled={whSaving}
                    className={`${cls.btn} ${cls.primaryBtn} disabled:opacity-50`}>
                    {whSaving ? 'Сохранение...' : 'Сохранить'}
                  </button>
                  <button onClick={() => setWhForm(null)}
                    className={`${cls.btn} ${cls.ghostBtn}`}>Отмена</button>
                </div>
              </div>
            </div>
          )}

          {/* List */}
          <div className={cls.card}>
            {whLoading ? (
              <div className="text-center py-6 text-slate-400">Загрузка...</div>
            ) : warehouses.length === 0 ? (
              <div className="text-center py-6 text-slate-400">Нет складов</div>
            ) : (
              <div className="space-y-3">
                {warehouses.map(w => (
                  <div key={w.id} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-700/50 rounded-xl">
                    <div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{w.name}</p>
                      {w.address && <p className="text-xs text-slate-500 dark:text-slate-400">{w.address}</p>}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setWhForm({ id: w.id, name: w.name, address: w.address ?? '' })}
                        className={`${cls.btn} ${cls.ghostBtn} text-xs`}
                      >✏️ Изменить</button>
                      <button
                        onClick={() => deleteWarehouse(w.id)}
                        disabled={whDeleting === w.id}
                        className={`${cls.btn} ${cls.dangerBtn} text-xs disabled:opacity-50`}
                      >🗑️ Удалить</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
