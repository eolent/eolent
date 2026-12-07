-- Sample shop, MySQL 8. The same tables as postgresql.sql (see there), in the current database: MySQL has no
-- schemas inside a database, so Eolent's own tables use their prefixes there (ADR 0018, decision 10).

CREATE TABLE categories (
  category_id int AUTO_INCREMENT PRIMARY KEY,
  name        varchar(100) NOT NULL UNIQUE,
  parent_id   int NULL,
  FOREIGN KEY (parent_id) REFERENCES categories (category_id)
) ENGINE=InnoDB;

CREATE TABLE products (
  product_id  int AUTO_INCREMENT PRIMARY KEY,
  sku         varchar(40)   NOT NULL UNIQUE,
  name        varchar(200)  NOT NULL,
  price       decimal(10,2) NOT NULL CHECK (price >= 0),
  category_id int           NOT NULL,
  added_on    datetime(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (category_id) REFERENCES categories (category_id)
) ENGINE=InnoDB;

CREATE TABLE customers (
  customer_id int AUTO_INCREMENT PRIMARY KEY,
  email       varchar(254) NOT NULL UNIQUE,
  full_name   varchar(200) NOT NULL,
  created_at  timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;

CREATE TABLE orders (
  order_id    bigint AUTO_INCREMENT PRIMARY KEY,
  customer_id int         NOT NULL,
  ordered_at  datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  status      varchar(10) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'paid', 'shipped')),
  FOREIGN KEY (customer_id) REFERENCES customers (customer_id)
) ENGINE=InnoDB;

CREATE TABLE order_lines (
  order_id   bigint        NOT NULL,
  line_no    smallint      NOT NULL,
  product_id int           NOT NULL,
  quantity   int           NOT NULL CHECK (quantity > 0),
  unit_price decimal(10,2) NOT NULL,
  PRIMARY KEY (order_id, line_no),
  FOREIGN KEY (order_id) REFERENCES orders (order_id),
  FOREIGN KEY (product_id) REFERENCES products (product_id)
) ENGINE=InnoDB;

CREATE VIEW product_list AS
  SELECT p.product_id, p.sku, p.name, p.price, c.name AS category
  FROM products p JOIN categories c ON c.category_id = p.category_id;

INSERT INTO categories (name) VALUES ('Tea'), ('Coffee');
INSERT INTO categories (name, parent_id) SELECT 'Green tea', category_id FROM (SELECT category_id FROM categories WHERE name = 'Tea') t;
INSERT INTO products (sku, name, price, category_id) SELECT 'TEA-001', 'Sencha', 6.50, category_id FROM categories WHERE name = 'Green tea';
INSERT INTO products (sku, name, price, category_id) SELECT 'TEA-002', 'Assam', 4.20, category_id FROM categories WHERE name = 'Tea';
INSERT INTO products (sku, name, price, category_id) SELECT 'COF-001', 'Espresso beans', 12.00, category_id FROM categories WHERE name = 'Coffee';
INSERT INTO customers (email, full_name) VALUES ('jana@example.com', 'Jana Novak'), ('petr@example.com', 'Petr Svoboda');
INSERT INTO orders (customer_id, status) SELECT customer_id, 'paid' FROM customers WHERE email = 'jana@example.com';
INSERT INTO order_lines (order_id, line_no, product_id, quantity, unit_price)
  SELECT o.order_id, 1, p.product_id, 2, p.price FROM orders o CROSS JOIN products p WHERE p.sku = 'TEA-001';
INSERT INTO order_lines (order_id, line_no, product_id, quantity, unit_price)
  SELECT o.order_id, 2, p.product_id, 1, p.price FROM orders o CROSS JOIN products p WHERE p.sku = 'COF-001';
