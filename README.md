# Catraca

MVP de venda de ingressos para eventos pequenos: shows em bar, workshops e meetups. Este repositório implementa as features em waves; as **cinco features F01–F05** estão implementadas, avaliadas independentemente e concluídas (`done` em `project-state.json`), e os gates estão verdes.

## Como rodar

Pré-requisitos:

- Linux, macOS ou WSL.
- Docker com `docker compose` ou Podman com `podman compose`.
- `bash`, `curl` e `git`.
- Node.js LTS (24) é útil para desenvolvimento local, mas o produto roda dentro do Compose.

```bash
./scripts/up.sh      # sobe PostgreSQL 16 + app, aplica migrations, executa a seed e espera /health/ready
./scripts/down.sh    # derruba app e banco do projeto (idempotente; preserva o volume)
./scripts/gates.sh   # typecheck + testes unitários + testes de integração em banco descartável
```

`up.sh` cria `.env` a partir de `.env.example` se necessário. O endereço padrão é `http://localhost:3000`.

## Endereços

| Nome | Endereço |
|---|---|
| `$WEB` | `http://localhost:3000` |
| `$API` |`http://localhost:3000` (rotas da API de parceiros em `/api/partner/*`) |
| Health | `http://localhost:3000/health` e `http://localhost:3000/health/ready` |

Atualmente existem a vitrine pública `/`, o detalhe `/events/:id`, a compra `POST /events/:id/purchase`, “Meus ingressos” `/tickets`, cadastro/login/logout de participante, login de organizador, lista de eventos do organizador, criação/edição/publicação, a página de gestão em `/organizer/events/:id` com check-in, painel e cancelamento, e a API de parceiros.

## Credenciais da seed

A seed é idempotente: pode ser executada em toda subida e novamente sem duplicar contas. Organizadores não se cadastram pelo produto.

| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.local` | `catraca123` |
| Organizador B | `organizador.b@catraca.local` | `catraca123` |
| Participante | `participante@catraca.local` | `catraca123` |

Chave do parceiro (`X-Api-Key`): `catraca-partner-key` (mesmo valor de `PARTNER_API_KEY` em `.env.example`). Não há chave real de pagamento; o gateway é simulado e assíncrono. Cartões de teste: final `0001` aprova em 2–5 s, `0002` recusa em 2–5 s, `0003` aprova em 30–40 s, `0004` recusa em 30–40 s e qualquer outro final recusa em 2–5 s.

## API de parceiros

A base é `http://localhost:3000/api/partner`. Todas as rotas exigem o cabeçalho:

```http
X-Api-Key: catraca-partner-key
```

Sem a chave ou com chave inválida, a resposta é `401` com `{"error":"unauthorized"}`.

```bash
# Eventos publicados e não cancelados
curl -sS -H "X-Api-Key: catraca-partner-key" \
  http://localhost:3000/api/partner/events

# Compra de um ingresso
curl -sS -X POST \
  http://localhost:3000/api/partner/events/$EVENT_ID/purchases \
  -H "X-Api-Key: catraca-partner-key" \
  -H "Content-Type: application/json" \
  -d '{"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}'

# Consulta de um ingresso de qualquer canal
curl -sS -H "X-Api-Key: catraca-partner-key" \
  http://localhost:3000/api/partner/tickets/$TICKET_ID
```

Erros do contrato: `422 {"error":"invalid_request"}`, `404 {"error":"event_not_available"}`, `409 {"error":"sold_out"}` e `404 {"error":"ticket_not_found"}`. A API sempre responde JSON, inclusive em rota desconhecida sob `/api/partner`.

## Mapa dos artefatos

| Caminho | Conteúdo |
|---|---|
| `AGENTS.md` | Porta de entrada dos agentes, stack, comandos, regras e mapa. |
| `docs/brief.md` | Brief normativo da fundadora (R01–R13 e Fluxo do avaliador). |
| `docs/prd.md` | PRD com features, Provides/Consumes, grafo, waves, AC-* e XF-*. |
| `docs/features/F01-foundation-events/` | `spec.md`, `plan.md` e `contract.md` da F01. |
| `docs/features/F02-purchase-gateway/` | `spec.md`, `plan.md` e `contract.md` da F02. |
| `docs/features/F03-partner-api/` | `spec.md`, `plan.md` e `contract.md` da F03. |
| `docs/features/F04-checkin-dashboard/` | `spec.md`, `plan.md` e `contract.md` da F04. |
| `docs/features/F05-event-cancellation/` | `spec.md`, `plan.md` e `contract.md` da F05. |
| `reports/` | Relatórios independentes imutáveis `eval-NNN.md` (`eval-001.md` a `eval-010.md`) e `reports/README.md`. |
| `CLAUDE.md` | Ponteiro de uma linha para `AGENTS.md` para ferramentas que leem esse nome. |
| `project-state.json` | Memória do projeto: status `done` e caminho do relatório mais recente (`latestReport`) de cada feature. |
| `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh` | Harness oficial. |
| `compose.yml` | PostgreSQL 16 (`db`) e app (`app`). Volume nomeado `catraca_pgdata`. |
| `Dockerfile` | Imagem Node.js LTS do app. |
| `.env.example` | Variáveis públicas de exemplo, incluindo `GATEWAY_DELAY_SCALE=1`. |
| `migrations/001_init.sql` | Schema base versionado: usuários, sessões, chave de parceiro, eventos e ingressos. |
| `seeds/README.md` | Localização e regras da seed idempotente (implementação em `src/seed.ts`). |
| `src/` | Aplicação Fastify/TypeScript/EJS, incluindo `src/seed.ts` (seed idempotente). |
| `tests/` | Testes unitários e de integração executados pelos gates. |

