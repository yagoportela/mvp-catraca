# Relatório de Avaliação Independente — eval-003

## Metadados

| Campo | Valor |
|---|---|
| Relatório | `reports/eval-003.md` |
| Feature | `F03-partner-api` |
| Wave | 3 |
| Data | 2026-12-15 |
| Commit avaliado | `d47f89007c148e72469a1169647678b7f914f247` |
| Ferramenta | OpenCode |
| Modelo | DeepSeek V4.1 Flash 1214 |
| Ambiente | Ubuntu (WSL) + Docker/Podman Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Avaliador | Subagente independente, em sessão/contexto separado do implementador |
| Contrato | `docs/features/F03-partner-api/contract.md` (C01–C21) |

## Resumo e veredito geral

**Veredito geral: APROVADO — 21/21 itens aprovados (C01–C21).**

A avaliação executou todos os itens C01–C21 do contrato da F03 contra o produto em execução, a API em `http://localhost:3000/api/partner` e o banco `catraca`, usando um `RUN` único (`179737607124687`) para isolar os fixtures. Foram lidos `AGENTS.md`, `docs/prd.md`, `docs/features/F03-partner-api/contract.md`, `spec.md` e `plan.md`. Observação: `docs/brief.md` não existe neste checkout e não foi usado como fonte nem teve conteúdo inventado.

Identificadores criados durante a avaliação:

- Eventos: `E1=evt_6YdqM4fd217z`, `E2=evt_qxkYN4X_hOla`, `E3=evt_DUU7-3fs3iZT`, `E4=evt__chC87zyGUtv`, `E5=evt_NgmKNcTiN4hu`, `E6=evt_TbEYSKpDjEzg`, `E7=evt_EIUbES7XsDj5`, `E8=evt_LCkOG27jg2wn`, `E9=evt_oJHevLdsM1pR`, `E10=evt_gR4d_wl4TKf-`.
- Ingressos principais: `T1=tkt_qRhLqUh5lCzn` (`CODE1=P36EGDUH`), `T5=tkt_B16nGEz0JeU_`, `T6=tkt_EQwGDX5fqsBk`, `T7=tkt_Xt5016JSkFy5`, `T10=tkt_kvgL6AA2xc5c`.

Os gates C01, C02 e os fluxos de contrato passaram. O gateway simulado foi exercitado com `GATEWAY_DELAY_SCALE=1` e os sleeps reais de 6 s do contrato. O produto foi deixado no ar ao final. O WSL Ubuntu não tem o binário `node` instalado; os checks JSON equivalentes às linhas `node -e` do contrato foram executados com o Node.js do container `app` (`docker compose exec -T app node -e ...`, lendo os mesmos arquivos/streams via stdin), preservando as asserções do contrato. Nenhum arquivo de código, documentação, README, `project-state.json` ou outro relatório foi modificado; apenas este relatório foi criado.

---

## Itens do contrato

### C01 — Subida e API acessível — **APROVADO**

Comandos executados (no WSL Ubuntu, raiz do repositório):

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health/ready
curl -sS -o /tmp/f03-events.json -w '%{http_code}\n' \
  -H "X-Api-Key: catraca-partner-key" http://localhost:3000/api/partner/events
```

Evidência:

```text
up_exit=0
Catraca pronta: http://localhost:3000
health=200
health_ready=200
partner_events=200
[{"id":"evt_EXKRCKTVkGdu","name":"F01 E1 17973754901278 editado","startsAt":"2030-02-15T21:00:00.000Z","priceCents":12000,"availableSeats":3}, ...]
catraca-app-1  ... app  Up
catraca-db-1   ... db   Up  (postgres:16-alpine)
```

`./scripts/up.sh` retornou 0, o produto respondeu 200 em `/health` e `/health/ready`, e `GET /api/partner/events` com a chave da seed respondeu 200 com JSON.

### C02 — Gates — **APROVADO**

Comandos executados:

```bash
./scripts/gates.sh
echo "exit=$?"
```

Evidência (trechos relevantes da saída):

```text
> catraca@0.1.0 typecheck
> tsc --noEmit

