import {
  ArrowUpRight,
  Clock,
  type LucideIcon,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Send,
} from "lucide-react";
import { type FormEvent, type MouseEvent, type ReactNode, useRef, useState } from "react";
import { Blank, HelpIndex, InfoHead, ViewLink, pageMeta, richFill } from "../components/InfoKit";
import { Kicker } from "../components/Primitives";
import { useDocumentTitle, useShop } from "../lib/context";
import { WHATSAPP, normalisePhone, whatsappUrl } from "../lib/shop";
import { SHOP, telHref } from "../lib/shopInfo";

const pad = (n: number) => String(n).padStart(2, "0");

/** "212612345678" -> "+212 6 12 34 56 78" (readable, still dialable). */
const waDisplay = (digits: string) => {
  const d = digits.replace(/\D/g, "");
  if (!d) return "";
  const m = d.match(/^212(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/);
  return m ? `+212 ${m.slice(1).join(" ")}` : `+${d}`;
};

const MAP_EMBED = `https://maps.google.com/maps?q=${encodeURIComponent(SHOP.mapQuery)}&z=15&output=embed`;
const MAP_LINK = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(SHOP.mapQuery)}`;

function Channel({
  n,
  icon: Icon,
  title,
  sub,
  value,
  href,
  external,
  onClick,
}: {
  n: number;
  icon: LucideIcon;
  title: string;
  sub: string;
  value: ReactNode;
  href?: string;
  external?: boolean;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const body = (
    <>
      <span className="channel-top">
        <span className="channel-icon">
          <Icon size={20} strokeWidth={2.2} />
        </span>
        <span className="channel-num">{pad(n)}</span>
      </span>
      <b className="channel-title">{title}</b>
      <span className="channel-value">{value}</span>
      <small className="channel-sub">
        {sub}
        {href && <ArrowUpRight size={14} className="flip-rtl" />}
      </small>
    </>
  );
  if (!href) return <div className="channel is-off">{body}</div>;
  return (
    <a
      className="channel"
      href={href}
      onClick={onClick}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
    >
      {body}
    </a>
  );
}

/**
 * Contact: direct channels, a message composer that hands off to WhatsApp or
 * the shopper's mail app (nothing is stored server-side), address, opening
 * hours and a Google map that only loads after an explicit click.
 */
export function ContactPage() {
  const { t, lang } = useShop();
  const info = pageMeta(t).contact;
  useDocumentTitle(info.docTitle, t.contactLede);

  const [subject, setSubject] = useState(0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [order, setOrder] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<{ name?: boolean; phone?: boolean; message?: boolean }>({});
  const [mapOn, setMapOn] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const mapRef = useRef<HTMLElement>(null);

  const tel = telHref(SHOP.phone);
  const canWhatsapp = Boolean(WHATSAPP);
  const canEmail = Boolean(SHOP.email);
  const place = `${SHOP.city[lang]}, ${SHOP.country[lang]}`;

  const compose = () => {
    const lines = [t.composedIntro, "", `${t.subject} : ${t.subjects[subject]}`];
    if (name.trim()) lines.push(`${t.composedName} : ${name.trim()}`);
    if (phone.trim()) lines.push(`${t.phone} : ${normalisePhone(phone) ?? phone.trim()}`);
    if (order.trim()) lines.push(`${t.composedOrder} : ${order.trim().toUpperCase()}`);
    lines.push("", message.trim());
    return lines.join("\n");
  };

  const validate = () => {
    const next = {
      name: !name.trim(),
      phone: Boolean(phone.trim()) && !normalisePhone(phone),
      message: message.trim().length < 10,
    };
    setErrors(next);
    if (next.name) nameRef.current?.focus();
    else if (next.phone) phoneRef.current?.focus();
    else if (next.message) messageRef.current?.focus();
    return !next.name && !next.phone && !next.message;
  };

  const send = (channel: "whatsapp" | "email") => {
    if (!validate()) return;
    const body = compose();
    if (channel === "whatsapp") {
      const url = whatsappUrl(body);
      if (url) window.open(url, "_blank", "noopener");
    } else if (SHOP.email) {
      const subjectLine = `${SHOP.brand} — ${t.subjects[subject]}`;
      window.location.href = `mailto:${SHOP.email}?subject=${encodeURIComponent(subjectLine)}&body=${encodeURIComponent(body)}`;
    }
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send(canWhatsapp ? "whatsapp" : "email");
  };

  const goMap = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    mapRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(history.state, "", "#plan");
  };

  return (
    <section className="info-page contact-page" style={{ "--aisle": info.color } as React.CSSProperties}>
      <InfoHead view="contact" kicker={t.contactKicker} title={t.contactTitle} lede={t.contactLede} />

      <div className="shell">
        <div className="channels">
          <Channel
            n={1}
            icon={Phone}
            title={t.channelCall}
            sub={t.channelCallSub}
            value={SHOP.phone ? <span dir="ltr">{SHOP.phone}</span> : <Blank />}
            href={tel || undefined}
          />
          <Channel
            n={2}
            icon={MessageCircle}
            title={t.whatsapp}
            sub={t.channelWhatsappSub}
            value={canWhatsapp ? <span dir="ltr">{waDisplay(WHATSAPP)}</span> : <Blank />}
            href={whatsappUrl(t.composedIntro) || undefined}
            external
          />
          <Channel
            n={3}
            icon={Mail}
            title={t.channelEmail}
            sub={t.channelEmailSub}
            value={canEmail ? <span dir="ltr">{SHOP.email}</span> : <Blank />}
            href={canEmail ? `mailto:${SHOP.email}` : undefined}
          />
          <Channel
            n={4}
            icon={MapPin}
            title={t.channelVisit}
            sub={t.channelVisitSub}
            value={SHOP.city[lang]}
            href="#plan"
            onClick={goMap}
          />
        </div>
      </div>

      <div className="shell contact-layout">
        <form className="contact-form" onSubmit={onSubmit} noValidate>
          <div className="contact-form-band">
            <span>{t.formKicker}</span>
            <span>SOHOFI · {t.subjects[subject]}</span>
          </div>
          <div className="contact-form-body">
            <div className="contact-form-head">
              <h2>{t.formTitle}</h2>
              <p>{t.formIntro}</p>
            </div>

            <fieldset className="subject-picker">
              <legend>{t.subject}</legend>
              <div className="subject-options">
                {t.subjects.map((label, i) => (
                  <label key={label} className={`subject-option${subject === i ? " is-active" : ""}`}>
                    <input
                      type="radio"
                      name="subject"
                      value={i}
                      checked={subject === i}
                      onChange={() => setSubject(i)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="field-row">
              <div className={`field${errors.name ? " is-invalid" : ""}`}>
                <label htmlFor="contact-name">{t.fullName}</label>
                <input
                  ref={nameRef}
                  id="contact-name"
                  name="name"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  aria-invalid={errors.name || undefined}
                  aria-describedby={errors.name ? "contact-name-err" : undefined}
                />
                {errors.name && (
                  <small className="field-error" id="contact-name-err">
                    {t.nameRequired}
                  </small>
                )}
              </div>
              <div className={`field${errors.phone ? " is-invalid" : ""}`}>
                <label htmlFor="contact-phone">{t.phoneOptional}</label>
                <input
                  ref={phoneRef}
                  id="contact-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  dir="ltr"
                  placeholder={t.phonePlaceholder}
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  aria-invalid={errors.phone || undefined}
                  aria-describedby={errors.phone ? "contact-phone-err" : undefined}
                />
                {errors.phone && (
                  <small className="field-error" id="contact-phone-err">
                    {t.invalidPhone}
                  </small>
                )}
              </div>
            </div>

            <div className="field">
              <label htmlFor="contact-order">{t.orderNumberOptional}</label>
              <input
                id="contact-order"
                name="order"
                autoComplete="off"
                spellCheck={false}
                dir="ltr"
                placeholder={t.orderPlaceholder}
                value={order}
                onChange={(event) => setOrder(event.target.value)}
              />
            </div>

            <div className={`field${errors.message ? " is-invalid" : ""}`}>
              <label htmlFor="contact-message">{t.message}</label>
              <textarea
                ref={messageRef}
                id="contact-message"
                name="message"
                rows={6}
                placeholder={t.messagePlaceholder}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                aria-invalid={errors.message || undefined}
                aria-describedby={errors.message ? "contact-message-err" : undefined}
              />
              {errors.message && (
                <small className="field-error" id="contact-message-err">
                  {t.messageTooShort}
                </small>
              )}
            </div>

            {!canWhatsapp && !canEmail && <p className="form-alert is-soft">{t.noChannel}</p>}

            <div className="contact-actions">
              {(canWhatsapp || !canEmail) && (
                <button type="submit" className="btn btn-primary btn-lg" disabled={!canWhatsapp}>
                  <MessageCircle size={18} />
                  {t.sendWhatsapp}
                </button>
              )}
              {canEmail && (
                <button
                  type={canWhatsapp ? "button" : "submit"}
                  className={`btn btn-lg ${canWhatsapp ? "btn-ghost" : "btn-primary"}`}
                  onClick={canWhatsapp ? () => send("email") : undefined}
                >
                  <Send size={17} className="flip-rtl" />
                  {t.sendEmail}
                </button>
              )}
            </div>

            <p className="contact-privacy">
              {richFill(t.formPrivacy, {
                link: <ViewLink to="privacy">{t.privacyPolicyLink}</ViewLink>,
              })}
            </p>
          </div>
        </form>

        <div className="contact-side">
          <div className="side-card contact-card">
            <h2>
              <MapPin size={18} strokeWidth={2.2} />
              {t.cardAddress}
            </h2>
            <address className="contact-address">
              <b>{SHOP.brand}</b>
              <span>{SHOP.address || <Blank />}</span>
              <span>{place}</span>
            </address>
          </div>

          <div className="side-card contact-card">
            <h2>
              <Clock size={18} strokeWidth={2.2} />
              {t.cardHours}
            </h2>
            {SHOP.hours.length ? (
              <dl className="hours">
                {SHOP.hours.map((row) => (
                  <div key={row.days.fr} className={row.closed ? "is-closed" : ""}>
                    <dt>{row.days[lang]}</dt>
                    <dd dir="ltr">{row.closed ? t.hoursClosed : row.time}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="hours-unknown">
                <Blank />
                <span>{t.hoursUnknown}</span>
              </p>
            )}
          </div>

          <section className="map-card" id="plan" ref={mapRef} aria-labelledby="map-title" tabIndex={-1}>
            <header className="map-card-head">
              <Kicker tone="orange">{t.mapTitle}</Kicker>
              <a className="map-open" href={MAP_LINK} target="_blank" rel="noreferrer">
                {t.mapOpen}
                <ArrowUpRight size={14} className="flip-rtl" />
              </a>
            </header>
            <h2 id="map-title" className="sr-only">
              {t.mapTitle}
            </h2>
            <div className={`map-frame${mapOn ? " is-on" : ""}`}>
              {mapOn ? (
                <iframe title={t.mapTitle} src={MAP_EMBED} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
              ) : (
                <div className="map-placeholder">
                  <span className="map-pin" aria-hidden="true">
                    <MapPin size={26} strokeWidth={2.2} />
                  </span>
                  <span className="map-place">{place}</span>
                  <button type="button" className="btn btn-ink" onClick={() => setMapOn(true)}>
                    <Navigation size={16} />
                    {t.mapLoad}
                  </button>
                  <small>{t.mapNote}</small>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      <HelpIndex current="contact" />
    </section>
  );
}
