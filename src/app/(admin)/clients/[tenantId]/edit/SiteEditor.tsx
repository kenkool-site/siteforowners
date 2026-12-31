"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { TemplateOrchestrator } from "@/components/templates";
import {
  DEFAULT_HOURS,
  getHoursSource,
  parseGoogleHoursString,
} from "@/lib/defaults/businessHours";
import type { BusinessHours, BusinessType, ColorTheme, ServiceItem } from "@/lib/ai/types";
import type { BookingModePolicy } from "@/lib/admin-auth";
import {
  categoryNamesFromBookingCategories,
  mergeCategorizedServicesWithFlatPayload,
  servicesFromBookingCategories,
} from "@/lib/booking-import-services";
import { ServiceRow } from "@/app/site/[slug]/admin/_components/ServiceRow";
import { ServiceReorderRow } from "@/app/site/[slug]/admin/_components/ServiceReorderRow";
import { GalleryEditor } from "@/app/site/[slug]/admin/_components/GalleryEditor";
import { GalleryVideoEditor } from "@/app/site/[slug]/admin/_components/GalleryVideoEditor";
import { AboutImagePicker } from "@/app/site/[slug]/admin/_components/AboutImagePicker";
import { DepositEditor, type DepositSettingsState } from "@/app/site/[slug]/admin/services/DepositEditor";
import { THEMES_BY_VERTICAL, type ThemeColors } from "@/lib/templates/themes";
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";
import { FounderUpdatesPanel } from "./FounderUpdatesPanel";
import { buildLandingSlug } from "@/lib/seo-landing";
import { buildSocialLinksPayload, socialLinkToDisplayValue } from "@/lib/social-links";
import { persistedServiceDescription } from "@/lib/service-description";
import { normalizePendingBookingSnapshot } from "@/lib/pending-booking-settings";
import { DuplicatePreviewButton } from "@/app/(admin)/previews/DuplicatePreviewButton";
import { AiChatToggle } from "@/app/(admin)/_components/AiChatToggle";

export interface SiteEditorProps {
  tenant: Record<string, unknown>;
  preview: Record<string, unknown>;
  initialDeposit: DepositSettingsState;
}

interface ProductItem {
  name: string;
  price: string;
  description?: string;
  image?: string;
}

