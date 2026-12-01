import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDuplicatePreviewRow,
  canonicalSettingsFromTenant,
  duplicateBusinessName,
  duplicatePreview,
  nextDuplicateSlug,
  type DuplicatePreviewDb,
} from "./duplicate-preview";
import {
  normalizePendingBookingSnapshot,
  pendingBookingFromTenant,
  pendingBookingInsertExtras,
} from "./pending-booking-settings";

const NOW = new Date("2026-12-01T00:00:00.000Z");

function sourcePreview(): Record<string, unknown> {
  return {
    id: "preview-id",
    slug: "manou-locs-braids-0788om",
    business_name: "Manou Locs & Braids",
    business_type: "salon",
    phone: "718-555-0100",
    color_theme: "warm_sand",
    services: [
      {
        name: "Soft locs",
        price: "$180",
        description: "",
        duration_minutes: 240,
        image: "https://cdn.example.com/soft-locs.jpg",
        category: "Locs",
        client_id: "svc-soft",
      },
      {
        name: "Retwist",
        price: "$80",
        description: "Maintenance retwist",
        duration_minutes: 90,
        category: "Locs",
        client_id: "svc-retwist",
      },
    ],
    categories: ["Locs", "Braids"],
    hours: { Monday: { open: "10:00 AM", close: "7:00 PM" } },
    imported_hours: { Monday: { open: "9:00 AM", close: "6:00 PM" } },
    address: "123 Fulton St",
    images: ["https://cdn.example.com/hero.jpg", "https://cdn.example.com/about.jpg"],
    hero_video_url: "https://cdn.example.com/hero.mp4",
    gallery_video_url: "https://cdn.example.com/gallery.mp4",
    gallery_video_title: "Shop tour",
    booking_policies: "A deposit confirms the appointment.",
    products: [{ name: "Oil", price: "$18" }],
    booking_url: "https://book.example.com/manou",
    rating: 4.9,
    review_count: 86,
    google_review_url: "https://search.google.com/local/writereview?placeid=abc",
    seo_locality: "Brooklyn, NY",
    booking_mode: "in_site_only",
    notification_email: "stale@example.com",
    deposit_required: false,
    deposit_mode: null,
    deposit_value: null,
    template_variant: "classic",
    group_id: "group-original",
    variant_label: "A",
    view_count: 42,
    converted: true,
    is_selected: true,
    created_at: "2026-01-01T00:00:00.000Z",
    expires_at: "2026-02-01T00:00:00.000Z",
    generated_copy: {
      en: {
        hero_headline: "Locs, done right",
        hero_subheadline: "Brooklyn",
        about_paragraphs: ["About English"],
        service_descriptions: { "svc-soft": "" },
      },
      es: {
        hero_headline: "Locs, bien hechos",
        about_paragraphs: ["Sobre nosotros"],
      },
      section_settings: {
        template_override: "warm",
        about_image_url: "https://cdn.example.com/about.jpg",
        show_about: true,
      },
      custom_colors: { primary: "#8C4A2F", background: "#FFF8F0" },
      social_links: { instagram: "manoulocs" },
    },
  };
}

test("duplicate names are labeled and stack", () => {
  assert.equal(duplicateBusinessName("Manou Locs & Braids"), "Manou Locs & Braids (copy)");
  assert.equal(duplicateBusinessName("Manou Locs & Braids (copy)"), "Manou Locs & Braids (copy 2)");
  assert.equal(duplicateBusinessName("Manou Locs & Braids (copy 2)"), "Manou Locs & Braids (copy 3)");
});

test("duplicate slugs stay unique and never reuse the source slug", () => {
  assert.equal(
    nextDuplicateSlug("manou-locs-braids-0788om", () => false),
    "manou-locs-braids-0788om-copy",
  );
  const taken = new Set(["manou-locs-braids-0788om", "manou-locs-braids-0788om-copy"]);
  assert.equal(
    nextDuplicateSlug("manou-locs-braids-0788om", (candidate) => taken.has(candidate)),
    "manou-locs-braids-0788om-copy-2",
  );
  assert.equal(
    nextDuplicateSlug("manou-locs-braids-0788om-copy", (candidate) => taken.has(candidate)),
    "manou-locs-braids-0788om-copy-2",
  );
});

