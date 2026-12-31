import type { ComponentProps } from "react";
import { Slot as SlotPrimitive } from "radix-ui";

import { buttonVariants, type ButtonVariantProps } from "@/client/components/ui/button-variants";
import { cn } from "@/client/lib/utils";

type ButtonProps = ComponentProps<"button"> &
  ButtonVariantProps & {
    asChild?: boolean;
  };

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Component = asChild ? SlotPrimitive.Root : "button";

  return (
    <Component
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button };
