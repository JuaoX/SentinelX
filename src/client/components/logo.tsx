import { ShieldCheck } from "lucide-react";
import { Link } from "react-router";

import { cn } from "@/client/lib/utils";

export function Logo({ className, to = "/" }: { className?: string; to?: string }) {
  return (
    <Link
      to={to}
      aria-label="SentinelX — página inicial"
      className={cn(
        "text-foreground inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4",
        className,
      )}
    >
      <span className="from-primary to-primary/75 shadow-primary/20 grid size-9 place-items-center rounded-xl bg-gradient-to-br text-primary-foreground shadow-sm">
        <ShieldCheck className="size-5" aria-hidden="true" />
      </span>
      <span className="text-[1.075rem] font-bold tracking-tight">
        Sentinel<span className="text-primary">X</span>
      </span>
    </Link>
  );
}