test("the copy is a deep clone of editor content and drops live identity", () => {
  const source = sourcePreview();
  const row = buildDuplicatePreviewRow({
    source,
    slug: "manou-locs-braids-0788om-copy",
    now: NOW,
  });

  assert.equal(row.slug, "manou-locs-braids-0788om-copy");
  assert.equal(row.business_name, "Manou Locs & Braids (copy)");
  assert.equal("id" in row, false);
  assert.equal(row.group_id, null);
  assert.equal(row.variant_label, null);
  assert.equal(row.view_count, 0);
  assert.equal(row.converted, false);
  assert.equal(row.is_selected, false);
  assert.equal(row.created_at, "2026-12-01T00:00:00.000Z");
  assert.equal(row.expires_at, "2026-12-31T00:00:00.000Z");
  assert.equal(row.template_variant, "classic");
  assert.equal(row.phone, "718-555-0100");
  assert.equal(row.booking_policies, "A deposit confirms the appointment.");
  assert.deepEqual(row.categories, ["Locs", "Braids"]);
  assert.deepEqual(row.images, source.images);
  assert.notEqual(row.images, source.images);
  assert.equal(row.hero_video_url, source.hero_video_url);
  assert.deepEqual(row.services, source.services);
  assert.equal((row.services as { description: string }[])[0].description, "");

  const copyServices = row.services as { name: string }[];
  copyServices[0].name = "Changed on the copy";
  assert.equal((source.services as { name: string }[])[0].name, "Soft locs");

  const copy = row.generated_copy as {
    es: { hero_headline: string };
    section_settings: { template_override: string; about_image_url: string };
    custom_colors: { primary: string };
  };
  assert.equal(copy.es.hero_headline, "Locs, bien hechos");
  assert.equal(copy.section_settings.template_override, "warm");
  assert.equal(copy.section_settings.about_image_url, "https://cdn.example.com/about.jpg");
  assert.equal(copy.custom_colors.primary, "#8C4A2F");
  copy.section_settings.template_override = "classic";
  const sourceCopy = source.generated_copy as { section_settings: { template_override: string } };
  assert.equal(sourceCopy.section_settings.template_override, "warm");
  assert.equal(source.group_id, "group-original");
  assert.equal(source.converted, true);
});

test("a live tenant's booking settings are snapshotted onto the copy, not the source", () => {
  const source = sourcePreview();
  const tenant = {
    id: "tenant-1",
    booking_mode: "both",
    email: "owner@manou.example",
    checkout_mode: "pickup",
    subdomain: "manou-locs",
    custom_domain: "manoulocs.com",
  };
  const booking = {
    tenant_id: "tenant-1",
    deposit_required: true,
    deposit_mode: "fixed",
    deposit_value: 40,
    deposit_cashapp: "$manou",
    deposit_zelle: null,
    deposit_other_label: null,
    deposit_other_value: null,
    working_hours: { Monday: { open: "11:00 AM", close: "7:00 PM" }, Sunday: null },
    blocked_dates: ["2026-12-25"],
    slot_duration: 30,
    buffer_minutes: 0,
    max_per_slot: 2,
    advance_days: 21,
  };
  const canonical = canonicalSettingsFromTenant(tenant, booking);
  const pending = pendingBookingFromTenant(tenant, booking);
  const row = buildDuplicatePreviewRow({
    source,
    slug: "manou-locs-braids-0788om-copy",
    now: NOW,
    canonical,
    pendingBooking: pending,
  });

  assert.equal(row.booking_mode, "both");
  assert.equal(row.notification_email, "owner@manou.example");
  assert.equal(row.deposit_required, true);
  assert.equal(row.deposit_value, 40);
  assert.equal(row.deposit_cashapp, "$manou");
  assert.equal("subdomain" in row, false);
  assert.equal("custom_domain" in row, false);
  assert.equal(source.booking_mode, "in_site_only");
  assert.equal(source.notification_email, "stale@example.com");

  const snapshot = normalizePendingBookingSnapshot(row.pending_booking_settings);
  assert.equal(snapshot?.checkout_mode, "pickup");
  assert.equal(snapshot?.max_per_slot, 2);
  assert.equal(snapshot?.slot_duration, 30);
  assert.deepEqual(snapshot?.blocked_dates, ["2026-12-25"]);
  assert.equal(snapshot?.working_hours?.Monday?.open, "11:00 AM");
  assert.equal(snapshot?.working_hours?.Sunday, null);

  snapshot!.working_hours!.Monday!.open = "9:00 AM";
  assert.equal(
    (booking.working_hours.Monday as { open: string }).open,
    "11:00 AM",
  );
});

test("go-live extras keep calendar fields without touching an existing row's deposits", () => {
  const extras = pendingBookingInsertExtras({
    slot_duration: 30,
    buffer_minutes: 0,
    max_per_slot: 2,
    advance_days: 21,
    working_hours: { Monday: { open: "11:00 AM", close: "7:00 PM" } },
    blocked_dates: ["2026-12-25"],
    checkout_mode: "pickup",
  });
  assert.equal(extras.checkoutMode, "pickup");
  assert.equal(extras.booking.slot_duration, 30);
  assert.equal(extras.booking.buffer_minutes, 0);
  assert.equal(extras.booking.max_per_slot, 2);
  assert.deepEqual(extras.booking.blocked_dates, ["2026-12-25"]);
  assert.equal("deposit_required" in extras.booking, false);

  const empty = pendingBookingInsertExtras(null);
  assert.equal(empty.checkoutMode, null);
  assert.deepEqual(empty.booking, {});
});

