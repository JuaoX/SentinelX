import { CirclePause, TriangleAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/client/components/ui/alert";
import { describeIncidentCause, type IncidentCause } from "@/client/features/monitors/display";
import { formatDateTime, formatIncidentDuration } from "@/client/lib/format";
import type { IncidentDto } from "@/shared/types";

function timeIso(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

/** Aviso de incidente aberto; `now` fixo congela a duração nas páginas de exemplo. */
export function OpenIncidentAlert({
  incident,
  now,
}: {
  incident: IncidentDto & IncidentCause;
  now?: number;
}) {
  return (
    <Alert variant="destructive">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>
        Incidente aberto há {formatIncidentDuration(incident.startedAt, null, now)}
      </AlertTitle>
      <AlertDescription>
        <p>
          Sem resposta saudável desde{" "}
          <time dateTime={timeIso(incident.startedAt)}>{formatDateTime(incident.startedAt)}</time> ·
          Causa: {describeIncidentCause(incident)}. O incidente fecha na primeira verificação
          bem-sucedida.
        </p>
      </AlertDescription>
    </Alert>
  );
}

/** Aviso de monitor pausado com a mesma explicação usada no painel. */
export function PausedMonitorAlert() {
  return (
    <Alert variant="warning">
      <CirclePause aria-hidden="true" />
      <AlertTitle>Monitor pausado</AlertTitle>
      <AlertDescription>
        Nenhuma verificação está sendo feita agora. O tempo de pausa não conta na disponibilidade, e
        um incidente aberto só fecha na primeira verificação bem-sucedida depois de retomar.
      </AlertDescription>
    </Alert>
  );
}
