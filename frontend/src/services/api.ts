import axios from 'axios';

const BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:8080' : '');

const api = axios.create({ baseURL: BASE, timeout: 30_000 });

api.interceptors.request.use(config => {
  try {
    const stored = localStorage.getItem('warehouse_user');
    if (stored) {
      const u = JSON.parse(stored);
      if (u.token)    config.headers['Authorization'] = `Bearer ${u.token}`;
      if (u.username) config.headers['X-User-Name']   = u.username;
      if (u.role)     config.headers['X-User-Role']   = u.role;
    }
  } catch {}
  return config;
});

const MAX_RETRIES = 3;
const isTransient = (err: any) => {
  if (!err.response) return true;
  const s = err.response.status;
  return s === 502 || s === 503 || s === 504;
};

api.interceptors.response.use(
  r => r,
  async (err) => {
    const cfg: any = err.config ?? {};
    cfg.__retryCount = cfg.__retryCount ?? 0;

    const method = (cfg.method ?? 'get').toLowerCase();
    const safeForRetry = method === 'get';

    if (safeForRetry && isTransient(err) && cfg.__retryCount < MAX_RETRIES) {
      cfg.__retryCount++;
      const delay = 500 * cfg.__retryCount;
      await new Promise(r => setTimeout(r, delay));
      return api(cfg);
    }

    const msg = err.response?.data?.message ?? err.message ?? 'Ошибка сети';
    return Promise.reject(new Error(msg));
  }
);

//  Types 

export interface Product {
  id: string; sku: string; name: string; description?: string;
  categoryId?: string; categoryName?: string;
  unitPrice: number; unitOfMeasure: string; weightKg?: number;
  isActive: boolean; createdAt: string; updatedAt: string;
}

export interface Category { id: string; name: string; description?: string; productCount: number; }

export interface PagedResult<T> {
  items: T[]; totalCount: number; page: number; pageSize: number; totalPages: number;
}

export interface StockItem {
  id: string; productId: string; productSku?: string; productName?: string;
  warehouseId: string; warehouseName: string;
  quantity: number; reservedQty: number; availableQty: number;
  minThreshold: number; maxThreshold: number; isLow: boolean;
  locationCode?: string; updatedAt: string;
}

export interface StockMovement {
  id: string; productId: string; productSku?: string; productName?: string;
  warehouseId: string; warehouseName?: string;
  movementType: string; quantity: number;
  referenceId?: string; referenceType?: string;
  note?: string; createdBy?: string; createdAt: string;
}

export interface Warehouse { id: string; name: string; address?: string; isActive?: boolean; createdAt?: string; }

export interface Order {
  id: string; orderNumber: string; orderType: string; status: string;
  supplierName?: string; customerName?: string;
  warehouseId: string; totalAmount: number;
  note?: string; createdBy?: string; updatedBy?: string;
  confirmedAt?: string; shippedAt?: string; deliveredAt?: string;
  createdAt: string; updatedAt: string;
  items: OrderItem[];
}

export interface OrderItem {
  id: string; productId: string; productSku?: string; productName?: string;
  quantity: number; unitPrice: number; totalPrice: number;
}

export interface DashboardMetrics {
  totalOrders: number; deliveredOrders: number; cancelledOrders: number;
  totalRevenue: number;
  topProducts: { productId: string; totalQuantity: number }[];
  recentAlerts: StockAlert[];
}

export interface StockAlert {
  id: string;
  productId: string; productSku?: string; productName?: string;
  warehouseId: string; warehouseName?: string;
  quantity: number; minThreshold: number;
  ignored: boolean; occurredAt: string;
}

export interface AppSetting { key: string; value: string; }

//  Products API 

export const productsApi = {
  getAll: (params?: {
    page?: number; pageSize?: number; search?: string;
    categoryId?: string; activeOnly?: boolean;
  }) => api.get<PagedResult<Product>>('/products', { params }).then(r => r.data),

  getById: (id: string) => api.get<Product>(`/products/${id}`).then(r => r.data),

  create: (data: {
    sku: string; name: string; description?: string; categoryId?: string;
    unitPrice: number; unitOfMeasure: string; weightKg?: number;
  }) => api.post<Product>('/products', data).then(r => r.data),

  update: (id: string, data: Partial<Product>) =>
    api.put<Product>(`/products/${id}`, data).then(r => r.data),

  delete: (id: string) => api.delete(`/products/${id}`),

  exportCsv: () => api.get('/products?pageSize=9999&activeOnly=false').then(r => r.data),
  importCsv: (data: Array<{sku:string;name:string;unitPrice:number;unitOfMeasure:string}>) =>
    Promise.all(data.map(p => api.post<Product>('/products', p).then(r => r.data))),
};

