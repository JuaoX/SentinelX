import { CircleCheck, CircleDot, CirclePause, CircleX } from "lucide-react";

import { cn } from "@/client/lib/utils";

export type DisplayStatus = "up" | "down" | "paused" | "unknown";

const STATUS_CONFIG = {
  up: {
    label: "No ar",
    icon: CircleCheck,
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200",
  },
  down: {
    label: "Fora do ar",
    icon: CircleX,
    className:
      "border-red-200 bg-red-50 text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-200",
  },
  paused: {
    label: "Pausado",
    icon: CirclePause,
    className:
      "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200",
  },
  unknown: {
    label: "Aguardando",
    icon: CircleDot,
    className:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200",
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
        "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
        config.className,
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {config.label}
    </span>
  );
}