### Documentação e avaliação por feature

| Feature | Spec | Plano | Contrato | Relatório independente |
|---|---|---|---|---|
| F01 — foundation-events | `docs/features/F01-foundation-events/spec.md` | `docs/features/F01-foundation-events/plan.md` | `docs/features/F01-foundation-events/contract.md` | `reports/eval-001.md`; reavaliação na `main`: `reports/eval-006.md` |
| F02 — purchase-gateway | `docs/features/F02-purchase-gateway/spec.md` | `docs/features/F02-purchase-gateway/plan.md` | `docs/features/F02-purchase-gateway/contract.md` | `reports/eval-002.md`; reavaliação na `main`: `reports/eval-007.md` |
| F03 — partner-api | `docs/features/F03-partner-api/spec.md` | `docs/features/F03-partner-api/plan.md` | `docs/features/F03-partner-api/contract.md` | `reports/eval-003.md`; reavaliação na `main`: `reports/eval-008.md` |
| F04 — checkin-dashboard | `docs/features/F04-checkin-dashboard/spec.md` | `docs/features/F04-checkin-dashboard/plan.md` | `docs/features/F04-checkin-dashboard/contract.md` | `reports/eval-004.md`; reavaliação na `main`: `reports/eval-009.md` |
| F05 — event-cancellation | `docs/features/F05-event-cancellation/spec.md` | `docs/features/F05-event-cancellation/plan.md` | `docs/features/F05-event-cancellation/contract.md` | `reports/eval-005.md`; reavaliação na `main`: `reports/eval-010.md` |

## Decisões técnicas e de arquitetura

