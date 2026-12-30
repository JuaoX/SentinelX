const dateTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});

/** "há 3 min", "há 2 h", "há 4 dias" ou data curta para timestamps antigos. */
export function formatRelativeTime(timestamp: number | null, now: number = Date.now()): string {
  if (timestamp === null) {
    return "ainda não verificado";
  }

  const diffMs = now - timestamp;
  if (diffMs < 0) {
    return dateTimeFormatter.format(timestamp);
  }

  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 45) {
    return "agora mesmo";
  }

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `há ${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `há ${hours} h`;
  }

  const days = Math.floor(hours / 24);
  if (days <= 7) {
    return days === 1 ? "há 1 dia" : `há ${days} dias`;
  }

  return dateTimeFormatter.format(timestamp);
}

/** Extrai apenas o hostname de uma URL para exibição; devolve a string original se falhar. */
export function formatHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
