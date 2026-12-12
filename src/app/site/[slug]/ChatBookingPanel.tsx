"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { formatDuration, filterSlotsToFuture } from "@/lib/availability";
import { cashappUrl, hasAnyMethod, normalizeCashapp, type PaymentMethods } from "@/lib/deposit-payment-methods";
import {
  bookableDates,
  bookableServices,
  buildNativeBookingPayload,
  depositAmountFor,
  emptyClientDetails,
  formatBookingDay,
  formatBookingDayLong,
  isoDate,
  parseCreateBookingResponse,
  validateClientDetails,
  type ChatBookableService,
  type ChatDepositSettings,
  type ClientDetails,
  type ClientField,
  type NativeBookingPayload,
  type NativeBookingSuccess,
  type WorkingHoursMap,
} from "@/lib/ai/chat-booking-flow";
import type { ServiceItem } from "@/lib/ai/types";
import {
  CHAT_FIELD_CLASS,
  chatControlStyle,
  pinChatSheetScroll,
  type ChatFieldChrome,
} from "./chat-widget-chrome";

export interface ChatBookingSurface {
  background: string;
  foreground: string;
  primary: string;
  onPrimary: string;
  raised: string;
  line: string;
  chipBorder: string;
  field: ChatFieldChrome;
}

type BookingStep = "service" | "date" | "time" | "details" | "review" | "done";
type SlotsStatus = "loading" | "ready" | "error";

const COPY = {
  en: {
    bookNow: "Book now",
    step: (n: number) => `Step ${n} of 5`,
    servicePrompt: "Which service would you like?",
    serviceEmpty: "No services are listed yet. Call the shop and they'll book you.",
    call: "Call",
    datePrompt: "Which day works?",
    dateEmpty: "No open days in the next month. Call the shop to find a time.",
    timePrompt: "What time works?",
    timeLoading: "Checking open times…",
    timeEmpty: "No slots left on this day.",
    timeError: "Couldn't load times. Try again.",
    retry: "Try again",
    detailsPrompt: "Who is this appointment for?",
    name: "Name",
    phone: "Phone",
    email: "Email",
    notes: "Notes",
    optional: "optional",
    nameError: "Enter your name.",
    phoneRequired: "Enter your phone number.",
    phoneInvalid: "Enter a phone number we can call or text.",
    emailInvalid: "Enter a valid email, or leave it blank.",
    terms: "Terms",
    privacy: "Privacy",
    sms: (name: string) =>
      `Text me about this booking (confirmations, reminders, and deposit updates from ${name}). Msg & data rates may apply. Reply HELP for help, STOP to cancel.`,
    reviewPrompt: "Does this look right?",
    service: "Service",
    date: "Date",
    time: "Time",
    depositTitle: (amount: string) => `${amount} deposit to hold this time`,
    depositBody: "Pay before the booking is confirmed. You'll get a confirmation once the payment arrives.",
    policies: "Booking policies",
    continue: "Continue",
    back: "Back",
    cancel: "Cancel",
    confirm: "Confirm booking",
    confirmDeposit: "Confirm & I'll pay the deposit",
    booking: "Booking…",
    doneTitle: "You're booked",
    doneBody: "Your appointment is confirmed.",
    pendingTitle: "Almost there",
    pendingBody: "Pay the deposit to lock in this time. We'll confirm once we receive it.",
    checkout: "Continue to payment",
    emailSent: (email: string) => `A confirmation was sent to ${email}.`,
    done: "Done",
    priceLater: "Price on request",
  },
  es: {
    bookNow: "Reservar",
    step: (n: number) => `Paso ${n} de 5`,
    servicePrompt: "¿Qué servicio quieres?",
    serviceEmpty: "Todavía no hay servicios. Llama al negocio y te reservan.",
    call: "Llamar",
    datePrompt: "¿Qué día te queda bien?",
    dateEmpty: "No hay días libres en el próximo mes. Llama para buscar un horario.",
    timePrompt: "¿A qué hora?",
    timeLoading: "Buscando horarios libres…",
    timeEmpty: "No quedan horarios este día.",
    timeError: "No se pudieron cargar los horarios. Inténtalo de nuevo.",
    retry: "Reintentar",
    detailsPrompt: "¿Para quién es la cita?",
    name: "Nombre",
    phone: "Teléfono",
    email: "Correo",
    notes: "Notas",
    optional: "opcional",
    nameError: "Escribe tu nombre.",
    phoneRequired: "Escribe tu teléfono.",
    phoneInvalid: "Escribe un teléfono al que podamos llamar o escribir.",
    emailInvalid: "Escribe un correo válido o déjalo en blanco.",
    terms: "Términos",
    privacy: "Privacidad",
    sms: (name: string) =>
      `Envíame mensajes sobre esta reserva (confirmación, recordatorios y el depósito de ${name}). Pueden aplicar tarifas. Responde HELP para ayuda, STOP para cancelar.`,
    reviewPrompt: "¿Está bien así?",
    service: "Servicio",
    date: "Fecha",
    time: "Hora",
    depositTitle: (amount: string) => `Depósito de ${amount} para apartar este horario`,
    depositBody: "Paga antes de que la reserva quede confirmada. Te avisamos cuando llegue el pago.",
    policies: "Políticas de reserva",
    continue: "Continuar",
    back: "Atrás",
    cancel: "Cancelar",
    confirm: "Confirmar reserva",
    confirmDeposit: "Confirmar y pagar el depósito",
    booking: "Reservando…",
    doneTitle: "Listo, quedó reservado",
    doneBody: "Tu cita está confirmada.",
    pendingTitle: "Casi listo",
    pendingBody: "Paga el depósito para apartar este horario. Confirmamos cuando llegue el pago.",
    checkout: "Continuar al pago",
    emailSent: (email: string) => `Enviamos la confirmación a ${email}.`,
    done: "Listo",
    priceLater: "Precio a consultar",
  },
} as const;

