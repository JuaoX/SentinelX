import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Toaster } from "sonner";

import { createQueryClient } from "@/client/lib/query-client";
import { useTheme, type ThemePreference } from "@/client/lib/theme-context";
import { ThemeProvider } from "@/client/lib/theme-provider";

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return <Toaster theme={resolvedTheme} position="bottom-right" richColors closeButton />;
}

export interface AppProvidersProps {
  children: ReactNode;
  /** Injetado nos testes para controlar cache; em produção cada app cria o seu. */
  queryClient?: QueryClient;
  initialTheme?: ThemePreference;
}

export function AppProviders({ children, queryClient, initialTheme }: AppProvidersProps) {
  const [client] = useState(() => queryClient ?? createQueryClient());

  return (
    <ThemeProvider initialTheme={initialTheme}>
      <QueryClientProvider client={client}>
        {children}
        <ThemedToaster />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
