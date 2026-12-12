import type { PreviewData } from "@/lib/ai/types";
import { contrastRatio, ensureReadable, isLight, readableTextColor } from "@/lib/templates/contrast";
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
 * Placeholder and typed text share this class. The placeholder color is the
 * `--chat-placeholder` custom property set on the control.
 */
export const CHAT_FIELD_CLASS =
  "outline-none placeholder:text-[color:var(--chat-placeholder)] placeholder:opacity-100";

/** Quiet ink (border and placeholder) must clear body-text contrast on the fill. */
const FIELD_INK_MIN = 4.5;
/** Accent icons on the fill. Below this, the icon falls back to the text color. */
const FIELD_ICON_MIN = 3;
/** A dark field has to separate from the sheet, and stay dark. */
const DARK_FIELD_MIN = 1.8;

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

/** Colors for the chat composer and the in-chat booking fields. */
export interface ChatFieldChrome {
  /** White on light sheets, a lifted dark surface on dark sheets. */
  fill: string;
  /** Resting border, opaque enough to read as an editable control. */
  border: string;
  /** Typed text. */
  text: string;
  /** Placeholder, quieter than typed text and still high contrast. */
  placeholder: string;
  /** Site accent, used for the focus highlight. */
  accent: string;
  /** Soft accent halo paired with the solid focus stroke. */
  accentRing: string;
  /** Icon ink on the fill. The accent when it is legible, otherwise the text color. */
  icon: string;
  /** Inset accent stroke plus an outer ring. Applied while the control is focused. */
  focusShadow: string;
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

/** Sheet colors for the chat panel, including the editable field chrome. */
export function chatSurface(data: PreviewData): {
  background: string;
  foreground: string;
  primary: string;
  onPrimary: string;
  raised: string;
  line: string;
  chipBorder: string;
  field: ChatFieldChrome;
} {
  const colors = getColors(data);
  const template = templateName(data);
  const themeIsDark = !isLight(colors.background);
  const dark = themeIsDark || template === "grand" || template === "runway";
  const background = dark ? (themeIsDark ? colors.background : "#111111") : colors.background;
  const foreground = ensureReadable(
    dark && !themeIsDark ? "#F7F3EA" : colors.foreground,
    background,
  );
  const primary = colors.primary;
  return {
    background,
    foreground,
    primary,
    onPrimary: readableTextColor(primary),
    raised: dark ? "#1C1C1C" : colors.muted,
    line: withAlpha(foreground, 0.12),
    chipBorder: withAlpha(primary, dark ? 0.55 : 0.45),
    field: chatFieldChrome({ background, foreground, accent: primary }),
  };
}

/**
 * High-contrast chrome for a single-line or multiline chat field.
 * Light sheets get a white fill. Dark sheets get a lifted surface that stays
 * dark. The resting border and placeholder are solid colors, not faint alpha.
 */
export function chatFieldChrome(input: {
  background: string;
  foreground: string;
  accent: string;
}): ChatFieldChrome {
  const sheet = isHex6(input.background) ? input.background.toUpperCase() : "#FFF8F0";
  const fill = isLight(sheet) ? "#FFFFFF" : darkFieldFill(sheet);
  const text = readableInk(input.foreground, fill);
  const quiet = solidTone(text, fill, FIELD_INK_MIN);
  const accent = isHex6(input.accent) ? input.accent.toUpperCase() : text;
  const accentRing = withAlpha(accent, 0.7);
  const icon = contrastRatio(accent, fill) >= FIELD_ICON_MIN ? accent : text;
  return {
    fill,
    border: quiet,
    text,
    placeholder: quiet,
    accent,
    accentRing,
    icon,
    focusShadow: `inset 0 0 0 3px ${accent}, 0 0 0 5px ${accentRing}`,
  };
}

/** Inline style for a chat field. The focus shadow is the accent highlight. */
export function chatControlStyle(field: ChatFieldChrome, focused: boolean): ChatControlStyle {
  return {
    background: field.fill,
    color: field.text,
    caretColor: field.text,
    borderStyle: "solid",
    borderWidth: 1,
    borderColor: field.border,
    boxShadow: focused ? field.focusShadow : undefined,
    "--chat-placeholder": field.placeholder,
  };
}

export interface ChatControlStyle {
  background: string;
  color: string;
  caretColor: string;
  borderStyle: "solid";
  borderWidth: number;
  borderColor: string;
  boxShadow?: string;
  "--chat-placeholder": string;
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

function darkFieldFill(background: string): string {
  let chosen = mixHex(background, "#FFFFFF", 0.22);
  for (const amount of [0.16, 0.22, 0.28, 0.34]) {
    const candidate = mixHex(background, "#FFFFFF", amount);
    if (!isLight(candidate) && contrastRatio(candidate, background) >= DARK_FIELD_MIN) {
      chosen = candidate;
      break;
    }
  }
  return isLight(chosen) ? "#3A3A3A" : chosen;
}

function readableInk(foreground: string, fill: string): string {
  if (isHex6(foreground) && contrastRatio(foreground, fill) >= FIELD_INK_MIN) {
    return foreground.toUpperCase();
  }
  return ensureReadable(isHex6(foreground) ? foreground : "#1A1A1A", fill, FIELD_INK_MIN).toUpperCase();
}

/** Lightest mix of `ink` into `fill` that still clears `min` contrast. */
function solidTone(ink: string, fill: string, min: number): string {
  if (!isHex6(ink) || !isHex6(fill)) return isHex6(ink) ? ink.toUpperCase() : "#1A1A1A";
  let chosen = ink.toUpperCase();
  for (let step = 0; step <= 20; step += 1) {
    const color = mixHex(fill, ink, step / 20);
    if (contrastRatio(color, fill) >= min) {
      chosen = color;
      break;
    }
  }
  return chosen;
}

function mixHex(from: string, to: string, amount: number): string {
  const [fr, fg, fb] = rgb(from);
  const [tr, tg, tb] = rgb(to);
  const channel = (start: number, end: number) => Math.round(start + (end - start) * amount);
  return toHex(channel(fr, tr), channel(fg, tg), channel(fb, tb));
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

function isHex6(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex);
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
