import { CircleAlert, RefreshCw } from "lucide-react";

import { Button } from "@/client/components/ui/button";
import { cn } from "@/client/lib/utils";

export interface ErrorStateProps {
  title?: string;
  description?: string;
  onRetry: () => void;
  isRetrying?: boolean;
  className?: string;
}

/** Estado de erro reutilizável com ação explícita de tentar novamente. */
export function ErrorState({
  title = "Não foi possível carregar",
  description = "Algo deu errado ao buscar os dados. Verifique sua conexão e tente novamente.",
  onRetry,
  isRetrying = false,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "border-border bg-card flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      <span className="grid size-12 place-items-center rounded-2xl bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-200">
        <CircleAlert className="size-6" aria-hidden="true" />
      </span>
      <div className="space-y-1.5">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-muted-foreground mx-auto max-w-md text-sm leading-relaxed">
          {description}
        </p>
      </div>
      <Button variant="outline" onClick={onRetry} disabled={isRetrying}>
        <RefreshCw className={cn(isRetrying && "animate-spin")} aria-hidden="true" />
        {isRetrying ? "Tentando novamente…" : "Tentar novamente"}
      </Button>
    </div>
  );
}
