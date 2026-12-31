import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";

import { ErrorState } from "@/client/components/error-state";
import { CornerAccents, SectionLabel } from "@/client/components/frame";
import { Alert, AlertDescription, AlertTitle } from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { SessionExpiredNotice } from "@/client/features/auth/session-expired-notice";
import {
  useHandleSessionExpiry,
  useSessionExpiryNotifier,
} from "@/client/features/auth/session-expiry";
import { FieldError, FieldHelp, FormErrorSummary } from "@/client/features/monitors/form-parts";
import { describedBy, summaryErrorsFromForm } from "@/client/features/monitors/form-utils";
import {
  MonitorNotFoundState,
  MonitorPageSkeleton,
} from "@/client/features/monitors/monitor-states";
import { useMonitor, useUpdateMonitor } from "@/client/features/monitors/queries";
import { ApiRequestError } from "@/client/lib/api";
import {
  monitorNameSchema,
  monitorUrlSchema,
  type MonitorUpdateInput,
} from "@/shared/schemas/monitors";
import type { MonitorDetailDto } from "@/shared/types";
import { MAX_WEBHOOK_URL_LENGTH, validateDiscordWebhookUrl } from "@/shared/validation/monitors";

const WEBHOOK_MODES = [
  { value: "keep", label: "Manter como está" },
  { value: "replace", label: "Substituir webhook" },
  { value: "remove", label: "Remover webhook" },
] as const;

function createEditFormSchema(hasWebhook: boolean) {
  return z
    .object({
      name: monitorNameSchema,
      url: monitorUrlSchema,
      webhookMode: z.enum(["keep", "replace", "remove"]),
      webhookUrl: z.string().trim(),
    })
    .superRefine((values, ctx) => {
      const shouldValidate = hasWebhook
        ? values.webhookMode === "replace"
        : values.webhookUrl.length > 0;
      if (!shouldValidate) {
        return;
      }

      if (values.webhookUrl.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["webhookUrl"],
          message: "Informe uma URL de webhook do Discord.",
        });
        return;
      }
      if (values.webhookUrl.length > MAX_WEBHOOK_URL_LENGTH) {
        ctx.addIssue({
          code: "custom",
          path: ["webhookUrl"],
          message: "A URL do webhook pode ter no máximo 512 caracteres.",
        });
        return;
      }

      const result = validateDiscordWebhookUrl(values.webhookUrl);
      if (!result.ok) {
        ctx.addIssue({ code: "custom", path: ["webhookUrl"], message: result.message });
      }
    });
}

type EditFormValues = z.infer<ReturnType<typeof createEditFormSchema>>;

function findServerField(field: string): "name" | "url" | "webhookUrl" | null {
  if (field === "name" || field === "url" || field === "webhookUrl") {
    return field;
  }
  return null;
}

