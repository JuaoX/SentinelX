import type { ComponentProps } from "react";

import { cn } from "@/client/lib/utils";

function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("bg-muted animate-pulse rounded-none motion-reduce:animate-none", className)}
      {...props}
    />
  );
}

export { Skeleton };
