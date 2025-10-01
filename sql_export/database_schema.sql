-- Navratna Jewellers Database Schema
-- For MySQL/MariaDB (cPanel compatible)
-- Created: October 2025

-- Create Database
CREATE DATABASE IF NOT EXISTS navratna_jewellers CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE navratna_jewellers;

-- Table: suppliers
CREATE TABLE IF NOT EXISTS suppliers (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    contact VARCHAR(50) DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Table: jewellery_entries
CREATE TABLE IF NOT EXISTS jewellery_entries (
    id VARCHAR(36) PRIMARY KEY,
    entry_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    voucher_image VARCHAR(255) NOT NULL,
    notes TEXT DEFAULT NULL,
    status VARCHAR(20) DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_entry_date (entry_date),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Table: jewellery_items
CREATE TABLE IF NOT EXISTS jewellery_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    entry_id VARCHAR(36) NOT NULL,
    supplier_id VARCHAR(36) NOT NULL,
    supplier_name VARCHAR(255) NOT NULL,
    purity DECIMAL(5,2) NOT NULL,
    gross_weight DECIMAL(10,3) NOT NULL,
    net_weight DECIMAL(10,3) NOT NULL,
    wastage_percent DECIMAL(5,2) DEFAULT 0,
    fine_payable DECIMAL(10,3) NOT NULL,
    extra_charges DECIMAL(10,2) DEFAULT 0,
    jewellery_image VARCHAR(255) DEFAULT NULL,
    FOREIGN KEY (entry_id) REFERENCES jewellery_entries(id) ON DELETE CASCADE,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
    INDEX idx_entry (entry_id),
    INDEX idx_supplier (supplier_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Table: settlements
CREATE TABLE IF NOT EXISTS settlements (
    id VARCHAR(36) PRIMARY KEY,
    supplier_id VARCHAR(36) NOT NULL,
    supplier_name VARCHAR(255) NOT NULL,
    settlement_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    settlement_type VARCHAR(20) NOT NULL,
    amount DECIMAL(10,3) NOT NULL,
    rate_per_gram DECIMAL(10,2) DEFAULT NULL,
    notes TEXT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
    INDEX idx_supplier (supplier_id),
    INDEX idx_settlement_date (settlement_date),
    INDEX idx_settlement_type (settlement_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sample data for testing (Optional - Remove in production)
INSERT INTO suppliers (id, name, contact) VALUES 
    ('sample-1', 'Ketan', '9876543210'),
    ('sample-2', 'Milan', '9876543211'),
    ('sample-3', 'Sonu', '9876543212');

-- Notes:
-- 1. settlement_type can be: 'fine_metal', 'rate_cut', 'money'
-- 2. status can be: 'pending', 'settled', 'dispute'
-- 3. All weights are in grams
-- 4. All monetary values are in Indian Rupees (₹)
-- 5. fine_payable formula: Net Weight × (Purity + Wastage) ÷ 100
