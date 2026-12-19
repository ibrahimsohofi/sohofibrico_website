import { ArrowUpRight, Check, Plus } from "lucide-react";
import { aisleVars } from "../lib/catalogUi";
import { useShop } from "../lib/context";
import { type Product, isLowStock, lineLimit, reference } from "../lib/shop";
import { Price } from "./Primitives";
import { ProductVisual } from "./ProductVisual";

export function ProductCard({ product: p, index = 0 }: { product: Product; index?: number }) {
  const { t, fill, nav, addToCart, quantityOf, categoryLabel, productName, settings } = useShop();
  const qty = quantityOf(p.id);
  const limit = lineLimit(p, settings);
  const out = p.stock < 1;
  const low = isLowStock(p);
  const title = productName(p);

  return (
    <article
      className={`pcard${out ? " is-out" : ""}${qty ? " in-cart" : ""}`}
      style={{ ...aisleVars(p.category_id), animationDelay: `${Math.min(index, 11) * 40}ms` }}
    >
      <button
        type="button"
        className="pcard-visual"
        onClick={() => nav("product", p.id)}
        aria-label={`${t.details} — ${title}`}
      >
        <ProductVisual p={p} />
        {qty > 0 && (
          <span className="pcard-incart" title={t.inCart}>
            <Check size={12} strokeWidth={3} />
            {qty}
          </span>
        )}
        <span className="pcard-open">
          <ArrowUpRight size={16} />
        </span>
      </button>

      <div className="pcard-body">
        <div className="pcard-meta">
          <span className="pcard-aisle">
            <span className="pcard-dot" aria-hidden="true" />
            {categoryLabel(p.category_id)}
          </span>
          <span className="pcard-ref">{reference(p.id)}</span>
        </div>
        <button type="button" className="pcard-name" onClick={() => nav("product", p.id)}>
          {title}
        </button>
        <span className={`pcard-stock${out ? " out" : low ? " low" : ""}`}>
          <span className="pcard-dot" aria-hidden="true" />
          {out ? t.unavailable : low ? fill(t.lowStock, { count: p.stock }) : t.available}
        </span>
        <div className="pcard-foot">
          <Price value={p.price} currency={t.currency} />
          <button
            type="button"
            className="pcard-add"
            onClick={() => addToCart(p)}
            disabled={out || qty >= limit}
            aria-label={`${t.add} — ${title}`}
          >
            <Plus size={18} strokeWidth={2.6} />
          </button>
        </div>
      </div>
    </article>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="pcard pcard-skeleton" aria-hidden="true">
      <span className="skeleton pcard-visual" />
      <div className="pcard-body">
        <span className="skeleton line short" />
        <span className="skeleton line" />
        <span className="skeleton line half" />
      </div>
    </div>
  );
}

export function ProductGrid({ products, className = "" }: { products: Product[]; className?: string }) {
  return (
    <div className={`pgrid ${className}`}>
      {products.map((p, i) => (
        <ProductCard key={p.id} product={p} index={i} />
      ))}
    </div>
  );
}
