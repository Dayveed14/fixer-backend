-- Rollback for 2026-12-28a. Fails (changing nothing) if any visit has been
-- booked, because the old schema can't hold visits.
ALTER TABLE bookings
  MODIFY support_type ENUM('voice', 'video', 'remote_desktop') NOT NULL,
  DROP COLUMN service_id,
  DROP COLUMN service_name,
  DROP COLUMN labour_amount,
  DROP COLUMN transport_fee,
  DROP COLUMN visit_zone,
  DROP COLUMN visit_area,
  DROP COLUMN visit_address,
  DROP COLUMN contact_phone;

ALTER TABLE shipments
  DROP COLUMN specialist_name,
  DROP COLUMN specialist_cost,
  DROP COLUMN specialist_sent_at,
  DROP COLUMN specialist_returned_at;

DROP TABLE IF EXISTS services;
