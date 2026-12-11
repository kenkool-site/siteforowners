-- Phase 1 AI chat assistant.
--
-- `plan` is the commercial tier: 'site' (website only) or 'site_ai'
-- (website + assistant). Chat stays off until a founder sets
-- ai_chat_enabled. Demo tenants can be enabled without changing plan;
-- paying tenants also need plan = 'site_ai' and an active or trialing
-- subscription (enforced in the app, not in this constraint).
--
-- Enable a demo such as braidsbyslim after this migration:
--   UPDATE tenants SET ai_chat_enabled = true
--   WHERE subdomain = 'braidsbyslim' OR preview_slug = 'braidsbyslim';
-- Optional stylist notes the assistant may quote:
--   UPDATE previews SET ai_faq = '...' WHERE slug = 'braidsbyslim';

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'site',
  ADD COLUMN IF NOT EXISTS ai_chat_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_monthly_msg_cap integer NOT NULL DEFAULT 1500;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tenants_plan_check'
  ) THEN
    ALTER TABLE tenants
      ADD CONSTRAINT tenants_plan_check CHECK (plan IN ('site', 'site_ai'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tenants_ai_monthly_msg_cap_check'
  ) THEN
    ALTER TABLE tenants
      ADD CONSTRAINT tenants_ai_monthly_msg_cap_check CHECK (ai_monthly_msg_cap >= 0);
  END IF;
END $$;

COMMENT ON COLUMN tenants.plan IS
  'Commercial tier: site (website only) or site_ai (website + AI chat assistant).';
COMMENT ON COLUMN tenants.ai_chat_enabled IS
  'Founder switch for the public website assistant. Still requires a demo tenant, or plan site_ai with an active/trialing subscription.';
COMMENT ON COLUMN tenants.ai_monthly_msg_cap IS
  'Maximum completed assistant replies stored in ai_chat_usage for the UTC month. Default 1500.';

ALTER TABLE previews
  ADD COLUMN IF NOT EXISTS ai_faq text;

COMMENT ON COLUMN previews.ai_faq IS
  'Optional stylist FAQ and notes the website assistant may quote. Empty means the assistant only uses services, hours, policies, and contact facts.';

CREATE TABLE IF NOT EXISTS public.ai_chat_usage (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  month text NOT NULL,
  messages integer NOT NULL DEFAULT 0,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, month),
  CONSTRAINT ai_chat_usage_month_check CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT ai_chat_usage_messages_check CHECK (messages >= 0),
  CONSTRAINT ai_chat_usage_input_tokens_check CHECK (input_tokens >= 0),
  CONSTRAINT ai_chat_usage_output_tokens_check CHECK (output_tokens >= 0)
);

COMMENT ON TABLE public.ai_chat_usage IS
  'Monthly AI chat usage per tenant. Service role only. month is UTC YYYY-MM.';

ALTER TABLE public.ai_chat_usage ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ai_chat_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_chat_usage TO service_role;

-- Atomic increment after a completed assistant reply. Service role only.
CREATE OR REPLACE FUNCTION public.increment_ai_chat_usage(
  p_tenant_id uuid,
  p_month text,
  p_input_tokens integer,
  p_output_tokens integer
) RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  new_count integer;
  safe_input integer;
  safe_output integer;
BEGIN
  IF p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'invalid month';
  END IF;

  safe_input := GREATEST(COALESCE(p_input_tokens, 0), 0);
  safe_output := GREATEST(COALESCE(p_output_tokens, 0), 0);

  INSERT INTO ai_chat_usage (tenant_id, month, messages, input_tokens, output_tokens)
  VALUES (p_tenant_id, p_month, 1, safe_input, safe_output)
  ON CONFLICT (tenant_id, month)
  DO UPDATE SET
    messages = ai_chat_usage.messages + 1,
    input_tokens = ai_chat_usage.input_tokens + EXCLUDED.input_tokens,
    output_tokens = ai_chat_usage.output_tokens + EXCLUDED.output_tokens
  RETURNING messages INTO new_count;

  RETURN new_count;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_ai_chat_usage(uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_ai_chat_usage(uuid, text, integer, integer) TO service_role;
