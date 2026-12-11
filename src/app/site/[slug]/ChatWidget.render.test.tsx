import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
