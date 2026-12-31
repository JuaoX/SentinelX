import { SearchX } from "lucide-react";
import { Link } from "react-router";

import { CornerAccents, SectionLabel } from "@/client/components/frame";
import { Button } from "@/client/components/ui/button";
import { Skeleton } from "@/client/components/ui/skeleton";

export function MonitorPageSkeleton({ label = "Carregando monitor…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-4xl">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="space-y-8">
        <div className="space-y-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-64 max-w-full" />
          <Skeleton className="h-4 w-full max-w-md" />
        </div>
        <Skeleton className="h-36 w-full" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-48 w-full" />
      </div>
    </div>
  );
}

export function MonitorNotFoundState() {
  return (
    <section
      aria-labelledby="monitor-not-found-title"
      className="bg-card/70 relative mx-auto flex max-w-2xl flex-col items-center gap-4 border border-dashed px-5 py-14 text-center sm:px-8"
    >
      <CornerAccents />
      <span className="bg-muted text-muted-foreground border-border grid size-14 place-items-center border">
        <SearchX className="size-7" aria-hidden="true" />
      </span>
      <div className="space-y-2">
        <SectionLabel className="justify-center">Erro 404</SectionLabel>
        <h1
          id="monitor-not-found-title"
          className="font-heading text-2xl font-medium tracking-tight sm:text-3xl"
        >
          Monitor não encontrado
        </h1>
        <p className="text-muted-foreground mx-auto max-w-md text-sm leading-relaxed">
          Este monitor não existe ou não pertence à sua conta. Confira o endereço ou volte ao painel
          para escolher um dos seus monitores.
        </p>
      </div>
      <Button asChild variant="outline">
        <Link to="/app">Voltar ao painel</Link>
      </Button>
    </section>
  );
}
