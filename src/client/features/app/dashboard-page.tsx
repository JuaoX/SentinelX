import { useQueryClient } from "@tanstack/react-query";
import { Clock3, Eye, Gauge, Globe, Info, LoaderCircle, Radar } from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router";

import { ErrorState } from "@/client/components/error-state";
import { CornerAccents, SectionLabel } from "@/client/components/frame";
import { StatusBadge, type DisplayStatus } from "@/client/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Skeleton } from "@/client/components/ui/skeleton";
import { meQueryKey } from "@/client/features/auth/queries";
import { useMonitors } from "@/client/features/monitors/queries";
import { ApiRequestError } from "@/client/lib/api";
import { formatHost, formatRelativeTime } from "@/client/lib/format";
import type { MonitorListItemDto } from "@/shared/types";

function displayStatus(monitor: MonitorListItemDto): DisplayStatus {
  if (monitor.isPaused) {
    return "paused";
  }
  if (monitor.lastStatus === "up" || monitor.lastStatus === "down") {
    return monitor.lastStatus;
  }
  return "unknown";
}

function lastCheckLabel(monitor: MonitorListItemDto): string {
  const when = monitor.lastCheckedAt === null ? null : formatRelativeTime(monitor.lastCheckedAt);

  if (monitor.isPaused) {
    return when ? `Pausado · última verificação ${when}` : "Pausado antes da primeira verificação";
  }

  return when ? `Última verificação ${when}` : "Aguardando a primeira verificação";
}

function DashboardSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Carregando seus monitores…</span>
      <div aria-hidden="true" className="space-y-8">
        <div className="space-y-2.5">
          <Skeleton className="h-8 w-56 max-w-full" />
          <Skeleton className="h-4 w-full max-w-md" />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-40" />
          ))}
        </div>
      </div>
    </div>
  );
}

function MonitorCard({ monitor }: { monitor: MonitorListItemDto }) {
  return (
    <li className="bg-card/70 relative border p-5 transition-colors hover:border-primary/30 sm:p-6">
      <CornerAccents />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold tracking-tight">{monitor.name}</h2>
          <p className="text-muted-foreground mt-1 flex items-center gap-1.5 font-mono text-xs">
            <Globe className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{formatHost(monitor.url)}</span>
          </p>
        </div>
        <StatusBadge status={displayStatus(monitor)} />
      </div>

      <div className="text-muted-foreground mt-5 flex items-center gap-1.5 border-t pt-4 font-mono text-[0.625rem] tracking-wider uppercase">
        <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{lastCheckLabel(monitor)}</span>
      </div>

      {monitor.isPaused ? (
        <p className="text-muted-foreground mt-2 text-xs leading-relaxed">
          Enquanto o monitor está pausado, nenhuma verificação é feita e o tempo de pausa não conta
          na disponibilidade.
        </p>
      ) : null}
    </li>
  );
}

export function DashboardPage() {
  const monitorsQuery = useMonitors();
  const queryClient = useQueryClient();
  const isUnauthorized =
    monitorsQuery.error instanceof ApiRequestError && monitorsQuery.error.status === 401;

  useEffect(() => {
    if (isUnauthorized) {
      // A sessão caiu entre a checagem inicial e a listagem: revalida `/me`
      // para o ProtectedRoute redirecionar para a landing com aviso.
      void queryClient.invalidateQueries({ queryKey: meQueryKey });
    }
  }, [isUnauthorized, queryClient]);

  if (monitorsQuery.isPending) {
    return <DashboardSkeleton />;
  }

  if (isUnauthorized) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center gap-2.5 py-20"
      >
        <LoaderCircle className="text-primary size-5 animate-spin" aria-hidden="true" />
        <span className="text-muted-foreground font-mono text-xs tracking-wider uppercase">
          Sua sessão expirou. Redirecionando…
        </span>
      </div>
    );
  }

  if (monitorsQuery.isError) {
    return (
      <div className="space-y-8">
        <div>
          <SectionLabel>Painel</SectionLabel>
          <h1 className="font-heading mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">
            Seus monitores
          </h1>
        </div>
        <ErrorState
          title="Não foi possível carregar seus monitores"
          description={
            monitorsQuery.error instanceof ApiRequestError ? monitorsQuery.error.message : undefined
          }
          onRetry={() => {
            void monitorsQuery.refetch();
          }}
          isRetrying={monitorsQuery.isFetching}
        />
      </div>
    );
  }

  const { monitors, limits } = monitorsQuery.data;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <SectionLabel>Painel</SectionLabel>
          <h1 className="font-heading mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">
            Seus monitores
          </h1>
          <p className="text-muted-foreground mt-2 text-sm leading-relaxed sm:text-base">
            Acompanhe o status dos seus sites. As verificações acontecem a cada 5 minutos.
          </p>
        </div>
        <Badge variant="outline" className="h-fit shrink-0 px-3 py-1.5 text-sm">
          <Gauge aria-hidden="true" />
          {monitors.length} de {limits.perUser} monitores
        </Badge>
      </div>

      {monitors.length === 0 ? (
        <section
          aria-labelledby="empty-monitors-title"
          className="bg-card/70 relative flex flex-col items-center gap-5 border border-dashed px-5 py-12 text-center sm:px-8"
        >
          <CornerAccents />
          <span className="bg-primary/10 text-primary border-primary/25 grid size-14 place-items-center border">
            <Radar className="size-7" aria-hidden="true" />
          </span>
          <div className="space-y-2">
            <h2 id="empty-monitors-title" className="text-lg font-semibold tracking-tight">
              Nenhum monitor por aqui ainda
            </h2>
            <p className="text-muted-foreground mx-auto max-w-md text-sm leading-relaxed">
              Quando você cadastrar um site, ele aparece aqui com o status, o tempo de resposta e a
              disponibilidade das últimas 24 horas.
            </p>
          </div>

          <Alert variant="info" className="max-w-xl text-left">
            <Info aria-hidden="true" />
            <AlertTitle>Cadastro de monitores em breve</AlertTitle>
            <AlertDescription>
              Nesta etapa do projeto o login e o acesso ao painel já funcionam. O cadastro e a
              gestão de monitores serão liberados na próxima fase.
            </AlertDescription>
          </Alert>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button asChild variant="outline">
              <Link to="/demo">
                <Eye aria-hidden="true" />
                Ver demonstração
              </Link>
            </Button>
          </div>
        </section>
      ) : (
        <section aria-labelledby="monitors-list-title" className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2
              id="monitors-list-title"
              className="text-muted-foreground font-mono text-[0.6875rem] font-bold tracking-[0.14em] uppercase"
            >
              Monitores
            </h2>
            <p className="text-muted-foreground font-mono text-[0.625rem] tracking-wider uppercase">
              Limite do plano gratuito: {limits.perUser} monitores por conta.
            </p>
          </div>
          <ul className="grid gap-4 md:grid-cols-2">
            {monitors.map((monitor) => (
              <MonitorCard key={monitor.id} monitor={monitor} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
