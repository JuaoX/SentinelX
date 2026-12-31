import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, LoaderCircle, Radar } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { z } from "zod";

import { CornerAccents, SectionLabel } from "@/client/components/frame";
import { Alert, AlertDescription, AlertTitle } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { useSessionExpiryNotifier } from "@/client/features/auth/session-expiry";
import { FieldError, FieldHelp, FormErrorSummary } from "@/client/features/monitors/form-parts";
import { describedBy, summaryErrorsFromForm } from "@/client/features/monitors/form-utils";
import { useCreateMonitor } from "@/client/features/monitors/queries";
import { ApiRequestError } from "@/client/lib/api";
import { monitorNameSchema, monitorUrlSchema, webhookUrlSchema } from "@/shared/schemas/monitors";

const createFormSchema = z.object({
  name: monitorNameSchema,
  url: monitorUrlSchema,
  webhookUrl: z.union([z.literal(""), webhookUrlSchema]),
});

type CreateFormValues = z.infer<typeof createFormSchema>;

const DEFAULT_VALUES: CreateFormValues = {
  name: "",
  url: "",
  webhookUrl: "",
};

export function MonitorCreatePage() {
  const navigate = useNavigate();
  const createMutation = useCreateMonitor();
  const notifySessionExpired = useSessionExpiryNotifier();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: DEFAULT_VALUES,
  });

  const summaryErrors = summaryErrorsFromForm(errors);

  async function onSubmit(values: CreateFormValues) {
    setFormError(null);
    const webhookUrl = values.webhookUrl.trim();

    try {
      const result = await createMutation.mutateAsync({
        name: values.name,
        url: values.url,
        ...(webhookUrl ? { webhookUrl } : {}),
      });
      toast.success("Monitor criado.");
      navigate(`/app/monitors/${result.monitor.id}`, { replace: true });
    } catch (error) {
      if (!(error instanceof ApiRequestError)) {
        setFormError("Não foi possível criar o monitor. Tente novamente.");
        return;
      }

      if (error.status === 401) {
        notifySessionExpired();
        return;
      }

      let mappedFields = 0;
      let firstField: string | null = null;
      for (const [field, messages] of Object.entries(error.fieldErrors ?? {})) {
        const message = messages[0];
        if (!message) {
          continue;
        }
        if (field === "name" || field === "url" || field === "webhookUrl") {
          setError(field, { type: "server", message });
          mappedFields += 1;
          firstField ??= field;
        }
      }

      if (firstField) {
        setFocus(firstField as "name" | "url" | "webhookUrl");
      }
      if (mappedFields === 0) {
        setFormError(error.message);
      }
    }
  }

  const nameError = errors.name?.message;
  const urlError = errors.url?.message;
  const webhookError = errors.webhookUrl?.message;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <Link
          to="/app"
          className="text-muted-foreground hover:text-foreground inline-flex min-h-11 items-center gap-2 font-mono text-[0.6875rem] font-bold tracking-[0.14em] uppercase transition-colors"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Voltar ao painel
        </Link>
        <SectionLabel className="mt-4 block">Novo monitor</SectionLabel>
        <h1 className="font-heading mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">
          Cadastrar monitor
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed sm:text-base">
          Informe o endereço do site que você quer acompanhar. A primeira verificação acontece logo
          após salvar e depois a cada 5 minutos.
        </p>
      </div>

      <form
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="bg-card/70 relative space-y-6 border p-5 sm:p-8"
        aria-describedby={formError ? "create-monitor-error" : undefined}
      >
        <CornerAccents />

        {formError ? (
          <Alert variant="destructive" id="create-monitor-error">
            <Radar aria-hidden="true" />
            <AlertTitle>Não foi possível criar o monitor</AlertTitle>
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        ) : null}

        <FormErrorSummary errors={summaryErrors} />

        <div className="space-y-2">
          <Label htmlFor="name">Nome</Label>
          <Input
            id="name"
            autoComplete="off"
            placeholder="Meu site"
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
            placeholder="https://exemplo.com.br"
            className="font-mono"
            aria-invalid={Boolean(urlError) || undefined}
            aria-describedby={describedBy("url-help", Boolean(urlError) && "url-error")}
            {...register("url")}
          />
          <FieldHelp id="url">
            Use http:// ou https://, somente nas portas padrão. Não aceitamos endereços IP,
            localhost nem domínios locais.
          </FieldHelp>
          {urlError ? <FieldError id="url" message={urlError} /> : null}
        </div>

        <div className="space-y-2">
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
            Receba um aviso no seu canal do Discord quando o site cair e quando voltar. A URL do
            webhook fica criptografada e não é exibida de novo depois de salvar.
          </FieldHelp>
          {webhookError ? <FieldError id="webhookUrl" message={webhookError} /> : null}
        </div>

        <div className="flex flex-col-reverse gap-2.5 border-t pt-6 sm:flex-row sm:justify-end">
          <Button asChild variant="outline">
            <Link to="/app">Cancelar</Link>
          </Button>
          <Button type="submit" disabled={isSubmitting || createMutation.isPending}>
            {isSubmitting || createMutation.isPending ? (
              <>
                <LoaderCircle className="animate-spin" aria-hidden="true" />
                Criando…
              </>
            ) : (
              "Criar monitor"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