function EditMonitorForm({ monitor }: { monitor: MonitorDetailDto }) {
  const hasWebhook = monitor.webhook.hasWebhook;
  const navigate = useNavigate();
  const updateMutation = useUpdateMonitor(monitor.id);
  const notifySessionExpired = useSessionExpiryNotifier();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    control,
    setError,
    clearErrors,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<EditFormValues>({
    resolver: zodResolver(createEditFormSchema(hasWebhook)),
    defaultValues: {
      name: monitor.name,
      url: monitor.url,
      webhookMode: "keep",
      webhookUrl: "",
    },
  });

  const webhookMode = useWatch({ control, name: "webhookMode" });

  useEffect(() => {
    if (hasWebhook && webhookMode !== "replace") {
      clearErrors("webhookUrl");
    }
  }, [clearErrors, hasWebhook, webhookMode]);

  const summaryErrors = summaryErrorsFromForm(errors);
  const nameError = errors.name?.message;
  const urlError = errors.url?.message;
  const webhookError = errors.webhookUrl?.message;

  async function onSubmit(values: EditFormValues) {
    setFormError(null);
    const payload: MonitorUpdateInput = {
      name: values.name,
      url: values.url,
    };

    const newWebhook = values.webhookUrl.trim();
    if (hasWebhook) {
      if (values.webhookMode === "replace") {
        payload.webhookUrl = newWebhook;
      } else if (values.webhookMode === "remove") {
        payload.webhookUrl = null;
      }
    } else if (newWebhook) {
      payload.webhookUrl = newWebhook;
    }

    try {
      await updateMutation.mutateAsync(payload);
      toast.success("Monitor atualizado.");
      navigate(`/app/monitors/${monitor.id}`, { replace: true });
    } catch (error) {
      if (!(error instanceof ApiRequestError)) {
        setFormError("Não foi possível salvar as alterações. Tente novamente.");
        return;
      }
      if (error.status === 401) {
        notifySessionExpired();
        return;
      }

      let mappedFields = 0;
      let firstField: "name" | "url" | "webhookUrl" | null = null;
      for (const [field, messages] of Object.entries(error.fieldErrors ?? {})) {
        const message = messages[0];
        const target = findServerField(field);
        if (!message || !target) {
          continue;
        }
        setError(target, { type: "server", message });
        mappedFields += 1;
        firstField ??= target;
      }
      if (firstField) {
        setFocus(firstField);
      }
      if (mappedFields === 0) {
        setFormError(error.message);
      }
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <Link
          to={`/app/monitors/${monitor.id}`}
          className="text-muted-foreground hover:text-foreground inline-flex min-h-11 items-center gap-2 font-mono text-[0.6875rem] font-bold tracking-[0.14em] uppercase transition-colors"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Voltar ao monitor
        </Link>
        <SectionLabel className="mt-4 block">Editar monitor</SectionLabel>
        <h1 className="font-heading mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">
          Editar {monitor.name}
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed sm:text-base">
          Altere o nome, o endereço monitorado ou o webhook de alertas. Mudar a URL reinicia a
          checagem do estado do monitor.
        </p>
      </div>

      <form
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="bg-card/70 relative space-y-6 border p-5 sm:p-8"
      >
        <CornerAccents />

        {formError ? (
          <Alert variant="destructive">
            <AlertTitle>Não foi possível salvar as alterações</AlertTitle>
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        ) : null}

        <FormErrorSummary errors={summaryErrors} />

        <div className="space-y-2">
          <Label htmlFor="name">Nome</Label>
          <Input
            id="name"
            autoComplete="off"
            maxLength={80}
            aria-invalid={Boolean(nameError) || undefined}
            aria-describedby={describedBy("name-help", Boolean(nameError) && "name-error")}
            {...register("name")}
          />
          <FieldHelp id="name">Como o monitor aparece no painel e na página pública.</FieldHelp>
          {nameError ? <FieldError id="name" message={nameError} /> : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor="url">URL do site</Label>
          <Input
            id="url"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
            aria-invalid={Boolean(urlError) || undefined}
            aria-describedby={describedBy("url-help", Boolean(urlError) && "url-error")}
            {...register("url")}
          />
          <FieldHelp id="url">
            Ao mudar a URL, o status volta para “aguardando verificação” e a contagem de falhas é
            zerada. Um incidente aberto continua até a primeira verificação bem-sucedida.
          </FieldHelp>
          {urlError ? <FieldError id="url" message={urlError} /> : null}
        </div>

        {hasWebhook ? (
          <fieldset className="space-y-3 border-t pt-6">
            <legend className="sr-only">Webhook do Discord</legend>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[0.6875rem] font-bold tracking-[0.12em] uppercase">
                Webhook do Discord
              </span>
              <Badge variant="muted">
                <CircleCheck aria-hidden="true" />
                Webhook configurado
              </Badge>
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Por segurança, a URL atual nunca é exibida nem preenchida. Escolha se quer manter,
              substituir por uma nova URL ou remover o webhook.
            </p>

            <div className="grid gap-2 sm:grid-cols-3">
              {WEBHOOK_MODES.map((mode) => (
                <label
                  key={mode.value}
                  className="has-[:checked]:border-primary has-[:checked]:bg-primary/5 hover:border-foreground/30 flex min-h-11 cursor-pointer items-center gap-2.5 border px-3 py-2 text-sm transition-colors"
                >
                  <input
                    type="radio"
                    value={mode.value}
                    className="accent-primary size-4 shrink-0"
                    {...register("webhookMode")}
                  />
                  {mode.label}
                </label>
              ))}
            </div>

            {webhookMode === "replace" ? (
              <div className="space-y-2 pt-1">
                <Label htmlFor="webhookUrl">Nova URL do webhook</Label>
                <Input
                  id="webhookUrl"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://discord.com/api/webhooks/…"
                  className="font-mono"
                  aria-invalid={Boolean(webhookError) || undefined}
                  aria-describedby={describedBy(
                    "webhookUrl-help",
                    Boolean(webhookError) && "webhookUrl-error",
                  )}
                  {...register("webhookUrl")}
                />
                <FieldHelp id="webhookUrl">
                  Cole a URL do novo webhook do Discord. Ela substitui a atual e fica criptografada.
                </FieldHelp>
                {webhookError ? <FieldError id="webhookUrl" message={webhookError} /> : null}
              </div>
            ) : null}

            {webhookMode === "remove" ? (
              <p className="text-muted-foreground text-xs leading-relaxed">
                O webhook será removido e este monitor deixará de enviar alertas ao Discord.
              </p>
            ) : null}
          </fieldset>
        ) : (
          <div className="space-y-2 border-t pt-6">
            <Label htmlFor="webhookUrl">
              Webhook do Discord <span className="text-muted-foreground">(opcional)</span>
            </Label>
            <Input
              id="webhookUrl"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://discord.com/api/webhooks/…"
              className="font-mono"
              aria-invalid={Boolean(webhookError) || undefined}
              aria-describedby={describedBy(
                "webhookUrl-help",
                Boolean(webhookError) && "webhookUrl-error",
              )}
              {...register("webhookUrl")}
            />
            <FieldHelp id="webhookUrl">
              Nenhum webhook configurado. Cole uma URL de webhook do Discord para receber alertas de
              queda e recuperação; ela fica criptografada e não é exibida depois.
            </FieldHelp>
            {webhookError ? <FieldError id="webhookUrl" message={webhookError} /> : null}
          </div>
        )}

        <div className="flex flex-col-reverse gap-2.5 border-t pt-6 sm:flex-row sm:justify-end">
          <Button asChild variant="outline">
            <Link to={`/app/monitors/${monitor.id}`}>Cancelar</Link>
          </Button>
          <Button type="submit" disabled={isSubmitting || updateMutation.isPending}>
            {isSubmitting || updateMutation.isPending ? (
              <>
                <LoaderCircle className="animate-spin" aria-hidden="true" />
                Salvando…
              </>
            ) : (
              "Salvar alterações"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function MonitorEditPage() {
  const { id = "" } = useParams();
  const monitorQuery = useMonitor(id);
  const isUnauthorized = useHandleSessionExpiry(monitorQuery.error);

  if (monitorQuery.isPending) {
    return <MonitorPageSkeleton label="Carregando monitor para edição…" />;
  }
  if (isUnauthorized) {
    return <SessionExpiredNotice />;
  }
  if (monitorQuery.error instanceof ApiRequestError && monitorQuery.error.status === 404) {
    return <MonitorNotFoundState />;
  }
  if (monitorQuery.isError) {
    return (
      <ErrorState
        title="Não foi possível carregar o monitor"
        description={
          monitorQuery.error instanceof ApiRequestError ? monitorQuery.error.message : undefined
        }
        onRetry={() => {
          void monitorQuery.refetch();
        }}
        isRetrying={monitorQuery.isFetching}
      />
    );
  }

  return <EditMonitorForm key={monitorQuery.data.monitor.id} monitor={monitorQuery.data.monitor} />;
}
