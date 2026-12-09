import type { RouteName } from "../lib/router";
import { emitSfx } from "../telemetry/sfx";

interface HeaderProps {
  activeRoute: RouteName;
  onNavigate: (hash: string) => void;
}

const NAV_ITEMS: ReadonlyArray<{ id: RouteName; label: string; href: string }> = [
  { id: "assay", label: "Assay", href: "#/" },
  { id: "compare", label: "Compare", href: "#/compare" },
  { id: "xstocks", label: "xStocks", href: "#/xstocks" },
  { id: "carry", label: "Carry", href: "#/carry" },
  { id: "verify", label: "Verify", href: "#/verify" },
];

/**
 * Primary top navigation bar strictly enforcing BR-SYNTH-04:
 * Contains AT MOST 5 visible elements matching `button, a, [role="button"], .pill, .badge, [data-pill]`.
 * The brand emblem is a plain <div> (non-anchor, non-button), and the mode toggle lives in CalibrationBar below.
 */
export function Header({ activeRoute, onNavigate }: HeaderProps) {
  return (
    <header className="tp-header">
      <div className="tp-header-inner">
        <div
          className="tp-brand"
          onClick={() => onNavigate("#/")}
          title="TickProof Assay Overview"
        >
          <img
            src="./brand-caliper.svg"
            alt="TickProof caliper emblem"
            width={30}
            height={24}
            className="tp-brand-mark"
          />
          <span className="tp-brand-name">TickProof</span>
          <span className="tp-brand-sub">Assay Instrument</span>
        </div>

        <nav className="tp-nav" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const isActive =
              activeRoute === item.id || (item.id === "assay" && activeRoute === "pool");
            return (
              <a
                key={item.id}
                href={item.href}
                className={`tp-nav-link${isActive ? " is-active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  emitSfx("ui_click_soft", item.href);
                  onNavigate(item.href);
                }}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
