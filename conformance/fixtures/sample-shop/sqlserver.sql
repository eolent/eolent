-- Sample shop, SQL Server. The same tables as postgresql.sql (see there).

CREATE SCHEMA shop;
GO

CREATE TABLE shop.categories (
  category_id int IDENTITY(1,1) PRIMARY KEY,
  name        nvarchar(100) NOT NULL UNIQUE,
  parent_id   int NULL REFERENCES shop.categories (category_id)
);

CREATE TABLE shop.products (
  product_id  int IDENTITY(1,1) PRIMARY KEY,
  sku         nvarchar(40)  NOT NULL UNIQUE,
  name        nvarchar(200) NOT NULL,
  price       decimal(10,2) NOT NULL CHECK (price >= 0),
  category_id int           NOT NULL REFERENCES shop.categories (category_id),
  added_on    datetime2(6)  NOT NULL DEFAULT sysdatetime()
);

CREATE TABLE shop.customers (
  customer_id int IDENTITY(1,1) PRIMARY KEY,
  email       nvarchar(254) NOT NULL UNIQUE,
  full_name   nvarchar(200) NOT NULL,
  created_at  datetimeoffset(6) NOT NULL DEFAULT sysdatetimeoffset()
);

CREATE TABLE shop.orders (
  order_id    bigint IDENTITY(1,1) PRIMARY KEY,
  customer_id int          NOT NULL REFERENCES shop.customers (customer_id),
  ordered_at  datetime2(6) NOT NULL DEFAULT sysdatetime(),
  status      nvarchar(10) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'paid', 'shipped'))
);

CREATE TABLE shop.order_lines (
  order_id   bigint        NOT NULL REFERENCES shop.orders (order_id),
  line_no    smallint      NOT NULL,
  product_id int           NOT NULL REFERENCES shop.products (product_id),
  quantity   int           NOT NULL CHECK (quantity > 0),
  unit_price decimal(10,2) NOT NULL,
  PRIMARY KEY (order_id, line_no)
);
GO

CREATE VIEW shop.product_list AS
  SELECT p.product_id, p.sku, p.name, p.price, c.name AS category
  FROM shop.products p JOIN shop.categories c ON c.category_id = p.category_id;
GO

INSERT INTO shop.categories (name) VALUES ('Tea'), ('Coffee');
INSERT INTO shop.categories (name, parent_id) SELECT 'Green tea', category_id FROM shop.categories WHERE name = 'Tea';
INSERT INTO shop.products (sku, name, price, category_id) SELECT 'TEA-001', 'Sencha', 6.50, category_id FROM shop.categories WHERE name = 'Green tea';
INSERT INTO shop.products (sku, name, price, category_id) SELECT 'TEA-002', 'Assam', 4.20, category_id FROM shop.categories WHERE name = 'Tea';
INSERT INTO shop.products (sku, name, price, category_id) SELECT 'COF-001', 'Espresso beans', 12.00, category_id FROM shop.categories WHERE name = 'Coffee';
INSERT INTO shop.customers (email, full_name) VALUES ('jana@example.com', 'Jana Novak'), ('petr@example.com', 'Petr Svoboda');
INSERT INTO shop.orders (customer_id, status) SELECT customer_id, 'paid' FROM shop.customers WHERE email = 'jana@example.com';
INSERT INTO shop.order_lines (order_id, line_no, product_id, quantity, unit_price)
  SELECT o.order_id, 1, p.product_id, 2, p.price FROM shop.orders o CROSS JOIN shop.products p WHERE p.sku = 'TEA-001';
INSERT INTO shop.order_lines (order_id, line_no, product_id, quantity, unit_price)
  SELECT o.order_id, 2, p.product_id, 1, p.price FROM shop.orders o CROSS JOIN shop.products p WHERE p.sku = 'COF-001';