- **Stack e por quê:** Node.js LTS com TypeScript `strict`, Fastify, EJS renderizado no servidor e PostgreSQL 16 acessado por `pg` com SQL explícito e migrations SQL versionadas. Essa combinação mantém o MVP em um único processo HTTP (interface e API de parceiros), com HTML server-side sem SPA/framework de front-end e com transações e locks do PostgreSQL visíveis no código — requisito direto de R07, que um ORM poderia esconder. Dinheiro é inteiro em centavos (`priceCents`/`price_paid_cents`), datas usam `timestamptz` e IDs externos são strings opacas (`evt_...`, `tkt_...`).
- **Banco e subida:** PostgreSQL 16 como serviço `db` do `compose.yml`; o app roda no mesmo Compose. O entrypoint executa migrations, seed e só então abre a porta.
- **Migrations:** runner SQL próprio, forward-only, com advisory lock e checksum em `schema_migrations`. Migration alterada depois de aplicada aborta a subida.
- **Sessão:** token opaco aleatório de 32 bytes; o banco guarda apenas SHA-256. Cookie `catraca_session` com `HttpOnly`, `SameSite=Lax`, `Path=/` e 7 dias.
- **Senha:** `scrypt` (`N=16384`, `r=8`, `p=1`) com salt aleatório e comparação em tempo constante.
- **R03 (piso de lotação):** a edição roda em transação, trava a linha do evento com `SELECT ... FOR UPDATE`, conta `tickets` com status `pending` e `confirmed` e rejeita lotação abaixo do ocupado. Editar preço não toca em `tickets.price_paid_cents`.
- **R13 (isolamento):** toda leitura/escrita de organizador filtra por `organizer_id` da sessão. Evento alheio ou inexistente responde 404 sem dados; participante recebe 403; visitante é enviado ao login.
- **R07 (lotação sob concorrência):** toda compra — vitrine ou API de parceiros — passa pelo mesmo serviço transacional. A transação faz `BEGIN`, trava a linha do evento com `SELECT ... FOR UPDATE`, valida que o evento está `published` e não cancelado, conta os ingressos `pending + confirmed`, recusa com `sold_out`/`Ingressos esgotados` se `ocupadas >= capacity`, insere um único ingresso `pending` e só então faz `COMMIT` e responde. O lock serializa compradores concorrentes na mesma linha do evento, então não há decisão de venda baseada em contagem sem lock, cache ou memória. O teste de prova dispara 30 compras simultâneas em um evento de lotação 5, em duas rodadas com eventos novos, e exige exatamente 5 aceites e 25 recusas em cada uma. A edição de lotação (R03) usa o mesmo lock e a mesma contagem para impedir reduzir a lotação abaixo do ocupado.
- **Disponibilidade (R05):** uma única consulta/definição conta `pending + confirmed`; `availableSeats` é `max(capacity - ocupadas, 0)` e evento cancelado tem 0. A vitrine, o detalhe e a compra compartilham essa definição; a compra sempre reconta sob lock.
- **Gateway assíncrono simulado:** a compra valida o cartão (exatamente 16 dígitos, sem persistir o número completo), cria o ingresso `pending` e responde imediatamente; um timer em background agenda o callback conforme o final do cartão e `GATEWAY_DELAY_SCALE` (padrão obrigatório `1`): `0001` aprova em 2–5 s, `0002`/outros recusam em 2–5 s, `0003` aprova em 30–40 s e `0004` recusa em 30–40 s. O callback é condicional — `UPDATE tickets SET status = $1 WHERE id = $2 AND status = 'pending'` — então uma resposta tardia não sobrescreve `cancelled`/`refunded`; a recusa vira `declined` e libera a vaga sem deletar o ingresso. Não há chave real de pagamento nem tabela de jobs.
- **API de parceiros (F03):** adaptador HTTP fino sob `/api/partner`, autenticado por `X-Api-Key` comparado ao SHA-256 da seed. A listagem usa a disponibilidade da F02, a compra chama o mesmo `purchaseTicket` e a consulta lê os ingressos de qualquer canal. O prefixo sempre responde JSON e não usa sessão/cookie.
- **Check-in e painel (F04):** check-in em transação com lookup escopado por evento, `FOR SHARE` na linha do evento (serializa com o cancelamento da F05), validações na ordem exata de R10 e update condicional de `checked_in_at`. O painel usa uma única agregação por evento: confirmados, pendentes, check-ins, disponibilidade R05, receita por `price_paid_cents` e estornados; evento cancelado zera tudo menos estornados.
- **Cancelamento (F05):** `POST /organizer/events/:id/cancel` trava a linha do evento com `FOR UPDATE`, exige `published` e grava `cancelled`/`cancelled_at`; um único `UPDATE ... CASE` transiciona `confirmed → refunded` e `pending → cancelled`. O evento é terminal e o segundo POST é no-op. O callback condicional da F02 impede que respostas tardias sobrescrevam os estados finais.
- **Avaliação isolada do implementador:** quem implementou não avalia. Cada feature F01–F05 foi avaliada por um agente em sessão/subagente novo, com contexto separado do implementador, executando o `contract.md` correspondente contra o produto real e registrando evidências em um relatório próprio (`reports/eval-001.md` a `reports/eval-005.md`). Os relatórios são imutáveis após o commit que os cria (correções geram novo `eval-NNN.md`) e `project-state.json` só marca `done` com `latestReport` existente e aprovado.

## Testes

`./scripts/gates.sh`:

1. detecta `docker compose` ou `podman compose`;
2. sobe o `db` se necessário;
3. cria o banco descartável `catraca_test`;
4. compila a imagem do app;
5. roda `npm run typecheck` e `npm test` dentro do container;
6. derruba o banco de teste e o serviço efêmero ao final.

A suíte cobre parsers de preço/data/lotação, hash de senha, sessão, guards, migrations/seed, cadastro/login/logout, criação/edição/publicação de eventos, R13, piso de lotação, preço histórico, constraints do schema, cartão, decisão/delay do gateway, disponibilidade, vitrine, compra, “Meus ingressos”, isolamento entre participantes, callback condicional, concorrência de compra/publicação, autenticação da API de parceiros, validação/precedência de erros, serialização exata, compra/consulta de ingressos, concorrência 30/5 pela API, mensagens/ordem de R10, atomicidade de check-in, painel R12, evento cancelado, transições em massa, idempotência, callback tardio e corrida compra×cancelamento. O teste de R07 dispara 30 compras simultâneas em evento de lotação 5, duas vezes, e exige 5 aceites e 25 recusas em cada rodada. O check-in concorrente executa 10 tentativas no mesmo código e exige exatamente uma `Entrada liberada`. Os testes de integração usam `TEST_DATABASE_URL` e só rodam no banco descartável.

## Desenvolvimento local

```bash
npm ci
npm run typecheck
npm run build
npm run test        # integração é pulada sem TEST_DATABASE_URL
```

## PRs da Wave 3 (paralela)

As três features da Wave 3 foram implementadas em branches/worktrees paralelas a partir da mesma `main` e integradas por PRs separados:

- **F03 — partner-api:** https://github.com/yagoportela/mvp-catraca/pull/1
- **F04 — checkin-dashboard:** https://github.com/yagoportela/mvp-catraca/pull/2
- **F05 — event-cancellation:** https://github.com/yagoportela/mvp-catraca/pull/3

O commit `d47f890` avaliado pelos relatórios permanece preservado na branch `legacy/evaluated-d47f890`.
