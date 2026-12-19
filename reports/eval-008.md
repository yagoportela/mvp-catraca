# Relatório de Avaliação Independente — eval-008

## Metadados

| Campo | Valor |
|---|---|
| Relatório | `reports/eval-008.md` |
| Feature | `F03-partner-api` |
| Wave | 3 |
| Data | 2026-12-19 |
| Commit avaliado | `437875fe0c8b97551cb72dba2a1a641ed639f4cb` |
| Ferramenta | GitHub Copilot (VS Code) — subagente independente em contexto separado |
| Modelo | deepseek-flash (custom endpoint do runtime) |
| Ambiente | Windows + WSL Ubuntu + Podman/Docker Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Avaliador | Subagente independente, em sessão/contexto separado do implementador |
| Contrato | `docs/features/F03-partner-api/contract.md` (C01–C21) |

## Resumo e veredito geral

**Veredito geral: APROVADO — 21/21 itens aprovados (C01–C21).**

A avaliação executou todos os itens C01–C21 do contrato da F03 contra o estado atual da `main` (`437875fe0c8b97551cb72dba2a1a641ed639f4cb`), o produto em execução em `http://localhost:3000`, a API em `http://localhost:3000/api/partner` e o banco `catraca`. Foram lidos `AGENTS.md`, `docs/brief.md`, `docs/prd.md` (F03 e critérios XF-02/XF-03/XF-09), `docs/features/F03-partner-api/spec.md`, `plan.md` e `contract.md`, `README.md`, `project-state.json` e o relatório anterior `reports/eval-003.md`. Todos os itens passaram.

Fixtures criados durante a avaliação (prefixo `EVAL008`):

- Eventos: `E1=evt_lJ27GcV0AfzQ`, `E2=evt_Ih7QZ__sa8t3`, `E3=evt_mZv1OdNZHtGc`, `E4=evt_j0cTVKwrulp3`, `E5=evt_zmXslEfwEb70`, `E6=evt_9Lbrh2X1MnS_`, `E7=evt_inhCBCMCVqgD`, `E8=evt_JnNA53oY-oVt`, `E9=evt_smOCaxB_morT`, `E10=evt_kjfm2n9IMzH4`.
- Ingressos principais: `T1=tkt_ZuOLANj8ukHK` (`CODE1=EB8ZSZC3`), `T5=tkt_kwdiy7FPIlE1`, `T6=tkt_2UMuBWtmfl36`, `T7=tkt_pggcSmQDv-y_`, `T10=tkt_Jl5NKWaXu_Ah`.

A suíte automatizada foi executada em um banco isolado `eval_008` (criado e removido ao final) para não colidir com outros avaliadores; `./scripts/gates.sh` não foi executado. O produto foi mantido no ar e os containers não foram reiniciados. Nenhum arquivo de código, configuração, documentação, README, `project-state.json` ou outro relatório foi alterado; apenas este relatório foi criado.

## Contexto de execução

- Commit verificado no início: `git rev-parse HEAD` → `437875fe0c8b97551cb72dba2a1a641ed639f4cb` (inicia por `437875f`, com `git log` mostrando `437875f fix: fail cross-feature tests when routes are missing and add CLAUDE.md pointer`).
- Containers ativos: `catraca-mvp-novo-app-1` (`Up`, `node dist/index.js`) e `catraca-mvp-novo-db-1` (`postgres:16-alpine`, `Up`).
- Helpers do contrato executados no WSL Ubuntu; as verificações JSON equivalentes às linhas `node -e` foram feitas com o Node.js do container `app` (`docker compose exec -T app node -e ...`), preservando as asserções do contrato.
- Datas dos eventos de teste no futuro (`2027-02-01T21:00` e `2027-02-10T21:00`).

---

## Itens do contrato

### C01 — Subida e API acessível — **APROVADO**

Comandos executados:

```bash
docker compose ps
curl -sS -o /dev/null -w 'health=%{http_code}\n' http://localhost:3000/health
curl -sS -o /dev/null -w 'ready=%{http_code}\n' http://localhost:3000/health/ready
curl -sS -o /tmp/eval008-events.json -w 'partner_events=%{http_code}\n' \
  -H "X-Api-Key: catraca-partner-key" http://localhost:3000/api/partner/events
```

Evidência:

```text
NAME                     IMAGE ...                                         SERVICE   STATUS
catraca-mvp-novo-app-1   docker.io/library/catraca-mvp-novo-app:latest     app       Up
catraca-mvp-novo-db-1    docker.io/library/postgres:16-alpine              db        Up
health=200
ready=200
partner_events=200
[{"id":"evt_SuWK-6PhWI-B","name":"E1 Catraca Fluxo","startsAt":"2027-01-15T21:00:00.000Z","priceCents":15000,"availableSeats":0}, ...]
```

App e PostgreSQL no ar; `/health`, `/health/ready` e `GET /api/partner/events` responderam `200` com JSON.

### C02 — Gates — **APROVADO**

Comandos executados (banco isolado `eval_008`, criado e removido ao final, sem `./scripts/gates.sh`):

```bash
docker compose exec -T db psql -U catraca -d postgres \
  -c 'DROP DATABASE IF EXISTS eval_008;' -c 'CREATE DATABASE eval_008;'
docker compose run --rm --no-deps \
  -e DATABASE_URL=postgres://catraca:catraca@db:5432/eval_008 \
  -e TEST_DATABASE_URL=postgres://catraca:catraca@db:5432/eval_008 \
  -e NODE_ENV=test -e GATEWAY_DELAY_SCALE=0.01 -e TEST_GATEWAY_DELAY_SCALE=0.01 \
  --entrypoint sh app -lc 'npm run typecheck && npm test'
echo "GATES_RC=$?"
docker compose exec -T db psql -U catraca -d postgres -c 'DROP DATABASE IF EXISTS eval_008;'
```

Evidência (trechos relevantes):

```text
> catraca@0.1.0 typecheck
> tsc --noEmit

> catraca@0.1.0 test
> vitest run

 ✓ tests/f02.integration.test.ts (16 tests)
 ✓ tests/f03.integration.test.ts (11 tests)
   ✓ F03 — integração (11)
     ✓ processa gateway rápido e lento pela API
     ✓ suporta 30 compras simultâneas em 5 vagas em duas rodadas
 ✓ tests/integration.test.ts (13 tests)
 ✓ tests/f05.integration.test.ts (7 tests)
 ✓ tests/f04.integration.test.ts (7 tests)
 ✓ tests/unit.test.ts (17 tests)
 ✓ tests/f03.unit.test.ts (6 tests)
 ✓ tests/f04.unit.test.ts (9 tests)
 ✓ tests/f02.unit.test.ts (6 tests)
 ✓ tests/f05.unit.test.ts (5 tests)

 Test Files  10 passed (10)
      Tests  97 passed (97)

GATES_RC=0
DROP DATABASE
```

Typecheck sem erros e 97 testes em 10 arquivos passaram (incluindo 11 de integração e 6 unitários da F03), com exit 0; o banco `eval_008` foi removido.

### C03 — 401 em todas as rotas (contrato fixo) — **APROVADO**

Comandos executados:

```bash
curl -sS -o /tmp/eval008-401-a.json -w 'a_status=%{http_code}\n' "$API_BASE/events"
curl -sS -o /tmp/eval008-401-b.json -w 'b_status=%{http_code}\n' -H 'X-Api-Key: chave-errada' "$API_BASE/events"
curl -sS -o /tmp/eval008-401-c.json -w 'c_status=%{http_code}\n' \
  -X POST "$API_BASE/events/evt_inexistente/purchases" \
  -H 'Content-Type: application/json' -d '{"x":1}'
curl -sS -o /tmp/eval008-401-d.json -w 'd_status=%{http_code}\n' "$API_BASE/tickets/tkt_inexistente"
grep -qF '{"error":"unauthorized"}' /tmp/eval008-401-<x>.json
```

