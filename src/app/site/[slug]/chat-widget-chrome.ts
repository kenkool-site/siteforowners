import type { PreviewData } from "@/lib/ai/types";
import { contrastRatio, isLight, readableTextColor } from "@/lib/templates/contrast";
import { getColors } from "@/lib/templates/get-colors";

/** Ivory card used on dark sites so the launcher reads against a dark page. */
export const LAUNCHER_IVORY = "#F7F3EA";
/** Ink card used on light sites so the launcher reads against a light page. */
export const LAUNCHER_INK = "#141414";
const IVORY_TEXT = "#1C1915";
const INK_TEXT = "#F7F3EA";

/** Green presence dot. The cutout ring is painted in the card color. */
export const LAUNCHER_ONLINE = "#3DDC97";

/**
 * Grand and Runway paint the page black (`bg-black` / runway backdrop),
 * even when the palette's background swatch is a light cream.
 */
const DARK_PAGE_TEMPLATES = new Set(["grand", "runway"]);

/** A toolbar or URL-bar resize stays under this; a software keyboard does not. */
const KEYBOARD_GAP_PX = 120;
const CLOSED_SHEET_RATIO = 0.88;
const CLOSED_SHEET_MAX_PX = 720;

export interface LauncherChrome {
  /** True when the site page behind the launcher is dark. */
  siteIsDark: boolean;
  card: string;
  text: string;
  muted: string;
  border: string;
  shadow: string;
  action: string;
  onAction: string;
  online: string;
  /** Cutout ring around the presence dot. Matches the card surface. */
  onlineRing: string;
}

export interface SheetFrame {
  /** Distance from the layout viewport top to the sheet top, in px. */
  top: number;
  /** Distance from the layout viewport bottom to the sheet bottom, in px. */
  bottom: number;
  height: number;
  /** True when the visual viewport has shrunk enough to be the software keyboard. */
  keyboard: boolean;
}

/**
 * Whether the page surface behind the floating launcher is dark.
 * Grand and Runway are dark by template. Every other template, including
 * custom palettes, follows the background color's relative luminance.
 */
export function siteBackdropIsDark(data: PreviewData): boolean {
  if (DARK_PAGE_TEMPLATES.has(templateName(data))) return true;
  return !isLight(getColors(data).background);
}

/** High-contrast launcher colors, flipped against the site backdrop. */
export function launcherChrome(data: PreviewData): LauncherChrome {
  const siteIsDark = siteBackdropIsDark(data);
  const card = siteIsDark ? LAUNCHER_IVORY : LAUNCHER_INK;
  const text = siteIsDark ? IVORY_TEXT : INK_TEXT;
  const action = actionFill(getColors(data).primary, card);
  return {
    siteIsDark,
    card,
    text,
    muted: withAlpha(text, siteIsDark ? 0.72 : 0.78),
    border: siteIsDark ? "rgba(28, 25, 21, 0.16)" : "rgba(247, 243, 234, 0.24)",
    shadow: siteIsDark
      ? [
          "0 0 0 1px rgba(255,255,255,0.78)",
          "0 2px 4px rgba(0,0,0,0.22)",
          "0 14px 32px rgba(0,0,0,0.32)",
          "0 28px 64px rgba(0,0,0,0.42)",
        ].join(", ")
      : [
          "0 0 0 1px rgba(255,255,255,0.16)",
          "0 2px 6px rgba(0,0,0,0.18)",
          "0 16px 36px rgba(0,0,0,0.24)",
          "0 32px 64px rgba(0,0,0,0.28)",
        ].join(", "),
    action: action.bg,
    onAction: action.fg,
    online: LAUNCHER_ONLINE,
    onlineRing: card,
  };
}

/**
 * Place the mobile sheet inside the visual viewport.
 * `bottom` is the gap under the sheet (keyboard or browser chrome).
 * While the keyboard is open the sheet fills the visible height so the
 * composer sits on the keyboard. Otherwise it stays an 88dvh bottom sheet.
 */
export function sheetFrameFromViewport(viewport: {
  layoutHeight: number;
  visibleHeight: number;
  offsetTop: number;
}): SheetFrame | null {
  const layoutHeight = viewport.layoutHeight;
  const visibleHeight = viewport.visibleHeight;
  const offsetTop = Math.max(0, viewport.offsetTop);
  if (!(layoutHeight > 0) || !(visibleHeight > 0)) return null;

  const bottom = Math.max(0, Math.round(layoutHeight - offsetTop - visibleHeight));
  const keyboard = layoutHeight - visibleHeight > KEYBOARD_GAP_PX;
  const rawHeight = keyboard
    ? visibleHeight
    : Math.min(visibleHeight * CLOSED_SHEET_RATIO, CLOSED_SHEET_MAX_PX, visibleHeight);
  const height = Math.round(rawHeight);
  const top = Math.round(offsetTop + Math.max(0, visibleHeight - height));
  return { top, bottom, height, keyboard };
}

/**
 * Undo the jump iOS Safari applies to the visual viewport when a field
 * inside the pinned sheet is focused. The sheet already tracks
 * `visualViewport`, so the window scroll would hide the composer.
 */
export function pinChatSheetScroll(): void {
  if (typeof window === "undefined") return;
  if (!window.matchMedia("(max-width: 767px)").matches) return;
  requestAnimationFrame(() => {
    if (document.body.style.position === "fixed") window.scrollTo(0, 0);
  });
}

function actionFill(primary: string, card: string): { bg: string; fg: string } {
  const brand = /^#[0-9a-fA-F]{6}$/.test(primary) ? primary : "";
  if (brand && contrastRatio(brand, card) >= 2.4) {
    return { bg: brand, fg: readableTextColor(brand) };
  }
  const bg = isLight(card) ? IVORY_TEXT : LAUNCHER_IVORY;
  return { bg, fg: readableTextColor(bg) };
}

function templateName(data: PreviewData): string {
  const copy = data.generated_copy as unknown as Record<string, unknown> | undefined;
  const settings = copy?.section_settings as { template_override?: unknown } | undefined;
  const override = settings?.template_override;
  if (typeof override === "string" && override.trim()) return override.trim();
  return data.template_variant || "classic";
}

function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  if (h.length !== 6) return hex;
  const r = Number.parseInt(h.slice(0, 2), 16);
  const g = Number.parseInt(h.slice(2, 4), 16);
  const b = Number.parseInt(h.slice(4, 6), 16);
  if ([r, g, b].some((channel) => Number.isNaN(channel))) return hex;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
