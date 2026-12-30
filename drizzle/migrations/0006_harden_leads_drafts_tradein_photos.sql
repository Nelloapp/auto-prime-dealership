-- 1) Server-controlled timestamps on public lead tables
CREATE OR REPLACE FUNCTION public.force_insert_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.created_at := now();
  IF to_jsonb(NEW) ? 'updated_at' THEN
    NEW := jsonb_populate_record(NEW, jsonb_build_object('updated_at', now()));
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER reviews_force_timestamps BEFORE INSERT ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.force_insert_timestamps();
CREATE TRIGGER trade_in_force_timestamps BEFORE INSERT ON public.trade_in_requests
  FOR EACH ROW EXECUTE FUNCTION public.force_insert_timestamps();
CREATE TRIGGER contact_messages_force_timestamps BEFORE INSERT ON public.contact_messages
  FOR EACH ROW EXECUTE FUNCTION public.force_insert_timestamps();

-- 2) Trade-in photo attach requires a one-time secret known only to the submitter
ALTER TABLE public.trade_in_requests ADD COLUMN photo_token_hash text;

CREATE OR REPLACE FUNCTION public.validate_trade_in_photo_token()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.photo_token_hash IS NOT NULL AND NEW.photo_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid photo token';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trade_in_validate_photo_token BEFORE INSERT ON public.trade_in_requests
  FOR EACH ROW EXECUTE FUNCTION public.validate_trade_in_photo_token();

DROP FUNCTION IF EXISTS public.attach_trade_in_photos(uuid, text[]);

CREATE FUNCTION public.attach_trade_in_photos(_id uuid, _photos text[], _token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  updated int;
BEGIN
  IF _token IS NULL OR length(_token) < 32 OR length(_token) > 200 THEN
    RETURN false;
  END IF;
  IF _photos IS NULL OR array_length(_photos, 1) IS NULL OR array_length(_photos, 1) > 8 THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(_photos) p WHERE length(p) > 300 OR p !~ '^permute/[A-Za-z0-9._/-]+$') THEN
    RETURN false;
  END IF;
  UPDATE public.trade_in_requests t
     SET photos = _photos,
         photo_token_hash = NULL
   WHERE t.id = _id
     AND t.photo_token_hash IS NOT NULL
     AND t.photo_token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex')
     AND coalesce(array_length(t.photos, 1), 0) = 0
     AND t.created_at > now() - interval '1 hour';
  GET DIAGNOSTICS updated = ROW_COUNT;
  RETURN updated > 0;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.attach_trade_in_photos(uuid, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_trade_in_photos(uuid, text[], text) TO service_role;

-- 3) Admin-only store for custom pages (drafts included); public row keeps only visible pages
CREATE TABLE public.site_pages_admin (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  pages jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_pages_admin TO authenticated;
GRANT ALL ON public.site_pages_admin TO service_role;
ALTER TABLE public.site_pages_admin ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins manage site pages" ON public.site_pages_admin
  FOR ALL TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'::app_role)))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::app_role)));

CREATE OR REPLACE FUNCTION public.sync_public_custom_pages()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.site_settings
     SET custom_pages = CASE
       WHEN jsonb_typeof(NEW.pages) = 'array' THEN coalesce((
         SELECT jsonb_agg(p ORDER BY ord)
           FROM jsonb_array_elements(NEW.pages) WITH ORDINALITY AS e(p, ord)
          WHERE p->'visible' IS DISTINCT FROM 'false'::jsonb
       ), '[]'::jsonb)
       ELSE '[]'::jsonb
     END
   WHERE id = true;
  RETURN NEW;
END;
$$;

CREATE TRIGGER site_pages_admin_sync AFTER INSERT OR UPDATE ON public.site_pages_admin
  FOR EACH ROW EXECUTE FUNCTION public.sync_public_custom_pages();
CREATE TRIGGER site_pages_admin_updated BEFORE UPDATE ON public.site_pages_admin
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.site_pages_admin (id, pages)
SELECT true, CASE WHEN jsonb_typeof(custom_pages) = 'array' THEN custom_pages ELSE '[]'::jsonb END
  FROM public.site_settings WHERE id = true
ON CONFLICT (id) DO NOTHING;