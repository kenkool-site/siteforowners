import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const migrationUrl = new URL("../../../supabase/migrations/074_ai_chat.sql", import.meta.url);

test("ai chat migration adds plan, the assistant switch, FAQ notes, and service-role usage", () => {
  assert.equal(existsSync(migrationUrl), true);
  const sql = readFileSync(migrationUrl, "utf8");
  assert.match(sql, /ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'site'/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS ai_chat_enabled boolean NOT NULL DEFAULT false/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS ai_monthly_msg_cap integer NOT NULL DEFAULT 1500/);
  assert.match(sql, /CHECK \(plan IN \('site', 'site_ai'\)\)/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS ai_faq text/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.ai_chat_usage/);
  assert.match(sql, /tenant_id uuid NOT NULL REFERENCES tenants\(id\)/);
  assert.match(sql, /month text NOT NULL/);
  assert.match(sql, /messages integer NOT NULL DEFAULT 0/);
  assert.match(sql, /input_tokens integer NOT NULL DEFAULT 0/);
  assert.match(sql, /output_tokens integer NOT NULL DEFAULT 0/);
  assert.match(sql, /created_at timestamptz NOT NULL DEFAULT now\(\)/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.ai_chat_usage FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.ai_chat_usage TO service_role/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.increment_ai_chat_usage/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.increment_ai_chat_usage\(uuid, text, integer, integer\) TO service_role/);
});
