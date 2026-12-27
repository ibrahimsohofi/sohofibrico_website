-- SOHOFIBRICO storefront checkout schema.
-- Run this file inside the database configured by the storefront API's DB_NAME
-- (the default is `products_manager`).
--
-- This file creates only the tables owned by the storefront API: the three checkout
-- tables, `shop_order_events` (audit trail + customer notifications), `shop_customers`
-- for customer accounts, `shop_password_resets` for password-reset links,
-- `shop_verifications` for e-mail links / phone codes, and `shop_staff_users` for the
-- /equipe back office.
-- Core `products`, `categories`, and `sales` tables are owned by Products Manager
-- and are defined in the existing databases/products_manager.sql schema.
-- Order item and reservation product_id values intentionally have no foreign key
-- to products, so order history survives product removal or catalogue changes.
-- All tables use InnoDB because checkout relies on row locks and transactions.

CREATE TABLE IF NOT EXISTS shop_orders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_number VARCHAR(40) NOT NULL UNIQUE,
    idempotency_key VARCHAR(100) NULL UNIQUE,
    request_hash CHAR(64) NULL,
    status ENUM('pending','confirmed','shipped','delivered','cancelled') NOT NULL DEFAULT 'pending',
    customer_name VARCHAR(160) NOT NULL,
    customer_phone VARCHAR(20) NOT NULL,
    customer_email VARCHAR(160) NULL,
    -- Set when the order was placed while signed in (GET /api/shop/orders lists by this).
    customer_id INT NULL,
    delivery_method ENUM('delivery','pickup') NOT NULL DEFAULT 'delivery',
    city VARCHAR(120) NULL,
    address TEXT NULL,
    notes TEXT NULL,
    payment_method VARCHAR(30) NOT NULL DEFAULT 'cash_on_delivery',
    language VARCHAR(5) NOT NULL DEFAULT 'fr',
    subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
    delivery_fee DECIMAL(10,2) NOT NULL DEFAULT 0,
    total DECIMAL(12,2) NOT NULL DEFAULT 0,
    reservation_expires_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_shop_orders_status (status),
    INDEX idx_shop_orders_phone (customer_phone),
    INDEX idx_shop_orders_created (created_at),
    INDEX idx_shop_orders_expiry (status, reservation_expires_at),
    INDEX idx_shop_orders_customer (customer_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shop_order_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    product_id INT NOT NULL,
    product_name VARCHAR(255) NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,
    quantity INT NOT NULL,
    line_total DECIMAL(12,2) NOT NULL,
    INDEX idx_shop_order_items_order (order_id),
    INDEX idx_shop_order_items_product (product_id),
    CONSTRAINT fk_shop_order_items_order
        FOREIGN KEY (order_id) REFERENCES shop_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shop_stock_reservations (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL,
    status ENUM('reserved','expired','released','consumed') NOT NULL DEFAULT 'reserved',
    expires_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_shop_reservation_order_product (order_id, product_id),
    INDEX idx_shop_reservations_product_live (product_id, status, expires_at),
    INDEX idx_shop_reservations_expiry (status, expires_at),
    CONSTRAINT fk_shop_reservations_order
        FOREIGN KEY (order_id) REFERENCES shop_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Customer accounts (storefront sign-up / sign-in). E-mails are stored lower-case and are
-- unique under the case-insensitive collation. `token_version` is bumped on sign-out to
-- revoke every bearer token previously issued to the account. `email_verified_at` /
-- `phone_verified_at` are set when the shopper proves that contact detail: only a proven
-- channel is used to attach guest orders to the account (see claimGuestOrders).
CREATE TABLE IF NOT EXISTS shop_customers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    email VARCHAR(190) NOT NULL,
    phone VARCHAR(20) NULL,
    password_hash VARCHAR(255) NOT NULL,
    token_version INT NOT NULL DEFAULT 1,
    email_verified_at DATETIME NULL,
    phone_verified_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_shop_customers_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per issued reset link. Only the SHA-256 hash of the token is stored; a link is
-- usable while `used_at` is NULL and `expires_at` (UTC) is in the future. Issuing a new link
-- or completing a reset closes every outstanding row for the account.
CREATE TABLE IF NOT EXISTS shop_password_resets (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_shop_password_resets_token (token_hash),
    INDEX idx_shop_password_resets_customer (customer_id, used_at, expires_at),
    CONSTRAINT fk_shop_password_resets_customer
        FOREIGN KEY (customer_id) REFERENCES shop_customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Verification tokens: a long link token for e-mail, a 6-digit code for phone. Only the
-- SHA-256 hash is stored; `used_at` is set when confirmed and confirming closes every other
-- outstanding row for the same account + channel.
CREATE TABLE IF NOT EXISTS shop_verifications (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    channel ENUM('email','phone') NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_shop_verifications_token (token_hash),
    INDEX idx_shop_verifications_customer (customer_id, channel, used_at, expires_at),
    CONSTRAINT fk_shop_verifications_customer
        FOREIGN KEY (customer_id) REFERENCES shop_customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Audit trail per order: one row for every state change, staff action, internal note and
-- customer notification (`notified` rows record what was sent to the customer, one per channel).
-- `actor_name` is kept as text so the history still reads correctly if a staff account is removed.
CREATE TABLE IF NOT EXISTS shop_order_events (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    type ENUM('created','confirmed','shipped','delivered','cancelled','expired','note','notified') NOT NULL,
    note VARCHAR(500) NULL,
    actor_id INT NULL,
    actor_name VARCHAR(160) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_shop_order_events_order (order_id, id),
    INDEX idx_shop_order_events_type (type, created_at),
    CONSTRAINT fk_shop_order_events_order
        FOREIGN KEY (order_id) REFERENCES shop_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Back-office staff (/equipe). Accounts are created only from `scripts/staff-user.js`.
-- `token_version` is bumped on sign-out, password change and disable/enable to revoke sessions.
CREATE TABLE IF NOT EXISTS shop_staff_users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    email VARCHAR(190) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('staff','manager') NOT NULL DEFAULT 'staff',
    is_active TINYINT NOT NULL DEFAULT 1,
    token_version INT NOT NULL DEFAULT 1,
    last_login_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_shop_staff_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
