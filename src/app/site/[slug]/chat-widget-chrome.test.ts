import assert from "node:assert/strict";
import test from "node:test";
import type { PreviewData } from "@/lib/ai/types";
import { contrastRatio, isLight } from "@/lib/templates/contrast";
import {
  chatControlStyle,
  chatFieldChrome,
  LAUNCHER_INK,
  LAUNCHER_IVORY,
  launcherChrome,
  sheetFrameFromViewport,
} from "./chat-widget-chrome";

function preview(overrides: Partial<PreviewData>): PreviewData {
  return {
    business_name: "BraidsBySlim",
    business_type: "braids",
    color_theme: "braids_midnight",
    services: [],
    ...overrides,
  };
}

test("grand and runway launchers flip to ivory even when the palette background is light", () => {
  for (const template_variant of ["grand", "runway"]) {
    const chrome = launcherChrome(preview({ template_variant }));
    assert.equal(chrome.siteIsDark, true);
    assert.equal(chrome.card, LAUNCHER_IVORY);
    assert.equal(isLight(chrome.text), false);
    assert.ok(contrastRatio(chrome.text, chrome.card) >= 4.5);
    assert.ok(contrastRatio(chrome.onAction, chrome.action) >= 4.5);
    assert.equal(chrome.onlineRing, chrome.card);
    assert.match(chrome.shadow, /0 0 0 1px/);
    assert.match(chrome.shadow, /rgba\(0,0,0,/);
  }
});

test("light templates and light custom palettes get a dark launcher", () => {
  const maison = launcherChrome(preview({ template_variant: "maison" }));
  assert.equal(maison.siteIsDark, false);
  assert.equal(maison.card, LAUNCHER_INK);
  assert.equal(isLight(maison.text), true);
  assert.ok(contrastRatio(maison.text, maison.card) >= 4.5);

  const classic = launcherChrome(
    preview({
      template_variant: "classic",
      business_type: "salon",
      color_theme: "salon_gold",
    }),
  );
  assert.equal(classic.card, LAUNCHER_INK);
  assert.equal(classic.action.toLowerCase(), "#c9a96e");
  assert.ok(contrastRatio(classic.onAction, classic.action) >= 4.5);
});

test("a dark custom palette on a light template flips the launcher to ivory", () => {
  const data = preview({ template_variant: "classic" });
  data.generated_copy = {
    custom_colors: {
      primary: "#E2C27A",
      secondary: "#111111",
      accent: "#E2C27A",
      background: "#111111",
      foreground: "#F7F3EA",
      muted: "#1C1C1C",
    },
  } as unknown as PreviewData["generated_copy"];
  const chrome = launcherChrome(data);
  assert.equal(chrome.card, LAUNCHER_IVORY);
  // Pale gold sits too close to ivory, so the Chat pill falls back to ink.
  assert.equal(chrome.action.toLowerCase(), "#1c1915");
  assert.ok(contrastRatio(chrome.onAction, chrome.action) >= 4.5);
});

test("sheet frame keeps an 88dvh bottom sheet until the keyboard opens", () => {
  const closed = sheetFrameFromViewport({ layoutHeight: 800, visibleHeight: 800, offsetTop: 0 });
  assert.ok(closed);
  assert.equal(closed.keyboard, false);
  assert.equal(closed.bottom, 0);
  assert.equal(closed.height, 704);
  assert.equal(closed.top, 96);
});

test("sheet frame fills the visual viewport and follows offsetTop when the keyboard is open", () => {
  const open = sheetFrameFromViewport({ layoutHeight: 800, visibleHeight: 420, offsetTop: 0 });
  assert.ok(open);
  assert.equal(open.keyboard, true);
  assert.equal(open.height, 420);
  assert.equal(open.bottom, 380);
  assert.equal(open.top, 0);

  const shifted = sheetFrameFromViewport({ layoutHeight: 800, visibleHeight: 380, offsetTop: 48 });
  assert.ok(shifted);
  assert.equal(shifted.keyboard, true);
  assert.equal(shifted.height, 380);
  assert.equal(shifted.top, 48);
  assert.equal(shifted.bottom, 372);
});

test("a short toolbar gap is not treated as the keyboard", () => {
  const toolbar = sheetFrameFromViewport({ layoutHeight: 800, visibleHeight: 720, offsetTop: 0 });
  assert.ok(toolbar);
  assert.equal(toolbar.keyboard, false);
  assert.equal(toolbar.bottom, 80);
  assert.equal(toolbar.height, 634);
  assert.equal(toolbar.top, 86);
});

test("light chat fields are white with a crisp border and readable placeholder", () => {
  const field = chatFieldChrome({
    background: "#FAF6F1",
    foreground: "#2A1F1A",
    accent: "#C9A96E",
  });
  assert.equal(field.fill, "#FFFFFF");
  assert.ok(contrastRatio(field.border, field.fill) >= 4.5);
  assert.ok(contrastRatio(field.placeholder, field.fill) >= 4.5);
  assert.ok(contrastRatio(field.text, field.fill) >= 4.5);
  assert.notEqual(field.placeholder.toLowerCase(), field.text.toLowerCase());
  assert.equal(field.accent.toLowerCase(), "#c9a96e");
  assert.match(field.focusShadow, /inset 0 0 0 3px #C9A96E/);
  // Pale gold fails on white, so the idle send icon stays the dark text color.
  assert.equal(field.icon, field.text);

  const resting = chatControlStyle(field, false);
  assert.equal(resting.background, "#FFFFFF");
  assert.equal(resting.borderWidth, 1);
  assert.equal(resting.boxShadow, undefined);
  const focused = chatControlStyle(field, true);
  assert.equal(focused.borderColor, field.border);
  assert.match(focused.boxShadow ?? "", /#C9A96E/);
});

test("dark chat fields lift off the sheet and keep a light, high-contrast border", () => {
  for (const background of ["#111111", "#050505", "#16213E", "#2C3E50"]) {
    const field = chatFieldChrome({
      background,
      foreground: "#F7F3EA",
      accent: "#E2C27A",
    });
    assert.equal(isLight(field.fill), false);
    assert.notEqual(field.fill.toLowerCase(), background.toLowerCase());
    assert.ok(contrastRatio(field.fill, background) >= 1.8);
    assert.ok(contrastRatio(field.border, field.fill) >= 4.5);
    assert.ok(contrastRatio(field.placeholder, field.fill) >= 4.5);
    assert.ok(contrastRatio(field.text, field.fill) >= 4.5);
    assert.equal(field.accent.toLowerCase(), "#e2c27a");
    assert.equal(field.icon.toLowerCase(), "#e2c27a");
  }
});
