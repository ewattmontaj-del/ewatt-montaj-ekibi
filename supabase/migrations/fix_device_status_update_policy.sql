-- EWATT — TECHNICAL SERVICE DEVICE STATUS UPDATE POLICY
-- -----------------------------------------------------------------------------
-- Problem: after the v18 hardening, `devices` UPDATE is restricted to admins.
-- Approved non-admin users therefore cannot advance a device status.
--
-- This migration:
--   1. Adds an RLS UPDATE policy named `devices_update_approved_users` for
--      authenticated + approved users. Existing admin policies are untouched.
--   2. Adds a BEFORE UPDATE trigger because PostgreSQL RLS policies cannot
--      restrict individual columns. The trigger rejects changes to critical
--      columns (id, created_by, musteri_id/customer_id, etc.).
--
-- Editable by approved non-admin users:
--   - durum
--   - notlar (when the column exists)
--   - teknisyen / technician
--
-- Conditional exceptions needed by the existing status flow:
--   - teslim_tarihi: only when `durum` changes in the same UPDATE
--     ("Teslim Edildi" writes it, "Kargoda" clears it).
--   - updated_at: system-managed timestamp, ignored by the column guard.
-- -----------------------------------------------------------------------------

-- 1) RLS UPDATE policy for approved, authenticated users.
--    The existing admin policy (e.g. ewatt_v18_update_devices) is NOT dropped
--    or altered; admins keep their full UPDATE access through that policy.
DROP POLICY IF EXISTS devices_update_approved_users ON public.devices;

CREATE POLICY devices_update_approved_users
  ON public.devices
  FOR UPDATE
  TO authenticated
  USING (public.ewatt_is_approved_user())
  WITH CHECK (public.ewatt_is_approved_user());

-- 2) Column-level guard.
--    RLS works at row level, so this trigger enforces the "only these columns"
--    rule. Admins and service_role keep unrestricted UPDATEs.
CREATE OR REPLACE FUNCTION public.ewatt_devices_guard_approved_update_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  col text;
  changed_cols text[] := ARRAY[]::text[];
  new_row jsonb := to_jsonb(NEW);
  old_row jsonb := to_jsonb(OLD);
  editable_cols text[] := ARRAY['durum', 'notlar', 'teknisyen', 'technician'];
BEGIN
  -- Admin policy remains authoritative; do not narrow admin updates.
  IF public.ewatt_is_admin_user() THEN
    RETURN NEW;
  END IF;

  -- Users who are not approved are rejected by the RLS policy above.
  -- Returning NEW here keeps error reporting consistent with RLS.
  IF NOT public.ewatt_is_approved_user() THEN
    RETURN NEW;
  END IF;

  FOR col IN
    SELECT k.key
    FROM jsonb_object_keys(new_row) AS k(key)
  LOOP
    -- Ignore only if the value did not actually change.
    IF (new_row -> col) IS NOT DISTINCT FROM (old_row -> col) THEN
      CONTINUE;
    END IF;

    IF col = ANY(editable_cols) THEN
      CONTINUE;
    END IF;

    -- Status flow writes/clears teslim_tarihi together with `durum`.
    IF col = 'teslim_tarihi'
       AND (new_row -> 'durum') IS DISTINCT FROM (old_row -> 'durum') THEN
      CONTINUE;
    END IF;

    -- System-managed timestamp; other triggers may update it.
    IF col = 'updated_at' THEN
      CONTINUE;
    END IF;

    changed_cols := changed_cols || col;
  END LOOP;

  IF array_length(changed_cols, 1) > 0 THEN
    RAISE EXCEPTION
      'Bu alanları güncelleme yetkiniz yok: %',
      array_to_string(changed_cols, ', ')
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ewatt_devices_guard_approved_update_columns() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ewatt_devices_guard_approved_update_columns() TO authenticated, service_role;

DROP TRIGGER IF EXISTS devices_update_approved_users_column_guard ON public.devices;

CREATE TRIGGER devices_update_approved_users_column_guard
  BEFORE UPDATE ON public.devices
  FOR EACH ROW
  EXECUTE FUNCTION public.ewatt_devices_guard_approved_update_columns();
