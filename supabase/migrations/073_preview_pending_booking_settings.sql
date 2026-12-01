-- Snapshot of booking-calendar settings taken when a preview is duplicated
-- from a live tenant. The copy has no tenant until Go live, so these values
-- cannot live on booking_settings yet. Applied once, when that copy is first
-- provisioned. Null on every preview that was not duplicated from a tenant.
ALTER TABLE previews
  ADD COLUMN IF NOT EXISTS pending_booking_settings jsonb;

COMMENT ON COLUMN previews.pending_booking_settings IS
  'Booking calendar snapshot (working hours, slot limits, blocked dates, checkout mode) for a duplicated preview. Applied only when a tenant is first created for that copy.';
