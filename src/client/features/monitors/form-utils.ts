export interface SummaryError {
  field: string;
  message: string;
}

/** Junta ids de ajuda/erro para `aria-describedby` sem deixar espaços extras. */
export function describedBy(...ids: Array<string | false | null | undefined>): string | undefined {
  const value = ids.filter(Boolean).join(" ");
  return value.length > 0 ? value : undefined;
}

/** Extrai mensagens de erro de campos do React Hook Form para o resumo. */
export function summaryErrorsFromForm(
  errors: Partial<Record<string, { message?: string } | undefined>>,
): SummaryError[] {
  return Object.entries(errors).flatMap(([field, error]) => {
    const message = typeof error?.message === "string" ? error.message : null;
    return message ? [{ field, message }] : [];
  });
}
