
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";


CREATE SCHEMA IF NOT EXISTS products;

CREATE TABLE IF NOT EXISTS products.categories (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name        VARCHAR(100) NOT NULL,
    description TEXT,
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products.products (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    sku             VARCHAR(50) UNIQUE NOT NULL,
    name            VARCHAR(200) NOT NULL,
    description     TEXT,
    category_id     UUID REFERENCES products.categories(id),
    unit_price      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
    unit_of_measure VARCHAR(20) NOT NULL DEFAULT 'шт',
    weight_kg       NUMERIC(8,3),
    is_active       BOOLEAN DEFAULT TRUE,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_sku      ON products.products(sku);
CREATE INDEX IF NOT EXISTS idx_products_active   ON products.products(is_active);

CREATE SCHEMA IF NOT EXISTS inventory;

CREATE TABLE IF NOT EXISTS inventory.warehouses (
    id        UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name      VARCHAR(100) NOT NULL,
    address   TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory.stock_items (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id    UUID NOT NULL,
    warehouse_id  UUID NOT NULL REFERENCES inventory.warehouses(id),
    quantity      INTEGER NOT NULL DEFAULT 0,
    reserved_qty  INTEGER NOT NULL DEFAULT 0,
    min_threshold INTEGER NOT NULL DEFAULT 10,
    max_threshold INTEGER NOT NULL DEFAULT 1000,
    location_code VARCHAR(20),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at    TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (product_id, warehouse_id)
);

CREATE TABLE IF NOT EXISTS inventory.stock_movements (
    id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id     UUID NOT NULL,
    warehouse_id   UUID NOT NULL REFERENCES inventory.warehouses(id),
    movement_type  VARCHAR(20) NOT NULL,
    quantity       INTEGER NOT NULL,
    reference_id   UUID,
    reference_type VARCHAR(50),
    note           TEXT,
    created_by     VARCHAR(100),
    created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory.stock_alerts (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id    UUID NOT NULL,
    warehouse_id  UUID NOT NULL REFERENCES inventory.warehouses(id),
    quantity      INTEGER NOT NULL,
    min_threshold INTEGER NOT NULL,
    ignored       BOOLEAN NOT NULL DEFAULT FALSE,
    occurred_at   TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (product_id, warehouse_id)  -- одна запись на пару (обновляем при повторении)
);

CREATE INDEX IF NOT EXISTS idx_stock_product    ON inventory.stock_items(product_id);
CREATE INDEX IF NOT EXISTS idx_movements_product ON inventory.stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_movements_date   ON inventory.stock_movements(created_at DESC);

CREATE SCHEMA IF NOT EXISTS orders;

CREATE SEQUENCE IF NOT EXISTS orders.order_seq START 1000;

CREATE TABLE IF NOT EXISTS orders.orders (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_number  VARCHAR(20) UNIQUE NOT NULL DEFAULT ('ORD-' || LPAD(nextval('orders.order_seq')::text, 6, '0')),
    order_type    VARCHAR(20) NOT NULL,
    status        VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    supplier_name VARCHAR(200),
    customer_name VARCHAR(200),
    warehouse_id  UUID NOT NULL,
    total_amount  NUMERIC(14,2) DEFAULT 0,
    note          TEXT,
    created_by    VARCHAR(100),
    confirmed_at  TIMESTAMPTZ,
    shipped_at    TIMESTAMPTZ,
    delivered_at  TIMESTAMPTZ,
    created_at    TIMESTAMPTZ DEFAULT NOW(),
    updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders.order_items (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id     UUID NOT NULL REFERENCES orders.orders(id) ON DELETE CASCADE,
    product_id   UUID NOT NULL,
    product_sku  VARCHAR(50),
    product_name VARCHAR(200),
    quantity     INTEGER NOT NULL CHECK (quantity > 0),
    unit_price   NUMERIC(12,2) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_date   ON orders.orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_order   ON orders.order_items(order_id);

CREATE SCHEMA IF NOT EXISTS reports;

CREATE TABLE IF NOT EXISTS reports.report_snapshots (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    report_type  VARCHAR(50) NOT NULL,
    period_start DATE NOT NULL,
    period_end   DATE NOT NULL,
    data         JSONB NOT NULL DEFAULT '{}',
    generated_at TIMESTAMPTZ DEFAULT NOW()
);


CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.users (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username      VARCHAR(50) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name     VARCHAR(200) NOT NULL,
    email         VARCHAR(200),
    role          VARCHAR(20) NOT NULL DEFAULT 'Warehouse',
    is_active     BOOLEAN DEFAULT TRUE,
    created_at    TIMESTAMPTZ DEFAULT NOW(),
    updated_at    TIMESTAMPTZ DEFAULT NOW(),
    last_login_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS auth.audit_logs (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id     UUID,
    username    VARCHAR(50) NOT NULL,
    user_role   VARCHAR(20) NOT NULL,
    action      VARCHAR(50) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id   VARCHAR(100),
    details     TEXT,
    ip_address  VARCHAR(45),
    success     BOOLEAN DEFAULT TRUE,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_user      ON auth.audit_logs(username);
CREATE INDEX IF NOT EXISTS idx_audit_action    ON auth.audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_date      ON auth.audit_logs(created_at DESC);

INSERT INTO inventory.warehouses (name, address) VALUES
    ('Главный склад',    'г. Москва, ул. Складская, 1'),
    ('Склад №2 (Север)', 'г. Москва, ул. Северная, 45'),
    ('Транзитный склад', 'г. Москва, Шереметьево, терминал B')
ON CONFLICT DO NOTHING;

INSERT INTO products.categories (name, description) VALUES
    ('Электроника',      'Электронные товары и аксессуары'),
    ('Бытовая химия',    'Средства для уборки и гигиены'),
    ('Продукты питания', 'Продовольственные товары'),
    ('Инструменты',      'Ручные и электрические инструменты'),
    ('Канцелярия',       'Офисные принадлежности')
ON CONFLICT DO NOTHING;

INSERT INTO products.products (sku, name, description, category_id, unit_price, unit_of_measure, weight_kg)
SELECT 'SKU-001', 'Ноутбук ASUS VivoBook 15', '15.6", Intel Core i5, 8GB RAM',
       id, 65000.00, 'шт', 1.8
FROM products.categories WHERE name = 'Электроника'
ON CONFLICT DO NOTHING;

INSERT INTO products.products (sku, name, description, category_id, unit_price, unit_of_measure, weight_kg)
SELECT 'SKU-002', 'Мышь Logitech MX Master 3', 'Беспроводная эргономичная мышь',
       id, 5500.00, 'шт', 0.14
FROM products.categories WHERE name = 'Электроника'
ON CONFLICT DO NOTHING;

INSERT INTO products.products (sku, name, description, category_id, unit_price, unit_of_measure, weight_kg)
SELECT 'SKU-003', 'Чистящее средство Domestos', 'Универсальное дезинфицирующее средство 1L',
       id, 180.00, 'шт', 1.1
FROM products.categories WHERE name = 'Бытовая химия'
ON CONFLICT DO NOTHING;


INSERT INTO inventory.stock_items
    (product_id, warehouse_id, quantity, reserved_qty, min_threshold, max_threshold, location_code)
SELECT
    p.id,
    w.id,
    CASE
        WHEN w.name = 'Главный склад'    THEN 150
        WHEN w.name LIKE '%Север%'       THEN 80
        ELSE 30
    END,
    0,
    10,
    500,
    CONCAT(
        CHR(65 + (ROW_NUMBER() OVER () % 5)::int),
        '-',
        LPAD((ROW_NUMBER() OVER () % 10 + 1)::text, 2, '0'),
        '-',
        (ROW_NUMBER() OVER () % 5 + 1)::text
    )
FROM products.products p
CROSS JOIN inventory.warehouses w
ON CONFLICT (product_id, warehouse_id) DO NOTHING;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'orders' AND table_name = 'orders' AND column_name = 'updated_by') THEN
    ALTER TABLE orders.orders ADD COLUMN updated_by VARCHAR(100);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS auth.settings (
    key        VARCHAR(100) PRIMARY KEY,
    value      TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO auth.settings (key, value) VALUES
    ('company_name', 'Моя компания')
ON CONFLICT (key) DO NOTHING;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'inventory' AND table_name = 'stock_items'
    AND column_name = 'is_active') THEN
    ALTER TABLE inventory.stock_items ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
  END IF;
  ALTER TABLE inventory.stock_items DROP CONSTRAINT IF EXISTS stock_items_quantity_check;
  ALTER TABLE inventory.stock_items DROP CONSTRAINT IF EXISTS stock_items_reserved_qty_check;
END $$;