export const categoriesApi = {
  getAll: () => api.get<Category[]>('/categories').then(r => r.data),
  create: (data: { name: string; description?: string }) =>
    api.post<Category>('/categories', data).then(r => r.data),
};

//  Inventory API 

export const inventoryApi = {
  getStock: (params?: { warehouseId?: string; productId?: string; lowOnly?: boolean }) =>
    api.get<StockItem[]>('/stock', { params }).then(r => r.data),

  getProductSummary: (productId: string) =>
    api.get(`/stock/${productId}/summary`).then(r => r.data),

  adjust: (productId: string, data: {
    warehouseId: string; quantity: number; note?: string; createdBy?: string;
  }) => api.post<StockItem>(`/stock/${productId}/adjust`, data).then(r => r.data),

  transfer: (productId: string, data: {
    fromWarehouseId: string; toWarehouseId: string;
    quantity: number; note?: string; createdBy?: string;
  }) => api.post(`/stock/${productId}/transfer`, data).then(r => r.data),

  getMovements: (params?: { productId?: string; warehouseId?: string; limit?: number }) =>
    api.get<StockMovement[]>('/stock/movements', { params }).then(r => r.data),

  getWarehouses: () => api.get<Warehouse[]>('/stock/warehouses').then(r => r.data),

  exportStockCsv: (items: StockItem[], products: Product[], warehouses: Warehouse[]) => items,
};

//  Warehouses CRUD API 

export const warehousesApi = {
  getAll: () => api.get<Warehouse[]>('/warehouses').then(r => r.data),
  create: (data: { name: string; address?: string }) =>
    api.post<Warehouse>('/warehouses', data).then(r => r.data),
  update: (id: string, data: { name: string; address?: string }) =>
    api.put<Warehouse>(`/warehouses/${id}`, data).then(r => r.data),
  delete: (id: string) => api.delete(`/warehouses/${id}`),
};

//  Orders API 

export const ordersApi = {
  getAll: (params?: {
    status?: string; orderType?: string; warehouseId?: string;
    page?: number; pageSize?: number;
  }) => api.get<{ items: Order[]; totalCount: number }>('/orders', { params }).then(r => r.data),

  getById: (id: string) => api.get<Order>(`/orders/${id}`).then(r => r.data),

  create: (data: {
    orderType: string; supplierName?: string; customerName?: string;
    warehouseId: string; note?: string; createdBy?: string;
    items: { productId?: string | null; productSku?: string | null; productName?: string | null;
              quantity: number; unitPrice: number }[];
  }) => api.post<Order>('/orders', data).then(r => r.data),

  confirm: (id: string, updatedBy?: string) =>
    api.post<Order>(`/orders/${id}/confirm`, null, { params: { updatedBy } }).then(r => r.data),
  cancel: (id: string, updatedBy?: string) =>
    api.post<Order>(`/orders/${id}/cancel`, null, { params: { updatedBy } }).then(r => r.data),
  deliver: (id: string, updatedBy?: string) =>
    api.post<Order>(`/orders/${id}/deliver`, null, { params: { updatedBy } }).then(r => r.data),
};

//  Reports API 

export const reportsApi = {
  getDashboard: () => api.get<DashboardMetrics>('/reports/dashboard').then(r => r.data),
  getAlerts: (limit = 50) =>
    api.get<StockAlert[]>('/reports/alerts', { params: { limit } }).then(r => r.data),
  saveSnapshot: () => api.post('/reports/snapshots').then(r => r.data),
  getSnapshots: () => api.get('/reports/snapshots').then(r => r.data),
};

//  Settings API 

export const settingsApi = {
  getAll: () => api.get<AppSetting[]>('/settings').then(r => r.data),
  get: (key: string) => api.get<AppSetting>(`/settings/${key}`).then(r => r.data),
  set: (key: string, value: string) =>
    api.put<AppSetting>(`/settings/${key}`, { key, value }).then(r => r.data),
};


//  Stock Alerts API 

export const stockAlertsApi = {
  getAll: (includeIgnored = true) =>
    api.get<StockAlert[]>('/stock/alerts', { params: { includeIgnored } }).then(r => r.data),
  ignore: (id: string, username?: string) =>
    api.put(`/stock/alerts/${id}/ignore`, null, { params: { username } }),
  unignore: (id: string, username?: string) =>
    api.put(`/stock/alerts/${id}/unignore`, null, { params: { username } }),
};

export default api;
