-- =====================================================================
-- 2026-12-28 (a): service price list, home/office visits, specialist repairs
-- Run ONCE, BEFORE deploying this backend version. Back up first.
-- Rollback: migrations/rollback/2026-12-28a_services_visits.down.sql
-- =====================================================================

-- What customers can book by name (admin Pricing page).
CREATE TABLE IF NOT EXISTS services (
  id         VARCHAR(40)   PRIMARY KEY,
  name       VARCHAR(120)  NOT NULL,
  category   VARCHAR(40)   NOT NULL,
  labour     DECIMAL(12,2) NULL,               -- NULL = quoted after diagnosis
  remote     TINYINT(1)    NOT NULL DEFAULT 0,
  visit      TINYINT(1)    NOT NULL DEFAULT 0,
  pickup     TINYINT(1)    NOT NULL DEFAULT 0,
  note       VARCHAR(300)  NOT NULL DEFAULT '',
  active     TINYINT(1)    NOT NULL DEFAULT 1,
  sort_order INT           NOT NULL DEFAULT 0,
  updated_by INT           NULL,
  updated_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT IGNORE INTO services (id, name, category, labour, remote, visit, pickup, note, sort_order) VALUES
  ('windows_install', 'Windows installation or upgrade', 'Software', 10000, 0, 1, 1, 'Windows licence not included. Back up your files first.', 0),
  ('office_install', 'Microsoft Office installation', 'Software', 10000, 1, 1, 0, 'Office licence not included.', 1),
  ('windows_office_bundle', 'Windows + Office + drivers', 'Software', 17000, 0, 1, 1, 'Licences not included. Back up your files first.', 2),
  ('software_drivers', 'Drivers or other software', 'Software', 5000, 1, 1, 0, 'Paid software licences not included.', 3),
  ('cleanup_virus', 'Virus removal or slow laptop clean-up', 'Software', 8000, 1, 1, 0, '', 4),
  ('ram', 'RAM replacement or upgrade', 'Hardware', 7000, 0, 1, 1, 'The part is extra. We''ll confirm its price with you before we come.', 5),
  ('ssd', 'SSD upgrade', 'Hardware', 7000, 0, 1, 1, 'The part is extra. We''ll confirm its price with you before we come.', 6),
  ('ssd_windows', 'SSD upgrade + Windows installation', 'Hardware', 15000, 0, 1, 1, 'The SSD and Windows licence are extra. Back up your files first.', 7),
  ('battery', 'Laptop battery replacement', 'Hardware', 7000, 0, 1, 1, 'The part is extra. We''ll confirm its price with you before we come.', 8),
  ('fan_cleaning', 'Fan cleaning + new thermal paste', 'Hardware', 8000, 0, 1, 1, '', 9),
  ('keyboard', 'Laptop keyboard replacement', 'Hardware', 10000, 0, 1, 1, 'The keyboard is extra. Some laptops must be fully stripped, which costs ₦15,000. We''ll tell you before we come.', 10),
  ('diagnosis_visit', 'Diagnosis at your home or office', 'Not sure what''s wrong', 5000, 0, 1, 0, 'Taken off the labour price if you go ahead with the repair.', 11),
  ('screen', 'Screen replacement', 'Specialist repairs', NULL, 0, 0, 1, 'We collect it, check it and send you a quote to approve.', 12),
  ('motherboard', 'Motherboard faults (no power, charging, IC)', 'Specialist repairs', NULL, 0, 0, 1, 'We collect it, check it and send you a quote to approve.', 13);

-- Bookings can be a visit, and can be for a named service.
ALTER TABLE bookings
  MODIFY support_type ENUM('voice', 'video', 'remote_desktop', 'visit') NOT NULL,
  ADD COLUMN service_id    VARCHAR(40)   NULL,
  ADD COLUMN service_name  VARCHAR(120)  NULL,
  ADD COLUMN labour_amount DECIMAL(12,2) NULL,
  ADD COLUMN transport_fee DECIMAL(12,2) NULL,
  ADD COLUMN visit_zone    VARCHAR(40)   NULL,
  ADD COLUMN visit_area    VARCHAR(120)  NULL,
  ADD COLUMN visit_address VARCHAR(300)  NULL,
  ADD COLUMN contact_phone VARCHAR(30)   NULL;

-- Where a device is while an outside specialist works on it.
-- (Name and cost are never shown to customers.)
ALTER TABLE shipments
  ADD COLUMN specialist_name        VARCHAR(120)  NULL,
  ADD COLUMN specialist_cost        DECIMAL(12,2) NULL,
  ADD COLUMN specialist_sent_at     DATETIME      NULL,
  ADD COLUMN specialist_returned_at DATETIME      NULL;
