import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import type { SummaryError } from "@/client/features/monitors/form-utils";
import { cn } from "@/client/lib/utils";

const FIELD_LABELS: Record<string, string> = {
  name: "Nome",
  url: "URL",
  webhookUrl: "Webhook do Discord",
  webhookMode: "Webhook do Discord",
  _form: "Formulário",
};

export function FieldHelp({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={`${id}-help`} className="text-muted-foreground text-xs leading-relaxed">
      {children}
    </p>
  );
}

export function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <p
      id={`${id}-error`}
      className="text-destructive text-sm leading-relaxed font-medium"
      role="alert"
    >
      {message}
    </p>
  );
}

/**
 * Resumo de erros no topo do formulário (role="alert"), com botões que levam o foco
 * ao campo correspondente. O foco inicial no primeiro campo inválido é do RHF.
 */
export function FormErrorSummary({
  errors,
  className,
}: {
  errors: SummaryError[];
  className?: string;
}) {
  if (errors.length === 0) {
    return null;
  }

  function focusField(field: string) {
    const byId = document.getElementById(field);
    if (byId instanceof HTMLElement) {
      byId.focus();
      return;
    }
    const radio = document.querySelector<HTMLElement>(`input[name="${field}"]`);
    radio?.focus();
  }

  return (
    <div
      role="alert"
      aria-labelledby="form-error-summary-title"
      className={cn(
        "border-destructive/50 bg-destructive/5 flex items-start gap-3 rounded-none border px-4 py-3.5 text-sm",
        className,
      )}
    >
      <TriangleAlert className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1.5">
        <p id="form-error-summary-title" className="text-destructive font-semibold">
          Revise os campos destacados
        </p>
        <ul className="text-destructive list-disc space-y-1 pl-4">
          {errors.map((error, index) => (
            <li key={`${error.field}-${index}`}>
              <button
                type="button"
                className="text-left underline underline-offset-2 hover:no-underline"
                onClick={() => focusField(error.field)}
              >
                {FIELD_LABELS[error.field] ?? "Formulário"}: {error.message}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