Evidência:

```text
a_status=401
{"error":"unauthorized"}
b_status=401
{"error":"unauthorized"}
c_status=401
{"error":"unauthorized"}
d_status=401
{"error":"unauthorized"}
401-a exact unauthorized
401-b exact unauthorized
401-c exact unauthorized
401-d exact unauthorized
```

As três rotas responderam `401` com corpo exato `{"error":"unauthorized"}`; sem chave e com corpo inválido, a resposta foi `401` (chave verificada antes do corpo).

### C04 — Listagem publicada e campos (R02, R05) — **APROVADO**

Comandos executados:

```bash
login organizador.a@catraca.local "$JAR_A"   # 303
event_post /organizer/events "$JAR_A" "EVAL008 E1" "Teatro F03" "2027-02-10T21:00" 5 "100.00"
E1=$(PSQL "select id from events where name = 'EVAL008 E1';")
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/eval008-list-draft.json
publish_event "$E1"                           # 303
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/eval008-list-pub.json
# listkeys / checagem de campos e tipos via node no container app
# checagem dos rascunhos E2 e E4 na listagem
```

Evidência:

```text
login_A=303
303 http://localhost:3000/organizer/events/evt_lJ27GcV0AfzQ?created=1
E1=evt_lJ27GcV0AfzQ status=draft
publish=303
E1_listkeys=availableSeats,id,name,priceCents,startsAt
fields= 5 10000 2027-02-10T21:00:00.000Z number
evt_Ih7QZ__sa8t3 in_list=false
evt_j0cTVKwrulp3 in_list=false
```

O rascunho `E1` estava ausente da listagem antes de publicar; os rascunhos `E2` e `E4` também não aparecem. Após publicar, `E1` apareceu com exatamente os cinco campos, `availableSeats=5`, `priceCents=10000` (number) e `startsAt` ISO 8601.

### C05 — Compra pela API (R06) — **APROVADO**

Comandos executados:

```bash
STATUS=$(api_purchase "$E1" "ana@example.com" "4000000000000001" /tmp/eval008-buy1.json)
T1=$(jsonval /tmp/eval008-buy1.json ticketId)
CODE1=$(jsonval /tmp/eval008-buy1.json code)
jsonkeys /tmp/eval008-buy1.json
PSQL "select id,event_id,user_id is null,buyer_email,price_paid_cents,status from tickets where id = '$T1';"
```

Evidência:

```text
buy1_status=202
{"ticketId":"tkt_ZuOLANj8ukHK","code":"EB8ZSZC3","status":"pending"}
T1=tkt_ZuOLANj8ukHK CODE1=EB8ZSZC3 buy1_keys=code,status,ticketId
tkt_ZuOLANj8ukHK|evt_lJ27GcV0AfzQ|t|ana@example.com|10000|confirmed
```

A compra retornou `202` com campos exatos `code,status,ticketId` e `status: pending`. O ingresso no banco tem `user_id NULL` (`t`), `buyer_email=ana@example.com` e `price_paid_cents=10000`; o status `confirmed` na consulta SQL posterior reflete a transição do gateway após os 6 s (na resposta da compra era `pending`).

### C06 — Corpo inválido (contrato fixo) — **APROVADO**

Comandos executados: contagem `BEFORE`/`AFTER` de `tickets` de `E1`; quatro `api_purchase` (e-mail vazio, e-mail `email-invalido`, cartão `123`, cartão com 15 dígitos); `POST` com JSON malformado `{"buyerEmail":"ana@example.com"`; `POST` com array `[]`; verificação dos seis corpos.

Evidência:

```text
before=1
a=422 body={"error":"invalid_request"}
b=422 body={"error":"invalid_request"}
c=422 body={"error":"invalid_request"}
d=422 body={"error":"invalid_request"}
e_status=422
e_body={"error":"invalid_request"}
f_status=422
f_body={"error":"invalid_request"}
422-a exact invalid_request
422-b exact invalid_request
422-c exact invalid_request
422-d exact invalid_request
422-e exact invalid_request
422-f exact invalid_request
after=1
sem ticket novo
```

Todos os seis casos responderam `422` com corpo exato `{"error":"invalid_request"}`; a contagem de ingressos do evento não mudou.

### C07 — Evento indisponível (R02) — **APROVADO**

Comandos executados:

```bash
E2=$(create_event "EVAL008 E2" 2 "100.00")   # draft
api_purchase "$E2" "ana@example.com" "4000000000000001" /tmp/eval008-404-a.json
api_purchase "evt_inexistente_EVAL008" "ana@example.com" "4000000000000001" /tmp/eval008-404-b.json
grep -qF '{"error":"event_not_available"}' /tmp/eval008-404-a.json
grep -qF '{"error":"event_not_available"}' /tmp/eval008-404-b.json
PSQL "select count(*) from tickets where event_id = '$E2';"
```

Evidência:

```text
E2=evt_Ih7QZ__sa8t3 status=draft
draft_status=404 body={"error":"event_not_available"}
inexist_status=404 body={"error":"event_not_available"}
404-a exact event_not_available
404-b exact event_not_available
tickets_E2=0
```

Rascunho e ID inexistente responderam `404` com corpo exato `{"error":"event_not_available"}`; nenhum ingresso foi criado para `E2`.

### C08 — Esgotado (R07) — **APROVADO**

Comandos executados:

```bash
E3=$(create_event "EVAL008 E3" 1 "50.00")
publish_event "$E3"
api_purchase "$E3" "a@example.com" "4000000000000001" /tmp/eval008-sold1.json
sleep 6
api_purchase "$E3" "b@example.com" "4000000000000001" /tmp/eval008-sold2.json
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/eval008-list-sold.json
# checagem de availableSeats via node no container app
```

Evidência:

```text
E3=evt_mZv1OdNZHtGc publish=303
sold1_status=202 body={"ticketId":"tkt_6rNxaP0R8TEd","code":"SBTATZSF","status":"pending"}
sold2_status=409 body={"error":"sold_out"}
E3_availableSeats=0
```

A primeira compra retornou `202`; após 6 s a segunda retornou `409` com `{"error":"sold_out"}` e a listagem exibiu `availableSeats=0`.

### C09 — Precedência de erros — **APROVADO**

Comandos executados: POST sem chave com corpo inválido; `api_purchase` com corpo inválido e evento inexistente; criação de `E4` rascunho capacidade 1 e inserção de ingresso fixture `tkt_f03_draft_EVAL008`; compra em `E4`; compra em `E3` (publicado e lotado).

Evidência:

```text
order_401_status=401
body={"error":"unauthorized"}
order_422_status=422 body={"error":"invalid_request"}
E4=evt_j0cTVKwrulp3 status=draft
INSERT 0 1
E4_tickets_after_fixture=1
order_404_status=404 body={"error":"event_not_available"}
E4_tickets_after_404=1
order_409_status=409 body={"error":"sold_out"}
```

A ordem 401 → 422 → 404 → 409 foi respeitada; a compra recusada em `E4` não criou ingresso adicional.

### C10 — Consulta de ingresso (R08, R09) — **APROVADO**

Comandos executados:

```bash
sleep 6
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T1" -o /tmp/eval008-ticket1.json -w 'ticket1_status=%{http_code}\n'
jsonkeys /tmp/eval008-ticket1.json
# checagem de status, checkedIn e code via node no container app
```

Evidência:

```text
ticket1_status=200
{"ticketId":"tkt_ZuOLANj8ukHK","code":"EB8ZSZC3","eventId":"evt_lJ27GcV0AfzQ","status":"confirmed","checkedIn":false}
ticket1_keys=checkedIn,code,eventId,status,ticketId
ticket1_check=confirmed false EB8ZSZC3
```

Após o gateway, a consulta retornou `200` com exatamente os cinco campos, status `confirmed`, `checkedIn=false` e código igual ao da compra.

### C11 — Ingresso inexistente — **APROVADO**

Comandos executados:

```bash
curl -sS -o /tmp/eval008-ticket404.json -w 'ticket404_status=%{http_code}\n' \
  -H "X-Api-Key: $KEY" "$API_BASE/tickets/tkt_inexistente"
cat /tmp/eval008-ticket404.json
```

Evidência:

```text
ticket404_status=404
{"error":"ticket_not_found"}
```

Ingresso inexistente retornou `404` com corpo exato `{"error":"ticket_not_found"}`.

### C12 — 202 imediato e confirmação posterior (R06, R08) — **APROVADO**

Comandos executados:

```bash
E5=$(create_event "EVAL008 E5" 1 "90.00")
publish_event "$E5"
api_purchase "$E5" "e5@example.com" "4000000000000001" /tmp/eval008-fast.json
T5=$(jsonval /tmp/eval008-fast.json ticketId)
PSQL "select status from tickets where id = '$T5';"
sleep 6
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T5"   # status via node
```

Evidência:

```text
E5=evt_zmXslEfwEb70 publish=303
fast_status=202 body={"ticketId":"tkt_kwdiy7FPIlE1","code":"ARSZPCBD","status":"pending"}
elapsed_ms=142
T5=tkt_kwdiy7FPIlE1 immediate_sql_status=pending
T5_after_6s=confirmed
```

A compra respondeu `202` em 142 ms, com ingresso `pending` imediatamente no banco; após 6 s a consulta mostrou `confirmed`.

### C13 — Recusa libera vaga (R05, R08) — **APROVADO**

Comandos executados:

```bash
E6=$(create_event "EVAL008 E6" 1 "90.00")
publish_event "$E6"
api_purchase "$E6" "e6@example.com" "4000000000000002" /tmp/eval008-decline.json
T6=$(jsonval /tmp/eval008-decline.json ticketId)
sleep 6
# GET status do ticket e GET events -> availableSeats
```

Evidência:

```text
E6=evt_9Lbrh2X1MnS_ publish=303
decline_buy_status=202 body={"ticketId":"tkt_2UMuBWtmfl36","code":"L1VVTSID","status":"pending"}
T6=tkt_2UMuBWtmfl36 T6_after_6s=declined
E6_availableSeats=1
```

A compra com cartão `0002` retornou `202`; após 6 s o ingresso ficou `declined` e a disponibilidade voltou a `1`.

### C14 — Ingresso de qualquer canal — **APROVADO**

Comandos executados:

```bash
login participante@catraca.local "$JAR_P"   # 303
E7=$(create_event "EVAL008 E7" 2 "80.00")
publish_event "$E7"
purchase_web "$E7" 4000000000000001
T7=$(PSQL "select id from tickets where event_id = '$E7' \
            and user_id is not null order by created_at desc, id desc limit 1;")
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T7" -o /tmp/eval008-web-ticket.json -w 'web_ticket_status=%{http_code}\n'
# checagem ticketId === T7 e checkedIn via node no container app
```

Evidência:

```text
login_P=303
E7=evt_inhCBCMCVqgD publish=303
web_purchase=303 http://localhost:3000/tickets?purchased=tkt_pggcSmQDv-y_&status=pending
T7=tkt_pggcSmQDv-y_
web_ticket_status=200
{"ticketId":"tkt_pggcSmQDv-y_","code":"6LM34105","eventId":"evt_inhCBCMCVqgD","status":"pending","checkedIn":false}
web_ticket_check true false
```