const STEP_INDEX: Record<BookingStep, number> = {
  service: 1,
  date: 2,
  time: 3,
  details: 4,
  review: 5,
  done: 5,
};

export interface ChatBookingBodyProps {
  locale: "en" | "es";
  surface: ChatBookingSurface;
  step: BookingStep;
  services: ChatBookableService[];
  dates: Date[];
  selectedService: ChatBookableService | null;
  selectedDate: Date | null;
  selectedTime: string | null;
  slots: string[];
  slotsStatus: SlotsStatus;
  details: ClientDetails;
  fieldErrors: Partial<Record<ClientField, "required" | "invalid">>;
  depositAmount: number;
  depositSettings: ChatDepositSettings | null;
  policies: string;
  businessName: string;
  phone: string;
  submitting: boolean;
  submitError: string | null;
  result: NativeBookingSuccess | null;
  onSelectService: (service: ChatBookableService) => void;
  onSelectDate: (date: Date) => void;
  onSelectTime: (time: string) => void;
  onDetailsChange: (details: ClientDetails) => void;
  onRetrySlots: () => void;
}

export function ChatBookingBody(props: ChatBookingBodyProps) {
  const copy = COPY[props.locale];
  const prompt =
    props.step === "service" ? copy.servicePrompt
    : props.step === "date" ? copy.datePrompt
    : props.step === "time" ? copy.timePrompt
    : props.step === "details" ? copy.detailsPrompt
    : props.step === "review" ? copy.reviewPrompt
    : props.result?.status === "pending" ? copy.pendingTitle
    : copy.doneTitle;

  return (
    <div className="space-y-3" data-booking-step={props.step}>
      <p
        className="rounded-2xl px-3.5 py-3 text-base leading-relaxed"
        style={{ background: props.surface.raised, color: props.surface.foreground }}
      >
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide opacity-60">
          {copy.step(STEP_INDEX[props.step])}
        </span>
        {prompt}
      </p>
      {props.step === "service" ? <ServiceStep {...props} /> : null}
      {props.step === "date" ? <DateStep {...props} /> : null}
      {props.step === "time" ? <TimeStep {...props} /> : null}
      {props.step === "details" ? <DetailsStep {...props} /> : null}
      {props.step === "review" ? <ReviewStep {...props} /> : null}
      {props.step === "done" ? <DoneStep {...props} /> : null}
    </div>
  );
}

