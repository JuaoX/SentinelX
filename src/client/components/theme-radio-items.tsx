import { Monitor, Moon, Sun } from "lucide-react";

import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/client/components/ui/dropdown-menu";
import { isThemePreference, THEME_LABELS, useTheme } from "@/client/lib/theme-context";

const THEME_OPTIONS = [
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
  { value: "system", icon: Monitor },
] as const;

/** Itens Claro / Escuro / Sistema para usar dentro de qualquer DropdownMenuContent. */
export function ThemeRadioItems() {
  const { theme, setTheme } = useTheme();

  return (
    <DropdownMenuRadioGroup
      value={theme}
      onValueChange={(value) => {
        if (isThemePreference(value)) {
          setTheme(value);
        }
      }}
    >
      {THEME_OPTIONS.map((option) => {
        const Icon = option.icon;
        return (
          <DropdownMenuRadioItem key={option.value} value={option.value}>
            <Icon aria-hidden="true" />
            {THEME_LABELS[option.value]}
          </DropdownMenuRadioItem>
        );
      })}
    </DropdownMenuRadioGroup>
  );
}
