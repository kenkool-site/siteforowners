import type { PreviewData } from "@/lib/ai/types";
import { lightPaletteFromBrandColors } from "@/lib/templates/brand-palette";
import { THEMES_BY_VERTICAL, type ThemeColors } from "@/lib/templates/themes";

const FALLBACK_COLORS: ThemeColors = {
  primary: "#B8860B",
  secondary: "#FFFDD0",
  accent: "#DAA520",
  background: "#FFF8F0",
  foreground: "#2D2017",
  muted: "#F5E6D3",
};

/**
 * Brand palette for a tenant site. Custom colors win, then a palette derived
 * from brand swatches, then the selected color theme. Dark themes (Grand /
 * noir) and light themes (Maison and the warm defaults) both come from here.
 */
export function getColors(data: PreviewData): ThemeColors {
  const copy = data.generated_copy as unknown as Record<string, unknown> | undefined;
  const customColors = copy?.custom_colors as ThemeColors | undefined;
  if (customColors && customColors.primary) {
    return customColors;
  }
  const fromBrand = lightPaletteFromBrandColors(copy?.brand_colors);
  if (fromBrand) {
    return fromBrand;
  }
  const themes = THEMES_BY_VERTICAL[data.business_type];
  const theme = themes?.find((item) => item.id === data.color_theme);
  return theme?.colors ?? themes?.[0]?.colors ?? FALLBACK_COLORS;
}
