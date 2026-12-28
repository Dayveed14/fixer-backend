-- =====================================================================
-- 2026-12-28 (c): income
-- Money the payments table can't know about: parts bought, refunds sent
-- by hand, other costs, and cash or transfers received outside Paystack.
-- Rollback: migrations/rollback/2026-12-28c_income.down.sql
-- =====================================================================

CREATE TABLE IF NOT EXISTS income_entries (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  kind        VARCHAR(20)   NOT NULL,          -- part | other | refund | received
  amount      DECIMAL(12,2) NOT NULL,
  note        VARCHAR(200)  NOT NULL,
  entry_date  DATE          NOT NULL,
  booking_id  INT           NULL,
  shipment_id INT           NULL,
  created_by  INT           NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_income_entries_date (entry_date)
);
