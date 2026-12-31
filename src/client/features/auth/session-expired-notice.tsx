import { LoaderCircle } from "lucide-react";

export function SessionExpiredNotice() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2.5 py-20"
    >
      <LoaderCircle className="text-primary size-5 animate-spin" aria-hidden="true" />
      <span className="text-muted-foreground font-mono text-xs tracking-wider uppercase">
        Sua sessão expirou. Redirecionando…
      </span>
    </div>
  );
}
