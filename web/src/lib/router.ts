import { useCallback, useEffect, useState } from "react";
import { FLAGSHIP_ADDRESSES } from "./constants";
import { emitSfx } from "../telemetry/sfx";

export type RouteName = "assay" | "compare" | "pool" | "xstocks" | "carry" | "verify";

export interface ParsedRoute {
  name: RouteName;
  poolAddress?: string;
  rawHash: string;
}

export function parseHashRoute(hash: string): ParsedRoute {
  const cleaned = (hash || "#/").replace(/^#/, "").split("?")[0] || "/";
  const trimmed = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
  const parts = trimmed.split("/").filter(Boolean);

  if (parts.length === 0) {
    return { name: "assay", rawHash: "#/" };
  }
  const head = parts[0]!.toLowerCase();
  if (head === "compare" || head === "spyx") {
    return { name: "compare", rawHash: "#/compare" };
  }
  if (head === "pool") {
    const addr = parts[1] || FLAGSHIP_ADDRESSES.spyx10bps;
    return { name: "pool", poolAddress: addr, rawHash: `#/pool/${addr}` };
  }
  if (head === "xstocks" || head === "rwa") {
    return { name: "xstocks", rawHash: "#/xstocks" };
  }
  if (head === "carry" || head === "derivatives") {
    return { name: "carry", rawHash: "#/carry" };
  }
  if (head === "verify" || head === "blinks" || head === "provenance") {
    return { name: "verify", rawHash: "#/verify" };
  }
  return { name: "assay", rawHash: "#/" };
}

export function navigateToHash(targetHash: string): void {
  const normalized = targetHash.startsWith("#") ? targetHash : `#${targetHash}`;
  emitSfx("ui_click_soft", normalized);
  if (typeof window === "undefined") return;
  if (window.location.hash !== normalized) {
    window.location.hash = normalized;
  }
  window.scrollTo({ top: 0, behavior: "auto" });
}

export function useHashRoute(initialHash?: string): {
  route: ParsedRoute;
  navigate: (hash: string) => void;
} {
  const [route, setRoute] = useState<ParsedRoute>(() => {
    if (initialHash !== undefined) return parseHashRoute(initialHash);
    if (typeof window !== "undefined") return parseHashRoute(window.location.hash);
    return { name: "assay", rawHash: "#/" };
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = useCallback((hash: string) => {
    navigateToHash(hash);
    setRoute(parseHashRoute(hash));
  }, []);

  return { route, navigate };
}
