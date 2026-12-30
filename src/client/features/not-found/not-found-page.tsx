import { Eye, Home } from "lucide-react";
import { Link } from "react-router";

import { PublicLayout } from "@/client/components/public-layout";
import { Button } from "@/client/components/ui/button";

export function NotFoundPage() {
  return (
    <PublicLayout variant="static">
      <div className="relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="bg-grid mask-fade-b absolute inset-0" />
          <div className="hero-glow absolute -top-24 left-1/2 size-[26rem] -translate-x-1/2 rounded-full blur-2xl" />
        </div>

        <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-20 text-center sm:px-6 sm:py-28">
          <p
            className="text-primary text-7xl font-bold tracking-tighter sm:text-8xl"
            aria-hidden="true"
          >
            404
          </p>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
            Página não encontrada
          </h1>
          <p className="text-muted-foreground mt-4 text-base leading-relaxed">
            O endereço que você tentou abrir não existe ou foi movido. Confira o link ou volte para
            o início.
          </p>
          <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
            <Button asChild size="lg" className="w-full sm:w-auto">
              <Link to="/">
                <Home aria-hidden="true" />
                Voltar para o início
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="bg-card w-full sm:w-auto">
              <Link to="/demo">
                <Eye aria-hidden="true" />
                Ver demonstração
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
