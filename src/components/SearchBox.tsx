import { ArrowRight, CornerDownLeft, Search, X } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { aisleVars } from "../lib/catalogUi";
import { useShop } from "../lib/context";
import { searchProducts } from "../lib/search";
import { money, reference } from "../lib/shop";
import { ShelfLabel } from "./ProductVisual";

type Props = {
  id: string;
  variant?: "bar" | "hero";
  placeholder?: string;
};

export function SearchBox({ id, variant = "bar", placeholder }: Props) {
  const { t, fill, searchIndex, goCatalog, nav, productName, categoryLabel, view, filters } = useShop();
  const [q, setQ] = useState(() => (variant === "bar" && view === "catalog" ? filters.query : ""));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Keep the header field in sync with the catalogue query.
  useEffect(() => {
    if (variant === "bar") setQ(view === "catalog" ? filters.query : "");
  }, [variant, view, filters.query]);

  const results = useMemo(() => (q.trim().length >= 2 ? searchProducts(searchIndex, q) : []), [q, searchIndex]);
  const top = results.slice(0, 6);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    setOpen(false);
    input.current?.blur();
    goCatalog({ query: q.trim() });
  };
  const openProduct = (pid: number) => {
    setOpen(false);
    if (variant === "hero") setQ("");
    input.current?.blur();
    nav("product", pid);
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(top.length - 1, i + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(-1, i - 1));
    } else if (event.key === "Enter" && active >= 0 && top[active]) {
      event.preventDefault();
      openProduct(top[active].id);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  const showPanel = open && q.trim().length >= 2;
  return (
    <form ref={wrap} className={`search search-${variant}${showPanel ? " is-open" : ""}`} onSubmit={submit}>
      <label htmlFor={id} className="sr-only">
        {t.searchLabel}
      </label>
      <Search className="search-icon" size={variant === "hero" ? 22 : 17} strokeWidth={2.2} />
      <input
        ref={input}
        id={id}
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        value={q}
        placeholder={placeholder || t.search}
        onChange={(event) => {
          setQ(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
      />
      {q && (
        <button
          type="button"
          className="search-clear"
          aria-label={t.clearSearch}
          onClick={() => {
            setQ("");
            input.current?.focus();
          }}
        >
          <X size={15} />
        </button>
      )}
      {variant === "hero" ? (
        <button type="submit" className="search-go">
          <span>{t.searchCta}</span>
          <ArrowRight size={18} className="flip-rtl" />
        </button>
      ) : (
        !q && <kbd className="search-kbd">/</kbd>
      )}
      {showPanel && (
        <div className="search-panel">
          <div className="search-panel-head">
            <span>{t.searchSuggest}</span>
            <span>
              {results.length} {t.results}
            </span>
          </div>
          {top.length === 0 ? (
            <p className="search-empty">{fill(t.noSuggestions, { query: q.trim() })}</p>
          ) : (
            <ul>
              {top.map((p, i) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`search-hit${i === active ? " is-active" : ""}`}
                    style={aisleVars(p.category_id)}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => openProduct(p.id)}
                  >
                    <span className="search-hit-thumb">
                      <ShelfLabel p={p} size="thumb" />
                    </span>
                    <span className="search-hit-text">
                      <b>{productName(p)}</b>
                      <small>
                        {categoryLabel(p.category_id)} · {reference(p.id)}
                      </small>
                    </span>
                    <span className="search-hit-price">
                      {money(p.price)} <small>{t.currency}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {results.length > 0 && (
            <button type="submit" className="search-all">
              {fill(t.seeAllResults, { count: results.length })}
              <CornerDownLeft size={14} />
            </button>
          )}
        </div>
      )}
    </form>
  );
}
