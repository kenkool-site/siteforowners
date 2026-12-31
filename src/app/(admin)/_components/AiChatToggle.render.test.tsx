import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";

(globalThis as Record<string, unknown>).React = React;

type Root = { render(node: React.ReactNode): void; unmount(): void };

async function withRenderedToggle(
  props: {
    enabled: boolean;
    variant?: "compact" | "settings";
    isDemo?: boolean;
    plan?: string | null;
    subscriptionStatus?: string | null;
  },
  run: (container: HTMLElement) => void | Promise<void>,
) {
  const dom = new JSDOM(
    "<!doctype html><html><body><div id='root'></div></body></html>",
    { url: "http://localhost" },
  );
  const globalNames = [
    "window",
    "document",
    "HTMLElement",
    "HTMLButtonElement",
    "Event",
    "navigator",
    "IS_REACT_ACT_ENVIRONMENT",
  ] as const;
  const originals = new Map(
    globalNames.map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ]),
  );
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    Event: dom.window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
  });

  let root: Root | null = null;
  try {
    const container = dom.window.document.getElementById("root")!;
    const { createRoot } = await import("react-dom/client");
    const { AiChatToggle } = await import("./AiChatToggle");
    root = createRoot(container) as Root;
    await act(async () => {
      root!.render(
        <AiChatToggle
          tenantId="a64f7eb4-40ca-4194-ae7d-4346145399fe"
          businessName="Lolat African Hair"
          enabled={props.enabled}
          isDemo={props.isDemo ?? true}
          plan={props.plan ?? "site"}
          subscriptionStatus={props.subscriptionStatus ?? "trialing"}
          variant={props.variant}
        />,
      );
    });
    await run(container as unknown as HTMLElement);
    await act(async () => {
      root!.unmount();
    });
    root = null;
  } finally {
    if (root) await act(async () => root!.unmount());
    originals.forEach((desc, name) => {
      if (desc) Object.defineProperty(globalThis, name, desc);
      else delete (globalThis as Record<string, unknown>)[name];
    });
  }
}

test("compact toggle shows the current on/off state", async () => {
  await withRenderedToggle({ enabled: true }, (container) => {
    const sw = container.querySelector('[role="switch"]');
    assert.ok(sw);
    assert.equal(sw?.getAttribute("aria-checked"), "true");
    assert.equal(sw?.getAttribute("aria-label"), "AI chat assistant for Lolat African Hair");
    assert.match(container.textContent ?? "", /On/);
  });

  await withRenderedToggle({ enabled: false }, (container) => {
    const sw = container.querySelector('[role="switch"]');
    assert.equal(sw?.getAttribute("aria-checked"), "false");
    assert.match(container.textContent ?? "", /Off/);
  });
});

test("settings toggle is labeled and warns when a live client still cannot show chat", async () => {
  await withRenderedToggle(
    {
      enabled: true,
      variant: "settings",
      isDemo: false,
      plan: "site",
      subscriptionStatus: "active",
    },
    (container) => {
      const text = container.textContent ?? "";
      assert.match(text, /AI chat assistant/);
      assert.match(text, /site_ai plan/);
    },
  );
});
