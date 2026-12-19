import { useMemo, useState } from "react";
import { aisleStyle, aisleVars, monogram, productSpec, productSwatch, seeded } from "../lib/catalogUi";
import { type Product, imageUrl, reference } from "../lib/shop";

type Size = "card" | "detail" | "thumb";

/** Deterministic decorative barcode for a product id. */
export function Barcode({ id, className = "" }: { id: number; className?: string }) {
  const { bars, width } = useMemo(() => {
    let x = 0;
    const out: { x: number; w: number }[] = [];
    for (let i = 0; i < 34; i++) {
      const w = 1 + Math.floor(seeded(id * 31 + i * 7) * 3);
      if (i % 2 === 0) out.push({ x, w });
      x += w;
    }
    return { bars: out, width: x };
  }, [id]);
  return (
    <svg className={`barcode ${className}`} viewBox={`0 0 ${width} 24`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map((b) => (
        <rect key={b.x} x={b.x} width={b.w} height="24" />
      ))}
    </svg>
  );
}

/**
 * Printed "shelf label" tile used whenever a product has no usable photo:
 * aisle band, format in big type, colour swatch and barcode.
 */
export function ShelfLabel({ p, size = "card" }: { p: Product; size?: Size }) {
  const aisle = aisleStyle(p.category_id);
  const Icon = aisle.icon;
  const spec = productSpec(p.name);
  const swatch = productSwatch(p.name);
  const words = p.name.split(/\s+/).slice(0, size === "detail" ? 6 : 3).join(" ");
  const tilt = (seeded(p.id) - 0.5) * 2.4;
  return (
    <div
      className={`shelf-label shelf-${size}${spec ? "" : " is-mono"}`}
      style={{ ...aisleVars(p.category_id), "--tilt": `${tilt}deg` } as React.CSSProperties}
      aria-hidden="true"
    >
      <span className="shelf-hole" />
      <div className="shelf-band">
        <span className="shelf-code">
          <Icon size={size === "thumb" ? 10 : 14} strokeWidth={2.4} />
          {aisle.code}
        </span>
        {size !== "thumb" && <span className="shelf-ref">{reference(p.id)}</span>}
      </div>
      <div className="shelf-body">
        <b className="shelf-spec">{spec || monogram(p.name)}</b>
        {size !== "thumb" && <span className="shelf-words">{words}</span>}
        {swatch && <span className="shelf-swatch" aria-hidden="true" style={{ background: swatch }} />}
      </div>
      {size !== "thumb" && (
        <div className="shelf-foot">
          <Barcode id={p.id} />
          <span>{String(p.id).padStart(6, "0")}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Product photo with the shelf label as fallback. Missing uploads are often
 * answered by the SPA host with index.html, so onError / zero-width images
 * switch to the label.
 */
export function ProductVisual({ p, size = "card" }: { p: Product; size?: Size }) {
  const url = imageUrl(p.image);
  const [failedUrl, setFailedUrl] = useState("");
  if (url && failedUrl !== url) {
    return (
      <span className={`photo photo-${size}`}>
        <img
          src={url}
          alt={p.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(url)}
          onLoad={(event) => {
            if (!event.currentTarget.naturalWidth) setFailedUrl(url);
          }}
        />
      </span>
    );
  }
  return <ShelfLabel p={p} size={size} />;
}
