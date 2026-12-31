"use client";

import { useState } from "react";
import { isAiChatAllowed } from "@/lib/ai/chat-access";

interface AiChatToggleProps {
  tenantId: string;
  businessName: string;
  enabled: boolean;
  isDemo: boolean;
  plan: string | null;
  subscriptionStatus: string | null;
  variant?: "compact" | "settings";
  onToggled?: (enabled: boolean) => void;
}

/**
 * Founder-only on/off switch for `tenants.ai_chat_enabled`. Saves immediately
 * through `/api/admin/toggle-ai-chat`. Used on the Clients/Demos lists and
 * the site editor so Kenneth can flip the assistant without SQL.
 */
export function AiChatToggle({
  tenantId,
  businessName,
  enabled,
  isDemo,
  plan,
  subscriptionStatus,
  variant = "compact",
  onToggled,
}: AiChatToggleProps) {
  const [on, setOn] = useState(enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const publicVisible = isAiChatAllowed({
    ai_chat_enabled: on,
    is_demo: isDemo,
    plan,
    subscription_status: subscriptionStatus,
  });

  const handleToggle = async () => {
    const next = !on;
    setSaving(true);
    setError("");
    setOn(next);
    try {
      const res = await fetch("/api/admin/toggle-ai-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id: tenantId, ai_chat_enabled: next }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        ai_chat_enabled?: boolean;
      };
      if (!res.ok) {
        setOn(!next);
        setError(data.error || "Failed to update AI chat");
        return;
      }
      const saved = data.ai_chat_enabled === true;
      setOn(saved);
      onToggled?.(saved);
    } catch {
      setOn(!next);
      setError("Failed to update AI chat");
    } finally {
      setSaving(false);
    }
  };

  const switchButton = (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`AI chat assistant for ${businessName}`}
      disabled={saving}
      onClick={handleToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
        on ? "bg-green-500" : "bg-gray-300"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
          on ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );

  if (variant === "compact") {
    return (
      <div className="flex flex-col items-start gap-1">
        <div className="flex items-center gap-2 whitespace-nowrap">
          {switchButton}
          <span className={`text-xs font-medium ${on ? "text-green-700" : "text-gray-500"}`}>
            {saving ? "Saving..." : on ? "On" : "Off"}
          </span>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <section className="rounded-xl border bg-white p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-gray-900">AI chat assistant</h2>
          <p className="mt-1 text-xs text-gray-500">
            Turns the website chat widget on or off for this site. Saves immediately.
          </p>
          {on && !publicVisible && (
            <p className="mt-2 text-xs text-amber-700">
              The switch is on, but the public site still hides chat until this
              client is on the site_ai plan with an active or trialing subscription.
            </p>
          )}
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </div>
        <div className="flex items-center gap-2">
          {switchButton}
          <span className={`text-sm font-medium ${on ? "text-green-700" : "text-gray-500"}`}>
            {saving ? "Saving..." : on ? "On" : "Off"}
          </span>
        </div>
      </div>
    </section>
  );
}