function uniqueCategoryOrderFromServices(services: ServiceItem[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of services) {
    const c = s.category?.trim();
    if (!c || seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  return out;
}

function labelForSource(source: "booking" | "google" | "custom" | "default"): string {
  switch (source) {
    case "booking":
      return "Booking schedule (overrides display hours)";
    case "google":
      return "From Google Maps";
    case "custom":
      return "Custom";
    case "default":
      return "Default";
  }
}

export function SiteEditor({ tenant, preview, initialDeposit }: SiteEditorProps) {
  const slug = preview.slug as string;
  const copy = (preview.generated_copy || {}) as Record<string, unknown>;
  const enCopy = (copy.en || {}) as Record<string, unknown>;

  // Editable state
  const [businessName, setBusinessName] = useState(preview.business_name as string);
  const [phone, setPhone] = useState((preview.phone as string) || "");
  const [address, setAddress] = useState((preview.address as string) || "");
  const [googleReviewUrl, setGoogleReviewUrl] = useState(
    ((preview as { google_review_url?: string }).google_review_url as string) || "",
  );
  const [seoLocality, setSeoLocality] = useState(
    ((preview as { seo_locality?: string | null }).seo_locality as string) || "",
  );
  const [bookingUrl, setBookingUrl] = useState((preview.booking_url as string) || "");
  const savedSocialLinks = (copy.social_links || {}) as { instagram?: string; facebook?: string; tiktok?: string };
  const [instagramUrl, setInstagramUrl] = useState(
    socialLinkToDisplayValue(savedSocialLinks.instagram, "instagram"),
  );
  const [facebookUrl, setFacebookUrl] = useState(
    socialLinkToDisplayValue(savedSocialLinks.facebook, "facebook"),
  );
  const [tiktokUrl, setTiktokUrl] = useState(socialLinkToDisplayValue(savedSocialLinks.tiktok, "tiktok"));

  // Copy
  const [headline, setHeadline] = useState((enCopy.hero_headline as string) || "");
  const [subheadline, setSubheadline] = useState((enCopy.hero_subheadline as string) || "");
  const [aboutParagraphs, setAboutParagraphs] = useState<string[]>(
    (enCopy.about_paragraphs as string[]) || []
  );
  const [footerTagline, setFooterTagline] = useState((enCopy.footer_tagline as string) || "");
  const [bookingIntro, setBookingIntro] = useState((enCopy.booking_intro as string) || "");

  // Services — assign a stable client_id to anything missing one so React
  // keys survive renames (Spec 4 stable IDs).
  const [services, setServices] = useState<ServiceItem[]>(() =>
    ((preview.services as ServiceItem[]) || []).map((s) => ({
      ...s,
      client_id: s.client_id ?? crypto.randomUUID(),
      description: persistedServiceDescription(s.description),
    }))
  );
  // Founder admin consumes categories (used by ServiceRow dropdowns) but does
  // not have a CategoriesPanel — owners edit the list via /site/[slug]/admin.
  const [categories, setCategories] = useState<string[]>(
    (preview.categories as string[]) || [],
  );
  const [bookingPolicies, setBookingPolicies] = useState<string>(
    (preview.booking_policies as string) || ""
  );
  const [deposit, setDeposit] = useState<DepositSettingsState>(initialDeposit);
  // Bumped on Save click to fold every ServiceRow back to its compact view
  // alongside the rest of the form (mirrors owner-side ServicesClient).
  const [serviceCollapseSignal, setServiceCollapseSignal] = useState(0);

  // Products
  const [products, setProducts] = useState<ProductItem[]>(
    (preview.products as ProductItem[]) || []
  );

  // Tenant-level settings (separate save path via /api/update-tenant)
  const [checkoutMode, setCheckoutMode] = useState<"mockup" | "pickup">(
    (tenant.checkout_mode as "mockup" | "pickup" | null) || "mockup"
  );
  const [notificationEmail, setNotificationEmail] = useState<string>(
    (tenant.email as string | null) || ""
  );
  const [bookingMode, setBookingMode] = useState<BookingModePolicy>(
    (tenant.booking_mode as BookingModePolicy | undefined) ?? "in_site_only"
  );
  const [customDomainInput, setCustomDomainInput] = useState(() => {
    const d = tenant.custom_domain;
    return typeof d === "string" && d ? d : "";
  });
  const tenantSubdomain =
    typeof tenant.subdomain === "string" && tenant.subdomain ? tenant.subdomain : "";

  // Images
  const [images, setImages] = useState<string[]>((preview.images as string[]) || []);

  // Hero background video (optional, replaces first image as hero bg when set)
  const [heroVideoUrl, setHeroVideoUrl] = useState<string | null>(
    (preview.hero_video_url as string | null) ?? null
  );
  const [galleryVideoUrl, setGalleryVideoUrl] = useState<string | null>(
    (preview.gallery_video_url as string | null) ?? null
  );
  const [galleryVideoTitle, setGalleryVideoTitle] = useState<string>(
    (preview.gallery_video_title as string | null) ?? ""
  );
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);

  // Section settings
  const existingSettings = (copy.section_settings || {}) as Record<string, unknown>;
  const [sectionSettings, setSectionSettings] = useState({
    show_gallery: existingSettings.show_gallery !== false,
    show_about: existingSettings.show_about !== false,
    show_about_image: existingSettings.show_about_image !== false,
    show_services: existingSettings.show_services !== false,
    show_products: existingSettings.show_products !== false,
    show_booking: existingSettings.show_booking !== false,
    show_contact: existingSettings.show_contact !== false,
    show_map: existingSettings.show_map !== false,
    show_testimonials: existingSettings.show_testimonials !== false,
    show_rating: existingSettings.show_rating !== false,
    mobile_gallery_slider: existingSettings.mobile_gallery_slider === true,
    disable_animations: existingSettings.disable_animations === true,
    about_image_url: (existingSettings.about_image_url as string) || "",
    template_override: (existingSettings.template_override as string) || "",
    booking_iframe_top_clip_px: Number(existingSettings.booking_iframe_top_clip_px) || 0,
    booking_iframe_top_clip_px_mobile: Number(existingSettings.booking_iframe_top_clip_px_mobile) || 0,
    services_categories_collapsed_default: existingSettings.services_categories_collapsed_default === true,
  });

  const toggleSection = (key: string) => {
    setSectionSettings((prev) => ({ ...prev, [key]: !prev[key as keyof typeof prev] }));
  };

  // Brand colors — initialize from saved custom_colors, else from the vertical's
  // theme palette. Editing these writes to generated_copy.custom_colors which
  // takes precedence over color_theme in TemplateOrchestrator.getColors.
  const resolveThemeColors = (): ThemeColors => {
    const themes = THEMES_BY_VERTICAL[preview.business_type as BusinessType];
    const theme = themes?.find((t) => t.id === (preview.color_theme as ColorTheme));
    return (
      theme?.colors ??
      themes?.[0]?.colors ?? {
        primary: "#B8860B",
        secondary: "#FFFDD0",
        accent: "#DAA520",
        background: "#FFF8F0",
        foreground: "#2D2017",
        muted: "#F5E6D3",
      }
    );
  };
  const savedCustomColors = copy.custom_colors as Partial<ThemeColors> | undefined;
  const hasCustomColors = !!savedCustomColors?.primary;
  const themeColors = resolveThemeColors();
  const [customColors, setCustomColors] = useState<ThemeColors>({
    ...themeColors,
    ...(savedCustomColors ?? {}),
  });
  const [customColorsEnabled, setCustomColorsEnabled] = useState(hasCustomColors);
  const resetCustomColors = () => {
    setCustomColors(resolveThemeColors());
    setCustomColorsEnabled(false);
  };

  const [paletteHint, setPaletteHint] = useState("");
  const [suggestingPalette, setSuggestingPalette] = useState(false);

  const handleSuggestPalette = async () => {
    setSuggestingPalette(true);
    setError("");
    try {
      const res = await fetch("/api/suggest-theme-colors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          business_name: businessName,
          business_type: preview.business_type,
          current_colors: customColors,
          mood: paletteHint.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Could not suggest colors");
      }
      const next = data.colors as ThemeColors | undefined;
      if (!next?.primary) {
        throw new Error("Invalid response from color suggestion");
      }
      setCustomColors(next);
      setCustomColorsEnabled(true);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not suggest colors");
    } finally {
      setSuggestingPalette(false);
    }
  };

  // Display hours (footer). Separate from booking_settings.working_hours.
  const initialDisplayHours: BusinessHours =
    (preview.hours as BusinessHours) ||
    DEFAULT_HOURS;
  const [displayHours, setDisplayHours] = useState<BusinessHours>(initialDisplayHours);
  const [importedHours, setImportedHours] = useState<BusinessHours | null>(
    (preview.imported_hours as BusinessHours) || null
  );
  const [showHoursOnSite, setShowHoursOnSite] = useState<boolean>(
    existingSettings.show_hours !== false
  );

  // Booking settings
  const DAYS_OF_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const tenantId = tenant.id as string;
  const isRealTenant = !tenantId.startsWith("preview-");
  const previewSlugStr = preview.slug as string;
  const pendingBooking = isRealTenant
    ? null
    : normalizePendingBookingSnapshot(preview.pending_booking_settings);
  const previewHours = (preview.hours || {}) as Record<string, { open: string; close: string; closed?: boolean }>;

  const defaultWorkingHours: Record<string, { open: string; close: string } | null> = {};
  for (const day of DAYS_OF_WEEK) {
    const h = previewHours[day];
    if (h && !h.closed) {
      defaultWorkingHours[day] = { open: h.open || "10:00 AM", close: h.close || "7:00 PM" };
    } else if (day === "Sunday") {
      defaultWorkingHours[day] = null;
    } else {
      defaultWorkingHours[day] = { open: "10:00 AM", close: day === "Saturday" ? "5:00 PM" : "7:00 PM" };
    }
  }

  const [workingHours, setWorkingHours] = useState<Record<string, { open: string; close: string } | null>>(
    pendingBooking?.working_hours ?? defaultWorkingHours,
  );
  const [slotDuration, setSlotDuration] = useState(pendingBooking?.slot_duration ?? 60);
  const [bufferMinutes, setBufferMinutes] = useState(pendingBooking?.buffer_minutes ?? 0);
  const [maxPerSlot, setMaxPerSlot] = useState(pendingBooking?.max_per_slot ?? 1);
  const advanceDays = pendingBooking?.advance_days ?? 14;
  const [blockedDates, setBlockedDates] = useState<string[]>(pendingBooking?.blocked_dates ?? []);
  const [bookingSettingsLoaded, setBookingSettingsLoaded] = useState(false);
  const [savingBooking, setSavingBooking] = useState(false);

  // Load booking settings (only for real tenants)
  useEffect(() => {
    if (!isRealTenant) { setBookingSettingsLoaded(true); return; }
    (async () => {
      try {
        const res = await fetch(`/api/booking-settings?tenant_id=${tenantId}`);
        const data = await res.json();
        if (data.working_hours) setWorkingHours(data.working_hours);
        if (data.slot_duration) setSlotDuration(data.slot_duration);
        if (data.buffer_minutes !== undefined) setBufferMinutes(data.buffer_minutes);
        if (data.max_per_slot) setMaxPerSlot(data.max_per_slot);
        if (data.blocked_dates) setBlockedDates(data.blocked_dates);
      } catch { /* use defaults */ }
      setBookingSettingsLoaded(true);
    })();
  }, [tenantId, isRealTenant]);

  const saveBookingSettings = async () => {
    setSavingBooking(true);
    try {
      if (!isRealTenant) {
        const res = await fetch("/api/update-site", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            slug,
            updates: {
              pending_booking_settings: {
                slot_duration: slotDuration,
                buffer_minutes: bufferMinutes,
                max_per_slot: maxPerSlot,
                advance_days: advanceDays,
                working_hours: workingHours,
                blocked_dates: blockedDates,
                checkout_mode: checkoutMode,
              },
            },
          }),
        });
        if (!res.ok) {
          setError("Failed to save booking settings");
          return;
        }
        setSaved(true);
        setTimeout(() => setSaved(false), 3000);
        return;
      }
      await fetch("/api/booking-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenant_id: tenantId,
          preview_slug: previewSlugStr,
          slot_duration: slotDuration,
          buffer_minutes: bufferMinutes,
          max_per_slot: maxPerSlot,
          working_hours: workingHours,
          blocked_dates: blockedDates,
        }),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setError("Failed to save booking settings");
    } finally {
      setSavingBooking(false);
    }
  };

  // AI instructions
  const [aiPrompt, setAiPrompt] = useState("");
  const [showAiPrompt, setShowAiPrompt] = useState(false);
  const [keepColors, setKeepColors] = useState(true);

  // UI state
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [activeTab, setActiveTab] = useState<"edit" | "preview">("edit");
  const [error, setError] = useState("");

  const handleSave = async () => {
    setSaving(true);
    setError("");
    setSaved(false);
    setServiceCollapseSignal((s) => s + 1);

    const pickupNeedsEmail = checkoutMode === "pickup" && !notificationEmail.trim();
    if (pickupNeedsEmail) {
      setError("Notification email required for pickup mode.");
      setSaving(false);
      return;
    }

    try {
      // Tenant-level settings only apply to real tenants. Preview-only slugs
      // (no paying tenant yet) skip the /api/update-tenant call — their
      // synthetic tenant id isn't a valid UUID.
      const previewPromise = fetch("/api/update-site", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          updates: {
            business_name: businessName,
            phone,
            address,
            google_review_url: googleReviewUrl.trim() || null,
            seo_locality: seoLocality.trim() || null,
            booking_url: bookingUrl || null,
            services: services
              .filter((s) => s.name.trim())
              .map((s) => ({ ...s, description: persistedServiceDescription(s.description) })),
            categories,
            booking_policies: bookingPolicies.trim() || null,
            // Tenant-scoped fields — server only persists these on the
            // previews row when no tenant exists yet (pending state).
            booking_mode: bookingMode,
            notification_email: notificationEmail.trim() || null,
            deposit_required: deposit.deposit_required,
            deposit_mode: deposit.deposit_mode,
            deposit_value: deposit.deposit_value,
            deposit_cashapp: deposit.deposit_cashapp,
            deposit_zelle: deposit.deposit_zelle,
            deposit_other_label: deposit.deposit_other_label,
            deposit_other_value: deposit.deposit_other_value,
            products: products.filter((p) => p.name.trim()),
            images,
            hero_video_url: heroVideoUrl,
            gallery_video_url: galleryVideoUrl,
            gallery_video_title: galleryVideoTitle,
            hours: displayHours,
            imported_hours: importedHours,
            generated_copy: {
              en: {
                hero_headline: headline,
                hero_subheadline: subheadline,
                about_paragraphs: aboutParagraphs,
                footer_tagline: footerTagline,
                booking_intro: bookingIntro.trim() || null,
              },
              section_settings: {
                ...sectionSettings,
                show_hours: showHoursOnSite,
                about_image_url: sectionSettings.about_image_url || null,
                template_override: sectionSettings.template_override || null,
              },
              custom_colors: customColorsEnabled ? customColors : null,
              social_links: buildSocialLinksPayload({
                instagram: instagramUrl,
                facebook: facebookUrl,
                tiktok: tiktokUrl,
              }),
            },
          },
        }),
      });
      const tenantPromise: Promise<Response | null> = isRealTenant
        ? fetch("/api/update-tenant", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tenant_id: tenant.id as string,
              updates: {
                checkout_mode: checkoutMode,
                email: notificationEmail.trim() || null,
                booking_mode: bookingMode,
                custom_domain: customDomainInput.trim() || null,
              },
            }),
          })
        : Promise.resolve(null);
      const [previewRes, tenantRes] = await Promise.all([previewPromise, tenantPromise]);

      if (!previewRes.ok) {
        const detail = await previewRes.json().catch(() => ({})) as {
          error?: string;
          errors?: Array<{ field: string; reason: string }>;
        };
        const parts: string[] = [];
        if (Array.isArray(detail.errors) && detail.errors.length > 0) {
          for (const err of detail.errors.slice(0, 4)) {
            const label =
              err.field.startsWith("deposit_") || err.field === "deposit_payment_methods"
                ? "Deposit"
                : err.field.startsWith("categories")
                  ? "Categories"
                  : "Form";
            parts.push(`${label}: ${err.field} — ${err.reason}`);
          }
          if (detail.errors.length > 4) parts.push(`…and ${detail.errors.length - 4} more`);
        }
        const suffix = parts.length > 0 ? ` — ${parts.join(" ")}` : "";
        throw new Error((detail.error || "Preview save failed") + suffix);
      }
      if (tenantRes && !tenantRes.ok) {
        const detail = (await tenantRes.json().catch(() => ({}))) as { error?: string };
        const message =
          tenantRes.status === 409
            ? detail?.error || "That domain is already linked to another site."
            : detail?.error || "Tenant save failed";
        throw new Error(message);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save changes.");
    } finally {
      setSaving(false);
    }
  };

  function moveService(index: number, direction: -1 | 1) {
    setServices((prev) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[index]!;
      copy[index] = copy[nextIndex]!;
      copy[nextIndex] = tmp;
      return copy;
    });
    setSaved(false);
  }

  function reorderService(from: number, to: number) {
    if (from === to) return;
    setServices((prev) => {
      if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return prev;
      const copy = [...prev];
      const [removed] = copy.splice(from, 1);
      copy.splice(to, 0, removed);
      return copy;
    });
    setSaved(false);
  }

  const handleRegenerate = async () => {
    setRegenerating(true);
    setError("");
    try {
      const res = await fetch("/api/regenerate-copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          instructions: aiPrompt.trim() || undefined,
          keep_colors: keepColors,
        }),
      });
      if (!res.ok) throw new Error("Regeneration failed");
      const data = await res.json();
      window.location.href = `/preview/compare/${data.group_id}`;
    } catch {
      setError("Failed to regenerate. Try again.");
      setRegenerating(false);
    }
  };

  const [applying, setApplying] = useState(false);
  const [reimporting, setReimporting] = useState(false);
  const [mapsLoading, setMapsLoading] = useState(false);

  const handleReimport = async () => {
    if (!bookingUrl.trim()) { setError("Enter a booking URL first"); return; }
    setReimporting(true);
    setError("");
    try {
      const res = await fetch("/api/import-booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: bookingUrl.trim() }),
      });
      if (!res.ok) throw new Error("Import failed");
      const d = await res.json();
      const flat = (d.services as ServiceItem[]) || [];
      let mappedServices: ServiceItem[] | null = null;

      if (Array.isArray(d.booking_categories) && d.booking_categories.length > 0) {
        const fromBooking = servicesFromBookingCategories(d.booking_categories);
        if (fromBooking.length > 0) {
          mappedServices = mergeCategorizedServicesWithFlatPayload(fromBooking, flat);
          setServices(mappedServices);
        }
      }
      if (!mappedServices && flat.length > 0) {
        mappedServices = flat.map((s) => ({
          ...s,
          client_id: s.client_id ?? crypto.randomUUID(),
        }));
        setServices(mappedServices);
      }

      const categoriesFromPayload =
        Array.isArray(d.categories) && d.categories.length > 0 ? d.categories : [];
      const categoriesFromBooking = categoryNamesFromBookingCategories(d.booking_categories);
      const categoriesInferred = mappedServices ? uniqueCategoryOrderFromServices(mappedServices) : [];
      const categoriesToApply =
        categoriesFromPayload.length > 0
          ? categoriesFromPayload
          : categoriesFromBooking.length > 0
            ? categoriesFromBooking
            : categoriesInferred;
      if (categoriesToApply.length > 0) {
        setCategories(categoriesToApply);
      }
      let mergedImages: string[] | null = null;
      if (d.images?.length > 0) {
        const existing = new Set(images);
        const newImgs = (d.images as string[]).filter((img: string) => !existing.has(img));
        if (newImgs.length > 0) {
          mergedImages = [...images, ...newImgs];
          setImages(mergedImages);
        }
      }
      const nextPhone = d.phone && !phone ? (d.phone as string) : null;
      const nextAddress = d.address && !address ? (d.address as string) : null;
      const nextBusinessName =
        d.business_name && businessName === "Unknown" ? (d.business_name as string) : null;
      if (nextPhone) setPhone(nextPhone);
      if (nextAddress) setAddress(nextAddress);
      if (nextBusinessName) setBusinessName(nextBusinessName);

      // Persist everything the re-import mutated in local state so a refresh
      // before the user clicks Save doesn't drop the fresh import — services
      // carry the per-row category, gallery merges new images, and the basics
      // (phone/address/name) only persist when they were previously empty.
      const reimportUpdates: Record<string, unknown> = {};
      if (d.booking_categories) {
        reimportUpdates.generated_copy = { booking_categories: d.booking_categories };
      }
      if (categoriesToApply.length > 0) {
        reimportUpdates.categories = categoriesToApply;
      }
      if (mappedServices) {
        reimportUpdates.services = mappedServices.filter((s) => s.name.trim());
      }
      if (mergedImages) {
        reimportUpdates.images = mergedImages;
      }
      if (nextPhone) reimportUpdates.phone = nextPhone;
      if (nextAddress) reimportUpdates.address = nextAddress;
      if (nextBusinessName) reimportUpdates.business_name = nextBusinessName;
      if (Object.keys(reimportUpdates).length > 0) {
        const persistRes = await fetch("/api/update-site", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slug, updates: reimportUpdates }),
        });
        if (!persistRes.ok) {
          console.error("Failed to persist booking import fields after re-import");
        }
      }

      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setError("Failed to import from booking URL");
    } finally {
      setReimporting(false);
    }
  };

  const handleMapsEnrich = async () => {
    if (!businessName.trim() || !address.trim()) { setError("Business name and address required"); return; }
    setMapsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/import-maps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          business_name: businessName.trim(),
          address: address.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
        }),
      });
      if (!res.ok) throw new Error("Maps lookup failed");
      const d = await res.json();
      // Merge new images
      if (d.images?.length > 0) {
        setImages((prev) => {
          const existing = new Set(prev);
          const newImgs = (d.images as string[]).filter((img: string) => !existing.has(img));
          return [...prev, ...newImgs];
        });
      }
      if (d.phone && !phone) setPhone(d.phone);
      if (d.services?.length > 0 && services.length === 0) setServices(d.services);
      if (d.hours) {
        const parsed = parseGoogleHoursString(d.hours);
        if (Object.keys(parsed).length > 0) {
          setDisplayHours(parsed);
          setImportedHours(parsed);
        }
      }
      if (typeof d.google_review_url === "string" && d.google_review_url.trim()) {
        const url = d.google_review_url.trim();
        setGoogleReviewUrl(url);
        const persistReview = await fetch("/api/update-site", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slug, updates: { google_review_url: url } }),
        });
        if (!persistReview.ok) {
          console.error("Failed to persist Google review URL after Maps enrich");
        }
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setError("Failed to fetch Google Maps data");
    } finally {
      setMapsLoading(false);
    }
  };

  const handleAiApply = async () => {
    if (!aiPrompt.trim()) return;
    setApplying(true);
    setError("");
    try {
      const currentCopy = {
        hero_headline: headline,
        hero_subheadline: subheadline,
        about_paragraphs: aboutParagraphs,
        footer_tagline: footerTagline,
      };
      const res = await fetch("/api/ai-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instructions: aiPrompt.trim(),
          current_copy: currentCopy,
        }),
      });
      if (!res.ok) throw new Error("AI edit failed");
      const data = await res.json();
      const updated = data.copy;
      if (updated.hero_headline) setHeadline(updated.hero_headline);
      if (updated.hero_subheadline) setSubheadline(updated.hero_subheadline);
      if (updated.about_paragraphs) setAboutParagraphs(updated.about_paragraphs);
      if (updated.footer_tagline) setFooterTagline(updated.footer_tagline);
      setShowAiPrompt(false);
      setAiPrompt("");
    } catch {
      setError("AI edit failed. Try again.");
    } finally {
      setApplying(false);
    }
  };

  const MAX_VIDEO_SIZE = 20 * 1024 * 1024;

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoError(null);

    if (!["video/mp4", "video/webm"].includes(file.type)) {
      setVideoError("Use MP4 or WebM.");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_VIDEO_SIZE) {
      setVideoError(`File is ${(file.size / 1024 / 1024).toFixed(1)}MB. Max 20MB — compress first.`);
      e.target.value = "";
      return;
    }

    setUploadingVideo(true);
    try {
      // 1. Get a signed upload URL from our admin-gated API (tiny payload).
      const signRes = await fetch("/api/upload-hero-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: file.type, size: file.size }),
      });
      if (!signRes.ok) {
        const body = await signRes.json().catch(() => ({}));
        throw new Error(body?.error || "Failed to prepare upload");
      }
      const { path, token, publicUrl } = await signRes.json();

      // 2. Upload the file directly to Supabase Storage.
      // This bypasses Vercel's 4.5MB serverless payload limit.
      const client = createBrowserSupabase();
      const { error: uploadError } = await client.storage
        .from("preview-images")
        .uploadToSignedUrl(path, token, file, { contentType: file.type });

      if (uploadError) throw uploadError;

      setHeroVideoUrl(publicUrl);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingVideo(false);
      e.target.value = "";
    }
  };

  const handleRemoveVideo = () => {
    setHeroVideoUrl(null);
    setVideoError(null);
  };

  // Build preview data for live preview
  const previewData = {
    ...preview,
    business_name: businessName,
    phone,
    address,
    booking_url: bookingUrl,
    services: services.filter((s) => s.name.trim()),
    categories,
    booking_policies: bookingPolicies.trim() || undefined,
    deposit_required: deposit.deposit_required,
    deposit_mode: deposit.deposit_mode,
    deposit_value: deposit.deposit_value,
    deposit_cashapp: deposit.deposit_cashapp,
    deposit_zelle: deposit.deposit_zelle,
    deposit_other_label: deposit.deposit_other_label,
    deposit_other_value: deposit.deposit_other_value,
    products: products.filter((p) => p.name.trim()),
    images,
    hero_video_url: heroVideoUrl,
    gallery_video_url: galleryVideoUrl,
    gallery_video_title: galleryVideoTitle,
    hours: displayHours,
    imported_hours: importedHours,
    generated_copy: {
      ...copy,
      en: {
        ...enCopy,
        hero_headline: headline,
        hero_subheadline: subheadline,
        about_paragraphs: aboutParagraphs,
        footer_tagline: footerTagline,
        booking_intro: bookingIntro.trim() || undefined,
      },
      section_settings: {
        ...sectionSettings,
        show_hours: showHoursOnSite,
        about_image_url: sectionSettings.about_image_url || null,
        template_override: sectionSettings.template_override || null,
      },
      custom_colors: customColorsEnabled ? customColors : null,
      social_links: buildSocialLinksPayload({
        instagram: instagramUrl,
        facebook: facebookUrl,
        tiktok: tiktokUrl,
      }),
    },
  };

  const tabs = [
    { id: "edit" as const, label: "Edit" },
    { id: "preview" as const, label: "Live Preview" },
  ];

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-900">
            Edit Site — {tenant.business_name as string}
          </h1>
          {typeof tenant.subdomain === "string" && tenant.subdomain && (
            <p className="mt-1 text-sm text-gray-400">
              {tenant.subdomain}.siteforowners.com
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {saved && (
            <span className="text-sm font-medium text-green-600">Saved!</span>
          )}
          {error && (
            <span className="text-sm font-medium text-red-600">{error}</span>
          )}
          <DuplicatePreviewButton slug={slug} appearance="editor" />
          <Button
            onClick={() => setShowAiPrompt(!showAiPrompt)}
            disabled={regenerating || saving}
            variant="outline"
            className="text-amber-600 border-amber-300 hover:bg-amber-50"
          >
            {regenerating ? "Regenerating..." : "AI Regenerate"}
          </Button>
          <Button
            onClick={handleSave}
            disabled={saving || regenerating}
            className="bg-green-600 text-white hover:bg-green-700"
          >
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>

      {typeof tenant.id === "string" && <FounderUpdatesPanel tenantId={tenant.id} />}

      {/* AI Instructions Panel */}
      {showAiPrompt && (
        <div className="mb-6 rounded-xl border-2 border-amber-200 bg-amber-50/50 p-5">
          <div className="mb-3 flex items-center gap-2">
            <svg className="h-5 w-5 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
            <h3 className="text-sm font-semibold text-amber-900">AI Instructions</h3>
          </div>
          <p className="mb-3 text-xs text-amber-800">
            Tell the AI what you want changed. It&apos;ll generate new variants to compare — your current site stays live until you pick one.
          </p>
          <textarea
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="e.g. Make the tone more luxurious and upscale, use darker colors, emphasize the VIP experience..."
            rows={3}
            className="mb-3 w-full resize-none rounded-lg border border-amber-300 bg-white px-4 py-3 text-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
          />
          <div className="flex items-center justify-between">
            <div className="flex flex-wrap gap-2">
              {[
                "Make it more luxurious",
                "More casual and friendly",
                "Emphasize speed and convenience",
                "Focus on family and community",
                "Make colors darker",
                "Use a softer, feminine tone",
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  onClick={() => setAiPrompt(suggestion)}
                  className="rounded-full border border-amber-200 bg-white px-3 py-1 text-xs text-amber-700 hover:bg-amber-100"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
          {/* Keep colors toggle */}
          <div className="mt-4 flex items-center justify-between rounded-lg border border-amber-200 bg-white px-4 py-3">
            <div>
              <p className="text-sm font-medium text-gray-900">Keep current colors</p>
              <p className="text-xs text-gray-500">Preserve the existing color theme during regeneration</p>
            </div>
            <button
              onClick={() => setKeepColors(!keepColors)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                keepColors ? "bg-amber-600" : "bg-gray-300"
              }`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                keepColors ? "translate-x-6" : "translate-x-1"
              }`} />
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              onClick={handleAiApply}
              disabled={applying || !aiPrompt.trim()}
              className="bg-green-600 text-white hover:bg-green-700"
            >
              {applying ? "Applying..." : "Apply & Preview"}
            </Button>
            <Button
              onClick={handleRegenerate}
              disabled={regenerating || applying}
              variant="outline"
              className="text-amber-600 border-amber-300 hover:bg-amber-50"
            >
              {regenerating ? "Generating..." : "Generate New Variants"}
            </Button>
            <button
              onClick={() => { setShowAiPrompt(false); setAiPrompt(""); }}
              className="text-sm text-gray-400 hover:text-gray-600"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Tab toggle */}
      <div className="mb-6 flex rounded-lg border bg-gray-50 p-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 rounded-md py-2 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? "bg-white text-gray-900 shadow-sm"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "edit" ? (
        <div className="space-y-8">
          {/* Hero */}
          <section className="rounded-xl border bg-white p-6">
            <h2 className="mb-4 text-lg font-semibold text-gray-900">Hero Section</h2>
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">Headline</label>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">Subheadline</label>
                <input
                  type="text"
                  value={subheadline}
                  onChange={(e) => setSubheadline(e.target.value)}
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">Hero background video (optional)</label>
                <p className="mb-2 text-xs text-gray-500">
                  MP4 or WebM, under 20MB, ~10-20 seconds. Muted auto-loop. Applies to Classic, Bold, Warm, and
                  Runway hero layouts. Leave empty to use the first hero image or your vertical&apos;s default loop
                  on new previews.
                </p>
                {heroVideoUrl ? (
                  <div className="space-y-2">
                    <video
                      src={heroVideoUrl}
                      autoPlay
                      muted
                      loop
                      playsInline
                      className="w-full max-w-md rounded-lg border"
                    />
                    <button
                      type="button"
                      onClick={handleRemoveVideo}
                      className="text-sm text-red-600 hover:underline"
                    >
                      Remove video
                    </button>
                  </div>
                ) : (
                  <input
                    type="file"
                    accept="video/mp4,video/webm"
                    onChange={handleVideoUpload}
                    disabled={uploadingVideo}
                    className="block w-full text-sm text-gray-600 file:mr-4 file:rounded-md file:border-0 file:bg-amber-50 file:px-4 file:py-2 file:text-sm file:font-medium file:text-amber-700 hover:file:bg-amber-100 disabled:opacity-50"
                  />
                )}
                {uploadingVideo && <p className="mt-2 text-xs text-gray-500">Uploading…</p>}
                {videoError && <p className="mt-2 text-xs text-red-600">{videoError}</p>}
              </div>
            </div>
          </section>

          {/* Section Visibility & Layout */}
          <section className="rounded-xl border bg-white p-6">
            <h2 className="mb-2 text-lg font-semibold text-gray-900">Section Visibility</h2>
            <p className="mb-4 text-xs text-gray-500">Toggle sections on/off. Changes show in Live Preview.</p>
            <div className="space-y-2">
              {[
                { key: "show_services", label: "Services" },
                { key: "show_gallery", label: "Gallery" },
                { key: "show_about", label: "About Us" },
                { key: "show_about_image", label: "About Image" },
                { key: "show_products", label: "Products" },
                { key: "show_booking", label: "Booking" },
                { key: "show_testimonials", label: "Testimonials" },
                { key: "show_rating", label: "Rating Badge" },
                { key: "show_contact", label: "Contact Form" },
                { key: "show_map", label: "Map" },
                { key: "disable_animations", label: "Disable Scroll Animations", inverted: true },
              ].map(({ key, label }) => (
                <div key={key} className="flex items-center justify-between rounded-lg border px-4 py-2.5">
                  <span className="text-sm text-gray-700">{label}</span>
                  <button
                    onClick={() => toggleSection(key)}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      sectionSettings[key as keyof typeof sectionSettings] ? "bg-green-500" : "bg-gray-300"
                    }`}
                  >
                    <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      sectionSettings[key as keyof typeof sectionSettings] ? "translate-x-[18px]" : "translate-x-0.5"
                    }`} />
                  </button>
                </div>
              ))}
            </div>

            {sectionSettings.show_gallery && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-amber-100 bg-amber-50/40 px-4 py-2.5">
                <div className="min-w-0">
                  <span className="text-sm font-medium text-gray-800">
                    Mobile gallery slider
                  </span>
                  <p className="mt-0.5 text-xs text-gray-600">
                    Off uses the recommended nine-photo grid. On restores the swipeable Grand and Runway slider.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleSection("mobile_gallery_slider")}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    sectionSettings.mobile_gallery_slider ? "bg-green-500" : "bg-gray-300"
                  }`}
                  aria-pressed={sectionSettings.mobile_gallery_slider}
                  aria-label="Mobile gallery slider"
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      sectionSettings.mobile_gallery_slider
                        ? "translate-x-[18px]"
                        : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
            )}

            {sectionSettings.show_services && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-amber-100 bg-amber-50/40 px-4 py-2.5">
                <div className="min-w-0">
                  <span className="text-sm font-medium text-gray-800">Collapse service categories by default</span>
                  <p className="mt-0.5 text-xs text-gray-600">
                    When on, each category starts closed so long menus stay scannable; visitors tap to expand.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleSection("services_categories_collapsed_default")}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    sectionSettings.services_categories_collapsed_default ? "bg-green-500" : "bg-gray-300"
                  }`}
                  aria-pressed={sectionSettings.services_categories_collapsed_default}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      sectionSettings.services_categories_collapsed_default ? "translate-x-[18px]" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Template override */}
            <div className="mt-5">
              <label className="mb-1 block text-sm font-medium text-gray-700">Template Style</label>
              <select
                value={sectionSettings.template_override}
                onChange={(e) => setSectionSettings((prev) => ({ ...prev, template_override: e.target.value }))}
                className="w-full rounded-lg border px-3 py-2 text-sm"
              >
                <option value="">Default ({preview.template_variant as string || "classic"})</option>
                <option value="classic">Classic</option>
                <option value="bold">Bold</option>
                <option value="elegant">Elegant</option>
                <option value="vibrant">Vibrant</option>
                <option value="warm">Warm</option>
                <option value="runway">Runway</option>
                <option value="grand">Grand</option>
                <option value="maison">Maison</option>
              </select>
            </div>

            {/* Booking iframe top clip — hides a tall intro/landing section
                above the Acuity scheduler in the in-site booking modal.
                Desktop and mobile are separate because Acuity's mobile layout
                has a shorter intro. */}
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Clip booking iframe top — desktop (px)
                </label>
                <input
                  type="number"
                  min={0}
                  step={20}
                  value={sectionSettings.booking_iframe_top_clip_px}
                  onChange={(e) =>
                    setSectionSettings((prev) => ({
                      ...prev,
                      booking_iframe_top_clip_px: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  placeholder="0"
                />
                <p className="mt-1 text-xs text-gray-500">
                  ≥640px viewports. Start around 820 and adjust.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Clip booking iframe top — mobile (px)
                </label>
                <input
                  type="number"
                  min={0}
                  step={20}
                  value={sectionSettings.booking_iframe_top_clip_px_mobile}
                  onChange={(e) =>
                    setSectionSettings((prev) => ({
                      ...prev,
                      booking_iframe_top_clip_px_mobile: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  placeholder="0"
                />
                <p className="mt-1 text-xs text-gray-500">
                  &lt;640px viewports. Usually smaller than desktop — try 300 first.
                </p>
              </div>
            </div>

            {/* Custom about image — shared AboutImagePicker (also rendered
                on the owner-side /admin/photos page). Direct uploads land in
                section_settings.about_image_url ONLY (not added to gallery)
                so personal owner photos stay private. */}
            {sectionSettings.show_about && sectionSettings.show_about_image && (
              <div className="mt-5">
                <AboutImagePicker
                  value={sectionSettings.about_image_url || null}
                  gallery={images}
                  onChange={(next) =>
                    setSectionSettings((prev) => ({ ...prev, about_image_url: next ?? "" }))
                  }
                  variant="founder"
                />
              </div>
            )}
          </section>

          {/* Brand Colors */}
          <section className="rounded-xl border bg-white p-6">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Brand Colors</h2>
                <p className="mt-1 text-xs text-gray-500">
                  {customColorsEnabled
                    ? "Custom colors override the generated theme."
                    : "Using the generated theme. Edit any color to override."}
                </p>
              </div>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[280px]">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
                  <input
                    type="text"
                    value={paletteHint}
                    onChange={(e) => setPaletteHint(e.target.value)}
                    placeholder="Optional direction (e.g. warmer, higher contrast, coastal)"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-800 placeholder:text-gray-400 focus:border-amber-500 focus:outline-none sm:max-w-xs"
                    disabled={suggestingPalette}
                  />
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-xs"
                      disabled={suggestingPalette}
                      onClick={handleSuggestPalette}
                    >
                      {suggestingPalette ? "Suggesting…" : "Suggest palette (AI)"}
                    </Button>
                    {customColorsEnabled && (
                      <button
                        type="button"
                        onClick={resetCustomColors}
                        className="rounded-lg border px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
                      >
                        Reset to theme
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-gray-400 sm:text-right">
                  Fills all swatches at once. You can still tweak each color manually.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {([
                { key: "primary", label: "Primary", hint: "Buttons, accents" },
                { key: "secondary", label: "Secondary", hint: "Secondary surfaces" },
                { key: "accent", label: "Accent", hint: "Highlights" },
                { key: "background", label: "Background", hint: "Page background" },
                { key: "foreground", label: "Foreground", hint: "Primary text" },
                { key: "muted", label: "Muted", hint: "Card backgrounds" },
              ] as const).map(({ key, label, hint }) => {
                const value = customColors[key];
                const onChange = (next: string) => {
                  setCustomColors((prev) => ({ ...prev, [key]: next }));
                  setCustomColorsEnabled(true);
                };
                return (
                  <div key={key} className="rounded-lg border p-3">
                    <div className="mb-1 flex items-baseline justify-between">
                      <span className="text-sm font-medium text-gray-800">{label}</span>
                      <span className="text-[11px] text-gray-400">{hint}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        className="h-9 w-10 shrink-0 cursor-pointer rounded border"
                        aria-label={`${label} color picker`}
                      />
                      <input
                        type="text"
                        value={value}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          if (/^#[0-9a-fA-F]{6}$/.test(v) || v === "") onChange(v || value);
                          else onChange(v);
                        }}
                        className="w-full rounded border px-2 py-1.5 font-mono text-xs"
                        placeholder="#000000"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Business Info */}
          <section className="rounded-xl border bg-white p-6">
            <h2 className="mb-4 text-lg font-semibold text-gray-900">Business Info</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">Business Name</label>
                <input
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">Phone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Shown on the public site AND used for owner SMS notifications.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">
                  Owner email{checkoutMode === "pickup" ? " *" : ""}
                </label>
                <input
                  type="email"
                  value={notificationEmail}
                  onChange={(e) => setNotificationEmail(e.target.value)}
                  placeholder="owner@example.com"
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Where booking + pickup notifications are sent. Required for pickup mode.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">Booking URL</label>
                <input
                  type="url"
                  value={bookingUrl}
                  onChange={(e) => setBookingUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2 rounded-lg border border-gray-200 bg-gray-50/60 p-4">
                <h3 className="text-sm font-medium text-gray-900">Social links</h3>
                <p className="mt-1 text-xs text-gray-500">
                  Username or full URL per platform. Icons appear on the site only for filled fields.
                </p>
                <div className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-600">Instagram</label>
                    <input
                      type="text"
                      value={instagramUrl}
                      onChange={(e) => setInstagramUrl(e.target.value)}
                      placeholder="e.g. studio.name"
                      className="w-full rounded-lg border bg-white px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-600">Facebook</label>
                    <input
                      type="text"
                      value={facebookUrl}
                      onChange={(e) => setFacebookUrl(e.target.value)}
                      placeholder="e.g. MyPage"
                      className="w-full rounded-lg border bg-white px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-600">TikTok</label>
                    <input
                      type="text"
                      value={tiktokUrl}
                      onChange={(e) => setTiktokUrl(e.target.value)}
                      placeholder="e.g. @myuser"
                      className="w-full rounded-lg border bg-white px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-sm font-medium text-gray-600">Google review link</label>
                <input
                  type="url"
                  value={googleReviewUrl}
                  onChange={(e) => setGoogleReviewUrl(e.target.value)}
                  placeholder="https://search.google.com/local/writereview?placeid=…"
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Filled automatically when you use “Enrich from Google Maps” after a matched listing. Enables a
                  one-time SMS asking happy clients for a review a few hours after their appointment ends (customers
                  who opted in to SMS).
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-sm font-medium text-gray-600">Local SEO area</label>
                <input
                  type="text"
                  value={seoLocality}
                  onChange={(e) => setSeoLocality(e.target.value)}
                  placeholder="e.g. Brooklyn, NY"
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
                <p className="mt-1 text-xs text-gray-500">
                  When set, the site publishes one landing URL per saved service paired with this area (example slug:{" "}
                  <code className="rounded bg-gray-100 px-1">
                    {(() => {
                      const svc = services.find((s) => s.name.trim());
                      return svc && seoLocality.trim()
                        ? `/l/${buildLandingSlug(svc.name.trim(), seoLocality.trim())}`
                        : "/l/service-name-city";
                    })()}
                  </code>
                  ). Save changes after editing. On the live hostname, Crawlers discover URLs via{" "}
                  <code className="rounded bg-gray-100 px-1">/sitemap</code> (XML).
                </p>
              </div>
              <div className="sm:col-span-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-700">Booking mode</label>
                  <p className="text-xs text-gray-500">How customers book on this site.</p>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { v: "in_site_only" as const,  label: "In-site only",  sub: "Just our calendar" },
                      { v: "external_only" as const, label: "External only", sub: "Their existing tool" },
                      { v: "both" as const,          label: "Both",          sub: "In-site + quiet link" },
                    ]).map((opt) => (
                      <button
                        key={opt.v}
                        type="button"
                        onClick={() => setBookingMode(opt.v)}
                        className={`text-left p-3 border rounded-lg transition-colors ${
                          bookingMode === opt.v
                            ? "border-amber-500 bg-amber-50"
                            : "border-gray-200 hover:border-gray-300"
                        }`}
                      >
                        <div className="text-sm font-semibold text-gray-900">{opt.label}</div>
                        <div className="text-xs text-gray-500">{opt.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-sm font-medium text-gray-600">
                  Booking notes <span className="text-gray-400">(optional)</span>
                </label>
                <textarea
                  value={bookingIntro}
                  onChange={(e) => setBookingIntro(e.target.value)}
                  placeholder="e.g. A $40 deposit is required to confirm your appointment. You'll complete booking securely below."
                  rows={3}
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Shown above the booking iframe when a customer clicks a service card. Deposit policy, reschedule rules, etc.
                </p>
              </div>
            </div>
          </section>

          {isRealTenant && (
            <AiChatToggle
              tenantId={tenantId}
              businessName={businessName}
              enabled={tenant.ai_chat_enabled === true}
              isDemo={tenant.is_demo === true}
              plan={typeof tenant.plan === "string" ? tenant.plan : null}
              subscriptionStatus={
                typeof tenant.subscription_status === "string"
                  ? tenant.subscription_status
                  : null
              }
              variant="settings"
            />
          )}

          {isRealTenant && (
            <section className="rounded-xl border bg-white p-6">
              <h2 className="mb-1 text-lg font-semibold text-gray-900">Custom domain</h2>
              <p className="mb-4 text-xs text-gray-500">
                The customer-facing hostname you added in Vercel + DNS (e.g. Cloudflare). Must match
                what visitors type after <code className="rounded bg-gray-100 px-1">www</code> is
                removed. Your platform URL stays{" "}
                {tenantSubdomain ? (
                  <a
                    className="text-amber-700 underline"
                    href={`https://${tenantSubdomain}.siteforowners.com`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {tenantSubdomain}.siteforowners.com
                  </a>
                ) : (
                  "your subdomain.siteforowners.com"
                )}
                .
              </p>
              <label className="mb-1 block text-sm font-medium text-gray-600">Domain</label>
              <input
                type="text"
                value={customDomainInput}
                onChange={(e) => setCustomDomainInput(e.target.value)}
                placeholder="mariamhair.com"
                className="w-full max-w-md rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="mt-2 text-xs text-gray-500">
                Leave blank if the apex name matches the subdomain (e.g.{" "}
                <span className="whitespace-nowrap">letstrylocs.com</span> + subdomain{" "}
                <code className="rounded bg-gray-100 px-1">letstrylocs</code>
                ). Otherwise set the owned domain here after DNS points at Vercel.
              </p>
            </section>
          )}

          {/* Re-import Data */}
          <section className="rounded-xl border border-dashed border-amber-300 bg-amber-50/30 p-6">
            <h2 className="mb-2 text-lg font-semibold text-gray-900">Import Data</h2>
            <p className="mb-4 text-xs text-gray-500">Pull in images, services, and info from booking app or Google Maps.</p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleReimport}
                disabled={reimporting || !bookingUrl.trim()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {reimporting ? "Importing..." : "Re-import from Booking URL"}
              </button>
              <button
                onClick={handleMapsEnrich}
                disabled={mapsLoading || !businessName.trim() || !address.trim()}
                className="rounded-lg border border-amber-300 bg-white px-4 py-2 text-xs font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50"
              >
                {mapsLoading ? "Fetching..." : "Fetch from Google Maps"}
              </button>
            </div>
            <p className="mt-2 text-xs text-gray-400">
              New images will be added to your gallery. Existing images won&apos;t be duplicated.
            </p>
          </section>

          {/* About */}
          <section className="rounded-xl border bg-white p-6">
            <h2 className="mb-4 text-lg font-semibold text-gray-900">About Section</h2>
            <div className="space-y-3">
              {aboutParagraphs.map((p, i) => (
                <div key={i}>
                  <label className="mb-1 block text-xs font-medium text-gray-400">
                    Paragraph {i + 1}
                  </label>
                  <textarea
                    value={p}
                    onChange={(e) => {
                      const updated = [...aboutParagraphs];
                      updated[i] = e.target.value;
                      setAboutParagraphs(updated);
                    }}
                    rows={3}
                    className="w-full resize-none rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                  />
                </div>
              ))}
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-600">Footer Tagline</label>
                <input
                  type="text"
                  value={footerTagline}
                  onChange={(e) => setFooterTagline(e.target.value)}
                  className="w-full rounded-lg border px-4 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Services */}
          <section className="rounded-xl border bg-white p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Services</h2>
                <p className="mt-1 text-xs text-gray-500">
                  {categories.length > 0
                    ? "Drag the handle or use arrows — order sets position within each category on the live site."
                    : "Drag the handle or use arrows — order matches how services appear on the live site."}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setServices((prev) => [
                    ...prev,
                    { name: "", price: "", duration_minutes: 60, client_id: crypto.randomUUID() },
                  ])
                }
                className="text-sm font-medium text-amber-600 hover:text-amber-700"
              >
                + Add
              </button>
            </div>
            <div className="space-y-2">
              {services.map((s, i) => (
                <ServiceReorderRow
                  key={s.client_id ?? i}
                  index={i}
                  total={services.length}
                  rowLabel={s.name || "service"}
                  variant="editor"
                  onMoveStep={(dir) => moveService(i, dir)}
                  onReorder={reorderService}
                >
                  <ServiceRow
                    service={s}
                    categories={categories}
                    founderTenantId={tenantId}
                    collapseSignal={serviceCollapseSignal}
                    onChange={(next) => {
                      const updated = [...services];
                      updated[i] = next;
                      setServices(updated);
                    }}
                    onDelete={() => setServices((prev) => prev.filter((_, j) => j !== i))}
                  />
                </ServiceReorderRow>
              ))}
            </div>

            <div className="mt-6 border-t border-gray-100 pt-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Booking policies
              </label>
              <p className="text-xs text-gray-500 mb-2">
                Deposit, lateness, reschedule rules — shown to customers when they pick a time. First non-empty line becomes the inline headline; full text opens in a drawer.
              </p>
              <textarea
                value={bookingPolicies}
                onChange={(e) => setBookingPolicies(e.target.value.slice(0, 10000))}
                placeholder={"e.g.\n$40 non-refundable deposit required to confirm.\n- One reschedule allowed with the deposit.\n- Balance due in cash at the time of service."}
                rows={6}
                className="w-full rounded border border-gray-200 px-2 py-1.5 text-sm font-mono leading-snug"
              />
            </div>

            <div className="mt-6 border-t border-gray-100 pt-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">Deposit</label>
              <DepositEditor value={deposit} onChange={setDeposit} />
            </div>
          </section>

          {/* Products */}
          <section className="rounded-xl border bg-white p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">Products</h2>
              <button
                onClick={() => setProducts((prev) => [...prev, { name: "", price: "" }])}
                className="text-sm font-medium text-amber-600 hover:text-amber-700"
              >
                + Add
              </button>
            </div>
            <div className="space-y-3">
              {products.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  {p.image && (
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                      <Image src={p.image} alt={p.name} fill className="object-cover" unoptimized />
                    </div>
                  )}
                  <input
                    type="text"
                    value={p.name}
                    onChange={(e) => {
                      const updated = [...products];
                      updated[i] = { ...updated[i], name: e.target.value };
                      setProducts(updated);
                    }}
                    placeholder="Product name"
                    className="flex-1 rounded-lg border px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={p.price}
                    onChange={(e) => {
                      const updated = [...products];
                      updated[i] = { ...updated[i], price: e.target.value };
                      setProducts(updated);
                    }}
                    placeholder="$0"
                    className="w-24 rounded-lg border px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    onClick={() => setProducts((prev) => prev.filter((_, j) => j !== i))}
                    className="text-gray-400 hover:text-red-500"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))}
              {products.length === 0 && (
                <p className="text-sm text-gray-400">No products. Click + Add to create one.</p>
              )}
            </div>
          </section>

        {/* ── Checkout ─────────────────────────────────────── */}
        {isRealTenant && (
        <section className="rounded-xl border bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-gray-900">Checkout</h3>
          <p className="mb-4 text-xs text-gray-500">
            How customers check out from this site.
          </p>

          <div className="space-y-2">
            <label className="flex items-start gap-2 rounded-lg border p-3 cursor-pointer hover:bg-gray-50">
              <input
                type="radio"
                name="checkout_mode"
                value="mockup"
                checked={checkoutMode === "mockup"}
                onChange={() => setCheckoutMode("mockup")}
                className="mt-0.5"
              />
              <div>
                <p className="text-sm font-medium text-gray-900">Mockup</p>
                <p className="text-xs text-gray-500">
                  Shows the cart UI but orders aren&apos;t collected.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2 rounded-lg border p-3 cursor-pointer hover:bg-gray-50">
              <input
                type="radio"
                name="checkout_mode"
                value="pickup"
                checked={checkoutMode === "pickup"}
                onChange={() => setCheckoutMode("pickup")}
                className="mt-0.5"
              />
              <div>
                <p className="text-sm font-medium text-gray-900">Pickup — pay in store</p>
                <p className="text-xs text-gray-500">
                  Customer orders online, comes to the shop to pick up and pay.
                </p>
              </div>
            </label>
          </div>

          {checkoutMode === "pickup" && !notificationEmail.trim() && (
            <p className="mt-3 text-xs text-amber-700">
              ⚠ Pickup mode requires an Owner email — set it in <strong>Business Info</strong> above.
            </p>
          )}
        </section>
        )}

          {/* Images — uses shared GalleryEditor (also rendered on the
              owner-side /admin/photos page). enableHeroPromotion preserves
              the founder's "click to set hero" behavior. */}
          <GalleryEditor
            images={images}
            onChange={setImages}
            variant="founder"
            enableHeroPromotion
          />
          <GalleryVideoEditor
            value={galleryVideoUrl}
            title={galleryVideoTitle}
            onChange={setGalleryVideoUrl}
            onTitleChange={setGalleryVideoTitle}
            variant="founder"
            tenantId={tenantId}
          />

          {/* Display Hours (footer) */}
          <section className="rounded-xl border bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Business Hours</h2>
                <p className="mt-1 text-xs text-gray-500">
                  Source: {labelForSource(getHoursSource(workingHours, displayHours, importedHours))}
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={showHoursOnSite}
                  onChange={(e) => setShowHoursOnSite(e.target.checked)}
                  className="h-4 w-4"
                />
                Show on website
              </label>
            </div>

            {bookingSettingsLoaded && Object.keys(workingHours).some((d) => workingHours[d] !== null) && (
              <div className="mb-4 rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-700">
                Your booking schedule is currently displayed on the site. Edits here will only show if you
                disable the booking hours below.
              </div>
            )}

            <div className="mb-4 space-y-2">
              {DAYS_OF_WEEK.map((day) => {
                const h = displayHours[day];
                const isClosed = !!h?.closed;
                return (
                  <div key={`disp-${day}`} className="flex items-center gap-3">
                    <span className="w-20 shrink-0 text-sm font-medium text-gray-900">
                      {day.slice(0, 3)}
                    </span>
                    {!isClosed ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={h?.open || ""}
                          onChange={(e) =>
                            setDisplayHours((prev) => ({
                              ...prev,
                              [day]: { open: e.target.value, close: prev[day]?.close || "" },
                            }))
                          }
                          className="w-24 rounded border px-2 py-1 text-xs"
                          placeholder="10:00 AM"
                        />
                        <span className="text-xs text-gray-400">to</span>
                        <input
                          type="text"
                          value={h?.close || ""}
                          onChange={(e) =>
                            setDisplayHours((prev) => ({
                              ...prev,
                              [day]: { open: prev[day]?.open || "", close: e.target.value },
                            }))
                          }
                          className="w-24 rounded border px-2 py-1 text-xs"
                          placeholder="7:00 PM"
                        />
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400">Closed</span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setDisplayHours((prev) => ({
                          ...prev,
                          [day]: isClosed
                            ? { open: "10:00 AM", close: "7:00 PM" }
                            : { open: "", close: "", closed: true },
                        }))
                      }
                      className={`ml-auto rounded px-2 py-0.5 text-xs ${
                        isClosed
                          ? "text-green-600 hover:bg-green-50"
                          : "text-red-500 hover:bg-red-50"
                      }`}
                    >
                      {isClosed ? "Open" : "Close"}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2">
              {importedHours && (
                <button
                  type="button"
                  onClick={() => setDisplayHours(importedHours)}
                  className="rounded-md border px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50"
                >
                  Reset to Google Maps
                </button>
              )}
              <button
                type="button"
                onClick={() => setDisplayHours(DEFAULT_HOURS)}
                className="rounded-md border px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50"
              >
                Reset to defaults
              </button>
            </div>
          </section>

          {/* Booking Settings — only for real tenants */}
          {(isRealTenant || pendingBooking) && bookingSettingsLoaded && (
            <section className="rounded-xl border bg-white p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-gray-900">Booking Settings</h2>
                <button
                  onClick={saveBookingSettings}
                  disabled={savingBooking}
                  className="rounded-lg bg-green-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50"
                >
                  {savingBooking ? "Saving..." : "Save Booking Settings"}
                </button>
              </div>

              {/* Slot config — Slot Duration is now per-service (see Services
                  section above). Buffer Between is unused in v1. Only
                  Max Per Slot is surfaced. */}
              <div className="mb-6 grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-500">Max Per Slot</label>
                  <select value={maxPerSlot} onChange={(e) => setMaxPerSlot(Number(e.target.value))}
                    className="w-full rounded-lg border px-3 py-2 text-sm">
                    <option value={1}>1 (solo)</option>
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                    <option value={5}>5</option>
                  </select>
                  <p className="mt-1 text-xs text-gray-500">
                    Concurrent bookings per hour (e.g. 2 chairs, 2 stylists).
                  </p>
                </div>
              </div>

              {/* Working hours */}
              <h3 className="mb-3 text-sm font-medium text-gray-700">Working Hours</h3>
              <div className="mb-6 space-y-2">
                {DAYS_OF_WEEK.map((day) => {
                  const isOpen = workingHours[day] !== null;
                  return (
                    <div key={day} className="flex items-center gap-3">
                      <button
                        onClick={() => setWorkingHours((prev) => ({ ...prev, [day]: isOpen ? null : { open: "10:00 AM", close: "7:00 PM" } }))}
                        className={`w-20 shrink-0 text-left text-sm font-medium ${isOpen ? "text-gray-900" : "text-gray-400 line-through"}`}
                      >
                        {day.slice(0, 3)}
                      </button>
                      {isOpen ? (
                        <div className="flex items-center gap-2">
                          <input type="text" value={workingHours[day]?.open || ""}
                            onChange={(e) => setWorkingHours((prev) => ({ ...prev, [day]: { ...prev[day]!, open: e.target.value } }))}
                            className="w-24 rounded border px-2 py-1 text-xs" placeholder="10:00 AM" />
                          <span className="text-xs text-gray-400">to</span>
                          <input type="text" value={workingHours[day]?.close || ""}
                            onChange={(e) => setWorkingHours((prev) => ({ ...prev, [day]: { ...prev[day]!, close: e.target.value } }))}
                            className="w-24 rounded border px-2 py-1 text-xs" placeholder="7:00 PM" />
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">Closed</span>
                      )}
                      <button onClick={() => setWorkingHours((prev) => ({ ...prev, [day]: isOpen ? null : { open: "10:00 AM", close: "7:00 PM" } }))}
                        className={`ml-auto rounded px-2 py-0.5 text-xs ${isOpen ? "text-red-500 hover:bg-red-50" : "text-green-600 hover:bg-green-50"}`}>
                        {isOpen ? "Close" : "Open"}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Blocked dates */}
              <h3 className="mb-2 text-sm font-medium text-gray-700">Blocked Dates</h3>
              <div className="flex flex-wrap gap-2 mb-2">
                {blockedDates.map((d) => (
                  <span key={d} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-3 py-1 text-xs text-red-700">
                    {d}
                    <button onClick={() => setBlockedDates((prev) => prev.filter((x) => x !== d))} className="hover:text-red-900">×</button>
                  </span>
                ))}
              </div>
              <input
                type="date"
                className="rounded-lg border px-3 py-2 text-sm"
                onChange={(e) => {
                  if (e.target.value && !blockedDates.includes(e.target.value)) {
                    setBlockedDates((prev) => [...prev, e.target.value]);
                  }
                  e.target.value = "";
                }}
              />
              <p className="mt-1 text-xs text-gray-400">Pick dates to block (vacation, holidays)</p>
            </section>
          )}
        </div>
      ) : (
        /* Live Preview */
        <div className="overflow-hidden rounded-xl border bg-white shadow-lg">
          <TemplateOrchestrator
            data={previewData as never}
            locale="en"
            checkoutMode={checkoutMode}
            bookingMode={bookingMode}
          />
        </div>
      )}
    </div>
  );
}
