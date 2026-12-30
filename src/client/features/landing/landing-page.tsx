import {
  ArrowRight,
  BellRing,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  Eye,
  Globe,
  History,
  Info,
  LockKeyhole,
  ShieldAlert,
  Timer,
  X,
  type LucideIcon,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";

import { GithubIcon } from "@/client/components/icons/github-icon";
import { PublicLayout } from "@/client/components/public-layout";
import { StatusBadge, type DisplayStatus } from "@/client/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { useMe } from "@/client/features/auth/queries";

interface Feature {
  icon: LucideIcon;
  title: string;
  description: string;
}

const FEATURES: Feature[] = [
  {
    icon: Timer,
    title: "Verificação a cada 5 minutos",
    description:
      "Cada site é testado a cada 5 minutos, com timeout de 10 segundos e até 3 redirecionamentos. No ar é só resposta final HTTP 200–299.",
  },
  {
    icon: ShieldAlert,
    title: "Incidentes sem alarme falso",
    description:
      "Um incidente só abre depois de 2 falhas seguidas. Na primeira verificação bem-sucedida, ele é fechado automaticamente.",
  },
  {
    icon: BellRing,
    title: "Alertas no Discord",
    description:
      "Receba uma mensagem no webhook do seu servidor quando o site cair e outro aviso quando ele voltar ao normal.",
  },
  {
    icon: History,
    title: "Histórico que conta a história",
    description:
      "Disponibilidade de 24 horas, 7 dias e 30 dias, gráfico de tempo de resposta e a linha do tempo de cada incidente.",
  },
  {
    icon: Globe,
    title: "Página pública de status",
    description:
      "Compartilhe um link com clientes e equipe mostrando, em tempo real, se seus serviços estão no ar.",
  },
  {
    icon: LockKeyhole,
    title: "Seguro desde a primeira linha",
    description:
      "Login apenas com GitHub, sessão em cookie HttpOnly, proteção contra SSRF nas verificações e limites de uso no servidor.",
  },
];

const STEPS = [
  {
    number: "1",
    title: "Entre com GitHub",
    description:
      "Um clique, sem formulário e sem senha. Usamos apenas seu perfil público para identificar sua conta — e descartamos o token na hora.",
  },
  {
    number: "2",
    title: "Cadastre seus sites",
    description:
      "Adicione até 5 endereços. Verificamos cada um a cada 5 minutos e mostramos o que está no ar, fora do ar ou pausado.",
  },
  {
    number: "3",
    title: "Receba o aviso no Discord",
    description:
      "Depois de duas falhas seguidas, um incidente é aberto e o alerta chega no seu webhook. Quando o site volta, você também é avisado.",
  },
];

const FAQ_ITEMS = [
  {
    question: "Quanto custa usar o SentinelX?",
    answer:
      "Nada. O plano gratuito permite até 5 monitores por conta. O projeto foi desenhado para caber no nível gratuito da Cloudflare, sem cartão de crédito.",
  },
  {
    question: "O que conta como “no ar”?",
    answer:
      "Uma resposta HTTP final entre 200 e 299, recebida em até 10 segundos, seguindo no máximo 3 redirecionamentos. Qualquer outra resposta — 4xx, 5xx, timeout ou erro de rede — conta como falha.",
  },
  {
    question: "Quando um incidente é aberto e fechado?",
    answer:
      "O incidente abre após 2 falhas seguidas e fecha na primeira verificação bem-sucedida. Se o monitor estiver pausado, nada é verificado e o tempo de pausa não entra na disponibilidade; ao retomar, um incidente aberto só fecha com um sucesso.",
  },
  {
    question: "Meus dados ficam seguros?",
    answer:
      "O login é feito pelo GitHub e nunca guardamos seu token. A sessão fica em um cookie HttpOnly e Secure, os endereços cadastrados passam por proteção contra SSRF antes de qualquer verificação e os webhooks são criptografados no banco.",
  },
];

const MOCK_MONITORS: Array<{
  name: string;
  host: string;
  status: DisplayStatus;
  detail: string;
}> = [
  { name: "Site institucional", host: "www.exemplo.com.br", status: "up", detail: "182 ms" },
  { name: "Loja online", host: "loja.exemplo.com.br", status: "down", detail: "HTTP 503" },
  { name: "Blog", host: "blog.exemplo.com.br", status: "paused", detail: "—" },
];

const MOCK_BARS = [
  42, 48, 40, 52, 44, 58, 46, 50, 42, 48, 62, 45, 41, 50, 96, 74, 55, 47, 43, 49, 45, 41, 47, 44,
];

function LoginCta({ size = "lg", className }: { size?: "default" | "lg"; className?: string }) {
  return (
    <Button asChild size={size} className={className}>
      <a href="/api/auth/github">
        <GithubIcon className="size-4" />
        Entrar com GitHub
      </a>
    </Button>
  );
}

function HeroPreview() {
  return (
    <div className="relative mx-auto w-full max-w-lg lg:max-w-none" aria-hidden="true">
      <div className="from-primary/20 to-primary/5 absolute -inset-6 -z-10 rounded-[2.5rem] bg-gradient-to-br blur-2xl" />

      <div className="bg-card/90 relative rounded-2xl border p-3 shadow-2xl shadow-black/10 backdrop-blur sm:p-4 dark:shadow-black/40">
        <div className="bg-muted/60 flex items-center justify-between gap-3 rounded-xl px-3 py-2">
          <div className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-red-400/80" />
            <span className="size-2.5 rounded-full bg-amber-400/80" />
            <span className="size-2.5 rounded-full bg-emerald-400/80" />
          </div>
          <span className="text-muted-foreground text-[0.6875rem] font-medium">
            Exemplo ilustrativo
          </span>
        </div>

        <div className="px-1 pt-4 pb-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">Seus monitores</p>
              <p className="text-muted-foreground text-xs">Visão geral · dados fictícios</p>
            </div>
            <Badge variant="muted">3 monitores</Badge>
          </div>

          <ul className="mt-4 space-y-2">
            {MOCK_MONITORS.map((monitor) => (
              <li
                key={monitor.name}
                className="bg-background/70 flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{monitor.name}</p>
                  <p className="text-muted-foreground truncate text-xs">{monitor.host}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <StatusBadge status={monitor.status} className="px-2 py-0.5 text-[0.6875rem]" />
                  <span className="text-muted-foreground text-[0.6875rem]">{monitor.detail}</span>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-4 rounded-xl border px-3 pt-3 pb-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-muted-foreground text-xs font-medium">
                Tempo de resposta · exemplo
              </p>
              <span className="text-muted-foreground text-[0.6875rem]">últimos 30 min</span>
            </div>
            <div className="mt-3 flex h-16 items-end gap-1">
              {MOCK_BARS.map((height, index) => (
                <span
                  key={index}
                  style={{ height: `${height}%` }}
                  className={
                    index >= 14 && index <= 15
                      ? "bg-destructive/70 flex-1 rounded-t-sm"
                      : "bg-primary/55 flex-1 rounded-t-sm"
                  }
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-card/95 absolute -bottom-5 -left-2 hidden items-center gap-3 rounded-xl border px-4 py-3 shadow-lg backdrop-blur sm:flex lg:-left-6">
        <span className="grid size-9 place-items-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
          <BellRing className="size-4" />
        </span>
        <div>
          <p className="text-xs font-semibold">Aviso enviado no Discord</p>
          <p className="text-muted-foreground text-[0.6875rem]">Loja online ficou fora do ar</p>
        </div>
      </div>
    </div>
  );
}

export function LandingPage() {
  const meQuery = useMe();
  const user = meQuery.data?.user ?? null;
  const [searchParams, setSearchParams] = useSearchParams();
  const errorParam = searchParams.get("erro");

  const loginAlert =
    errorParam === "oauth"
      ? {
          variant: "destructive" as const,
          title: "Não foi possível entrar com o GitHub",
          description:
            "A autorização foi cancelada ou expirou. Tente novamente — se persistir, verifique a configuração do aplicativo GitHub.",
        }
      : errorParam === "sessao"
        ? {
            variant: "warning" as const,
            title: "Sua sessão expirou",
            description: "Entre novamente com o GitHub para acessar o painel.",
          }
        : null;

  function dismissAlert() {
    const next = new URLSearchParams(searchParams);
    next.delete("erro");
    setSearchParams(next, { replace: true });
  }

  return (
    <PublicLayout variant="auth">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="bg-grid mask-fade-b absolute inset-0" />
          <div className="hero-glow absolute -top-32 right-[-12%] size-[36rem] rounded-full blur-2xl" />
          <div className="hero-glow-secondary absolute top-48 left-[-18%] size-[28rem] rounded-full blur-3xl" />
        </div>

        <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6 sm:pt-14 lg:pb-24">
          {loginAlert ? (
            <Alert variant={loginAlert.variant} className="mb-8">
              <CircleAlert aria-hidden="true" />
              <div className="col-start-2 flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <AlertTitle>{loginAlert.title}</AlertTitle>
                  <AlertDescription>{loginAlert.description}</AlertDescription>
                </div>
                <button
                  type="button"
                  onClick={dismissAlert}
                  aria-label="Fechar aviso"
                  className="-mt-1 -mr-1 grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 dark:hover:bg-white/10"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            </Alert>
          ) : null}

          <div className="grid items-center gap-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
            <div className="animate-fade-up">
              <p className="border-primary/20 bg-primary/10 text-primary inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold">
                <span className="relative flex size-2" aria-hidden="true">
                  <span className="bg-primary absolute inline-flex size-full animate-ping rounded-full opacity-60 motion-reduce:animate-none" />
                  <span className="bg-primary relative inline-flex size-2 rounded-full" />
                </span>
                Monitoramento gratuito para sites e projetos
              </p>

              <h1 className="mt-5 text-4xl font-bold tracking-tight text-balance sm:text-5xl lg:text-[3.4rem] lg:leading-[1.05]">
                Seu site caiu? <span className="text-primary">Você descobre antes</span> dos seus
                visitantes.
              </h1>

              <p className="text-muted-foreground mt-5 max-w-xl text-lg leading-relaxed">
                O SentinelX verifica seus sites a cada 5 minutos, registra cada queda e avisa no
                Discord. Simples assim — sem cartão de crédito e sem instalar nada.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                {user ? (
                  <Button asChild size="lg" className="w-full sm:w-auto">
                    <Link to="/app">
                      Abrir painel
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                ) : (
                  <LoginCta className="w-full sm:w-auto" />
                )}
                <Button asChild size="lg" variant="outline" className="w-full sm:w-auto">
                  <Link to="/demo">
                    <Eye aria-hidden="true" />
                    Ver demonstração
                  </Link>
                </Button>
              </div>

              <ul className="text-muted-foreground mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <li className="flex items-center gap-1.5">
                  <Check className="text-primary size-4" aria-hidden="true" />
                  Plano gratuito
                </li>
                <li className="flex items-center gap-1.5">
                  <Check className="text-primary size-4" aria-hidden="true" />
                  Até 5 monitores por conta
                </li>
                <li className="flex items-center gap-1.5">
                  <Check className="text-primary size-4" aria-hidden="true" />
                  Alertas no Discord
                </li>
              </ul>
            </div>

            <div className="animate-fade-up [animation-delay:120ms]">
              <HeroPreview />
            </div>
          </div>
        </div>
      </section>

      {/* Recursos */}
      <section id="recursos" className="scroll-mt-24 py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-primary text-xs font-semibold tracking-widest uppercase">Recursos</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Tudo o que importa para saber se está no ar
            </h2>
            <p className="text-muted-foreground mt-4 text-base leading-relaxed sm:text-lg">
              Sem painéis complicados nem dezenas de abas. Só o essencial, bem feito, para você
              descobrir uma queda em minutos — e não pelo cliente.
            </p>
          </div>

          <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <li
                  key={feature.title}
                  className="surface-gradient border-border rounded-2xl border p-6 transition-shadow hover:shadow-md"
                >
                  <span className="bg-primary/10 text-primary grid size-11 place-items-center rounded-xl">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold">{feature.title}</h3>
                  <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                    {feature.description}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* Como funciona */}
      <section id="como-funciona" className="bg-muted/40 scroll-mt-24 border-y py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-primary text-xs font-semibold tracking-widest uppercase">
              Como funciona
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Do login ao primeiro alerta em três passos
            </h2>
            <p className="text-muted-foreground mt-4 text-base leading-relaxed sm:text-lg">
              Você não precisa configurar servidor, instalar agente nem mexer em DNS.
            </p>
          </div>

          <ol className="mt-12 grid gap-4 md:grid-cols-3">
            {STEPS.map((step) => (
              <li key={step.number} className="bg-card rounded-2xl border p-6 shadow-sm">
                <span
                  className="bg-primary text-primary-foreground grid size-10 place-items-center rounded-xl text-base font-bold"
                  aria-hidden="true"
                >
                  {step.number}
                </span>
                <h3 className="mt-4 text-base font-semibold">
                  <span className="sr-only">Passo {step.number}: </span>
                  {step.title}
                </h3>
                <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>

          <div className="bg-card mt-6 flex flex-col gap-3 rounded-2xl border p-5 sm:flex-row sm:gap-4 sm:p-6">
            <span className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-xl">
              <Info className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold">Regras claras, sem surpresa</h3>
              <p className="text-muted-foreground text-sm leading-relaxed">
                <strong className="text-foreground font-semibold">No ar</strong> é uma resposta
                final HTTP 200–299 em até 10 segundos, com no máximo 3 redirecionamentos. Um monitor
                pausado aparece como{" "}
                <strong className="text-foreground font-semibold">Pausado</strong> e o tempo de
                pausa não conta na disponibilidade. Ao retomar, um incidente aberto só fecha depois
                de uma verificação bem-sucedida.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Demonstração */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="surface-gradient relative overflow-hidden rounded-3xl border p-6 shadow-sm sm:p-10 lg:flex lg:items-center lg:justify-between lg:gap-10">
          <div
            aria-hidden="true"
            className="bg-grid pointer-events-none absolute inset-0 opacity-60"
          />
          <div className="relative max-w-2xl">
            <Badge variant="outline" className="bg-card">
              <Eye aria-hidden="true" />
              Demonstração
            </Badge>
            <h2 className="mt-4 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
              Veja o painel por dentro, sem criar conta
            </h2>
            <p className="text-muted-foreground mt-3 text-base leading-relaxed">
              Um cenário de exemplo com três monitores: um no ar, um fora do ar com incidente aberto
              e um pausado. Os dados são fictícios, somente leitura e claramente identificados como
              exemplo.
            </p>
          </div>
          <div className="relative mt-6 shrink-0 lg:mt-0">
            <Button asChild size="lg" variant="outline" className="bg-card w-full sm:w-auto">
              <Link to="/demo">
                Explorar demonstração
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Perguntas frequentes */}
      <section id="perguntas" className="scroll-mt-24 pb-16 sm:pb-24">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="text-primary text-xs font-semibold tracking-widest uppercase">
              Perguntas frequentes
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Dúvidas? A gente responde.
            </h2>
            <p className="text-muted-foreground mt-4 text-base leading-relaxed">
              O que você precisa saber antes de colocar seus sites para monitorar.
            </p>
          </div>

          <div className="space-y-3">
            {FAQ_ITEMS.map((item, index) => (
              <details
                key={item.question}
                className="group bg-card rounded-2xl border px-5 open:shadow-sm"
                open={index === 0}
              >
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <ChevronDown
                    className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="text-muted-foreground pb-5 text-sm leading-relaxed">{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Chamada final */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 sm:pb-28">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-teal-800 via-teal-900 to-emerald-950 px-6 py-12 text-center text-white shadow-xl sm:px-12 sm:py-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_80%_at_50%_0%,rgba(94,234,212,0.28),transparent_70%)]"
          />
          <div className="relative mx-auto max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-teal-50">
              <Clock3 className="size-3.5" aria-hidden="true" />
              Leva menos de um minuto
            </span>
            <h2 className="mt-5 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Durma tranquilo. O SentinelX fica de olho.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-teal-100/90 sm:text-lg">
              Entre com sua conta do GitHub, cadastre seus sites e receba o primeiro alerta no
              Discord quando algo sair do ar.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row sm:items-center">
              {user ? (
                <Link
                  to="/app"
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-[0.9375rem] font-semibold text-teal-900 shadow-sm transition-colors hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Abrir painel
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              ) : (
                <a
                  href="/api/auth/github"
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-[0.9375rem] font-semibold text-teal-900 shadow-sm transition-colors hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <GithubIcon className="size-4" />
                  Entrar com GitHub
                </a>
              )}
              <Link
                to="/demo"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/25 px-6 text-[0.9375rem] font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <Eye className="size-4" aria-hidden="true" />
                Ver demonstração
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
