import { useEffect } from "react";
import { Outlet, useLocation } from "react-router";

function decodeHashId(hash: string): string | null {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return null;
  }
}

/** Rola para o topo em navegações normais e para a âncora quando há `#hash`. */
function RouteScrollManager() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const id = decodeHashId(hash);
      const target = id ? document.getElementById(id) : null;
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pathname, hash]);

  return null;
}

export function RootLayout() {
  return (
    <>
      <RouteScrollManager />
      <Outlet />
    </>
  );
}
