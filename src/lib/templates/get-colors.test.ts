import assert from "node:assert/strict";
import test from "node:test";
import type { PreviewData } from "../ai/types";
import { isLight } from "./contrast";
import { getColors } from "./get-colors";

function preview(overrides: Partial<PreviewData>): PreviewData {
  return {
    business_name: "BraidsBySlim",
    business_type: "braids",
    color_theme: "braids_earth",
    services: [],
    ...overrides,
  };
}

test("getColors returns a dark palette for runway noir and a light one for a warm theme", () => {
  const dark = getColors(preview({ business_type: "salon", color_theme: "salon_runway_noir" }));
  const light = getColors(preview({ business_type: "salon", color_theme: "salon_gold" }));
  assert.equal(isLight(dark.background), false);
  assert.equal(dark.primary.toLowerCase(), "#d8b255");
  assert.equal(isLight(light.background), true);
});

test("getColors prefers custom brand colors over the theme", () => {
  const data = preview({});
  data.generated_copy = {
    custom_colors: {
      primary: "#C9A24B",
      secondary: "#111111",
      accent: "#E2C27A",
      background: "#111111",
      foreground: "#F7F3EA",
      muted: "#1C1C1C",
    },
  } as unknown as PreviewData["generated_copy"];
  const colors = getColors(data);
  assert.equal(colors.primary, "#C9A24B");
  assert.equal(colors.background, "#111111");
});
