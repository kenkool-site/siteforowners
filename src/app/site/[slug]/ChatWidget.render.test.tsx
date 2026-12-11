import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatWidget } from "./ChatWidget";

(globalThis as Record<string, unknown>).React = React;

test("closed launcher asks by business name on the brand pill and the mobile bar", () => {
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
  assert.match(html, />Chat</);
});
