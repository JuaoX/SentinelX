import type { ComponentProps } from "react";

import { cn } from "@/client/lib/utils";

/** Campo de texto no estilo técnico (borda reta, foco visível, alvo de 44 px). */
function Input({ className, type, ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "border-input bg-background/70 text-foreground placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-ring/35 aria-invalid:border-destructive aria-invalid:ring-destructive/25 flex h-11 w-full min-w-0 rounded-none border px-3 py-2 text-base outline-none transition-[border-color,box-shadow] file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