> catraca@0.1.0 test
> vitest run

 ✓ tests/f03.integration.test.ts (11 tests)
   ✓ processa gateway rápido e lento pela API
 ✓ tests/f03.unit.test.ts (6 tests)

 Test Files  10 passed (10)
      Tests  97 passed (97)
Gates concluídos com sucesso.
gates_exit=0
```

Typecheck sem erros e todos os 97 testes em 10 arquivos passaram, incluindo os testes de F03 (11 de integração e 6 unitários), com exit 0.

### C03 — 401 em todas as rotas (contrato fixo) — **APROVADO**

Comandos executados:

```bash
curl -sS -o /tmp/f03-401-a.json -w '%{http_code}\n' "$API_BASE/events"
curl -sS -o /tmp/f03-401-b.json -w '%{http_code}\n' -H 'X-Api-Key: chave-errada' "$API_BASE/events"
curl -sS -o /tmp/f03-401-c.json -w '%{http_code}\n' \
  -X POST "$API_BASE/events/evt_inexistente/purchases" \
  -H 'Content-Type: application/json' -d '{"x":1}'
curl -sS -o /tmp/f03-401-d.json -w '%{http_code}\n' "$API_BASE/tickets/tkt_inexistente"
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
/tmp/f03-401-a.json: exact unauthorized
/tmp/f03-401-b.json: exact unauthorized
/tmp/f03-401-c.json: exact unauthorized
/tmp/f03-401-d.json: exact unauthorized
```

As três rotas responderam `401` com corpo exato `{"error":"unauthorized"}`; sem chave e com corpo inválido, a resposta foi `401` (chave verificada antes do corpo).

### C04 — Listagem publicada e campos (R02, R05) — **APROVADO**

Comandos executados:

```bash
login organizador.a@catraca.local "$JAR_A"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F03" "2030-07-10T20:00" 5 "100.00"
E1=$(PSQL "select id from events where name = '$E1_NAME';")
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-draft.json
# verificação de ausência de E1 no array
publish_event "$E1"
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-pub.json
listkeys /tmp/f03-list-pub.json "$E1"
# verificação de availableSeats, priceCents, startsAt e typeof
```

Evidência:

```text
login_A=303
event_post=303 http://localhost:3000/organizer/events/evt_6YdqM4fd217z?created=1
E1=evt_6YdqM4fd217z status=draft
draft_in_list=no (OK)
publish=303
E1_listkeys=availableSeats,id,name,priceCents,startsAt
E1_fields=5 10000 2030-07-10T20:00:00.000Z number
```

O rascunho ficou ausente da listagem; após publicar, apareceu com exatamente os cinco campos, `availableSeats=5`, `priceCents=10000` (number) e `startsAt` ISO 8601 parseável.

### C05 — Compra pela API (R06) — **APROVADO**

Comandos executados:

```bash
STATUS=$(api_purchase "$E1" "ana@example.com" "4000000000000001" /tmp/f03-buy1.json)
echo "$STATUS"
cat /tmp/f03-buy1.json
T1=$(jsonval /tmp/f03-buy1.json ticketId)
CODE1=$(jsonval /tmp/f03-buy1.json code)
jsonkeys /tmp/f03-buy1.json
PSQL "select status,
             case when user_id is null then 'true' else 'false' end,
             buyer_email,
             price_paid_cents
      from tickets where id = '$T1';"
