import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "./route";

function call(body: unknown, cookie?: string) {
  const headers = new Headers({ "content-type": "application/json" });
  if (cookie) headers.set("cookie", `admin_session=${cookie}`);
  return POST(
    new NextRequest("http://localhost/api/admin/toggle-ai-chat", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

test("toggle-ai-chat rejects unauthenticated writes before touching tenant data", async () => {
  const original = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "founder-secret";
  try {
    const missing = await call({
      tenant_id: "a64f7eb4-40ca-4194-ae7d-4346145399fe",
      ai_chat_enabled: true,
    });
    const wrong = await call(
      {
        tenant_id: "a64f7eb4-40ca-4194-ae7d-4346145399fe",
        ai_chat_enabled: true,
      },
      "not-the-password",
    );
    for (const response of [missing, wrong]) {
      assert.equal(response.status, 401);
      const body = (await response.json()) as { error?: string };
      assert.equal(body.error, "Unauthorized");
    }
  } finally {
    if (original === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = original;
  }
});

test("toggle-ai-chat fails closed when the founder secret is missing", async () => {
  const original = process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD;
  try {
    const response = await call(
      {
        tenant_id: "a64f7eb4-40ca-4194-ae7d-4346145399fe",
        ai_chat_enabled: true,
      },
      "anything",
    );
    assert.equal(response.status, 401);
  } finally {
    if (original === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = original;
  }
});

test("toggle-ai-chat requires a boolean flag after the founder is authenticated", async () => {
  const original = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "founder-secret";
  try {
    const response = await call(
      { tenant_id: "a64f7eb4-40ca-4194-ae7d-4346145399fe" },
      "founder-secret",
    );
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: string };
    assert.equal(body.error, "ai_chat_enabled must be a boolean");
  } finally {
    if (original === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = original;
  }
});