function ServiceStep(props: ChatBookingBodyProps) {
  const copy = COPY[props.locale];
  if (props.services.length === 0) {
    return (
      <div className="space-y-2 text-base" style={{ color: props.surface.foreground }}>
        <p>{copy.serviceEmpty}</p>
        {props.phone ? (
          <a className="inline-flex min-h-11 items-center font-semibold underline" href={`tel:${props.phone}`}>
            {copy.call} {props.phone}
          </a>
        ) : null}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {props.services.map((service, index) => {
        const selected = props.selectedService?.name === service.name && props.selectedService.price === service.price;
        return (
          <button
            key={`${index}-${service.name}`}
            type="button"
            onClick={() => props.onSelectService(service)}
            className="flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left"
            style={choiceStyle(props.surface, selected)}
          >
            <span className="min-w-0">
              <span className="block truncate text-base font-semibold">{service.name}</span>
              <span className="mt-0.5 block text-sm opacity-80">
                {service.price || copy.priceLater} · {formatDuration(service.durationMinutes)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function DateStep(props: ChatBookingBodyProps) {
  const copy = COPY[props.locale];
  if (props.dates.length === 0) {
    return <p className="text-base" style={{ color: props.surface.foreground }}>{copy.dateEmpty}</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      {props.dates.map((date) => {
        const iso = isoDate(date);
        const selected = props.selectedDate ? isoDate(props.selectedDate) === iso : false;
        return (
          <button
            key={iso}
            type="button"
            onClick={() => props.onSelectDate(date)}
            className="min-h-11 rounded-2xl px-3 py-2 text-left text-[15px] font-semibold"
            style={choiceStyle(props.surface, selected)}
          >
            {formatBookingDay(date, props.locale)}
          </button>
        );
      })}
    </div>
  );
}

function TimeStep(props: ChatBookingBodyProps) {
  const copy = COPY[props.locale];
  if (props.slotsStatus === "loading") {
    return (
      <p className="text-base opacity-70" aria-live="polite" style={{ color: props.surface.foreground }}>
        {copy.timeLoading}
      </p>
    );
  }
  if (props.slotsStatus === "error") {
    return (
      <div className="space-y-2">
        <p className="text-base" role="alert" style={{ color: props.surface.foreground }}>{copy.timeError}</p>
        <button
          type="button"
          onClick={props.onRetrySlots}
          className="min-h-11 rounded-full px-4 text-[15px] font-semibold"
          style={{ background: props.surface.primary, color: props.surface.onPrimary }}
        >
          {copy.retry}
        </button>
      </div>
    );
  }
  if (props.slots.length === 0) {
    return (
      <p className="text-base" role="status" style={{ color: props.surface.foreground }}>
        {copy.timeEmpty}
      </p>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2" aria-live="polite">
      {props.slots.map((time) => (
        <button
          key={time}
          type="button"
          onClick={() => props.onSelectTime(time)}
          className="min-h-11 rounded-2xl px-2 text-[15px] font-semibold"
          style={choiceStyle(props.surface, props.selectedTime === time)}
        >
          {time}
        </button>
      ))}
    </div>
  );
}

function DetailsStep(props: ChatBookingBodyProps) {
  const copy = COPY[props.locale];
  const errors = props.fieldErrors;
  return (
    <div className="space-y-3">
      <Field
        id="chat-book-name"
        label={copy.name}
        value={props.details.name}
        error={errors.name === "required" ? copy.nameError : undefined}
        autoComplete="name"
        surface={props.surface}
        onChange={(name) => props.onDetailsChange({ ...props.details, name })}
      />
      <Field
        id="chat-book-phone"
        label={copy.phone}
        value={props.details.phone}
        error={errors.phone === "invalid" ? copy.phoneInvalid : errors.phone === "required" ? copy.phoneRequired : undefined}
        autoComplete="tel"
        inputMode="tel"
        surface={props.surface}
        onChange={(phone) => props.onDetailsChange({ ...props.details, phone })}
      />
      <Field
        id="chat-book-email"
        label={copy.email}
        hint={copy.optional}
        value={props.details.email}
        error={errors.email === "invalid" ? copy.emailInvalid : undefined}
        autoComplete="email"
        inputMode="email"
        surface={props.surface}
        onChange={(email) => props.onDetailsChange({ ...props.details, email })}
      />
      <label className="block text-sm font-semibold" style={{ color: props.surface.foreground }} htmlFor="chat-book-notes">
        {copy.notes} <span className="font-normal opacity-60">({copy.optional})</span>
      </label>
      <NotesField
        value={props.details.notes}
        surface={props.surface}
        onChange={(notes) => props.onDetailsChange({ ...props.details, notes })}
      />
      <label className="flex items-start gap-2 text-sm leading-snug" style={{ color: props.surface.foreground }}>
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 shrink-0"
          checked={props.details.smsOptIn}
          onChange={(event) => props.onDetailsChange({ ...props.details, smsOptIn: event.target.checked })}
        />
        <span>
          {copy.sms(props.businessName)}{" "}
          <a className="underline" href="https://siteforowners.com/terms" target="_blank" rel="noopener noreferrer">
            {copy.terms}
          </a>
          {" · "}
          <a className="underline" href="https://siteforowners.com/privacy" target="_blank" rel="noopener noreferrer">
            {copy.privacy}
          </a>
        </span>
      </label>
    </div>
  );
}

function ReviewStep(props: ChatBookingBodyProps) {
  const copy = COPY[props.locale];
  const service = props.selectedService;
  const date = props.selectedDate;
  return (
    <div className="space-y-3">
      <Summary
        surface={props.surface}
        rows={[
          [copy.service, service ? `${service.name} · ${service.price || copy.priceLater} · ${formatDuration(service.durationMinutes)}` : ""],
          [copy.date, date ? formatBookingDayLong(date, props.locale) : ""],
          [copy.time, props.selectedTime ?? ""],
        ]}
      />
      {props.depositAmount > 0 ? (
        <DepositCard
          surface={props.surface}
          title={copy.depositTitle(money(props.depositAmount))}
          body={copy.depositBody}
          settings={props.depositSettings}
        />
      ) : null}
      {props.policies ? (
        <div className="rounded-2xl px-3.5 py-3 text-sm leading-relaxed" style={{ background: props.surface.raised, color: props.surface.foreground }}>
          <p className="font-semibold">{copy.policies}</p>
          <p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap opacity-80">{props.policies}</p>
        </div>
      ) : null}
      {props.submitError ? (
        <p className="text-base" role="alert" style={{ color: props.surface.foreground }}>{props.submitError}</p>
      ) : null}
    </div>
  );
}

function DoneStep(props: ChatBookingBodyProps) {
  const copy = COPY[props.locale];
  const pending = props.result?.status === "pending";
  const amount = props.result?.depositAmount ?? props.depositAmount;
  const email = props.details.email.trim();
  return (
    <div
      className="space-y-3 rounded-2xl px-3.5 py-3"
      style={{ background: props.surface.raised, color: props.surface.foreground }}
      role="status"
    >
      <p className="text-base leading-relaxed">{pending ? copy.pendingBody : copy.doneBody}</p>
      <Summary
        surface={props.surface}
        rows={[
          [copy.service, props.selectedService
            ? `${props.selectedService.name} · ${props.selectedService.price || copy.priceLater} · ${formatDuration(props.selectedService.durationMinutes)}`
            : ""],
          [copy.date, props.selectedDate ? formatBookingDayLong(props.selectedDate, props.locale) : ""],
          [copy.time, props.selectedTime ?? ""],
        ]}
      />
      {pending && amount > 0 ? (
        <DepositCard
          surface={props.surface}
          title={copy.depositTitle(money(amount))}
          body={copy.depositBody}
          settings={props.depositSettings}
        />
      ) : null}
      {props.result?.checkoutUrl ? (
        <a
          href={props.result.checkoutUrl}
          className="inline-flex min-h-11 items-center justify-center rounded-full px-4 text-[15px] font-semibold"
          style={{ background: props.surface.primary, color: props.surface.onPrimary }}
        >
          {copy.checkout}
        </a>
      ) : null}
      {!pending && email ? <p className="text-sm opacity-80">{copy.emailSent(email)}</p> : null}
    </div>
  );
}

export function ChatBookingFooter({
  locale,
  surface,
  step,
  keyboard,
  submitting,
  depositAmount,
  onBack,
  onCancel,
  onContinue,
  onConfirm,
  onDone,
}: {
  locale: "en" | "es";
  surface: ChatBookingSurface;
  step: BookingStep;
  keyboard: boolean;
  submitting: boolean;
  depositAmount: number;
  onBack: () => void;
  onCancel: () => void;
  onContinue: () => void;
  onConfirm: () => void;
  onDone: () => void;
}) {
  const copy = COPY[locale];
  const showBack = step !== "service" && step !== "done";
  const primary =
    step === "details" ? copy.continue
    : step === "review" ? (depositAmount > 0 ? copy.confirmDeposit : copy.confirm)
    : step === "done" ? copy.done
    : null;
  const primaryDisabled = submitting;
  return (
    <div
      className="flex shrink-0 flex-col gap-2 px-4 py-3 md:px-5"
      style={{
        borderTop: `1px solid ${surface.line}`,
        paddingBottom: keyboard ? "0.5rem" : "max(0.75rem, env(safe-area-inset-bottom))",
      }}
    >
      {primary ? (
        <button
          type="button"
          disabled={primaryDisabled}
          onClick={step === "done" ? onDone : step === "review" ? onConfirm : onContinue}
          className="min-h-11 w-full rounded-full text-[15px] font-semibold disabled:opacity-40"
          style={{ background: surface.primary, color: surface.onPrimary }}
        >
          {submitting && step === "review" ? copy.booking : primary}
        </button>
      ) : null}
      {step === "done" ? null : (
        <div className="flex items-center justify-between gap-3">
          {showBack ? (
            <button type="button" onClick={onBack} className="min-h-11 px-1 text-[15px] font-semibold" style={{ color: surface.foreground }}>
              {copy.back}
            </button>
          ) : <span />}
          <button type="button" onClick={onCancel} className="min-h-11 px-1 text-[15px] font-semibold" style={{ color: surface.foreground }}>
            {copy.cancel}
          </button>
        </div>
      )}
    </div>
  );
}

export function useChatBooking(input: {
  enabled: boolean;
  locale: "en" | "es";
  surface: ChatBookingSurface;
  services: ServiceItem[] | null | undefined;
  workingHours?: WorkingHoursMap;
  blockedDates?: readonly string[];
  depositSettings?: ChatDepositSettings | null;
  policies?: string | null;
  slug: string;
  businessName: string;
  phone?: string | null;
  keyboard: boolean;
  loadSlots?: (request: { slug: string; date: string; durationMinutes: number; signal: AbortSignal }) => Promise<string[]>;
  createBooking?: (payload: NativeBookingPayload) => Promise<NativeBookingSuccess>;
}): {
  active: boolean;
  start: () => void;
  cancel: () => void;
  body: ReactNode;
  footer: ReactNode;
} {
  const services = useMemo(() => bookableServices(input.services), [input.services]);
  const dates = useMemo(
    () => bookableDates({ workingHours: input.workingHours, blockedDates: input.blockedDates }),
    [input.workingHours, input.blockedDates],
  );
  const [active, setActive] = useState(false);
  const [step, setStep] = useState<BookingStep>("service");
  const [selectedService, setSelectedService] = useState<ChatBookableService | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [slotsStatus, setSlotsStatus] = useState<SlotsStatus>("loading");
  const [slotAttempt, setSlotAttempt] = useState(0);
  const [details, setDetails] = useState<ClientDetails>(emptyClientDetails);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<ClientField, "required" | "invalid">>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<NativeBookingSuccess | null>(null);

  const reset = useCallback(() => {
    setStep("service");
    setSelectedService(null);
    setSelectedDate(null);
    setSelectedTime(null);
    setSlots([]);
    setSlotsStatus("loading");
    setDetails(emptyClientDetails());
    setFieldErrors({});
    setSubmitting(false);
    setSubmitError(null);
    setResult(null);
  }, []);

  const cancel = useCallback(() => {
    setActive(false);
    reset();
  }, [reset]);

  const start = useCallback(() => {
    if (!input.enabled) return;
    reset();
    setActive(true);
  }, [input.enabled, reset]);

  useEffect(() => {
    if (!input.enabled) cancel();
  }, [input.enabled, cancel]);

  useEffect(() => {
    if (!active || step !== "time" || !selectedDate || !selectedService || !input.slug) return;
    const controller = new AbortController();
    setSlotsStatus("loading");
    setSlots([]);
    const load = input.loadSlots ?? loadAvailableSlots;
    void load({
      slug: input.slug,
      date: isoDate(selectedDate),
      durationMinutes: selectedService.durationMinutes,
      signal: controller.signal,
    }).then(
      (next) => {
        if (controller.signal.aborted) return;
        setSlots(filterSlotsToFuture(next, selectedDate));
        setSlotsStatus("ready");
      },
      () => {
        if (controller.signal.aborted) return;
        setSlotsStatus("error");
      },
    );
    return () => controller.abort();
  }, [active, step, selectedDate, selectedService, input.slug, input.loadSlots, slotAttempt]);

  useEffect(() => {
    if (selectedTime && slotsStatus === "ready" && !slots.includes(selectedTime)) {
      setSelectedTime(null);
    }
  }, [selectedTime, slots, slotsStatus]);

  const depositAmount = selectedService ? depositAmountFor(input.depositSettings, selectedService.price) : 0;

  const body = active ? (
    <Reveal step={step}>
    <ChatBookingBody
      locale={input.locale}
      surface={input.surface}
      step={step}
      services={services}
      dates={dates}
      selectedService={selectedService}
      selectedDate={selectedDate}
      selectedTime={selectedTime}
      slots={slots}
      slotsStatus={slotsStatus}
      details={details}
      fieldErrors={fieldErrors}
      depositAmount={depositAmount}
      depositSettings={input.depositSettings ?? null}
      policies={(input.policies ?? "").trim()}
      businessName={input.businessName}
      phone={(input.phone ?? "").trim()}
      submitting={submitting}
      submitError={submitError}
      result={result}
      onSelectService={(service) => {
        setSelectedService(service);
        setSelectedDate(null);
        setSelectedTime(null);
        setStep("date");
      }}
      onSelectDate={(date) => {
        setSelectedDate(date);
        setSelectedTime(null);
        setStep("time");
      }}
      onSelectTime={(time) => {
        setSelectedTime(time);
        setStep("details");
      }}
      onDetailsChange={(next) => {
        setDetails(next);
        if (Object.keys(fieldErrors).length > 0) setFieldErrors(validateClientDetails(next));
      }}
      onRetrySlots={() => setSlotAttempt((attempt) => attempt + 1)}
    />
    </Reveal>
  ) : null;

  const footer = active ? (
    <ChatBookingFooter
      locale={input.locale}
      surface={input.surface}
      step={step}
      keyboard={input.keyboard}
      submitting={submitting}
      depositAmount={depositAmount}
      onBack={() => {
        setSubmitError(null);
        if (step === "date") setStep("service");
        else if (step === "time") setStep("date");
        else if (step === "details") setStep("time");
        else if (step === "review") setStep("details");
      }}
      onCancel={cancel}
      onContinue={() => {
        const nextErrors = validateClientDetails(details);
        setFieldErrors(nextErrors);
        if (Object.keys(nextErrors).length === 0) setStep("review");
      }}
      onConfirm={() => {
        if (!selectedService || !selectedDate || !selectedTime || submitting) return;
        const nextErrors = validateClientDetails(details);
        if (Object.keys(nextErrors).length > 0) {
          setFieldErrors(nextErrors);
          setStep("details");
          return;
        }
        const payload = buildNativeBookingPayload({
          slug: input.slug,
          service: selectedService,
          date: selectedDate,
          time: selectedTime,
          details,
        });
        setSubmitting(true);
        setSubmitError(null);
        const create = input.createBooking ?? postNativeBooking;
        void create(payload).then(
          (booked) => {
            setResult(booked);
            setSubmitting(false);
            setStep("done");
          },
          (error: unknown) => {
            setSubmitError(error instanceof Error && error.message ? error.message : "Booking failed");
            setSubmitting(false);
          },
        );
      }}
      onDone={cancel}
    />
  ) : null;

  return { active, start, cancel, body, footer };
}

function Reveal({ step, children }: { step: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
    pinChatSheetScroll();
  }, [step]);
  return <div ref={ref}>{children}</div>;
}

function choiceStyle(surface: ChatBookingSurface, selected: boolean): { background: string; color: string; border: string } {
  if (selected) {
    return {
      background: surface.primary,
      color: surface.onPrimary,
      border: `1px solid ${surface.primary}`,
    };
  }
  return {
    background: surface.raised,
    color: surface.foreground,
    border: `1px solid ${surface.chipBorder}`,
  };
}

function useChatFieldFocus(): {
  focused: boolean;
  onFocus: () => void;
  onBlur: () => void;
} {
  const [focused, setFocused] = useState(false);
  return {
    focused,
    onFocus: () => {
      setFocused(true);
      pinChatSheetScroll();
    },
    onBlur: () => setFocused(false),
  };
}

function NotesField({
  value,
  surface,
  onChange,
}: {
  value: string;
  surface: ChatBookingSurface;
  onChange: (notes: string) => void;
}) {
  const focus = useChatFieldFocus();
  return (
    <textarea
      id="chat-book-notes"
      rows={2}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
      className={`w-full resize-none rounded-2xl px-3.5 py-3 text-base transition-[box-shadow] duration-150 ${CHAT_FIELD_CLASS}`}
      style={chatControlStyle(surface.field, focus.focused) as CSSProperties}
    />
  );
}

function Field({
  id,
  label,
  hint,
  value,
  error,
  autoComplete,
  inputMode,
  surface,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  error?: string;
  autoComplete: string;
  inputMode?: "tel" | "email";
  surface: ChatBookingSurface;
  onChange: (value: string) => void;
}) {
  const focus = useChatFieldFocus();
  return (
    <div className="space-y-1">
      <label className="block text-sm font-semibold" htmlFor={id} style={{ color: surface.foreground }}>
        {label} {hint ? <span className="font-normal opacity-60">({hint})</span> : null}
      </label>
      <input
        id={id}
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        onChange={(event) => onChange(event.target.value)}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        aria-invalid={error ? true : undefined}
        className={`min-h-11 w-full rounded-2xl px-3.5 text-base transition-[box-shadow] duration-150 ${CHAT_FIELD_CLASS}`}
        style={chatControlStyle(surface.field, focus.focused) as CSSProperties}
      />
      {error ? (
        <p className="text-sm" role="alert" style={{ color: surface.foreground }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Summary({
  surface,
  rows,
}: {
  surface: ChatBookingSurface;
  rows: [string, string][];
}) {
  return (
    <dl className="space-y-2 text-base" style={{ color: surface.foreground }}>
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3">
          <dt className="shrink-0 text-sm opacity-70">{label}</dt>
          <dd className="min-w-0 text-right font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DepositCard({
  surface,
  title,
  body,
  settings,
}: {
  surface: ChatBookingSurface;
  title: string;
  body: string;
  settings: ChatDepositSettings | null;
}) {
  const methods: PaymentMethods = {
    cashapp: settings?.deposit_cashapp ?? null,
    zelle: settings?.deposit_zelle ?? null,
    otherLabel: settings?.deposit_other_label ?? null,
    otherValue: settings?.deposit_other_value ?? null,
  };
  return (
    <div className="space-y-2 rounded-2xl px-3.5 py-3 text-sm leading-relaxed" style={{ background: surface.background, color: surface.foreground, border: `1px solid ${surface.chipBorder}` }}>
      <p className="text-base font-semibold">{title}</p>
      <p>{body}</p>
      {hasAnyMethod(methods) ? (
        <div className="space-y-2">
          {methods.cashapp ? (
            <a
              href={cashappUrl(methods.cashapp)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-white"
              style={{ background: "#00D632" }}
            >
              Cash App ${normalizeCashapp(methods.cashapp)}
            </a>
          ) : null}
          {methods.zelle ? <p className="font-semibold">Zelle: {methods.zelle}</p> : null}
          {methods.otherLabel && methods.otherValue ? (
            <p className="font-semibold">{methods.otherLabel}: {methods.otherValue}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function money(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

async function loadAvailableSlots(request: {
  slug: string;
  date: string;
  durationMinutes: number;
  signal: AbortSignal;
}): Promise<string[]> {
  const params = new URLSearchParams({
    slug: request.slug,
    date: request.date,
    duration_minutes: String(request.durationMinutes),
  });
  const response = await fetch(`/api/available-slots?${params.toString()}`, { signal: request.signal });
  const body = (await response.json().catch(() => null)) as { slots?: unknown } | null;
  if (!response.ok || !body || !Array.isArray(body.slots)) {
    throw new Error("slots");
  }
  return body.slots.filter((slot): slot is string => typeof slot === "string");
}

async function postNativeBooking(payload: NativeBookingPayload): Promise<NativeBookingSuccess> {
  const response = await fetch("/api/create-booking", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body: unknown = await response.json().catch(() => null);
  const parsed = parseCreateBookingResponse(response.status, body);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.result;
}
