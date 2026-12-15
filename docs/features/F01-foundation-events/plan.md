# Plano — F01-foundation-events

| Campo | Valor |
|---|---|
| Feature | `F01-foundation-events` |
| Wave | 1 — sequencial |
| Spec | `docs/features/F01-foundation-events/spec.md` |
| Contrato | `docs/features/F01-foundation-events/contract.md` |
| Status | Executado; entrega concluída |

## 1. Estratégia

A F01 será implementada em fatias verticais pequenas. Cada etapa termina com uma verificação executável e não avança enquanto a anterior não estiver verde. A ordem coloca o harness e o banco antes das telas, e deixa R03, R13 e os casos de erro para o fim, quando já existe uma base navegável para testar.

Regras de execução:

- Uma etapa por commit pequeno na branch `feat/F01-foundation-events`.
- Não iniciar F02, F03, F04 ou F05 nesta wave.
- Não criar compra, gateway, check-in, painel ou cancelamento.
- `tickets` é criada como schema de fundação; nenhuma rota da F01 cria ingresso em produção. Fixtures de teste/contrato podem inserir linhas via SQL.
- Toda etapa atualiza ou executa os testes correspondentes; `./scripts/gates.sh` é rodado ao final de cada etapa que mexe em código.
- O contrato é a fonte de aceite. Se uma etapa exigir mudar uma rota, campo ou status, spec e contrato são atualizados antes da implementação.
- Nos comandos de verificação abaixo, use `podman compose` no lugar de `docker compose` quando o ambiente usar Podman; os scripts oficiais já fazem a detecção.

## 2. Etapas

### Etapa 1 — Scaffold TypeScript/Fastify

**Entrega**

- `package.json`, `tsconfig.json`, `vitest.config.ts` e estrutura `src/`.
- Fastify mínimo com `GET /health` e `GET /` placeholder.
- Scripts `dev`, `build`, `start`, `typecheck`, `test` e `gates`.
- `.nvmrc`/`engines` com Node LTS e `.gitignore`.

**Verificação**

```bash
npm ci
npm run typecheck
npm run build
npm start   # em terminal separado
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health   # 200
```

**Critérios:** base para AC-F01-01, AC-F01-12.

---

### Etapa 2 — Compose, Dockerfile e scripts oficiais

**Entrega**

- `Dockerfile` com Node LTS e build TypeScript.
- `compose.yml` com `db` (PostgreSQL 16) e `app`.
- `.env.example` com os valores da spec, incluindo `GATEWAY_DELAY_SCALE=1`.
- `scripts/up.sh`, `scripts/down.sh` e `scripts/gates.sh` com detecção `docker compose`/`podman compose`.
- Entrypoint do app: migrate + seed + start.

**Verificação**

```bash
./scripts/down.sh
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health/ready   # 200
./scripts/down.sh
curl -sS --max-time 2 -o /dev/null http://localhost:3000/health/ready           # falha de conexão
```

**Critérios:** AC-F01-01.

---

### Etapa 3 — Runner de migrations e schema base

**Entrega**

- Runner `migrations/` com advisory lock, `schema_migrations` e checksum.
- Migration `001_init.sql` com `users`, `sessions`, `partner_api_keys`, `events`, `tickets`, índices e constraints.
- Comando `npm run migrate`.
- Healthcheck de readiness consultando o banco e as migrations esperadas.

**Verificação**

```bash
./scripts/up.sh
docker compose exec -T db psql -U catraca -d catraca -Atc \
  "select table_name from information_schema.tables where table_schema='public' order by 1"
# events, partner_api_keys, schema_migrations, sessions, tickets, users

docker compose exec -T app npm run migrate
docker compose exec -T app npm run migrate
# segunda execução: nenhuma migration pendente
```

**Critérios:** AC-F01-12; base de R03.

---

### Etapa 4 — Seed idempotente

**Entrega**

- `seeds/seed.ts` (ou equivalente) com upserts das três contas e da chave de parceiro.
- Hash de senha com `scrypt`; hash SHA-256 da chave.
- Credenciais canônicas da spec.
- Execução automática no entrypoint e comando `npm run seed`.

**Verificação**

