import { History } from "lucide-react";
import { useEffect, useState } from "react";

import { ErrorState } from "@/client/components/error-state";
import { Badge } from "@/client/components/ui/badge";
import { Skeleton } from "@/client/components/ui/skeleton";
import { useHandleSessionExpiry } from "@/client/features/auth/session-expiry";
import { describeIncidentCause } from "@/client/features/monitors/display";
import { useMonitorIncidents } from "@/client/features/monitors/queries";
import { ApiRequestError } from "@/client/lib/api";
import { formatDateTime, formatIncidentDuration } from "@/client/lib/format";
import type { IncidentDto } from "@/shared/types";

const LABEL_CLASS =
  "text-muted-foreground font-mono text-[0.625rem] font-bold tracking-[0.12em] uppercase";

function IncidentTime({ timestamp }: { timestamp: number }) {
  return (
    <time dateTime={new Date(timestamp).toISOString()} className="whitespace-nowrap">
      {formatDateTime(timestamp)}
    </time>
  );
}

/** Decide entre a tabela (a partir de 640 px) e a lista empilhada no celular. */
function useIsWideViewport(): boolean {
  const [isWide, setIsWide] = useState(() =>
    typeof window === "undefined" ? true : window.matchMedia("(min-width: 640px)").matches,
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 640px)");
    const update = () => setIsWide(mediaQuery.matches);
    update();
    mediaQuery.addEventListener("change", update);
    return () => mediaQuery.removeEventListener("change", update);
  }, []);

  return isWide;
}

function IncidentStatus({ incident }: { incident: IncidentDto }) {
  if (incident.resolvedAt === null) {
    return <Badge variant="muted">Em aberto</Badge>;
  }
  return <IncidentTime timestamp={incident.resolvedAt} />;
}

function IncidentList({ incidents }: { incidents: IncidentDto[] }) {
  return (
    <ul className="bg-card/70 divide-y border">
      {incidents.map((incident) => (
        <li key={incident.id} className="space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className={LABEL_CLASS}>Início</p>
              <p className="mt-1 text-sm">
                <IncidentTime timestamp={incident.startedAt} />
              </p>
            </div>
            <div className="text-right">
              <p className={LABEL_CLASS}>Encerramento</p>
              <div className="mt-1 text-sm">
                <IncidentStatus incident={incident} />
              </div>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 border-t pt-3">
            <div>
              <dt className={LABEL_CLASS}>Duração</dt>
              <dd className="text-muted-foreground mt-1 text-sm whitespace-nowrap">
                {formatIncidentDuration(incident.startedAt, incident.resolvedAt)}
              </dd>
            </div>
            <div>
              <dt className={LABEL_CLASS}>Causa</dt>
              <dd className="mt-1 text-sm">{describeIncidentCause(incident)}</dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function IncidentTable({ incidents }: { incidents: IncidentDto[] }) {
  return (
    <div className="bg-card/70 border">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">
          Histórico de incidentes do monitor, do mais recente para o mais antigo
        </caption>
        <thead>
          <tr className="border-b">
            <th scope="col" className={`${LABEL_CLASS} px-4 py-3`}>
              Início
            </th>
            <th scope="col" className={`${LABEL_CLASS} px-4 py-3`}>
              Encerramento
            </th>
            <th scope="col" className={`${LABEL_CLASS} px-4 py-3`}>
              Duração
            </th>
            <th scope="col" className={`${LABEL_CLASS} px-4 py-3`}>
              Causa
            </th>
          </tr>
        </thead>
        <tbody>
          {incidents.map((incident) => (
            <tr key={incident.id} className="border-b last:border-b-0">
              <td className="px-4 py-3 align-top">
                <IncidentTime timestamp={incident.startedAt} />
              </td>
              <td className="px-4 py-3 align-top">
                <IncidentStatus incident={incident} />
              </td>
              <td className="text-muted-foreground px-4 py-3 align-top whitespace-nowrap">
                {formatIncidentDuration(incident.startedAt, incident.resolvedAt)}
              </td>
              <td className="px-4 py-3 align-top">{describeIncidentCause(incident)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MonitorIncidentsSection({ monitorId }: { monitorId: string }) {
  const incidentsQuery = useMonitorIncidents(monitorId);
  const isWide = useIsWideViewport();
  useHandleSessionExpiry(incidentsQuery.error);

  return (
    <section aria-labelledby="incidents-title" className="space-y-4">
      <div className="flex items-center gap-2">
        <History className="text-primary size-4" aria-hidden="true" />
        <h2
          id="incidents-title"
          className="text-muted-foreground font-mono text-[0.6875rem] font-bold tracking-[0.14em] uppercase"
        >
          Histórico de incidentes
        </h2>
      </div>

      {incidentsQuery.isPending ? (
        <div role="status" aria-live="polite" className="space-y-2">
          <span className="sr-only">Carregando histórico de incidentes…</span>
          <Skeleton className="h-12 w-full" aria-hidden="true" />
          <Skeleton className="h-12 w-full" aria-hidden="true" />
          <Skeleton className="h-12 w-full" aria-hidden="true" />
        </div>
      ) : incidentsQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar os incidentes"
          description={
            incidentsQuery.error instanceof ApiRequestError
              ? incidentsQuery.error.message
              : undefined
          }
          onRetry={() => {
            void incidentsQuery.refetch();
          }}
          isRetrying={incidentsQuery.isFetching}
        />
      ) : incidentsQuery.data.incidents.length === 0 ? (
        <div className="bg-card/60 text-muted-foreground border border-dashed px-5 py-8 text-center text-sm leading-relaxed">
          <p className="text-foreground font-medium">Nenhum incidente registrado.</p>
          <p className="mt-1.5">
            Um incidente é aberto depois de duas falhas seguidas e encerrado na primeira verificação
            bem-sucedida.
          </p>
        </div>
      ) : isWide ? (
        <IncidentTable incidents={incidentsQuery.data.incidents} />
      ) : (
        <IncidentList incidents={incidentsQuery.data.incidents} />
      )}
    </section>
  );
}