A API consultou o ingresso comprado na vitrine, retornando `200` com o `ticketId` correspondente (`T7`) e `checkedIn=false` (status ainda `pending` porque o gateway acabara de ser acionado).

### C15 — Compra de parceiro não vira conta (R06, R09) — **APROVADO**

Comandos executados:

```bash
PSQL "select case when user_id is null then 'true' else 'false' end, buyer_email
      from tickets where id = '$T1';"
curl -sS -b "$JAR_P" "$BASE/tickets" -o /tmp/eval008-meus.html
grep -qF "$CODE1" /tmp/eval008-meus.html   # ausência esperada
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events"   # availableSeats de E1
```

Evidência:

```text
true|ana@example.com
meus_contains_code1=no (OK)
E1_availableSeats=4
```

O ingresso de parceiro tem `user_id NULL` e e-mail do comprador, não apareceu em “Meus ingressos” do participante e descontou uma vaga de `E1` (5 → 4).

### C16 — Rajada 30/5 pela API, duas rodadas (R07) — **APROVADO**

Comandos executados: criação e publicação de `E8` (capacidade 5) e rajada de 30 POSTs simultâneos (`xargs -P 30`) em `/api/partner/events/$E8/purchases` com `buyerEmail=carga{}@example.com` e cartão `4000000000000001`; `sleep 6`; SQL de status por evento; consulta de `availableSeats`; repetição em `E9` (outro evento novo, capacidade 5).

Evidência:

```text
E8=evt_JnNA53oY-oVt publish=303
      5 202
     25 409
E8_statuses=confirmed|5
E8_availableSeats=0
E9=evt_smOCaxB_morT publish=303
      5 202
     25 409
E9_statuses=confirmed|5
E9_availableSeats=0
```

Nas duas rodadas houve exatamente 5 respostas `202` e 25 respostas `409`; após 6 s, cada evento tinha 5 ingressos `confirmed` e `availableSeats=0`.

### C17 — Cancelamento fechado na API (R02, R11; lado F03 de XF-09) — **APROVADO**

Comandos executados:

```bash
E10=$(create_event "EVAL008 E10" 2 "70.00")
publish_event "$E10"
api_purchase "$E10" "cancel@example.com" "4000000000000001" /tmp/eval008-cancel.json
T10=$(jsonval /tmp/eval008-cancel.json ticketId)
sleep 6
PSQL "update events set status = 'cancelled', cancelled_at = now() where id = '$E10';"
PSQL "update tickets set status = 'refunded' where id = '$T10';"
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/eval008-list-cancel.json
# verificação de ausência de E10 no array
api_purchase "$E10" "x@example.com" "4000000000000001" /tmp/eval008-cancel-buy.json
grep -qF '{"error":"event_not_available"}' /tmp/eval008-cancel-buy.json
# GET status do ticket T10
```

Evidência:

```text
E10=evt_kjfm2n9IMzH4 publish=303
cancel_buy_status=202 body={"ticketId":"tkt_Jl5NKWaXu_Ah","code":"24TORJT5","status":"pending"}
T10=tkt_Jl5NKWaXu_Ah
T10_before_fixture=confirmed
UPDATE 1
UPDATE 1
cancelled_event_in_list=no (OK)
cancel_buy2_status=404 body={"error":"event_not_available"}
cancel_buy exact event_not_available
T10_after_fixture=refunded
```

Com o fixture de evento cancelado, o evento saiu da listagem, a compra retornou `404` `event_not_available` e o ingresso existente foi consultado como `refunded`.

### C18 — `checkedIn` reflete o check-in (F04) — **APROVADO**

Comandos executados:

```bash
PSQL "update tickets set checked_in_at = now() where id = '$T1';"
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T1"   # leitura via node
```

Evidência:

```text
UPDATE 1
T1_after_checkin=confirmed true boolean
```

O campo `checkedIn` passou a `true` (booleano) refletindo `checked_in_at`, mantendo o status `confirmed` sem inventar status novo.