```bash
./scripts/up.sh
docker compose exec -T db psql -U catraca -d catraca -Atc \
  "select email, role from users where email like '%@catraca.local' order by email"
# 3 linhas: 2 organizers, 1 participant

docker compose exec -T app npm run seed
docker compose exec -T db psql -U catraca -d catraca -Atc \
  "select count(*) from users where email like '%@catraca.local'"   # 3
```

**Critérios:** AC-F01-02, AC-F01-11; insumo de XF-02.

---

### Etapa 5 — Senha, sessão e guards

**Entrega**

- Módulo de senha (`scrypt`, salt, formato versionado, verificação constante).
- Módulo de sessão (token aleatório, hash no banco, expiração, cookie, logout).
- Guards `requireUser`, `requireOrganizer`, `requireEventOwner`.
- Testes unitários de hash, sessão e guards.

**Verificação**

```bash
npm run typecheck
npm test -- --run
# testes de hash: senha correta aceita, senha errada rejeita, hash não é texto puro
# testes de sessão: expiração, token inválido, logout
```

**Critérios:** base de AC-F01-02, AC-F01-10 e R13.

---

### Etapa 6 — Rotas de autenticação e telas de login/cadastro

**Entrega**

- `GET/POST /auth/register`, `GET/POST /auth/login`, `POST /auth/logout`.
- Templates EJS de login e cadastro com erros por campo.
- Sessão criada no cadastro/login e destruída no logout.
- Normalização de e-mail, tratamento de duplicidade e credenciais inválidas.

**Verificação**

```bash
# login do organizador A retorna 303 e cookie
curl -sS -o /dev/null -w '%{http_code}\n' -c /tmp/f01-a.jar \
  -X POST http://localhost:3000/auth/login \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'email=organizador.a@catraca.local' \
  --data-urlencode 'password=catraca123'   # 303

# cadastro de participante retorna 303 e cria usuário
# credencial errada retorna 401; logout retorna 303
```

**Critérios:** AC-F01-02, AC-F01-10.

---

### Etapa 7 — Domínio e validação de eventos

**Entrega**

- Parser de data, lotação e preço.
- Validações de R01; status inicial `draft`.
- Rotas de criação/edição com transação de update.
- Testes unitários de todos os inputs inválidos e limites.

**Verificação**

```bash
npm test -- --run
# data passada rejeitada; data futura aceita
# capacity 0/1.5/texto rejeitados; 1 e 2 aceitos
# price 0/negativo/3 casas rejeitados; 100.00/100,00 aceitos
```

**Critérios:** AC-F01-03, AC-F01-04.

---

### Etapa 8 — Criação, listagem e página de gestão

**Entrega**

- `GET /organizer/events` filtrada pelo organizador.
- `GET /organizer/events/new`, `POST /organizer/events`.
- `GET /organizer/events/:id` com dados, formulário de edição e botão de publicação.
- `POST /organizer/events/:id` para edição.
- `POST /organizer/events/:id/publish` com update condicional.
- Templates EJS e navegação básica.

**Verificação**

```bash
# criar rascunho -> 303 para /organizer/events/evt_...
# GET da página -> 200 e contém nome/local/preço
# publicar -> 303; publicar de novo -> 409
# banco confirma status published
```

**Critérios:** AC-F01-03, AC-F01-04, AC-F01-05, AC-F01-06, R02.

---

### Etapa 9 — R13 e isolamento de organizador

**Entrega**

- Guard de dono em GET/POST/publish.
- Lista filtrada por `organizer_id`.
- 404 para evento inexistente ou de outro organizador, sem dados.
- 403 para participante; 303 para visitante.
- Testes de acesso com A, B, participante e visitante.

**Verificação**

```bash
# B autenticado não vê o evento de A na lista
# B em /organizer/events/<E1> recebe 404 e a página não contém nome/local de E1
# participante recebe 403; visitante é redirecionado ao login
```

**Critérios:** AC-F01-09, AC-F01-10, R13; lado F01 de XF-04.

---

### Etapa 10 — R03: piso de lotação e preço histórico

**Entrega**

- Update de evento com `SELECT ... FOR UPDATE` na linha do evento.
- Contagem de `tickets` com status `pending` e `confirmed` dentro da transação.
- Rejeição de capacidade abaixo do ocupado.
- Update de preço sem tocar em `tickets.price_paid_cents`.
- Testes de integração com fixtures de `tickets`.

