import { CalendarDays, Printer } from "lucide-react";
import { type MouseEvent, useEffect, useState } from "react";
import { Blocks, HelpIndex, InfoHead, Rich, pageMeta, plainText, useInfoVars } from "../components/InfoKit";
import { useDocumentTitle, useShop } from "../lib/context";
import { DOCS, type DocKey } from "../lib/content";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * One renderer for the four legal documents. Content comes from
 * `lib/content` (FR/AR); section ids double as `#anchors` for deep links.
 */
export function LegalPage({ doc }: { doc: DocKey }) {
  const { t, fill, lang } = useShop();
  const info = pageMeta(t)[doc];
  const content = DOCS[doc][lang];
  const sections = content.sections;
  const vars = useInfoVars();
  useDocumentTitle(info.docTitle, plainText(content.intro, vars));

  const [active, setActive] = useState(sections[0]?.id ?? "");

  // Highlight the section currently under the sticky header in the summary.
  useEffect(() => {
    const nodes = sections
      .map((s) => document.getElementById(s.id))
      .filter((node): node is HTMLElement => Boolean(node));
    if (!nodes.length || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-150px 0px -55% 0px", threshold: 0 },
    );
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [sections]);

  // Deep link (e.g. /cgv#livraison): jump once the section exists.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    const timer = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 60);
    return () => window.clearTimeout(timer);
  }, []);

  const jump = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(history.state, "", `#${id}`);
    setActive(id);
    // Move focus for keyboard and screen-reader users without a second scroll.
    target.focus({ preventScroll: true });
  };

  return (
    <section className="info-page doc-page" style={{ "--aisle": info.color } as React.CSSProperties}>
      <InfoHead
        view={doc}
        kicker={`SOHOFI BRICO / ${info.code}`}
        title={info.title}
        lede={<Rich text={content.intro} />}
        meta={
          <>
            <span className="info-chip">
              <CalendarDays size={14} strokeWidth={2.2} />
              <Rich text={fill(t.updatedOn, { date: "{updated}" })} />
            </span>
            <span className="info-chip">
              {sections.length} {t.articleShort}
            </span>
            <button type="button" className="info-chip is-button" onClick={() => window.print()}>
              <Printer size={14} strokeWidth={2.2} />
              {t.printPage}
            </button>
          </>
        }
      />

      <div className="shell doc-layout">
        <aside className="doc-toc">
          <nav aria-labelledby="doc-toc-title">
            <p className="doc-toc-head" id="doc-toc-title">
              <span>{t.toc}</span>
              <b>{info.code}</b>
            </p>
            <ol>
              {sections.map((section, i) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    onClick={(event) => jump(event, section.id)}
                    aria-current={active === section.id ? "location" : undefined}
                  >
                    <span className="doc-toc-num">{pad(i + 1)}</span>
                    <span>{section.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <article className="doc-body">
          {sections.map((section, i) => (
            <section key={section.id} id={section.id} className="doc-section" tabIndex={-1} aria-labelledby={`${section.id}-h`}>
              <header className="doc-section-head">
                <span className="doc-art">
                  {t.articleShort} <b>{pad(i + 1)}</b>
                </span>
                <h2 id={`${section.id}-h`}>{section.title}</h2>
              </header>
              <div className="doc-prose">
                <Blocks blocks={section.blocks} />
              </div>
            </section>
          ))}
          <footer className="doc-end" aria-hidden="true">
            <span>{info.code}</span>
            <span>✱ ✱ ✱</span>
            <span>SOHOFI BRICO</span>
          </footer>
        </article>
      </div>

      <HelpIndex current={doc} />
    </section>
  );
}
