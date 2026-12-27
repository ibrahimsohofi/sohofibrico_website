import { Banknote, ChevronDown, MessageCircle, PackageCheck, Search, Store, Truck, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Blocks, HelpIndex, InfoHead, ViewLink, blocksText, pageMeta, plainText, useInfoVars } from "../components/InfoKit";
import { FAQ } from "../lib/content";
import { useDocumentTitle, useShop } from "../lib/context";
import { freeDeliveryFrom, integer, money, normalize, tokenize, whatsappUrl } from "../lib/shop";

const pad = (n: number) => String(n).padStart(2, "0");
const anchorOf = (groupId: string, itemId: string) => `${groupId}-${itemId}`;

/**
 * Questions fréquentes: topic index, accent/diacritic-insensitive search
 * (French and Arabic), accordion answers. `#group-item` opens one answer.
 */
export function FaqPage() {
  const { t, fill, lang, settings } = useShop();
  const info = pageMeta(t).faq;
  useDocumentTitle(info.docTitle, t.faqLede);
  const vars = useInfoVars();
  const groups = FAQ[lang];
  const searchId = useId();
  const listRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("all");
  const [open, setOpen] = useState<Set<string>>(() => {
    const id = typeof location === "undefined" ? "" : decodeURIComponent(location.hash.slice(1));
    return new Set(id ? [id] : []);
  });

  // Plain-text haystack per answer, with shop variables resolved.
  const index = useMemo(
    () =>
      groups.flatMap((group) =>
        group.items.map((item) => ({
          id: anchorOf(group.id, item.id),
          text: normalize(`${plainText(item.q, vars)} ${plainText(blocksText(item.a), vars)} ${group.title}`),
        })),
      ),
    [groups, vars],
  );
  const tokens = useMemo(() => tokenize(query), [query]);
  const matches = useMemo(
    () =>
      tokens.length
        ? new Set(index.filter((entry) => tokens.every((tok) => entry.text.includes(tok))).map((entry) => entry.id))
        : null,
    [index, tokens],
  );

  const visible = useMemo(
    () =>
      groups
        .map((group, gi) => ({
          ...group,
          number: gi + 1,
          items: group.items.filter((item) => !matches || matches.has(anchorOf(group.id, item.id))),
        }))
        .filter((group) => (topic === "all" || group.id === topic) && group.items.length > 0),
    [groups, matches, topic],
  );
  const shown = visible.reduce((sum, group) => sum + group.items.length, 0);
  const total = index.length;
  // A narrow search opens its answers so the shopper can read them straight away.
  useEffect(() => {
    if (matches && matches.size > 0 && matches.size <= 4) setOpen((old) => new Set([...old, ...matches]));
  }, [matches]);

  // Deep link: bring the requested answer into view once.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    const timer = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 60);
    return () => window.clearTimeout(timer);
  }, []);

  const toggle = (id: string) => {
    const opening = !open.has(id);
    setOpen((old) => {
      const next = new Set(old);
      if (opening) next.add(id);
      else next.delete(id);
      return next;
    });
    if (opening) history.replaceState(history.state, "", `#${id}`);
  };

  const pickTopic = (id: string) => {
    setTopic(id);
    const top = listRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const countOf = (groupId: string) =>
    groups
      .find((group) => group.id === groupId)
      ?.items.filter((item) => !matches || matches.has(anchorOf(groupId, item.id))).length ?? 0;
  const allCount = matches ? matches.size : total;
  const wa = whatsappUrl(t.composedIntro);

  return (
    <section className="info-page faq-page" style={{ "--aisle": info.color } as React.CSSProperties}>
      <InfoHead
        view="faq"
        kicker={t.faqKicker}
        title={info.title}
        lede={t.faqLede}
        meta={
          <form className="faq-search" onSubmit={(event) => event.preventDefault()}>
            <label htmlFor={searchId} className="sr-only">
              {t.faqSearchLabel}
            </label>
            <Search size={18} strokeWidth={2.4} aria-hidden="true" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.faqSearch}
              autoComplete="off"
              enterKeyHint="search"
            />
            {query && (
              <button type="button" className="faq-search-clear" onClick={() => setQuery("")} aria-label={t.clearSearch}>
                <X size={16} strokeWidth={2.4} />
              </button>
            )}
            <output className="faq-search-count" aria-live="polite">
              {fill(t.faqCount, { count: integer(shown) })}
            </output>
          </form>
        }
      />

      <div className="shell faq-layout">
        <aside className="faq-side">
          <nav className="faq-topics" aria-label={t.faqTopics}>
            <p className="doc-toc-head">
              <span>{t.faqTopics}</span>
              <b>{pad(groups.length)}</b>
            </p>
            <ul>
              <li>
                <button type="button" aria-pressed={topic === "all"} onClick={() => pickTopic("all")}>
                  <span className="doc-toc-num">✱</span>
                  <span>{t.faqAllTopics}</span>
                  <small>{allCount}</small>
                </button>
              </li>
              {groups.map((group, gi) => {
                const n = countOf(group.id);
                return (
                  <li key={group.id}>
                    <button
                      type="button"
                      aria-pressed={topic === group.id}
                      onClick={() => pickTopic(group.id)}
                      disabled={n === 0}
                    >
                      <span className="doc-toc-num">{pad(gi + 1)}</span>
                      <span>{group.title}</span>
                      <small>{n}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="faq-facts">
            <p className="faq-facts-head">{t.faqFacts}</p>
            <ul>
              <li>
                <Truck size={17} strokeWidth={2} />
                <span>{settings ? fill(t.deliveryFrom, { fee: money(settings.delivery_fee) }) : t.deliverySub}</span>
              </li>
              {settings && freeDeliveryFrom(settings) > 0 && (
                <li>
                  <PackageCheck size={17} strokeWidth={2} />
                  <span>{fill(t.deliveryFreeFrom, { amount: money(freeDeliveryFrom(settings)) })}</span>
                </li>
              )}
              <li>
                <Store size={17} strokeWidth={2} />
                <span>{t.pickupInfo}</span>
              </li>
              <li>
                <Banknote size={17} strokeWidth={2} />
                <span>{t.codInfo}</span>
              </li>
            </ul>
          </div>
        </aside>

        <div className="faq-main" ref={listRef}>
          {visible.length === 0 ? (
            <div className="empty-shelf faq-empty">
              <div className="empty-label" aria-hidden="true">
                <span className="empty-label-band">
                  <span>FAQ</span>
                  <span>0 / {total}</span>
                </span>
                <b>?</b>
              </div>
              <h2>{fill(t.faqNoResults, { query: query.trim() })}</h2>
              <p>{t.faqNoResultsHint}</p>
              <div className="empty-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setQuery("")}>
                  {t.reset}
                </button>
                <ViewLink to="contact" className="btn btn-primary">
                  {t.contactUs}
                </ViewLink>
              </div>
            </div>
          ) : (
            visible.map((group) => (
              <section key={group.id} className="faq-group" aria-labelledby={`faq-${group.id}`}>
                <header className="faq-group-head">
                  <span className="faq-group-num">{pad(group.number)}</span>
                  <h2 id={`faq-${group.id}`}>{group.title}</h2>
                  <small>{fill(t.faqCount, { count: group.items.length })}</small>
                </header>
                <ul className="faq-list">
                  {group.items.map((item, ii) => {
                    const id = anchorOf(group.id, item.id);
                    const isOpen = open.has(id);
                    return (
                      <li key={id} id={id} className={`faq-item${isOpen ? " is-open" : ""}`}>
                        <h3>
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-controls={`${id}-a`}
                            onClick={() => toggle(id)}
                          >
                            <span className="faq-q-num">{`${pad(group.number)}.${ii + 1}`}</span>
                            <span className="faq-q-text">{item.q}</span>
                            <span className="faq-q-icon" aria-hidden="true">
                              <ChevronDown size={18} strokeWidth={2.4} />
                            </span>
                          </button>
                        </h3>
                        <section className="faq-a" id={`${id}-a`} aria-label={item.q} hidden={!isOpen}>
                          <div className="doc-prose">
                            <Blocks blocks={item.a} />
                          </div>
                        </section>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}

          <aside className="faq-still">
            <div>
              <h2>{t.faqStill}</h2>
              <p>{t.faqStillText}</p>
            </div>
            <div className="faq-still-actions">
              <ViewLink to="contact" className="btn btn-primary">
                {t.contactUs}
              </ViewLink>
              {wa && (
                <a className="btn btn-ghost" href={wa} target="_blank" rel="noreferrer">
                  <MessageCircle size={17} />
                  {t.whatsapp}
                </a>
              )}
            </div>
          </aside>
        </div>
      </div>

      <HelpIndex current="faq" />
    </section>
  );
}