**Verificação**

```bash
# evento com 2 ingressos pending/confirmed e lotação 2
# reduzir para 1 -> 422 e lotação continua 2
# aumentar para 3 -> 303 e banco confirma 3
# alterar preço de 100 para 150 -> tickets antigos continuam com price_paid_cents=10000
```

**Critérios:** AC-F01-07, AC-F01-08, R03; lado F01 de XF-01.

---

### Etapa 11 — Erros, bordas e segurança

**Entrega**

- Páginas 403/404/409/422/500.
- Rejeição de edição de evento cancelado (fixture de status da F05).
- Proteção contra open redirect no `next`.
- Escape de EJS, logs sem segredos, body limit e respostas sanitizadas.
- Testes de concorrência de publicação e de cadastro duplicado.

**Verificação**

```bash
# update de evento com status cancelled -> 409 e nome inalterado
# rota inexistente -> 404; método inválido -> 405
# next=https://evil.example é ignorado
# senha/hash não aparecem no HTML nem nos logs
```

**Critérios:** AC-F01-04, AC-F01-10, AC-F01-12; base de XF-06.

---

### Etapa 12 — Gates, contrato e evidências

**Entrega**

- `./scripts/gates.sh` verde em banco descartável.
- Execução completa de `contract.md` em clone limpo.
- Correções finais de documentação e README (endereços, credenciais, comandos).
- Relatório de avaliação ainda não produzido; a feature não é marcada como `done`.

**Verificação**

```bash
./scripts/down.sh
./scripts/up.sh
./scripts/gates.sh
# executar C01–C30 do contrato e salvar as saídas
```

**Critérios:** todos os AC-F01 e lados F01 dos XF.

---

### Etapa 13 — Handoff para avaliação independente

**Entrega**

- Branch `feat/F01-foundation-events` pronta para PR.
- `project-state.json` com status `in_progress` ou `implemented` (nunca `done` sem relatório).
- Lista de evidências do contrato anexada ao PR/descrição.
- Nenhum relatório editado; a avaliação será feita por outro agente, em contexto separado.

**Verificação**

```bash
git status
git log --oneline --max-count=10
# PR aberto; contrato e evidências apontados; gates verdes
```

**Critérios:** Definition of Done do `AGENTS.md` §8, exceto a avaliação independente, que é o próximo passo.

## 3. Ordem de testes por camada

| Camada | O que cobre | Quando roda |
|---|---|---|
| Unitário | Parsers, validações, hash, sessão, guards | A cada etapa; rápido, sem banco. |
| Integração | Migrations, seed, rotas, R13, R03 | Etapas 3–11; banco `catraca_test`. |
| Contrato | C01–C30, curl/SQL/HTTP | Etapa 12 e avaliação independente. |
| Regressão | Fluxo do avaliador na `main` | Após merge, no final da wave/projeto. |

## 4. Riscos de implementação

| Risco | Mitigação |
|---|---|
| App e banco demorarem a subir no primeiro build | `up.sh` espera `/health/ready` com timeout e imprime logs em falha. |
| Seed concorrente/duplicada | Upserts por e-mail/label + constraints únicas; advisory lock nas migrations. |
| Migração alterada após aplicação | Checksum em `schema_migrations`; falha explícita. |
| Perda de sessão ao reiniciar | Sessões no banco; volume preservado por `down.sh`. |
| R03 sem compras reais na F01 | Fixtures SQL de `tickets` cobrem a contagem; a F02 fará a prova de concorrência real. |
| Vazamento de evento alheio em 404 | Template 404 sem dados do evento; testes com nome/local de A. |
| Divergência entre README e seed | Constantes canônicas na spec/contrato e README atualizado na etapa 12. |
| Escopo invadindo F02/F05 | Revisão contra a seção “Fora desta feature” da spec antes de cada commit. |

## 5. Critérios de parada

- Todas as etapas 1–12 concluídas.
- `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh` verdes.
- Contrato C01–C30 executado com evidências.
- Nenhuma implementação de compra, check-in, painel ou cancelamento adicionada por engano.
- Feature pronta para avaliação independente; `project-state.json` atualizado sem declarar `done`.
