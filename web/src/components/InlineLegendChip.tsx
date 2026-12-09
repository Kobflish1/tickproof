export interface InlineLegendItem {
  label: string;
  color: string;
  kind?: "line" | "block" | "vtick";
}

export function InlineLegendRow({ items }: { items: readonly InlineLegendItem[] }) {
  return (
    <div className="tp-legend-row" role="list" aria-label="Chart legend">
      {items.map((item) => (
        <span key={item.label} className="tp-legend-chip" role="listitem">
          <span
            className={
              item.kind === "block"
                ? "tp-legend-swatch-block"
                : item.kind === "vtick"
                  ? "tp-legend-swatch-vtick"
                  : "tp-legend-swatch"
            }
            style={{ backgroundColor: item.color }}
            aria-hidden="true"
          />
          <span>{item.label}</span>
        </span>
      ))}
    </div>
  );
}
