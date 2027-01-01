import { useEffect, useState } from "react";

/** Media query reativa; no servidor (ou sem `matchMedia`) assume `false`. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window === "undefined" || typeof window.matchMedia !== "function"
      ? false
      : window.matchMedia(query).matches,
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const mediaQuery = window.matchMedia(query);
    const update = () => setMatches(mediaQuery.matches);
    update();
    mediaQuery.addEventListener("change", update);
    return () => mediaQuery.removeEventListener("change", update);
  }, [query]);

  return matches;
}

/** A partir de 640 px o histórico de incidentes usa tabela; abaixo, lista empilhada. */
export function useIsWideViewport(): boolean {
  return useMediaQuery("(min-width: 640px)");
}
