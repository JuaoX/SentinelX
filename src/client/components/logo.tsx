import { ShieldCheck } from "lucide-react";
import { Link } from "react-router";

import { cn } from "@/client/lib/utils";

export function Logo({ className, to = "/" }: { className?: string; to?: string }) {
  return (
    <Link
      to={to}
      aria-label="SentinelX — página inicial"
      className={cn(
        "text-foreground inline-flex items-center gap-2.5 rounded-none focus-visible:outline-2 focus-visible:outline-offset-4",
        className,
      )}
    >
      <span className="bg-primary text-primary-foreground grid size-8 shrink-0 place-items-center">
        <ShieldCheck className="size-[1.1rem]" aria-hidden="true" />
      </span>
      <span className="font-mono text-sm font-bold tracking-[0.14em] uppercase">
        Sentinel<span className="text-primary">X</span>
      </span>
    </Link>
  );
}
