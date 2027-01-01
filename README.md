<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/sentinelx-logo-dark.png" />
    <img src="public/brand/sentinelx-logo-light.png" alt="SentinelX" width="360" />
  </picture>
</h1>

[![CI](https://github.com/JuaoX/SentinelX/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JuaoX/SentinelX/actions/workflows/ci.yml)

Monitor de sites simples e gratuito: o SentinelX verifica seus sites a cada 5 minutos,
registra cada queda, abre um incidente depois de duas falhas seguidas e avisa no Discord
quando o site cai e quando volta. Tudo em português, feito para caber no plano gratuito da
Cloudflare.

> **Status:** MVP concluído (Fases 1 a 4) e publicado em
> <https://sentinelx.juaox.workers.dev>. Já funcionam o login com GitHub, a gestão de
> monitores, a verificação agendada por cron, os incidentes com alertas no Discord, o
> gráfico de tempo de resposta com atualização automática e as páginas públicas
> `/status/:slug`. A página pública real do monitor CorrigePlus está em
> <https://sentinelx.juaox.workers.dev/status/m7aadnk7zhvs>; a versão com dados fictícios
> da demonstração fica em <https://sentinelx.juaox.workers.dev/status/demo-loja-online>.
> Veja o [plano aprovado](docs/plano-fase-1.md) e o
> [guia de configuração](docs/guia-configuracao.md).

## Capturas

| Landing (desktop)                                          | Página pública de exemplo (desktop)                                                                             |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| ![Landing do SentinelX](docs/capturas/landing-desktop.png) | ![Página pública de exemplo com disponibilidade, gráfico e incidentes](docs/capturas/public-status-desktop.png) |

| Demonstração (desktop)                                                  | Demonstração (mobile, 360 px)                                    |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------- |
| ![Painel de exemplo com três monitores](docs/capturas/demo-desktop.png) | ![Demonstração em tela de 360 px](docs/capturas/demo-mobile.png) |

As capturas são do build de produção servido localmente (`pnpm preview`) em 01/01/2027. A
página pública da captura usa dados fictícios da demonstração (`/status/demo-loja-online`);
a página pública real fica em `/status/m7aadnk7zhvs`.

## O problema

Quando um site sai do ar, o primeiro a perceber costuma ser o visitante. Ferramentas de
monitoramento completas resolvem isso, mas costumam ser caras, complicadas ou exigem
cartão de crédito. O SentinelX parte do essencial:

- login em um clique com GitHub, sem senha e sem formulário;
- verificação a cada 5 minutos, com timeout e redirecionamentos limitados;
- incidentes sem alarme falso (só abre depois de 2 falhas seguidas);
- alertas no Discord na queda e na recuperação;
- disponibilidade de 24 h, 7 dias e 30 dias, gráfico de tempo de resposta e histórico de
  incidentes;
- página pública de status para compartilhar com clientes e equipe;
- custo zero: um Worker, um banco D1 e um único cron por minuto.

## O que já funciona

- Landing pública com proposta, recursos, como funciona, perguntas frequentes, chamadas
  para login, demonstração e link para a página pública real.
- Demonstração estática em `/demo` e `/demo/monitors/:demoId`: três monitores de exemplo
  (no ar, fora do ar com incidente aberto e pausado) com detalhe, disponibilidade, gráfico
  e incidentes, somente leitura, identificada como exemplo e **sem chamar a API**.
- Login real com GitHub (OAuth com `state` + PKCE S256), sessão em cookie `HttpOnly` e
  `Secure`, CSRF em duas camadas e logout.
- Painel `/app` protegido no servidor e no cliente, com shell, menu de tema
  (claro/escuro/sistema), estados de carregamento/erro/vazio, botão **Atualizar** e
  atualização automática dos dados, além da gestão completa de monitores: criação,
  detalhe, edição de nome/URL/webhook, pausa, retomada e exclusão.
- Página do monitor com disponibilidade de 24 h, 7 dias e 30 dias, estado atual,
  incidentes abertos e histórico, gráfico de tempo de resposta (48 blocos de 30 min em
  24 h; médias diárias em 7 e 30 dias) com resumo textual, tabela alternativa, seletor de
  período acessível pelo teclado e atualização automática a cada 60 s (a cada 15 s
  enquanto o monitor aguarda a primeira verificação), sem precisar recarregar a página.
  O botão **Atualizar** consulta os dados na hora.
- Incidentes e alertas no Discord: a regra pura abre o incidente na 2ª falha seguida e
  fecha no primeiro sucesso; as notificações entram em uma fila (outbox) no mesmo lote
  atômico da verificação e são entregues pelo próprio cron, com retentativas.
- Página pública `/status/:slug` com disponibilidade, gráfico por período, incidentes,
  último horário de verificação, atualização automática e botão **Atualizar**, em página
  somente leitura, sem expor id interno, URL completa, dono ou webhook. Slugs `demo-*` são
  reservados; `/status/demo-*` mostra a versão estática com os dados da demonstração.
- Banco D1 com Drizzle e migrações (usuários, sessões, monitores, verificações, resumos
  diários, incidentes, notificações e rate limits), incluindo triggers que aplicam os
  limites de 5 por usuário e 30 monitores ativos no total.
- Verificação agendada por um único Cron Trigger `* * * * *`: busca até 6 monitores
  vencidos por minuto (5 no minuto de manutenção), faz `GET` anônimo com timeout total de
  10 s e até 3 redirecionamentos revalidados, grava verificações, estado, resumos diários,
  incidentes e notificações em lote atômico, entrega até 3 alertas pendentes por minuto e
  limpa dados expirados uma vez por hora. Monitores pausados, excluídos ou editados
  durante o `fetch` não recebem o resultado antigo.
- Validação anti-SSRF compartilhada entre cliente e servidor: somente `http`/`https` nas
  portas padrão, sem credenciais, sem IP literal (incluindo IPv4 mapeado em IPv6, NAT64 e
  6to4) e com bloqueio de hosts locais, internos e de metadados de nuvem.
- Webhook do Discord validado (apenas o domínio oficial, sem query string), criptografado
  com AES-256-GCM no D1 e nunca devolvido pela API (somente `hasWebhook`). Na edição, a
  URL atual nunca é exibida e o usuário escolhe manter, substituir ou remover o webhook.
- Página 404, layout responsivo a partir de 360 px, cabeçalhos de segurança (CSP, HSTS,
  `nosniff`, `frame-ancestors`), `no-store` na API e textos de status com ícone + texto
  (nunca só cor).
- Acessibilidade verificada com `@axe-core/playwright` (WCAG 2.2 AA) em landing,
  demonstração, detalhe de exemplo, página pública de exemplo e 404, nos temas claro e
  escuro, em desktop e 360 px, incluindo navegação pelo teclado no gráfico.
- Testes automatizados: Worker com D1 real em Miniflare, cliente em jsdom e Playwright
  ponta a ponta em desktop e 360 px.
- CI no GitHub Actions (formatação, lint, tipos, testes, build, dry-run do deploy e e2e) e
  deploy automático em `main` após tudo verde quando os secrets da Cloudflare existirem.

**Fora do escopo desta fase:** pagamentos, app móvel, SMS, e-mail, equipes, várias regiões
e login por e-mail. A demonstração é estática de propósito e não representa dados reais.

## Stack

- **Cliente:** React 19, Vite 8, TypeScript strict, Tailwind CSS v4, shadcn/ui via
  `radix-ui`, React Router 8, TanStack Query 5, React Hook Form, Zod, Recharts, Motion,
  `lucide-react`, `sonner`.
- **Servidor:** Cloudflare Workers + assets estáticos (plugin oficial do Vite), Hono,
  D1 + Drizzle ORM, Cron Trigger por minuto.
- **Qualidade:** Vitest + integração Workers (`@cloudflare/vitest-plugin`), Testing
  Library, Playwright, `@axe-core/playwright`, ESLint flat config, Prettier.
- **Ferramentas:** pnpm 12, Wrangler (D1) e CLI `cf` (deploy do Worker), GitHub Actions.

As versões estão travadas no `pnpm-lock.yaml`, incluindo overrides de segurança para
dependências transitivas vulneráveis (`ws` e `esbuild`).

## Arquitetura

```mermaid
flowchart LR
  U[Navegador] -->|HTML, JS, CSS| A["Worker sentinelx<br/>(Cloudflare Workers)"]
  A -->|/api/*| H[Hono]
  A -->|demais rotas| S[Assets estáticos<br/>SPA + _headers]
  H --> M[Middlewares<br/>DB, segurança, auth, CSRF, rate limit]
  M --> R[Rotas /api]
  R --> SV[Serviços<br/>auth, monitores, disponibilidade, público]
  SV --> D[(D1 / Drizzle)]
  R -.->|OAuth| G[GitHub]
  C[Cron Trigger 1/min] --> CR[Cron<br/>lotes + limpeza]
  CR --> CH[Checagem HTTP<br/>SSRF + timeout]
  CH -.->|GET anônimo| SITES[Sites monitorados]
  CR --> IN[Regras de incidente + outbox]
  CR --> AL[Entrega de alertas<br/>retentativas]
  IN --> D
  AL --> D
  AL -.->|POST webhook| W[Discord]
```

- O Worker atende primeiro apenas `/api/*`; o resto é servido pelos assets com fallback de
  SPA (`/demo`, `/status/:slug`, `/app` e rotas desconhecidas caem no `index.html`).
- Rotas HTTP não contêm regra de negócio: validação e autorização ficam em middlewares e
  serviços no servidor. O Cron Trigger chama `runScheduled`, que executa o lote de
  verificações, as regras de incidente/outbox, a entrega de alertas e a limpeza horária.
- O cliente nunca decide se alguém está autenticado: `ProtectedRoute` sempre pergunta
  `GET /api/auth/me`, que valida o cookie de sessão contra o hash guardado no D1. A página
  pública e a demonstração usam um layout estático que nunca chama `/api/auth/me`.

### Estrutura de pastas

```text
src/
  client/
    components/        # UI (button, card, alert...), layout público, tema, status, motion
    features/          # landing, demo, auth, app, monitors, public-status, not-found
    lib/               # api, query client, tema, formatação
    router.tsx         # rotas: /, /demo(/monitors/:demoId), /status/:slug, /app, *
  server/
    routes/            # health, auth, monitors, public (sem regra de negócio)
    middleware/        # banco por requisição, cabeçalhos, auth, CSRF, rate limit
    services/
      auth/            # OAuth, sessão, cookies
      check/           # executor HTTP e persistência de verificações
      incidents/       # regra pura de incidente
      alerts/          # outbox, mensagem Discord, retry/backoff, entrega
      monitors/        # CRUD, disponibilidade, série, slugs, projeção pública
      maintenance/     # limpeza e retenção
    cron/              # handler do Cron Trigger por minuto
    db/                # schema Drizzle e cliente
    lib/               # crypto, erros, http, fetch
  shared/
    schemas/           # contratos Zod e DTOs usados nos dois lados
    validation/        # validação pura de URL/SSRF e webhook do Discord
    constants.ts       # limites, intervalos, retenção e fila de alertas
migrations/            # SQL gerado pelo Drizzle + triggers de limites
tests/
  workers/             # integração do Worker com D1 real em Miniflare
  client/              # componentes e utilitários em jsdom
  e2e/                 # smoke Playwright + axe (desktop e 360 px)
docs/                  # plano aprovado, guia de configuração e capturas
```

## Decisões e regras

- **“No ar”** é resposta HTTP final entre 200 e 299 em até 10 segundos, seguindo no máximo
  3 redirecionamentos; qualquer outro resultado (4xx/5xx, timeout, erro de rede) é falha.
- **Incidentes:** abrem após 2 falhas seguidas e fecham na primeira verificação
  bem-sucedida. O incidente começa na primeira falha (`started_at`) e é aberto na segunda
  (`opened_at`); a regra é uma função pura testada (`evaluateIncidentRule`) e não depende
  de relógio nem de banco. Monitores pausados não geram verificações e não abrem nem
  fecham incidentes; ao retomar, um incidente aberto só fecha com um sucesso.
- **Alertas no Discord:** cada incidente aberto ou fechado gera uma notificação na outbox
  dentro do mesmo batch atômico da verificação. A cada minuto o cron tenta entregar até 3
  notificações pendentes vencidas, com `?wait=true`, `allowed_mentions: { parse: [] }` e
  sem seguir redirecionamentos. Até 5 tentativas com backoff de 1, 5, 15 e 60 min; `429`
  respeita `Retry-After`; `401/403/404` e demais 3xx/4xx são definitivos; 5xx, erro de
  rede e timeout são retentáveis; webhook ausente ou indecifrável vira `failed` sem
  requisição.
- **Limites:** até 5 monitores por usuário e 30 monitores ativos no total, garantidos por
  triggers no D1 além da validação no servidor, com mensagem clara para o usuário.
- **Pausa:** monitor pausado aparece sempre como “Pausado”; nenhuma verificação é feita e o
  tempo de pausa não conta na disponibilidade.
- **Gráfico e atualização:** 24 h em 48 blocos de 30 min; 7 e 30 dias com médias diárias.
  O painel, o detalhe do monitor e a página pública atualizam sozinhos a cada 60 s (a cada
  15 s enquanto o monitor aguarda a primeira verificação), mantendo os dados anteriores
  (`keepPreviousData`) enquanto a próxima consulta carrega, e têm botão **Atualizar** para
  consultar na hora. As animações respeitam `prefers-reduced-motion`.
- **Página pública:** consulta por slug de 12 caracteres sem sessão, com cache HTTP
  `public, max-age=60` apenas em respostas 200 e rate limit de 120 req/min por IP (hash
  SHA-256). A projeção expõe nome, hostname (sem caminho/query), status, disponibilidade,
  série do período e até 20 incidentes. Slugs `demo-*` são reservados e respondem 404,
  mesmo que existam no banco.
- **Demonstração estática:** `/demo`, `/demo/monitors/:demoId` e `/status/demo-*` são um
  cenário congelado em 30/12/2026, 11h32 (horário de Brasília), sem controles de escrita e
  sem nenhuma requisição à API.
- **Custo zero:** um único cron `* * * * *` busca monitores vencidos e processa em lotes
  de até 6 por minuto (5 no minuto da limpeza horária); verificações detalhadas ficam 7
  dias, resumos diários 30 dias, e sessões/rate limits expirados são removidos na mesma
  limpeza.
- **Sessão:** token opaco de 256 bits em cookie `__Host-` (`HttpOnly`, `Secure`,
  `SameSite=Lax`); o D1 guarda só o hash SHA-256. No login, o token do GitHub é usado uma
  vez para ler o perfil e descartado.
- **CSRF:** `Origin` precisa bater com `APP_ORIGIN` e o cabeçalho `X-CSRF-Token` precisa
  ser igual ao cookie CSRF em toda mutação.
- **OAuth:** `state` + PKCE S256 guardados por 10 minutos em cookie criptografado com
  AES-GCM (chave derivada do segredo do app).
- **Tema:** preferência claro/escuro/sistema em `localStorage` (`sentinelx-theme`), aplicada
  antes da primeira pintura por um script externo permitido pela CSP; respeita
  `prefers-reduced-motion`.

## Segurança: o que está coberto e o que falta

Já implementado e testado:

- cookies de sessão e CSRF com atributos restritivos e `__Host-`; nenhuma sessão em
  `localStorage`;
- autorização no servidor em toda rota autenticada, com 404 para recurso de outro dono;
- rotas de demonstração sem escrita e página pública somente leitura, sem dados internos;
- CSRF por `Origin` + double-submit em toda escrita;
- `state` + PKCE no OAuth, com comparação em tempo constante e descarte do token do
  GitHub;
- rate limit atômico no D1: início/callback do OAuth e logout por IP (hash), escritas
  autenticadas em 60/min por usuário (429 com `Retry-After`) e página pública em 120/min
  por IP;
- validação de respostas com Zod nos dois lados do fio; corpo JSON limitado a 16 KB;
- CSP restritiva (sem script inline), HSTS, `X-Content-Type-Options`,
  `X-Frame-Options: DENY`, `Referrer-Policy` e `Permissions-Policy`;
- segredos somente no servidor: `.dev.vars` local (ignorado pelo Git) e secrets do Worker;
  `.dev.vars.example` documenta as variáveis sem valores;
- **SSRF:** validação pura de URL/host/IP (somente `http`/`https`, portas 80/443, sem IP
  literal — incluindo IPv4 mapeado em IPv6, NAT64 e 6to4 —, sem credenciais, bloqueio de
  `localhost`, sufixos internos e hosts de metadados), timeout total de 10 s, até 3
  redirecionamentos manuais revalidados a cada salto, `GET` anônimo e corpo nunca
  armazenado. Em produção, a rede da Cloudflare ainda bloqueia destinos privados como
  defesa em profundidade;
- **Webhooks do Discord:** apenas `https://discord.com/api/webhooks/<id>/<token>`, sem
  query string, âncora ou redirecionamentos, criptografados com AES-256-GCM no D1 e nunca
  devolvidos pela API (somente `hasWebhook`). A entrega usa `POST` sem seguir
  redirecionamentos, com timeout de 10 s e retentativas limitadas.

**O que o anti-SSRF não cobre** (limitações documentadas de propósito):

- serviços públicos usados como proxy aberto ou conteúdo sensível servido por IP público;
- DNS rebinding/TOCTOU: a validação e o `fetch` resolvem o nome separadamente. No
  ambiente local o `workerd` não tem sandbox de rede, por isso nunca deve ser exposto
  publicamente;
- cadeias de CNAME/redirecionamento que mudam depois da validação e listas de hostnames
  internos não exaustivas;
- o monitor faz apenas `GET` anônimo, sem autenticação nem comprovação de propriedade do
  domínio.

## Limites conhecidos do plano gratuito

- **Capacidade:** com lotes de 6 por minuto, o limite confortável é 30 monitores ativos
  (por isso o próprio produto limita a 30 globais). Acima disso, as verificações atrasam
  em vez de se perder.
- **Retenção:** verificações detalhadas por 7 dias, resumos diários por 30 dias, e
  sessões/rate limits expirados removidos na limpeza horária, para caber nas cotas de
  leitura/escrita e armazenamento do D1 gratuito.
- **Escopo:** sem pagamentos, app móvel, SMS, e-mail, equipes ou várias regiões.
- **Demonstração:** `/demo` e `/status/demo-*` são estáticas de propósito e não
  representam dados reais.

## Como rodar

Pré-requisitos: Node.js 22.22+ (recomendado 24), pnpm 12, Git, conta no GitHub e conta
gratuita na Cloudflare. O passo a passo detalhado (OAuth, D1, secrets, deploy e CI) está
em [docs/guia-configuracao.md](docs/guia-configuracao.md).

```powershell
pnpm install --frozen-lockfile
Copy-Item .dev.vars.example .dev.vars   # preencha com seus dados locais
pnpm db:migrate:local
pnpm dev
```

Abra <http://localhost:5173>. Sem `.dev.vars`, a landing, a demo e `/api/health` funcionam,
mas o login não conclui.

Para rodar os testes de ponta a ponta localmente, aplique as migrações no banco local
usado pelo `pnpm preview` antes (`pnpm test:e2e` já faz isso automaticamente):

```powershell
pnpm db:migrate:local
pnpm test:e2e
```

### Scripts

| Comando                                       | O que faz                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm dev`                                    | Sobe o app local (Vite + Worker + D1 local) em `http://localhost:5173` |
| `pnpm build`                                  | Typecheck e build de produção em `.cloudflare/output`                  |
| `pnpm preview`                                | Serve o build de produção localmente em `http://localhost:4173`        |
| `pnpm typecheck`                              | `tsc -b` nos três projetos (cliente, Worker, configs)                  |
| `pnpm lint`                                   | ESLint em todo o repositório                                           |
| `pnpm format` / `format:check`                | Prettier (escreve / confere)                                           |
| `pnpm test`                                   | Testes do Worker (Vitest + Miniflare/D1) e do cliente (jsdom)          |
| `pnpm test:workers` / `test:client`           | Roda só uma das suítes                                                 |
| `pnpm test:e2e`                               | Migra o D1 local + build + Playwright (desktop e 360 px, Chrome)       |
| `pnpm db:generate`                            | Gera nova migração SQL a partir do schema Drizzle                      |
| `pnpm db:migrate:local` / `db:migrate:remote` | Aplica migrações no D1 local / remoto                                  |
| `pnpm deploy`                                 | Build + `cf deploy --prebuilt` do Worker e assets                      |
| `pnpm check`                                  | Formatação + lint + tipos + testes + build (mesmo bloco do CI)         |

## Testes

Resultados da última execução local em 01/01/2027 (Node 26.14, Windows):

- **Worker:** 222 testes em 13 arquivos — saúde, schema/triggers e cascatas, OAuth/sessão/
  CSRF/logout, rate limit, criptografia, CRUD e autorização de monitores, validação de
  URL/SSRF e classificação de IPs, executor HTTP (redirecionamentos, timeout, corpo),
  cron (lotes, manutenção, concorrência com pausa/edição/exclusão), regras de incidente,
  outbox e entrega no Discord (retry/backoff/`Retry-After`), página pública (projeção,
  404, slugs reservados, cache e rate limit), limpeza/retenção e planos de consulta
  (`EXPLAIN QUERY PLAN`).
- **Cliente:** 67 testes em 8 arquivos — cliente HTTP, landing, demo estática e detalhe de
  exemplo, página pública, tema, rota protegida/painel/logout/sessão expirada, 404 e
  fluxos de monitores (incluindo gráfico, seletor de período, atualização automática e
  botão Atualizar).
- **Ponta a ponta:** 40 testes — 18 de smoke (9 cenários × desktop 1280 px e mobile
  360 px) cobrindo landing, demo sem chamadas à API, detalhe de exemplo, página pública
  real e de exemplo, 404, rotas protegidas e persistência de tema; e 22 de acessibilidade
  (10 páginas/tema/viewport com axe + teclado do gráfico).

O CI repete formatação, lint, tipos, testes do Worker e do cliente, build, dry-run do
deploy, migração local e Playwright a cada push e pull request.

## CI e deploy

O workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) roda os checks em todo
push/PR e, em `push` para `main` após tudo verde, aplica as migrações no D1 remoto e
publica o Worker. Os secrets do GitHub Actions são apenas `CLOUDFLARE_API_TOKEN` e
`CLOUDFLARE_ACCOUNT_ID`; os segredos da aplicação ficam nos secrets do Worker.

O app está publicado em <https://sentinelx.juaox.workers.dev>: Worker `sentinelx` com
assets estáticos, Cron Trigger por minuto, banco D1 `sentinelx-db` na região ENAM, secrets
`APP_ORIGIN`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` e `WEBHOOK_ENCRYPTION_KEY`
configurados no Worker, e OAuth App de produção apontando para
`https://sentinelx.juaox.workers.dev/api/auth/github/callback`.

O repositório também tem homepage configurada, Dependabot para dependências npm e GitHub
Actions (com alertas de segurança e atualizações automáticas de segurança), além de relato
privado de vulnerabilidades habilitado.

O deploy automático em `main` passa a valer quando `CLOUDFLARE_API_TOKEN` e
`CLOUDFLARE_ACCOUNT_ID` forem cadastrados nos secrets do repositório; até lá, o deploy é
manual com `pnpm deploy`. O passo a passo completo está no
[guia de configuração](docs/guia-configuracao.md).

## Roteiro

- **Fase 1 — plano:** produto, telas, dados, rotas, limites, custos e riscos
  ([documento](docs/plano-fase-1.md)).
- **Fase 2 — base:** projeto, banco, login, CI e primeiro deploy (concluída).
- **Fase 3 — funcionalidades (concluída):** gestão de monitores, verificação agendada,
  incidentes e alertas no Discord, gráfico e atualização automática do painel e páginas
  públicas `/status/:slug`.
- **Fase 4 — fechamento (concluída):** revisão de segurança, testes de acessibilidade com
  axe, documentação, capturas e link para a página pública real na landing e no README.

## Contribuição, segurança e licença

- Quer contribuir? Leia [CONTRIBUTING.md](CONTRIBUTING.md) (padrões de código, checks e
  Conventional Commits em inglês) e o [Código de Conduta](CODE_OF_CONDUCT.md).
- Encontrou uma falha de segurança? Siga a [Política de Segurança](SECURITY.md) e use o
  relato privado do GitHub — não abra issue pública.
- O código está sob a [licença MIT](LICENSE).