### C19 — Campos, tipos e Content-Type — **APROVADO**

Comandos executados:

```bash
curl -sS -D /tmp/eval008-list.headers -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/eval008-list.json
grep -i '^content-type: application/json' /tmp/eval008-list.headers
# chaves e tipos do evento E1 na lista; chaves e code.length da compra; chaves e typeof checkedIn do ticket
```

Evidência:

```text
content-type: application/json; charset=utf-8
list_keys=availableSeats,id,name,priceCents,startsAt
types= number number true
buy1_keys=code,status,ticketId
buy1_status_code=pending 8
ticketkeys=checkedIn,code,eventId,status,ticketId
ticket_checkedIn_type=boolean
```

Content-Type JSON, campos exatos nas três respostas, tipos numéricos/booleanos corretos, `startsAt` parseável (`Date.parse` > 0) e código de 8 caracteres.

### C20 — Chave da seed e README — **APROVADO**

Comandos executados:

```bash
PSQL "select label, length(key_hash) from partner_api_keys where label = 'seed';"
PSQL "select label, length(key_hash), key_hash = 'catraca-partner-key' from partner_api_keys where label = 'seed';"
grep -F 'catraca-partner-key' README.md
grep -F 'X-Api-Key' README.md
```

Evidência:

```text
seed|64
seed|64|f
Chave do parceiro (`X-Api-Key`): `catraca-partner-key` (mesmo valor de `PARTNER_API_KEY` em `.env.example`). Não há chave real de pagamento; o gateway é simulado e assíncrono. ...
X-Api-Key: catraca-partner-key
```

A chave da seed está armazenada como hash de 64 caracteres (não em texto puro — `key_hash = 'catraca-partner-key'` é `f`) e está documentada no `README.md`, junto com o cabeçalho `X-Api-Key`.

### C21 — Rota desconhecida responde JSON — **APROVADO**

Comandos executados:

```bash
curl -sS -D /tmp/eval008-404.headers -o /tmp/eval008-404.json -w 'unknown_status=%{http_code}\n' \
  -H "X-Api-Key: $KEY" "$API_BASE/rota-inexistente"
grep -i '^content-type: application/json' /tmp/eval008-404.headers
cat /tmp/eval008-404.json
```

Evidência:

```text
unknown_status=404
content-type: application/json; charset=utf-8
{"error":"not_found"}
```

Rota desconhecida sob `/api/partner` respondeu `404` com Content-Type JSON e corpo exato `{"error":"not_found"}`, sem HTML.

---

## Conclusão

Todos os 21 itens do contrato `docs/features/F03-partner-api/contract.md` (C01–C21) foram verificados contra o produto real e o estado atual da `main` (`437875fe0c8b97551cb72dba2a1a641ed639f4cb`) e foram **APROVADOS**. A API de parceiros é um adaptador HTTP sobre o motor de compra existente: autenticação por `X-Api-Key` antes de qualquer validação, listagem apenas de eventos publicados e não cancelados com os cinco campos exatos, compra assíncrona `202 pending` que não cria conta e ocupa vaga, precedência de erros 401 → 422 → 404 → 409, consulta de ingressos de qualquer canal com `checkedIn` booleano, concorrência 30/5 com 5 aceites e 25 recusas em duas rodadas, e resposta JSON em todas as rotas e erros. Os gates (typecheck + 97 testes, incluindo os da F03) passaram em banco isolado. Nenhum item reprovado ou não verificado.

## Imutabilidade do relatório

Este relatório (`reports/eval-008.md`) é imutável após o commit que o criar. Não deve ser editado, renomeado nem receber `git commit --amend`. Qualquer correção ou reavaliação deve gerar um novo relatório numerado sequencialmente em `reports/eval-NNN.md`. A prova de que o arquivo aparece em exatamente um commit é:

```bash
git log --format="%h %ad" --date=iso -- reports/eval-008.md
```
