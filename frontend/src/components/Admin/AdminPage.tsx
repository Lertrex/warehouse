import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { ROLE_LABELS, ROLE_COLORS, type UserRole } from '../../context/AuthContext';

interface User {
  id: string; username: string; fullName: string; email?: string;
  role: UserRole; isActive: boolean; createdAt: string; lastLoginAt?: string;
}

interface AuditLog {
  id: string; username?: string; userRole?: string; action: string;
  entityType?: string; entityId?: string; details?: string;
  ipAddress?: string; success: boolean; createdAt: string;
}

const cls = {
  card: 'bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700',
  input: 'w-full px-3 py-2.5 text-sm border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500',
  label: 'block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1.5',
  th: 'px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider',
  td: 'px-4 py-3 text-sm text-slate-700 dark:text-slate-200',
  primaryBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-medium rounded-xl transition-all disabled:opacity-50',
  ghostBtn: 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-2 text-sm rounded-xl transition-all',
};

//  User Modal 
function UserModal({ user, onClose, onSaved }: {
  user?: User | null; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState({
    username: user?.username ?? '',
    fullName: user?.fullName ?? '',
    email: user?.email ?? '',
    role: (user?.role ?? 'Warehouse') as UserRole,
    password: '',
    isActive: user?.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);

  const set = (field: string) => (e: any) =>
    setForm(prev => ({ ...prev, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const handleSave = async () => {
    if (!form.username.trim() || !form.fullName.trim()) {
      toast.error('Логин и ФИО обязательны'); return;
    }
    if (!user && !form.password.trim()) {
      toast.error('Пароль обязателен для нового пользователя'); return;
    }
    setSaving(true);
    try {
      if (user) {
        await api.put(`/users/${user.id}`, {
          fullName: form.fullName, email: form.email || undefined,
          role: form.role, isActive: form.isActive,
          ...(form.password ? { password: form.password } : {}),
        });
        toast.success('Пользователь обновлён');
      } else {
        await api.post('/users', {
          username: form.username, fullName: form.fullName,
          email: form.email || undefined, role: form.role, password: form.password,
        });
        toast.success('Пользователь создан');
      }
      onSaved();
    } catch (e: any) { toast.error(e.message ?? 'Ошибка'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md mt-16 border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-700">
          <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
            {user ? 'Редактировать пользователя' : 'Новый пользователь'}
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xl">✕</button>
        </div>
        <div className="p-6 space-y-4">
          {!user && (
            <div>
              <label className={cls.label}>Логин *</label>
              <input className={cls.input} value={form.username} onChange={set('username')} placeholder="ivan.petrov" />
            </div>
          )}
          <div>
            <label className={cls.label}>ФИО *</label>
            <input className={cls.input} value={form.fullName} onChange={set('fullName')} placeholder="Иван Петров" />
          </div>
          <div>
            <label className={cls.label}>Email</label>
            <input type="email" className={cls.input} value={form.email} onChange={set('email')} placeholder="ivan@example.com" />
          </div>
          <div>
            <label className={cls.label}>Роль *</label>
            <select className={cls.input} value={form.role} onChange={set('role')}>
              {(Object.keys(ROLE_LABELS) as UserRole[]).map(r => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={cls.label}>{user ? 'Новый пароль (оставьте пустым чтобы не менять)' : 'Пароль *'}</label>
            <input type="password" className={cls.input} value={form.password}
              onChange={set('password')} placeholder="••••••••" autoComplete="new-password" />
          </div>
          {user && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.isActive} onChange={set('isActive')}
                className="w-4 h-4 rounded text-indigo-600" />
              <span className="text-sm text-slate-600 dark:text-slate-300">Активен</span>
            </label>
          )}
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

//  Admin Page 
export default function AdminPage() {
  const [tab, setTab] = useState<'users' | 'audit'>('users');
  const [users, setUsers] = useState<User[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalUser, setModalUser] = useState<User | null | undefined>(undefined);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get<User[]>('/users');
      setUsers(r.data);
    } catch { toast.error('Ошибка загрузки пользователей'); }
    finally { setLoading(false); }
  }, []);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get<{ Items?: AuditLog[]; items?: AuditLog[] }>('/audit?pageSize=200');
      const logs = r.data?.Items ?? r.data?.items ?? [];
      setAuditLogs(Array.isArray(logs) ? logs : []);
    } catch { toast.error('Ошибка загрузки журнала'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadUsers(); }, [loadUsers]);
  useEffect(() => { if (tab === 'audit') loadAudit(); }, [tab, loadAudit]);

  const toggleActive = async (u: User) => {
    try {
      await api.put(`/users/${u.id}`, { ...u, isActive: !u.isActive });
      toast.success(u.isActive ? 'Пользователь деактивирован' : 'Пользователь активирован');
      loadUsers();
    } catch (e: any) { toast.error(e.message ?? 'Ошибка'); }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Администрирование</h1>
        {tab === 'users' && (
          <button onClick={() => setModalUser(null)} className={cls.primaryBtn}>
            + Добавить пользователя
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
        {(['users', 'audit'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-all
              ${tab === t
                ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}`}>
            {t === 'users' ? '👥 Пользователи' : '📋 Журнал аудита'}
          </button>
        ))}
      </div>

      {/* Users */}
      {tab === 'users' && (
        <div className={cls.card}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className={cls.th}>Пользователь</th>
                  <th className={cls.th}>Роль</th>
                  <th className={cls.th}>Email</th>
                  <th className={cls.th}>Статус</th>
                  <th className={cls.th}>Последний вход</th>
                  <th className={cls.th}>Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {loading ? (
                  <tr><td colSpan={6} className="text-center py-10 text-slate-400">Загрузка...</td></tr>
                ) : users.map(u => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className={cls.td}>
                      <p className="font-medium text-slate-800 dark:text-slate-100">{u.fullName}</p>
                      <p className="text-xs text-slate-400 font-mono">@{u.username}</p>
                    </td>
                    <td className={cls.td}>
                      <span className={`px-2 py-1 text-xs rounded-full font-medium ${ROLE_COLORS[u.role]}`}>
                        {ROLE_LABELS[u.role]}
                      </span>
                    </td>
                    <td className={cls.td + ' text-slate-500 dark:text-slate-400'}>{u.email ?? '—'}</td>
                    <td className={cls.td}>
                      {u.isActive
                        ? <span className="px-2 py-1 text-xs rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Активен</span>
                        : <span className="px-2 py-1 text-xs rounded-full bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">Неактивен</span>}
                    </td>
                    <td className={cls.td + ' text-xs text-slate-400'}>
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('ru') : '—'}
                    </td>
                    <td className={cls.td}>
                      <div className="flex gap-2">
                        <button onClick={() => setModalUser(u)}
                          className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline">✏️ Изменить</button>
                        <button onClick={() => toggleActive(u)}
                          className={`text-xs hover:underline ${u.isActive ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {u.isActive ? '🚫 Деактивировать' : '✓ Активировать'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Audit log */}
      {tab === 'audit' && (
        <div className={cls.card}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className={cls.th}>Пользователь</th>
                  <th className={cls.th}>Действие</th>
                  <th className={cls.th}>Сущность</th>
                  <th className={cls.th}>Результат</th>
                  <th className={cls.th}>Подробности</th>
                  <th className={cls.th}>IP</th>
                  <th className={cls.th}>Дата</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                {loading ? (
                  <tr><td colSpan={6} className="text-center py-10 text-slate-400">Загрузка...</td></tr>
                ) : auditLogs.length === 0 ? (
                  <tr><td colSpan={6} className="text-center py-10 text-slate-400">Нет записей</td></tr>
                ) : auditLogs.map(l => (
                  <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className={cls.td}>
                      <p className="font-mono text-xs">{l.username ?? '—'}</p>
                      {l.userRole && <p className="text-xs text-slate-400">{l.userRole}</p>}
                    </td>
                    <td className={cls.td}>{l.action}</td>
                    <td className={cls.td + ' text-slate-500 dark:text-slate-400 text-xs'}>
                      {l.entityType && <span>{l.entityType}</span>}
                      {l.entityId && <span className="ml-1 font-mono">{l.entityId.slice(0,8)}</span>}
                    </td>
                    <td className={cls.td}>
                      {l.success
                        ? <span className="text-xs text-emerald-600 dark:text-emerald-400">✓ Успех</span>
                        : <span className="text-xs text-red-500">✗ Ошибка</span>}
                    </td>
                    <td className={cls.td}>{l.details}</td>
                    <td className={cls.td + ' text-xs text-slate-400 font-mono'}>{l.ipAddress ?? '—'}</td>
                    <td className={cls.td + ' text-xs text-slate-400'}>{new Date(l.createdAt).toLocaleString('ru')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalUser !== undefined && (
        <UserModal
          user={modalUser}
          onClose={() => setModalUser(undefined)}
          onSaved={() => { loadUsers(); setModalUser(undefined); }}
        />
      )}
    </div>
  );
}
