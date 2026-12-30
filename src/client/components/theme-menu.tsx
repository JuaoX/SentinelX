import { Moon, Sun } from "lucide-react";

import { ThemeRadioItems } from "@/client/components/theme-radio-items";
import { Button } from "@/client/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { THEME_LABELS, useTheme } from "@/client/lib/theme-context";

/** Botão de ícone + menu com as opções Claro / Escuro / Sistema (navegável por teclado). */
export function ThemeMenu() {
  const { theme, resolvedTheme } = useTheme();
  const TriggerIcon = resolvedTheme === "dark" ? Moon : Sun;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
          aria-label={`Alterar tema (atual: ${THEME_LABELS[theme]})`}
          title="Alterar tema"
        >
          <TriggerIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>Tema</DropdownMenuLabel>
        <ThemeRadioItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
