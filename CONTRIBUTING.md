# Como contribuir

Obrigado pelo interesse no SentinelX! Contribuições são bem-vindas, desde que
sigam o escopo e os padrões abaixo.

## Requisitos

- Node.js 22.22 ou mais recente (recomendado: 24 LTS).
- pnpm 12.
- Google Chrome instalado (usado pelos testes de ponta a ponta).

## Configuração local

```powershell
pnpm install --frozen-lockfile
Copy-Item .dev.vars.example .dev.vars   # preencha apenas no seu computador
pnpm db:migrate:local
pnpm dev
```

O passo a passo completo de OAuth, D1 e deploy está em
[docs/guia-configuracao.md](docs/guia-configuracao.md).

## Antes de abrir um pull request

Rode na raiz do projeto:

```powershell
pnpm check
pnpm exec playwright test
```

`pnpm check` executa formatação, lint, tipos, testes do Worker e do cliente e
build. O Playwright (`pnpm test:e2e`, que também aplica as migrações no D1
local) cobre a landing, a demonstração, o detalhe de exemplo, as páginas
públicas real e de exemplo, a página 404, as rotas protegidas (`/app` e
monitores), o tema e checagens de acessibilidade com axe (WCAG 2.2 AA) em
desktop (1280 px) e mobile (360 px), nos temas claro e escuro.

## Padrão de commits

Use [Conventional Commits](https://www.conventionalcommits.org/) em inglês:
tipo em minúsculas, descrição curta no imperativo, sem ponto final e com no
máximo 72 caracteres na primeira linha. Exemplos:

- `feat(monitors): add create monitor endpoint`
- `fix(auth): reject expired session cookies`
- `docs: document SSRF limitations`
- `ci: enable Playwright on pull requests`

Tipos mais usados: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`,
`build` e `perf`.

## Estilo e regras do projeto

- Textos visíveis na interface em **português do Brasil**; código,
  identificadores, rotas e commits em **inglês**.
- TypeScript estrito, sem `any` desnecessário.
- Regras de negócio no servidor; rotas HTTP não contêm regra de negócio e toda
  rota protegida valida a sessão e o dono do recurso.
- Status nunca é comunicado só por cor: use ícone e texto.
- Nunca faça commit de segredos (`.dev.vars`, `.env`, tokens, chaves reais). Os
  exemplos usam valores vazios ou fictícios de teste.
- Mudanças de comportamento devem vir acompanhadas de testes.

## Escopo

Pagamentos, app móvel, SMS, e-mail, equipes e várias regiões estão fora do
escopo desta fase. Para mudanças maiores, abra uma issue antes de enviar o PR.
