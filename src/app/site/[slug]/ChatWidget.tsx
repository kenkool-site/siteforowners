"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowUp, ChevronDown, MessageCircle, X } from "lucide-react";
import type { BookingModePolicy } from "@/lib/admin-auth";
import type { PreviewData } from "@/lib/ai/types";
import {
  bookCtaLabel,
  bookingToolName,
  nativeInChatBookingEnabled,
  readBookingUrl,
  readShowBooking,
  resolveBookNowHref,
  type BookNowLink,
} from "@/lib/ai/chat-booking";
import type { ChatDepositSettings, WorkingHoursMap } from "@/lib/ai/chat-booking-flow";
import type { ChatTurn } from "@/lib/ai/chat-access";
import { consumeSseBuffer } from "@/lib/ai/chat-sse";
import { ChatMarkdown } from "./ChatMarkdown";
import { getColors } from "@/lib/templates/get-colors";
import { ensureReadable, isLight, readableTextColor } from "@/lib/templates/contrast";
import {
  launcherChrome,
  pinChatSheetScroll,
  sheetFrameFromViewport,
  type LauncherChrome,
  type SheetFrame,
} from "./chat-widget-chrome";
import { useChatBooking } from "./ChatBookingPanel";

interface ChatWidgetProps {
  data: PreviewData;
  locale: "en" | "es";
  bookingMode: BookingModePolicy;
  bookingHours?: WorkingHoursMap;
  blockedDates?: string[];
  depositSettings?: ChatDepositSettings | null;
  /** Test hook. The sheet starts closed for visitors. */
  initialOpen?: boolean;
  /** Test hook. Visitors start with an empty thread. */
  initialMessages?: ChatTurn[];
}

interface ChatSurface {
  background: string;
  foreground: string;
  primary: string;
  onPrimary: string;
  raised: string;
  line: string;
  chipBorder: string;
}

const EMPTY_BLOCKED_DATES: string[] = [];

const COPY = {
  en: {
    ask: "Ask",
    subtitle: "Prices, policies, hours",
    chat: "Chat",
    instant: "Instant replies",
    assistant: "AI assistant",
    close: "Close chat",
    open: "Open chat",
    placeholder: "Ask about styles, prices, availability...",
    placeholderShort: "Ask anything...",
    send: "Send",
    ready: "Ready for the chair?",
    bookNow: "Book Now →",
    bookOnSite: "Book on this page",
    bookOnline: "Book online",
    powered: "Powered by SiteForOwners AI",
    bookNowChip: "Book now",
    greeting: (name: string) =>
      `Hi! I'm the ${name} assistant. Ask me about services, prices, policies, or booking.`,
    greetingBook: (name: string) =>
      `Hi! I'm the ${name} assistant. Ask me about services, prices, or policies — or tap Book now to schedule.`,
    errors: {
      rate_limited: "Too many messages. Please wait a few minutes and try again.",
      monthly_cap: "This assistant has reached its limit for the month. Please call or use Book Now.",
      disabled: "Chat isn't available right now.",
      unavailable: "Something went wrong. Please try again.",
      invalid: "Something went wrong. Please try again.",
    },
  },
  es: {
    ask: "Pregunta",
    subtitle: "Precios, políticas, horario",
    chat: "Chat",
    instant: "Respuestas al instante",
    assistant: "Asistente de IA",
    close: "Cerrar chat",
    open: "Abrir chat",
    placeholder: "Pregunta por estilos, precios, disponibilidad...",
    placeholderShort: "Pregunta lo que quieras...",
    send: "Enviar",
    ready: "¿Lista para reservar?",
    bookNow: "Reservar →",
    bookOnSite: "Reserva en esta página",
    bookOnline: "Reserva en línea",
    powered: "Con la tecnología de SiteForOwners AI",
    bookNowChip: "Reservar",
    greeting: (name: string) =>
      `Hola, soy el asistente de ${name}. Pregúntame por servicios, precios, políticas o cómo reservar.`,
    greetingBook: (name: string) =>
      `Hola, soy el asistente de ${name}. Pregúntame por servicios, precios o políticas, o toca Reservar para agendar.`,
    errors: {
      rate_limited: "Demasiados mensajes. Espera unos minutos e inténtalo de nuevo.",
      monthly_cap: "Este asistente llegó a su límite del mes. Llama o usa Reservar.",
      disabled: "El chat no está disponible ahora.",
      unavailable: "Algo salió mal. Inténtalo de nuevo.",
      invalid: "Algo salió mal. Inténtalo de nuevo.",
    },
  },
} as const;

