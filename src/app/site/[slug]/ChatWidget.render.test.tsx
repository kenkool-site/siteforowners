import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chatSurface } from "./chat-widget-chrome";
import { ChatWidget } from "./ChatWidget";

(globalThis as Record<string, unknown>).React = React;

test("closed launcher asks by business name and flips to ivory on a dark page", () => {
  const html = renderToStaticMarkup(
    <ChatWidget
      locale="en"
      bookingMode="external_only"
      data={{
        slug: "braidsbyslim",
        business_name: "BraidsBySlim",
        business_type: "braids",
        color_theme: "braids_midnight",
        template_variant: "grand",
        services: [],
        booking_url: "https://glossgenius.com/slim",
      }}
    />,
  );
  assert.match(html, /Ask BraidsBySlim/);
  assert.match(html, /Prices, policies, hours/);
  assert.match(html, /Chat/);
  assert.match(html, /#F7F3EA/);
  assert.match(html, /#3DDC97/);
  assert.match(html, /lucide-message-circle/);
  assert.match(html, /safe-area-inset-bottom/);
});

test("closed launcher flips to a dark card on a light page", () => {
  const html = renderToStaticMarkup(
    <ChatWidget
      locale="en"
      bookingMode="in_site_only"
      data={{
        slug: "maison-studio",
        business_name: "Maison Studio",
        business_type: "braids",
        color_theme: "braids_midnight",
        template_variant: "maison",
        services: [],
      }}
    />,
  );
  assert.match(html, /Ask Maison Studio/);
  assert.match(html, /#141414/);
  assert.match(html, /lucide-message-circle/);
});

test("native booking opens Book now inside the chat and external booking keeps its link", () => {
  const native = renderToStaticMarkup(
    <ChatWidget
      locale="en"
      initialOpen
      bookingMode="in_site_only"
      data={{
        slug: "maison-studio",
        business_name: "Maison Studio",
        business_type: "braids",
        color_theme: "braids_midnight",
        template_variant: "maison",
        services: [{ name: "Knotless", price: "$180", duration_minutes: 180 }],
      }}
    />,
  );
  assert.match(native, /Book now/);
  assert.match(native, /tap Book now to schedule/);
  assert.doesNotMatch(native, /href="\/booking"/);
  assert.doesNotMatch(native, /Which service would you like/);

  const external = renderToStaticMarkup(
    <ChatWidget
      locale="en"
      initialOpen
      bookingMode="external_only"
      data={{
        slug: "braidsbyslim",
        business_name: "BraidsBySlim",
        business_type: "braids",
        color_theme: "braids_midnight",
        template_variant: "grand",
        services: [{ name: "Knotless", price: "$180" }],
        booking_url: "https://glossgenius.com/slim",
      }}
    />,
  );
  assert.match(external, /href="https:\/\/glossgenius.com\/slim"/);
  assert.match(external, /Book on GlossGenius/);
  assert.doesNotMatch(external, /Which service would you like/);
  assert.doesNotMatch(external, /tap Book now to schedule/);
});

test("assistant bubbles render bold, lists, and safe links without raw asterisks", () => {
  const html = renderToStaticMarkup(
    <ChatWidget
      locale="en"
      initialOpen
      initialMessages={[
        { role: "user", content: "Keep **this** literal" },
        {
          role: "assistant",
          content: [
            "Tap the **Book now** button, or call **(412) 789-8775**.",
            "",
            "- Knotless",
            "- Locs",
            "",
            "Or visit https://example.com/book",
            "Ignore [this](javascript:alert(1)) and <img src=x onerror=alert(1)>",
          ].join("\n"),
        },
      ]}
      bookingMode="external_only"
      data={{
        slug: "braidsbyslim",
        business_name: "BraidsBySlim",
        business_type: "braids",
        color_theme: "braids_midnight",
        template_variant: "grand",
        services: [],
        booking_url: "https://glossgenius.com/slim",
      }}
    />,
  );
  assert.match(html, /<strong>Book now<\/strong>/);
  assert.match(html, /<strong>\(412\) 789-8775<\/strong>/);
  assert.match(html, /<li>Knotless<\/li>/);
  assert.match(html, /href="https:\/\/example.com\/book"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /Keep \*\*this\*\* literal/);
  assert.doesNotMatch(html, /\*\*Book now\*\*/);
  assert.doesNotMatch(html, /javascript:/);
  assert.doesNotMatch(html, /<img/i);
  assert.match(html, /&lt;img/);
});

test("the open composer is a white field with a real border and a legible send button", () => {
  const data = {
    slug: "braidsbyslim",
    business_name: "BraidsBySlim",
    business_type: "braids" as const,
    color_theme: "braids_midnight" as const,
    template_variant: "maison",
    services: [],
  };
  const html = renderToStaticMarkup(
    <ChatWidget locale="en" initialOpen bookingMode="external_only" data={data} />,
  );
  const field = chatSurface(data).field;
  assert.equal(field.fill, "#FFFFFF");
  assert.match(html, /placeholder="Ask anything\.\.\."/);
  assert.match(html, /placeholder:text-\[color:var\(--chat-placeholder\)\]/);
  assert.match(html, new RegExp(`--chat-placeholder:${field.placeholder}`, "i"));
  assert.match(html, /background:#FFFFFF/i);
  assert.match(html, new RegExp(`border-color:${field.border}`, "i"));
  assert.match(html, /border-width:1px/);
  assert.doesNotMatch(html, /placeholder:opacity-50/);
  const send = html.match(/<button[^>]*aria-label="Send"[^>]*>/)?.[0] ?? "";
  assert.match(send, /opacity:1/);
  assert.doesNotMatch(send, /opacity-40/);
  assert.match(send, new RegExp(field.icon, "i"));
});

test("a dark sheet composer uses a lifted field instead of the sheet color", () => {
  const data = {
    slug: "braidsbyslim",
    business_name: "BraidsBySlim",
    business_type: "braids" as const,
    color_theme: "braids_midnight" as const,
    template_variant: "grand",
    services: [],
  };
  const html = renderToStaticMarkup(
    <ChatWidget locale="en" initialOpen bookingMode="external_only" data={data} />,
  );
  const surface = chatSurface(data);
  assert.notEqual(surface.background.toLowerCase(), "#ffffff");
  assert.notEqual(surface.field.fill.toLowerCase(), "#ffffff");
  assert.notEqual(surface.field.fill.toLowerCase(), surface.background.toLowerCase());
  assert.match(html, new RegExp(`background:${surface.field.fill}`, "i"));
  assert.match(html, new RegExp(`border-color:${surface.field.border}`, "i"));
});
