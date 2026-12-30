import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  CirclePause,
  Clock3,
  Eye,
  Globe,
  Info,
} from "lucide-react";
import { Link } from "react-router";

import { GithubIcon } from "@/client/components/icons/github-icon";
import { PublicLayout } from "@/client/components/public-layout";
import { StatusBadge } from "@/client/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { cn } from "@/client/lib/utils";

import { DEMO_MONITORS, DEMO_REFERENCE_LABEL, type DemoMonitor } from "./demo-data";

function DemoIncidentList({ monitor }: { monitor: DemoMonitor }) {
  return (
    <div className="mt-5">
      <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
        Incidentes recentes (exemplo)
      </h3>
      <ul className="mt-2.5 space-y-2">
        {monitor.recentIncidents.map((incident) => {
          const isOpen = incident.status === "open";
          return (
            <li key={incident.id} className="bg-background/60 rounded-xl border px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <p className="text-sm font-semibold">{incident.title}</p>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold",
                    isOpen
                      ? "bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-200"
                      : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
                  )}
                >
                  {isOpen ? (
                    <CircleAlert className="size-3" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                  )}
                  {isOpen ? "Aberto" : "Resolvido"}
                </span>
              </div>
              <p className="text-muted-foreground mt-1.5 text-xs leading-relaxed">
                {incident.detail}
              </p>
              <p className="text-muted-foreground mt-2 text-xs">
                {incident.whenLabel} · duração: {incident.durationLabel}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DemoMonitorCard({ monitor }: { monitor: DemoMonitor }) {
  return (
    <article className="bg-card flex h-full flex-col rounded-2xl border p-5 shadow-sm sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <StatusBadge status={monitor.status} />
        <Badge variant="muted">Exemplo</Badge>
      </div>

      <div className="mt-4">
        <h2 className="text-lg font-semibold tracking-tight">{monitor.name}</h2>
        <p className="text-muted-foreground mt-1 flex items-center gap-1.5 text-sm">
          <Globe className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{monitor.host}</span>
        </p>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3">
        <div className="bg-muted/50 rounded-xl px-3.5 py-3">
          <dt className="text-muted-foreground text-xs leading-snug">Disponibilidade 24 h</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums">{monitor.availability24h}</dd>
        </div>
        <div className="bg-muted/50 rounded-xl px-3.5 py-3">
          <dt className="text-muted-foreground text-xs leading-snug">Tempo médio de resposta</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums">{monitor.avgResponse}</dd>
        </div>
      </dl>

      {monitor.openIncidentSummary ? (
        <Alert variant="destructive" className="mt-4 px-3.5 py-3 text-xs">
          <CircleAlert aria-hidden="true" />
          <AlertTitle className="text-xs">Incidente aberto há 18 min</AlertTitle>
          <AlertDescription className="text-xs leading-relaxed">
            {monitor.openIncidentSummary}
          </AlertDescription>
        </Alert>
      ) : null}

      {monitor.pausedNote ? (
        <Alert className="mt-4 px-3.5 py-3">
          <CirclePause aria-hidden="true" />
          <AlertTitle className="text-xs">Monitoramento pausado</AlertTitle>
          <AlertDescription className="text-xs leading-relaxed">
            {monitor.pausedNote}
          </AlertDescription>
        </Alert>
      ) : null}

      <DemoIncidentList monitor={monitor} />

      <p className="text-muted-foreground mt-auto flex items-center gap-1.5 pt-5 text-xs">
        <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
        Última verificação de exemplo: {monitor.lastCheckLabel}
      </p>
    </article>
  );
}

export function DemoPage() {
  const upCount = DEMO_MONITORS.filter((monitor) => monitor.status === "up").length;
  const downCount = DEMO_MONITORS.filter((monitor) => monitor.status === "down").length;
  const pausedCount = DEMO_MONITORS.filter((monitor) => monitor.status === "paused").length;

  const summary = [
    { label: "Monitores de exemplo", value: DEMO_MONITORS.length },
    { label: "No ar", value: upCount },
    { label: "Fora do ar", value: downCount },
    { label: "Pausados", value: pausedCount },
  ];

  return (
    <PublicLayout variant="static">
      <div className="relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="bg-grid mask-fade-b absolute inset-0" />
          <div className="hero-glow absolute -top-32 right-[-10%] size-[30rem] rounded-full blur-2xl" />
        </div>

        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
          <Link
            to="/"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 rounded-md text-sm font-medium transition-colors"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Voltar para o início
          </Link>

          <div className="mt-6 max-w-3xl">
            <Badge variant="outline" className="bg-card">
              <Eye aria-hidden="true" />
              Demonstração
            </Badge>
            <h1 className="mt-4 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Painel de exemplo
            </h1>
            <p className="text-muted-foreground mt-3 text-base leading-relaxed sm:text-lg">
              É assim que um painel do SentinelX se parece: três monitores de exemplo, um deles no
              ar, outro fora do ar com incidente aberto e um pausado.
            </p>
          </div>

          <Alert variant="info" className="mt-6">
            <Info aria-hidden="true" />
            <AlertTitle>Dados de exemplo — somente leitura</AlertTitle>
            <AlertDescription>
              Esta página é uma demonstração com dados fictícios, congelados em{" "}
              {DEMO_REFERENCE_LABEL}. Nada aqui é criado, alterado ou enviado aos nossos servidores,
              e nenhuma conta é necessária.
            </AlertDescription>
          </Alert>

          <dl className="bg-border mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border lg:grid-cols-4">
            {summary.map((item) => (
              <div key={item.label} className="bg-card px-4 py-4 sm:px-5 sm:py-5">
                <dt className="text-muted-foreground text-xs font-medium sm:text-sm">
                  {item.label}
                </dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums">{item.value}</dd>
              </div>
            ))}
          </dl>

          <ul className="mt-8 grid gap-5 lg:grid-cols-3">
            {DEMO_MONITORS.map((monitor) => (
              <li key={monitor.id} className="h-full">
                <DemoMonitorCard monitor={monitor} />
              </li>
            ))}
          </ul>

          <div className="surface-gradient mt-10 flex flex-col gap-5 rounded-3xl border p-6 shadow-sm sm:p-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <h2 className="text-xl font-bold tracking-tight text-balance sm:text-2xl">
                Quer monitorar seus próprios sites?
              </h2>
              <p className="text-muted-foreground mt-2 text-sm leading-relaxed sm:text-base">
                Entre com o GitHub e cadastre até 5 endereços no plano gratuito. Você recebe os
                alertas no Discord e ainda ganha uma página pública de status.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row lg:shrink-0">
              <Button asChild size="lg">
                <a href="/api/auth/github">
                  <GithubIcon className="size-4" />
                  Entrar com GitHub
                </a>
              </Button>
              <Button asChild size="lg" variant="outline" className="bg-card">
                <Link to="/">
                  Conhecer o SentinelX
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