export function ChatWidget({
  data,
  locale,
  bookingMode,
  bookingHours = null,
  blockedDates = EMPTY_BLOCKED_DATES,
  depositSettings = null,
  initialOpen = false,
  initialMessages = [],
}: ChatWidgetProps) {
  const copy = COPY[locale];
  const surface = chatSurface(data);
  const launcher = launcherChrome(data);
  const pathname = usePathname() ?? "/";
  const bookingUrl = readBookingUrl(data);
  const showBooking = readShowBooking(data);
  const nativeBooking = nativeInChatBookingEnabled({
    bookingMode,
    bookingUrl,
    businessType: data.business_type,
    showBooking,
  });
  const bookLink = resolveBookNowHref({
    bookingMode,
    bookingUrl,
    businessType: data.business_type,
    slug: data.slug,
    pathname,
  });
  // Native sites book inside the chat. A hidden booking section drops the
  // in-site link; an external scheduler link stays as it was.
  const book = nativeBooking
    ? null
    : showBooking || bookLink?.external
      ? bookLink
      : null;
  const chips = starterChips(data.business_type, locale);
  const portrait = avatarUrl(data);
  const panelId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  const [open, setOpen] = useState(initialOpen);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatTurn[]>(initialMessages);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [compact, setCompact] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.matchMedia("(max-width: 767px)").matches;
  });
  const sheetFrame = useMobileSheetFrame(open && compact);
  const booking = useChatBooking({
    enabled: nativeBooking,
    locale,
    surface,
    services: data.services,
    workingHours: bookingHours,
    blockedDates,
    depositSettings,
    policies: data.booking_policies,
    slug: data.slug ?? "",
    businessName: data.business_name.trim() || (locale === "es" ? "el negocio" : "the shop"),
    phone: data.phone,
    keyboard: compact && !!sheetFrame?.keyboard,
  });
  const bookingActive = booking.active;
  const cancelBooking = booking.cancel;
  const startBooking = booking.start;

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const apply = () => setCompact(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (open) {
      const desktop = window.matchMedia("(min-width: 768px)").matches;
      if (desktop) {
        inputRef.current?.focus({ preventScroll: true });
      } else {
        // Focusing the input on open makes iOS Safari scroll the visual
        // viewport and hide the composer under the keyboard. Land on the
        // dialog instead; the visitor taps the field when they want to type.
        sheetRef.current?.focus({ preventScroll: true });
      }
    } else if (wasOpen.current) {
      const desktop = window.matchMedia("(min-width: 768px)").matches;
      document.getElementById(desktop ? `${panelId}-desktop` : `${panelId}-mobile`)?.focus();
    }
    wasOpen.current = open;
  }, [open, panelId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (bookingActive) cancelBooking();
      else setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, bookingActive, cancelBooking]);

  useEffect(() => {
    if (!open) return;
    const media = window.matchMedia("(max-width: 767px)");
    if (!media.matches) return;
    const body = document.body;
    const scrollY = window.scrollY;
    const previous = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    };
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    return () => {
      body.style.overflow = previous.overflow;
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.left = previous.left;
      body.style.right = previous.right;
      body.style.width = previous.width;
      window.scrollTo(0, scrollY);
    };
  }, [open]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, open, streaming, error, bookingActive]);

  useEffect(() => {
    const field = inputRef.current;
    if (!field || !open) return;
    field.style.height = "0px";
    field.style.height = `${Math.min(Math.max(field.scrollHeight, 44), 96)}px`;
  }, [draft, open, compact]);

  const send = (text: string) => {
    const trimmed = text.trim();
    const slug = data.slug;
    if (!trimmed || streaming || !slug) return;
    setError(null);
    setDraft("");
    const history: ChatTurn[] = [...messages, { role: "user", content: trimmed }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setStreaming(true);

    void postChat(slug, history, (delta) => {
      setMessages((current) => {
        const next = current.slice();
        const last = next[next.length - 1];
        if (last?.role === "assistant") {
          next[next.length - 1] = { role: "assistant", content: last.content + delta };
        }
        return next;
      });
    }).then(
      () => setStreaming(false),
      (err: unknown) => {
        const code = err instanceof ChatRequestError ? err.code : "unavailable";
        setMessages((current) => {
          const next = current.slice();
          const last = next[next.length - 1];
          if (last?.role === "assistant" && !last.content) next.pop();
          return next;
        });
        setError(copy.errors[code as keyof typeof copy.errors] ?? copy.errors.unavailable);
        setStreaming(false);
      },
    );
  };

  const name = data.business_name.trim() || "us";

  return (
    <>
      {open ? (
        <section
          id={panelId}
          ref={sheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={copy.ask}
          tabIndex={-1}
          className="fixed inset-x-0 bottom-0 z-[46] flex h-[min(88dvh,720px)] max-h-[100dvh] flex-col overflow-hidden rounded-t-[1.75rem] shadow-2xl outline-none md:inset-x-auto md:bottom-28 md:right-5 md:h-[min(40rem,calc(100dvh-9rem))] md:w-[22.5rem] md:rounded-[1.75rem]"
          style={{
            background: surface.background,
            color: surface.foreground,
            border: `1px solid ${surface.chipBorder}`,
            ...(compact && sheetFrame
              ? {
                  top: "auto",
                  bottom: `${sheetFrame.bottom}px`,
                  height: `${sheetFrame.height}px`,
                  maxHeight: "none",
                }
              : null),
          }}
        >
          <header
            className="flex shrink-0 items-center gap-3 px-4 py-3.5 md:px-5"
            style={{ borderBottom: `1px solid ${surface.line}` }}
          >
            <Avatar name={name} src={portrait} fill={surface.primary} ink={surface.onPrimary} size={44} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[17px] font-semibold leading-tight">{name}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm" style={{ color: surface.foreground }}>
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#3DDC97]" aria-hidden />
                <span>{copy.instant}</span>
                <span className="hidden opacity-70 md:inline">· {copy.assistant}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={copy.close}
              className="flex h-11 w-11 items-center justify-center rounded-full"
              style={{ background: surface.raised, color: surface.foreground }}
            >
              <X className="h-5 w-5" />
            </button>
          </header>

          <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <p
              className="rounded-2xl px-3.5 py-3 text-base leading-relaxed"
              style={{ background: surface.raised, color: surface.foreground }}
            >
              {nativeBooking ? copy.greetingBook(name) : copy.greeting(name)}
            </p>
            <div className="flex flex-wrap gap-2">
              {nativeBooking ? (
                <button
                  type="button"
                  disabled={streaming || bookingActive}
                  onClick={() => startBooking()}
                  className="min-h-11 rounded-full px-3.5 text-[15px] font-semibold disabled:opacity-40"
                  style={{ background: surface.primary, color: surface.onPrimary }}
                >
                  {copy.bookNowChip}
                </button>
              ) : null}
              {chips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  disabled={streaming || bookingActive}
                  onClick={() => send(chip.prompt)}
                  className="min-h-11 rounded-full border px-3.5 text-[15px] disabled:opacity-40"
                  style={{ borderColor: surface.chipBorder, color: surface.foreground }}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            {messages.map((message, index) => (
              <MessageBubble
                key={`${message.role}-${index}`}
                message={message}
                surface={surface}
                streaming={streaming && index === messages.length - 1}
              />
            ))}
            {error ? (
              <p className="text-base leading-snug" role="alert" style={{ color: surface.foreground }}>
                {error}
              </p>
            ) : null}
            {booking.body}
          </div>

          {bookingActive ? booking.footer : null}

          {!bookingActive && book ? (
            <div className="hidden px-4 pb-2 md:block md:px-5">
              <BookLink link={book} locale={locale} surface={surface} full />
            </div>
          ) : null}

          {!bookingActive && nativeBooking ? (
            <div className="hidden px-4 pb-2 md:block md:px-5">
              <button
                type="button"
                onClick={() => startBooking()}
                className="inline-flex w-full items-center justify-center rounded-full px-4 py-3 text-sm font-semibold"
                style={{ background: surface.primary, color: surface.onPrimary }}
              >
                {copy.bookNowChip}
              </button>
            </div>
          ) : null}

          {bookingActive ? null : (
          <form
            className={`shrink-0 px-4 md:px-5 md:pb-3 ${book || nativeBooking ? "" : "pb-[max(0.75rem,env(safe-area-inset-bottom))]"}`}
            style={
              compact && sheetFrame?.keyboard && !book && !nativeBooking
                ? { paddingBottom: "0.5rem" }
                : undefined
            }
            onSubmit={(event) => {
              event.preventDefault();
              send(draft);
            }}
          >
            <div
              className="flex items-end gap-2 rounded-full py-1.5 pl-4 pr-1.5"
              style={{ background: surface.raised }}
            >
              <label className="sr-only" htmlFor={`${panelId}-input`}>
                {copy.placeholder}
              </label>
              <textarea
                id={`${panelId}-input`}
                ref={inputRef}
                rows={1}
                value={draft}
                disabled={streaming}
                placeholder={compact ? copy.placeholderShort : copy.placeholder}
                enterKeyHint="send"
                className="max-h-24 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-base leading-snug outline-none placeholder:opacity-50 md:placeholder:text-inherit"
                style={{ color: surface.foreground }}
                onChange={(event) => setDraft(event.target.value)}
                onFocus={() => {
                  // iOS scrolls the visual viewport to reveal a focused field.
                  // The sheet is already pinned to that viewport, so undo the jump.
                  pinChatSheetScroll();
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                type="submit"
                aria-label={copy.send}
                disabled={streaming || !draft.trim()}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
                style={{ background: surface.primary, color: surface.onPrimary }}
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 hidden text-center text-[11px] opacity-60 md:block">{copy.powered}</p>
          </form>
          )}

          {nativeBooking && !bookingActive ? (
            <div
              className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 md:hidden"
              style={{
                borderTop: `1px solid ${surface.line}`,
                paddingBottom:
                  compact && sheetFrame?.keyboard
                    ? "0.5rem"
                    : "max(0.75rem, env(safe-area-inset-bottom))",
              }}
            >
              <div className="min-w-0">
                <p className="text-base font-semibold leading-tight">{copy.ready}</p>
                <p className="truncate text-sm opacity-70">{copy.bookOnSite}</p>
              </div>
              <button
                type="button"
                onClick={() => startBooking()}
                className="shrink-0 rounded-full px-4 py-2.5 text-[15px] font-semibold"
                style={{ background: surface.primary, color: surface.onPrimary }}
              >
                {copy.bookNowChip}
              </button>
            </div>
          ) : null}

          {book && !bookingActive ? (
            <div
              className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 md:hidden"
              style={{
                borderTop: `1px solid ${surface.line}`,
                paddingBottom:
                  compact && sheetFrame?.keyboard
                    ? "0.5rem"
                    : "max(0.75rem, env(safe-area-inset-bottom))",
              }}
            >
              <div className="min-w-0">
                <p className="text-base font-semibold leading-tight">{copy.ready}</p>
                <p className="truncate text-sm opacity-70">{bookHint(book, locale)}</p>
              </div>
              <a
                href={book.href}
                target={book.external ? "_blank" : undefined}
                rel={book.external ? "noopener noreferrer" : undefined}
                className="shrink-0 rounded-full px-4 py-2.5 text-[15px] font-semibold"
                style={{ background: surface.primary, color: surface.onPrimary }}
              >
                {copy.bookNow}
              </a>
            </div>
          ) : null}
        </section>
      ) : null}

      {open ? null : (
        <button
          id={`${panelId}-mobile`}
          type="button"
          aria-expanded={false}
          aria-controls={panelId}
          onClick={() => setOpen(true)}
          className="fixed inset-x-3 z-[45] border-0 bg-transparent p-0 text-left md:hidden"
          style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 1.25rem)" }}
        >
          <LauncherFace
            name={name}
            portrait={portrait}
            launcher={launcher}
            title={`${copy.ask} ${name}`}
            subtitle={copy.subtitle}
            chatLabel={copy.chat}
          />
        </button>
      )}

      <button
        id={`${panelId}-desktop`}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? copy.close : `${copy.ask} ${name}`}
        onClick={() => setOpen((value) => !value)}
        className="fixed bottom-5 right-5 z-[45] hidden w-[min(22.5rem,calc(100vw-2.5rem))] border-0 bg-transparent p-0 text-left md:block"
      >
        <LauncherFace
          name={name}
          portrait={portrait}
          launcher={launcher}
          title={`${copy.ask} ${name}`}
          subtitle={copy.subtitle}
          chatLabel={copy.chat}
          showChevron
          expanded={open}
        />
      </button>
    </>
  );
}

function LauncherFace({
  name,
  portrait,
  launcher,
  title,
  subtitle,
  chatLabel,
  showChevron = false,
  expanded = false,
}: {
  name: string;
  portrait: string | null;
  launcher: LauncherChrome;
  title: string;
  subtitle: string;
  chatLabel: string;
  showChevron?: boolean;
  expanded?: boolean;
}) {
  return (
    <span
      className="flex w-full items-center gap-3 rounded-full py-2 pl-2 pr-2"
      style={{
        backgroundColor: launcher.card,
        color: launcher.text,
        border: `1px solid ${launcher.border}`,
        boxShadow: launcher.shadow,
      }}
    >
      <Avatar
        name={name}
        src={portrait}
        fill={launcher.action}
        ink={launcher.onAction}
        size={48}
        presence={launcher.online}
        presenceRing={launcher.onlineRing}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold leading-tight">{title}</span>
        <span className="mt-0.5 block truncate text-sm leading-snug" style={{ color: launcher.muted }}>
          {subtitle}
        </span>
      </span>
      <span
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold"
        style={{ backgroundColor: launcher.action, color: launcher.onAction }}
      >
        <MessageCircle className="h-[18px] w-[18px]" aria-hidden="true" />
        {chatLabel}
      </span>
      {showChevron ? (
        <ChevronDown
          className={`h-5 w-5 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      ) : null}
    </span>
  );
}

function Avatar({
  name,
  src,
  fill,
  ink,
  size = 40,
  presence,
  presenceRing,
}: {
  name: string;
  src: string | null;
  fill: string;
  ink: string;
  size?: number;
  presence?: string;
  presenceRing?: string;
}) {
  const style = {
    width: size,
    height: size,
    background: fill,
    color: ink,
  };
  const face = src ? (
    // Tenant hero and logo URLs are arbitrary hosts, so this is not next/image.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="shrink-0 rounded-full object-cover" style={style} />
  ) : (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full text-sm font-semibold" style={style}>
      {initials(name)}
    </span>
  );
  if (!presence || !presenceRing) return face;
  return (
    <span className="relative inline-flex shrink-0">
      {face}
      <span
        className="absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full"
        style={{ backgroundColor: presence, boxShadow: `0 0 0 2.5px ${presenceRing}` }}
        aria-hidden="true"
      />
    </span>
  );
}

function MessageBubble({
  message,
  surface,
  streaming,
}: {
  message: ChatTurn;
  surface: ChatSurface;
  streaming: boolean;
}) {
  if (message.role === "assistant" && !message.content && streaming) {
    return (
      <p className="text-base opacity-70" aria-live="polite">
        …
      </p>
    );
  }
  if (!message.content) return null;
  const mine = message.role === "user";
  if (mine) {
    return (
      <p
        className="ml-auto max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-base leading-relaxed"
        style={{ background: surface.primary, color: surface.onPrimary }}
      >
        {message.content}
      </p>
    );
  }
  return (
    <div
      className="max-w-[88%] break-words text-base leading-relaxed"
      style={{ color: surface.foreground }}
      aria-live="polite"
    >
      <ChatMarkdown text={message.content} streaming={streaming} />
      {streaming ? <span className="ml-0.5 inline-block animate-pulse">▍</span> : null}
    </div>
  );
}

function BookLink({
  link,
  locale,
  surface,
  full,
}: {
  link: BookNowLink;
  locale: "en" | "es";
  surface: ChatSurface;
  full?: boolean;
}) {
  return (
    <a
      href={link.href}
      target={link.external ? "_blank" : undefined}
      rel={link.external ? "noopener noreferrer" : undefined}
      className={`inline-flex items-center justify-center rounded-full px-4 py-3 text-sm font-semibold ${
        full ? "w-full" : ""
      }`}
      style={{ background: surface.primary, color: surface.onPrimary }}
    >
      {bookCtaLabel(link, locale)}
    </a>
  );
}

function chatSurface(data: PreviewData): ChatSurface {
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
  const raised = dark ? "#1C1C1C" : colors.muted;
  return {
    background,
    foreground,
    primary,
    onPrimary: readableTextColor(primary),
    raised,
    line: withAlpha(foreground, 0.12),
    chipBorder: withAlpha(primary, dark ? 0.55 : 0.45),
  };
}

function templateName(data: PreviewData): string {
  const copy = data.generated_copy as unknown as Record<string, unknown> | undefined;
  const settings = copy?.section_settings as { template_override?: unknown } | undefined;
  const override = settings?.template_override;
  if (typeof override === "string" && override.trim()) return override;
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

function avatarUrl(data: PreviewData): string | null {
  const hero = data.images?.find((url) => typeof url === "string" && url.trim());
  if (hero) return hero;
  const logo = (data.generated_copy as unknown as Record<string, unknown> | undefined)?.logo;
  return typeof logo === "string" && logo.trim() ? logo : null;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

function starterChips(businessType: string, locale: "en" | "es"): { label: string; prompt: string }[] {
  const lengths = businessType === "braids" || businessType === "locs" || businessType === "locs_and_braids";
  if (locale === "es") {
    return [
      {
        label: lengths ? "Precios y largos" : "Servicios y precios",
        prompt: lengths ? "¿Cuáles son los precios y los largos?" : "¿Cuáles son los servicios y los precios?",
      },
      { label: "Política de reserva", prompt: "¿Cuáles son las políticas de reserva?" },
      { label: "Horario y ubicación", prompt: "¿Cuál es el horario y dónde están?" },
    ];
  }
  return [
    {
      label: lengths ? "Prices & lengths" : "Services & prices",
      prompt: lengths ? "What are your prices and lengths?" : "What services do you offer and what do they cost?",
    },
    { label: "Booking policy", prompt: "What are your booking policies?" },
    { label: "Hours & location", prompt: "What are your hours and where are you located?" },
  ];
}

function useMobileSheetFrame(active: boolean): SheetFrame | null {
  const [frame, setFrame] = useState<SheetFrame | null>(null);

  useEffect(() => {
    if (!active) {
      setFrame(null);
      return;
    }
    const viewport = window.visualViewport;
    const update = () => {
      const next = sheetFrameFromViewport({
        layoutHeight: window.innerHeight,
        visibleHeight: viewport?.height ?? window.innerHeight,
        offsetTop: viewport?.offsetTop ?? 0,
      });
      setFrame((current) => (sameFrame(current, next) ? current : next));
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update);
    window.addEventListener("orientationchange", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [active]);

  return frame;
}

function sameFrame(current: SheetFrame | null, next: SheetFrame | null): boolean {
  if (current === next) return true;
  if (!current || !next) return false;
  return (
    current.top === next.top &&
    current.bottom === next.bottom &&
    current.height === next.height &&
    current.keyboard === next.keyboard
  );
}

function bookHint(link: BookNowLink, locale: "en" | "es"): string {
  if (link.external) {
    const tool = bookingToolName(link.href);
    if (tool) return locale === "es" ? `Reserva en ${tool}` : `Book on ${tool}`;
    return COPY[locale].bookOnline;
  }
  return COPY[locale].bookOnSite;
}

class ChatRequestError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

async function postChat(
  slug: string,
  messages: ChatTurn[],
  onDelta: (delta: string) => void,
): Promise<void> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug, messages }),
  });
  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    const code = typeof body?.error === "string" ? body.error : "unavailable";
    throw new ChatRequestError(code);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const consumed = consumeSseBuffer(buffer);
    buffer = consumed.rest;
    for (const event of consumed.events) {
      if (event.delta) onDelta(event.delta);
      if (event.error) throw new ChatRequestError(event.error);
    }
  }
  if (buffer.trim()) {
    const tail = consumeSseBuffer(`${buffer}\n\n`);
    for (const event of tail.events) {
      if (event.delta) onDelta(event.delta);
      if (event.error) throw new ChatRequestError(event.error);
    }
  }
}
