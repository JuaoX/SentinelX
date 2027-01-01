import { RefreshCw } from "lucide-react";
import { useState } from "react";

import { Button } from "@/client/components/ui/button";
import { cn } from "@/client/lib/utils";

export interface RefreshButtonProps {
  /** Dispara a atualização manual; o botão fica ocupado até a promessa terminar. */
  onRefresh: () => Promise<unknown> | unknown;
  className?: string;
}

/**
 * Botão "Atualizar" com ícone girando e texto "Atualizando…" enquanto a busca
 * está em andamento. Complementa a atualização automática periódica.
 */
export function RefreshButton({ onRefresh, className }: RefreshButtonProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);

  async function handleClick() {
    if (isRefreshing) {
      return;
    }
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => void handleClick()}
      disabled={isRefreshing}
      aria-busy={isRefreshing}
      className={className}
    >
      <RefreshCw className={cn(isRefreshing && "animate-spin")} aria-hidden="true" />
      {isRefreshing ? "Atualizando…" : "Atualizar"}
    </Button>
  );
}
