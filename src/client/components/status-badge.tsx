import { CircleCheck, CircleDot, CirclePause, CircleX } from "lucide-react";

import { cn } from "@/client/lib/utils";

export type DisplayStatus = "up" | "down" | "paused" | "unknown";

const STATUS_CONFIG = {
  up: {
    label: "No ar",
    icon: CircleCheck,
    className:
      "border-lime-300 bg-lime-50 text-lime-800 dark:border-primary/40 dark:bg-primary/10 dark:text-primary",
  },
  down: {
    label: "Fora do ar",
    icon: CircleX,
    className:
      "border-red-300 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300",
  },
  paused: {
    label: "Pausado",
    icon: CirclePause,
    className: "border-border bg-muted text-muted-foreground",
  },
  unknown: {
    label: "Aguardando",
    icon: CircleDot,
    className:
      "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-300",
  },
} as const satisfies Record<
  DisplayStatus,
  { label: string; icon: typeof CircleCheck; className: string }
>;

/**
 * Status nunca depende só de cor: cada estado tem ícone próprio e texto visível.
 * Um monitor pausado aparece sempre como "Pausado", mesmo que a última verificação
 * tenha sido `up` ou `down`.
 */
export function StatusBadge({ status, className }: { status: DisplayStatus; className?: string }) {
  const config = STATUS_CONFIG[status];
  const Icon = config.icon;

  return (
    <span
      data-status={status}
      className={cn(
        "font-mono inline-flex w-fit shrink-0 items-center gap-1.5 rounded-none border px-2 py-1 text-[0.6875rem] font-bold tracking-[0.1em] whitespace-nowrap uppercase",
        config.className,
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {config.label}
    </span>
  );
}