test("duplicatePreview inserts one new preview and leaves the source row alone", async () => {
  const source = sourcePreview();
  const inserted: Record<string, unknown>[] = [];
  const calls: string[] = [];
  const db: DuplicatePreviewDb = {
    async loadPreview(slug) {
      calls.push(`load:${slug}`);
      return slug === source.slug ? source : null;
    },
    async loadTenantByPreviewSlug(slug) {
      calls.push(`tenant:${slug}`);
      return {
        id: "tenant-1",
        booking_mode: "external_only",
        email: "owner@manou.example",
        checkout_mode: "mockup",
        subdomain: "manou-locs",
      };
    },
    async loadBookingSettings(tenantId) {
      calls.push(`booking:${tenantId}`);
      return {
        working_hours: { Tuesday: { open: "12:00 PM", close: "8:00 PM" } },
        deposit_required: true,
        deposit_mode: "percent",
        deposit_value: 20,
        deposit_cashapp: null,
        deposit_zelle: "owner@manou.example",
        deposit_other_label: null,
        deposit_other_value: null,
        max_per_slot: 1,
        blocked_dates: [],
      };
    },
    async isSlugTaken() {
      return false;
    },
    async insertPreview(row) {
      inserted.push(row);
      const services = row.services as { name: string }[];
      services[0].name = "Mutated by the database client";
      return { ok: true };
    },
  };

  const result = await duplicatePreview(db, "manou-locs-braids-0788om", NOW);
  assert.deepEqual(result, { ok: true, slug: "manou-locs-braids-0788om-copy" });
  assert.deepEqual(calls, [
    "load:manou-locs-braids-0788om",
    "tenant:manou-locs-braids-0788om",
    "booking:tenant-1",
  ]);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].slug, "manou-locs-braids-0788om-copy");
  assert.equal(inserted[0].business_name, "Manou Locs & Braids (copy)");
  assert.equal(inserted[0].booking_mode, "external_only");
  assert.equal(inserted[0].group_id, null);
  assert.equal((source.services as { name: string }[])[0].name, "Soft locs");
  assert.notEqual((inserted[0].services as { name: string }[])[0].name, "Soft locs");
});

test("a preview with no tenant is copied from its own row and is not marked live", async () => {
  const source = sourcePreview();
  source.group_id = null;
  const inserted: Record<string, unknown>[] = [];
  const db: DuplicatePreviewDb = {
    async loadPreview() {
      return source;
    },
    async loadTenantByPreviewSlug() {
      return null;
    },
    async loadBookingSettings() {
      throw new Error("booking settings should not be loaded without a tenant");
    },
    async isSlugTaken() {
      return false;
    },
    async insertPreview(row) {
      inserted.push(row);
      return { ok: true };
    },
  };

  const result = await duplicatePreview(db, "manou-locs-braids-0788om", NOW);
  assert.equal(result.ok, true);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].booking_mode, "in_site_only");
  assert.equal(inserted[0].notification_email, "stale@example.com");
  assert.equal("pending_booking_settings" in inserted[0], false);
  assert.equal(inserted[0].converted, false);
});

test("duplicatePreview retries when the first slug is taken at insert time", async () => {
  const source = sourcePreview();
  const slugs: string[] = [];
  let attempts = 0;
  const db: DuplicatePreviewDb = {
    async loadPreview() {
      return source;
    },
    async loadTenantByPreviewSlug() {
      return null;
    },
    async loadBookingSettings() {
      return null;
    },
    async isSlugTaken() {
      return false;
    },
    async insertPreview(row) {
      attempts += 1;
      slugs.push(String(row.slug));
      if (attempts === 1) return { ok: false, code: "23505" };
      return { ok: true };
    },
  };

  const result = await duplicatePreview(db, "manou-locs-braids-0788om", NOW);
  assert.deepEqual(result, { ok: true, slug: "manou-locs-braids-0788om-copy-2" });
  assert.deepEqual(slugs, [
    "manou-locs-braids-0788om-copy",
    "manou-locs-braids-0788om-copy-2",
  ]);
});

test("duplicatePreview reports a missing source", async () => {
  const db: DuplicatePreviewDb = {
    async loadPreview() {
      return null;
    },
    async loadTenantByPreviewSlug() {
      return null;
    },
    async loadBookingSettings() {
      return null;
    },
    async isSlugTaken() {
      return false;
    },
    async insertPreview() {
      throw new Error("should not insert");
    },
  };
  const result = await duplicatePreview(db, "missing", NOW);
  assert.deepEqual(result, { ok: false, status: 404, error: "Preview not found" });
});