```

Evidência:

```text
buy1_status=202
{"ticketId":"tkt_qRhLqUh5lCzn","code":"P36EGDUH","status":"pending"}
T1=tkt_qRhLqUh5lCzn CODE1=P36EGDUH buy1_keys=code,status,ticketId
T1_sql=pending|true|ana@example.com|10000
```

Compra aceita com `202`, campos exatos `code,status,ticketId`, ingresso `pending` com `user_id NULL`, `buyer_email=ana@example.com` e `price_paid_cents=10000`.

### C06 — Corpo inválido (contrato fixo) — **APROVADO**

Comandos executados: `BEFORE`/`AFTER` via SQL em `tickets` de `E1`; quatro chamadas `api_purchase` (e-mail vazio, e-mail `email-invalido`, cartão `123`, cartão com 15 dígitos); `POST` com JSON malformado `{"buyerEmail":"ana@example.com"`; `POST` com array `[]`; verificação de todos os seis corpos.

Evidência:

```text
before=1
a_status=422 body={"error":"invalid_request"}
b_status=422 body={"error":"invalid_request"}
c_status=422 body={"error":"invalid_request"}
d_status=422 body={"error":"invalid_request"}
e_status=422 body={"error":"invalid_request"}
f_status=422 body={"error":"invalid_request"}
/tmp/f03-422-a.json: exact invalid_request
/tmp/f03-422-b.json: exact invalid_request
/tmp/f03-422-c.json: exact invalid_request
/tmp/f03-422-d.json: exact invalid_request
/tmp/f03-422-e.json: exact invalid_request
/tmp/f03-422-f.json: exact invalid_request
after=1
sem ticket novo
```

Todos os seis casos responderam `422` com corpo exato `{"error":"invalid_request"}`; a contagem de ingressos do evento não mudou.

### C07 — Evento indisponível (R02) — **APROVADO**

Comandos executados:

```bash
E2_NAME="F03 E2 $RUN"
E2=$(create_event "$E2_NAME" 2 "100.00")
api_purchase "$E2" "ana@example.com" "4000000000000001" /tmp/f03-404-a.json
api_purchase "evt_inexistente_$RUN" "ana@example.com" "4000000000000001" /tmp/f03-404-b.json
grep -F '{"error":"event_not_available"}' /tmp/f03-404-a.json
grep -F '{"error":"event_not_available"}' /tmp/f03-404-b.json
PSQL "select count(*) from tickets where event_id = '$E2';"
```

Evidência:

```text
E2=evt_qxkYN4X_hOla status=draft
draft_status=404 body={"error":"event_not_available"}
inexist_status=404 body={"error":"event_not_available"}
{"error":"event_not_available"}
a exact event_not_available
{"error":"event_not_available"}
b exact event_not_available
tickets_E2=0
```

Rascunho e ID inexistente responderam `404` com corpo exato `{"error":"event_not_available"}`; nenhum ingresso foi criado para `E2`.

### C08 — Esgotado (R07) — **APROVADO**

Comandos executados:

```bash
E3_NAME="F03 E3 $RUN"
E3=$(create_event "$E3_NAME" 1 "50.00")
publish_event "$E3"
api_purchase "$E3" "a@example.com" "4000000000000001" /tmp/f03-sold1.json
sleep 6
STATUS=$(api_purchase "$E3" "b@example.com" "4000000000000001" /tmp/f03-sold2.json)
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-sold.json
# verificação de availableSeats
```

Evidência:

```text
E3=evt_DUU7-3fs3iZT publish=303
sold1_status=202 body={"ticketId":"tkt_q-7TPi5jlr8g","code":"F8495HD4","status":"pending"}
sold2_status=409 body={"error":"sold_out"}
E3_availableSeats=0
```

A primeira compra retornou `202`; após 6 s a segunda retornou `409` com `{"error":"sold_out"}` e a listagem exibiu `availableSeats=0`.

### C09 — Precedência de erros — **APROVADO**

Comandos executados: POST sem chave com corpo inválido; `api_purchase` com corpo inválido e evento inexistente; criação de `E4` rascunho capacidade 1 e inserção de ingresso fixture `tkt_f03_draft_${RUN}`; compra em `E4`; compra em `E3` (publicado e lotado).

Evidência:

```text
order_401_status=401 body={"error":"unauthorized"}
order_422_status=422 body={"error":"invalid_request"}
E4=evt__chC87zyGUtv
INSERT 0 1
E4_tickets_after_fixture=1
order_404_status=404 body={"error":"event_not_available"}
order_409_status=409 body={"error":"sold_out"}
E4_tickets_after_404=1
```

A ordem 401 → 422 → 404 → 409 foi respeitada; a compra recusada em `E4` não criou ingresso adicional.

### C10 — Consulta de ingresso (R08, R09) — **APROVADO**

Comandos executados:

```bash
sleep 6
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T1" -o /tmp/f03-ticket1.json -w '%{http_code}\n'
cat /tmp/f03-ticket1.json
jsonkeys /tmp/f03-ticket1.json
# verificação de status, checkedIn e code
```

Evidência:

```text
ticket1_status=200
{"ticketId":"tkt_qRhLqUh5lCzn","code":"P36EGDUH","eventId":"evt_6YdqM4fd217z","status":"confirmed","checkedIn":false}
ticket1_keys=checkedIn,code,eventId,status,ticketId
ticket1_check=confirmed false P36EGDUH
expected_code=P36EGDUH
```

Após o gateway, a consulta retornou `200` com exatamente os cinco campos, status `confirmed`, `checkedIn` false e código igual ao da compra.

### C11 — Ingresso inexistente — **APROVADO**

Comandos executados:

```bash
curl -sS -o /tmp/f03-ticket404.json -w '%{http_code}\n' \
  -H "X-Api-Key: $KEY" "$API_BASE/tickets/tkt_inexistente"
cat /tmp/f03-ticket404.json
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
E5_NAME="F03 E5 $RUN"
E5=$(create_event "$E5_NAME" 1 "90.00")
publish_event "$E5"
api_purchase "$E5" "e5@example.com" "4000000000000001" /tmp/f03-fast.json
T5=$(jsonval /tmp/f03-fast.json ticketId)
PSQL "select status from tickets where id = '$T5';"
sleep 6
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T5" | # status
```

Evidência:

```text
E5=evt_NgmKNcTiN4hu publish=303
fast_status=202 elapsed_ms=142 body={"ticketId":"tkt_B16nGEz0JeU_","code":"GSSHIF8J","status":"pending"}
T5=tkt_B16nGEz0JeU_ immediate_sql_status=pending
T5_after_6s=confirmed
```

A compra respondeu `202` em 142 ms, com ingresso `pending` imediatamente no banco; após 6 s a consulta mostrou `confirmed`.

### C13 — Recusa libera vaga (R05, R08) — **APROVADO**

Comandos executados:

```bash
E6_NAME="F03 E6 $RUN"
E6=$(create_event "$E6_NAME" 1 "90.00")
publish_event "$E6"
api_purchase "$E6" "e6@example.com" "4000000000000002" /tmp/f03-decline.json
T6=$(jsonval /tmp/f03-decline.json ticketId)
sleep 6
# GET status do ticket e GET events -> availableSeats
```

Evidência:

```text
E6=evt_TbEYSKpDjEzg publish=303
decline_buy_status=202 body={"ticketId":"tkt_EQwGDX5fqsBk","code":"ELQ1BB3X","status":"pending"}
T6=tkt_EQwGDX5fqsBk
T6_after_6s=declined
E6_availableSeats=1
```

A compra com cartão `0002` retornou `202`; após 6 s o ingresso ficou `declined` e a disponibilidade voltou a `1`.

### C14 — Ingresso de qualquer canal — **APROVADO**

Comandos executados:

```bash
login participante@catraca.local "$JAR_P"
E7_NAME="F03 E7 $RUN"
E7=$(create_event "$E7_NAME" 2 "80.00")
publish_event "$E7"
purchase_web "$E7" 4000000000000001
T7=$(PSQL "select id from tickets where event_id = '$E7'
            and user_id is not null order by created_at desc, id desc limit 1;")
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T7" -o /tmp/f03-web-ticket.json -w '%{http_code}\n'
# verificação ticketId === T7 e checkedIn
```

Evidência:

```text
login_P=303
E7=evt_EIUbES7XsDj5 publish=303
web_purchase=303 http://localhost:3000/tickets?purchased=tkt_Xt5016JSkFy5&status=pending
T7=tkt_Xt5016JSkFy5
web_ticket_status=200
{"ticketId":"tkt_Xt5016JSkFy5","code":"M9LSPYVG","eventId":"evt_EIUbES7XsDj5","status":"pending","checkedIn":false}
web_ticket_check=true false
```

A API consultou o ingresso comprado na vitrine, retornando `200` com o `ticketId` correspondente e `checkedIn=false` (o status ainda era `pending` porque o gateway acabara de ser acionado).

### C15 — Compra de parceiro não vira conta (R06, R09) — **APROVADO**

Comandos executados:

```bash
PSQL "select case when user_id is null then 'true' else 'false' end,
             buyer_email
      from tickets where id = '$T1';"
curl -sS -b "$JAR_P" "$BASE/tickets" -o /tmp/f03-meus.html
# verificação de ausência de CODE1 em /tickets
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-partner.json
# verificação de availableSeats de E1
```

Evidência:

```text
T1_sql_identity=true|ana@example.com
meus_contains_code1=no (OK)
E1_availableSeats=4
```

O ingresso de parceiro tem `user_id NULL` e e-mail do comprador, não apareceu em “Meus ingressos” do participante e descontou uma vaga de `E1` (5 → 4).

### C16 — Rajada 30/5 pela API, duas rodadas (R07) — **APROVADO**

Comandos executados: criação e publicação de `E8` (capacidade 5) e rajada de 30 POSTs simultâneos (`xargs -P 30`) em `/api/partner/events/$E8/purchases` com `buyerEmail=carga{}@example.com` e cartão `4000000000000001`; `sleep 6`; SQL de status por evento; GET events para `availableSeats`; repetição em `E9` (outro evento novo, capacidade 5).

Evidência:

```text
E8=evt_LCkOG27jg2wn publish=303
      5 202
     25 409
E8_statuses=confirmed|5;
E8_availableSeats=0
E9=evt_oJHevLdsM1pR publish=303
      5 202
     25 409
E9_statuses=confirmed|5;
E9_availableSeats=0
```

Nas duas rodadas houve exatamente 5 respostas `202` e 25 respostas `409`; após 6 s, cada evento tinha 5 ingressos `confirmed` e `availableSeats=0`.

### C17 — Cancelamento fechado na API (R02, R11; lado F03 de XF-09) — **APROVADO**

Comandos executados:

```bash
E10_NAME="F03 E10 $RUN"
E10=$(create_event "$E10_NAME" 2 "70.00")
publish_event "$E10"
api_purchase "$E10" "cancel@example.com" "4000000000000001" /tmp/f03-cancel.json
T10=$(jsonval /tmp/f03-cancel.json ticketId)
sleep 6
PSQL "update events set status = 'cancelled', cancelled_at = now() where id = '$E10';"
PSQL "update tickets set status = 'refunded' where id = '$T10';"
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-cancel.json
# verificação de ausência de E10 no array
api_purchase "$E10" "x@example.com" "4000000000000001" /tmp/f03-cancel-buy.json
grep -F '{"error":"event_not_available"}' /tmp/f03-cancel-buy.json
# GET status do ticket T10
```

Evidência:

```text
E10=evt_gR4d_wl4TKf- publish=303
cancel_buy_status=202 body={"ticketId":"tkt_kvgL6AA2xc5c","code":"FDDCDLVS","status":"pending"}
T10=tkt_kvgL6AA2xc5c
T10_before_fixture=confirmed
UPDATE 1
UPDATE 1
cancelled_event_in_list=no (OK)
cancel_buy2_status=404 body={"error":"event_not_available"}
{"error":"event_not_available"}
cancel_buy exact event_not_available
T10_after_fixture=refunded
```

Com o fixture de evento cancelado, o evento saiu da listagem, a compra retornou `404` `event_not_available` e o ingresso existente foi consultado como `refunded`.

### C18 — `checkedIn` reflete o check-in (F04) — **APROVADO**

Comandos executados:

```bash
PSQL "update tickets set checked_in_at = now() where id = '$T1';"
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T1" | # status e checkedIn
```

Evidência:

```text
UPDATE 1
T1_after_checkin_fixture=confirmed true
```

O campo `checkedIn` passou a `true` (booleano) refletindo `checked_in_at`, mantendo o status `confirmed` sem inventar status novo.

### C19 — Campos, tipos e Content-Type — **APROVADO**

Comandos executados:

```bash
curl -sS -D /tmp/f03-list.headers -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list.json
grep -i '^content-type: application/json' /tmp/f03-list.headers
# verificação de chaves do primeiro evento e tipos priceCents/availableSeats/Date.parse(startsAt)
jsonkeys /tmp/f03-buy1.json
# verificação de status e code.length
jsonkeys /tmp/f03-ticket1.json
# verificação de typeof checkedIn
```

Evidência:

```text
content-type: application/json; charset=utf-8
availableSeats,id,name,priceCents,startsAt
number number true
buy1_keys=code,status,ticketId
buy1_status_code=pending 8
ticket1_keys=checkedIn,code,eventId,status,ticketId
ticket1_checkedIn_type=boolean
```

Content-Type JSON, campos exatos nas três respostas, tipos numéricos/booleanos corretos, `startsAt` parseável e código de 8 caracteres.

### C20 — Chave da seed e README — **APROVADO**

Comandos executados:

```bash
PSQL "select label, length(key_hash) from partner_api_keys where label = 'seed';"
PSQL "select key_hash from partner_api_keys where label = 'seed';"
PSQL "select label, length(key_hash), key_hash = 'catraca-partner-key' from partner_api_keys where label = 'seed';"
grep -F 'catraca-partner-key' README.md
grep -F 'X-Api-Key' README.md
```

Evidência:

```text
seed_key=seed|64
seed_hash=b839be8476ac526d3c670c60b171a3795e848feae3e4da82493bb068e9e81074
seed_plaintext_check=seed|64|f
Chave do parceiro (`X-Api-Key`): `catraca-partner-key` (mesmo valor de `PARTNER_API_KEY` em `.env.example`). Não há chave real de pagamento; o gateway é simulado e assíncrono. ...
X-Api-Key: catraca-partner-key
```

A chave da seed está armazenada como hash de 64 caracteres (não em texto puro) e está documentada no `README.md`, junto com o cabeçalho `X-Api-Key`.

### C21 — Rota desconhecida responde JSON — **APROVADO**

Comandos executados:

```bash
curl -sS -D /tmp/f03-404.headers -o /tmp/f03-404.json -w '%{http_code}\n' \
  -H "X-Api-Key: $KEY" "$API_BASE/rota-inexistente"
grep -i '^content-type: application/json' /tmp/f03-404.headers
cat /tmp/f03-404.json
```

Evidência:

```text
unknown_status=404
content-type: application/json; charset=utf-8
{"error":"not_found"}
```

Rota desconhecida sob `/api/partner` respondeu `404` com Content-Type JSON e corpo exato `{"error":"not_found"}`, sem HTML.

---

## Imutabilidade do relatório

Este relatório (`reports/eval-003.md`) é imutável após o commit que o criar. Não deve ser editado, renomeado nem receber `git commit --amend`. Qualquer correção ou reavaliação deve gerar um novo relatório numerado sequencialmente em `reports/eval-NNN.md`.
