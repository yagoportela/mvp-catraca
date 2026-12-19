# Avaliação Independente — F05-event-cancellation

## Metadados

| Campo | Valor |
|---|---|
| Feature | `F05-event-cancellation` |
| Wave | 3 |
| Data | 2026-12-19 |
| Commit avaliado | `437875fe0c8b97551cb72dba2a1a641ed639f4cb` |
| Ferramenta | GitHub Copilot (VS Code) — subagente independente em contexto separado |
| Modelo | deepseek-flash (custom endpoint do runtime) |
| Ambiente | Windows + WSL Ubuntu + Podman/Docker Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Contrato | `docs/features/F05-event-cancellation/contract.md` (C01–C14) |
| Execução | `RUN=eval0101797685184`, `S=c917df6f` (E1=`evt_hnRlgt5cr277`, E2=`evt_656sBq1V1SYT`, E3=`evt_O0zs3b5IRsQP`, E4=`evt_0UWGFxn2Spyb`, E5=`evt_xSRANlcVTnUV`, E6=`evt_1dUjWAETpK6_`, T4=`tkt_sRNEG_jCKvqp`, T5=`tkt_omPPuSdiMTm8`) |

## Resumo e veredito geral

**Veredito geral: APROVADO.**

Todos os itens C01–C14 do contrato da F05 foram verificados contra o produto real em execução na `main` (commit `437875f`, com F03 e F04 integradas) e passaram. O cancelamento é exclusivo do organizador dono, restrito a eventos `published`, irreversível e idempotente; as transições em massa (`confirmed` → `refunded`, `pending` → `cancelled`) ocorreram em ~1 s, preservando `declined`/`cancelled`/`refunded` e o check-in histórico; callbacks tardios após 45 s e a corrida com aprovação nunca deixaram ingresso `confirmed` em evento cancelado; vitrine, API de parceiros, check-in e painel refletiram corretamente o estado cancelado. Nenhum item foi reprovado.

## Contexto de execução

- HEAD verificado com `git rev-parse HEAD` = `437875fe0c8b97551cb72dba2a1a641ed639f4cb` (inicia por `437875f`), com `b67096a` (PR #3 F05), `abf512e` (PR #2 F04) e `2d85c21` (PR #1 F03) já na `main`.
- O produto já estava no ar (`docker compose ps`: `catraca-mvp-novo-app-1` e `catraca-mvp-novo-db-1` ativos); os containers não foram parados nem reiniciados e `./scripts/up.sh` não foi reexecutado para não interferir em avaliações paralelas. `/health` e `/health/ready` responderam `200`.
- Os itens C01–C14 foram executados via WSL Ubuntu em `http://localhost:3000`, com `API_BASE=http://localhost:3000/api/partner`, `KEY=catraca-partner-key`, cookie jars distintos para organizador A, organizador B e participante, e `PSQL() { docker compose exec -T db psql -U catraca -d catraca -Atc "$1"; }`.
- Fixtures identificadas com prefixo `eval010`/`EVAL010` (`RUN=eval0101797685184`). O app em execução manteve `GATEWAY_DELAY_SCALE=1`; os sleeps reais de 45 s (C06) e 6 s (C07) foram respeitados.
- Por instrução de isolamento, C02 não executou `./scripts/gates.sh` (banco compartilhado `catraca_test`). Em vez disso, a suíte rodou em banco descartável próprio `eval_010` com `docker compose run --rm --no-deps -e DATABASE_URL=postgres://catraca:catraca@db:5432/eval_010 -e TEST_DATABASE_URL=postgres://catraca:catraca@db:5432/eval_010 -e NODE_ENV=test -e GATEWAY_DELAY_SCALE=0.01 -e TEST_GATEWAY_DELAY_SCALE=0.01 --entrypoint sh app -lc 'npm run typecheck && npm test'`, e o banco `eval_010` foi removido ao final (`DROP DATABASE`).

---

## C01 — Subida

**Veredito: APROVADO**

Comandos:

```bash
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/health
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/health/ready
# POST /auth/login para organizador A, organizador B e participante da seed
```

Evidência:

- Produto ativo em `http://localhost:3000` (`catraca-mvp-novo-app-1` e `catraca-mvp-novo-db-1` Up, PostgreSQL 16).
- `health=200`; `ready=200`.
- Logins: `organizador.a@catraca.local` → `303`; `organizador.b@catraca.local` → `303`; `participante@catraca.local` → `303`.

## C02 — Gates

**Veredito: APROVADO**

Comandos:

```bash
docker compose exec -T db psql -U catraca -d catraca -Atc 'CREATE DATABASE eval_010;'
docker compose run --rm --no-deps \
  -e DATABASE_URL=postgres://catraca:catraca@db:5432/eval_010 \
  -e TEST_DATABASE_URL=postgres://catraca:catraca@db:5432/eval_010 \
  -e NODE_ENV=test -e GATEWAY_DELAY_SCALE=0.01 -e TEST_GATEWAY_DELAY_SCALE=0.01 \
  --entrypoint sh app -lc 'npm run typecheck && npm test'
docker compose exec -T db psql -U catraca -d catraca -Atc 'DROP DATABASE IF EXISTS eval_010;'
```

Evidência:

- `npm run typecheck` (`tsc --noEmit`) concluiu sem erros.
- `vitest run`: `Test Files 10 passed (10)`, `Tests 97 passed (97)` em `eval_010`.
- Suíte da F05 presente e verde: `tests/f05.integration.test.ts (7 tests)` — incluindo `bloqueia callbacks tardios e nunca deixa confirmed após cancelar` e `serializa compras concorrentes com o cancelamento` — e `tests/f05.unit.test.ts (5 tests)`.
- Também verdes: `tests/f02.integration.test.ts (16)`, `tests/f03.integration.test.ts (11)`, `tests/integration.test.ts (13)`, `tests/f04.integration.test.ts (7)`, `tests/unit.test.ts (17)`, `tests/f03.unit.test.ts (6)`, `tests/f04.unit.test.ts (9)`, `tests/f02.unit.test.ts (6)`.
- Comando concluído com exit `0`; `eval_010` removido em seguida (`DROP DATABASE`).

## C03 — Cancelar publicado, irreversível e read-only (R11, R13; XF-06)

**Veredito: APROVADO**

Comandos:

```bash
E1_NAME="EVAL010 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F05" "2030-09-10T20:00" 5 "100.00"
E1=$(PSQL "select id from events where name = '$E1_NAME';")
publish_event "$E1"
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o "$WORK/f05-before.html" -w '%{http_code}'
grep -cF 'Cancelar evento' "$WORK/f05-before.html"
grep -cF '/cancel' "$WORK/f05-before.html"
cancel_event "$E1"
PSQL "select status, (cancelled_at is not null) from events where id = '$E1';"
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o "$WORK/f05-after.html" -w '%{http_code}'
grep -cF 'Cancelar evento' "$WORK/f05-after.html"
grep -cF 'name="name"' "$WORK/f05-after.html"
grep -cF '/publish' "$WORK/f05-after.html"
PSQL "select status from events where id = '$E1';"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_A" -X POST "$BASE/organizer/events/$E1/publish"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_A" -X POST "$BASE/organizer/events/$E1" --data-urlencode 'name=HACK' ...
PSQL "select name, status from events where id = '$E1';"
```

Evidência:

- E1=`evt_hnRlgt5cr277`: criação `303 ...?created=1`, status inicial `draft`; publicação `303`.
- Página antes do cancelamento: HTTP `200`; `grep -cF 'Cancelar evento'` = `1`; `grep -cF '/cancel'` = `1`; confirmação presente (`Esta ação é irreversível`).
- Cancelamento: `303 http://localhost:3000/organizer/events/evt_hnRlgt5cr277?cancelled=1`.
- SQL do evento: `cancelled|t` (`status=cancelled`, `cancelled_at` preenchido).
- Página depois: HTTP `200`; `Cancelar evento` = `0`; `name="name"` = `0`; `/publish` = `0`; `/cancel` = `0`; mensagem de cancelado presente (`after_readonly_msgs=3`, incluindo `<p><strong>Evento cancelado</strong></p>`).
- SQL do evento após a página: `cancelled`.
- Ações diretas após cancelar: `POST /publish` → `409`; `POST /organizer/events/evt_hnRlgt5cr277` (edição) → `409`; SQL final `EVAL010 E1 eval0101797685184|cancelled` (nome e status inalterados).

## C04 — Rascunho não é cancelável (R11)

**Veredito: APROVADO**

Comandos:

```bash
E2_NAME="EVAL010 E2 $RUN"
E2=$(create_event "$E2_NAME" 3 "40.00")
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E2" | grep -cF 'Cancelar evento'
curl -sS -o "$WORK/f05-c04-draft.html" -w '%{http_code}' -b "$JAR_A" -X POST "$BASE/organizer/events/$E2/cancel"
grep -oF 'Evento não publicado' "$WORK/f05-c04-draft.html"
PSQL "select status, (cancelled_at is not null) from events where id = '$E2';"
```

Evidência:

- E2=`evt_656sBq1V1SYT`, status inicial `draft`; página de rascunho sem botão `Cancelar evento` (`grep` = `0`).
- `POST /organizer/events/evt_656sBq1V1SYT/cancel` → `409`; corpo contém `Evento não publicado`.
- SQL após a tentativa: `draft|f` (status inalterado, `cancelled_at` nulo).

## C05 — Transições em massa (R11)

**Veredito: APROVADO**

Comandos:

```bash
E3_NAME="EVAL010 E3 $RUN"
E3=$(create_event "$E3_NAME" 10 "50.00")
publish_event "$E3"
P_ID=$(PSQL "select id from users where email = 'participante@catraca.local';")
# INSERT das 7 fixtures de tickets (confirmed com e sem check-in de vitrine/parceiro,
# pending vitrine/parceiro, declined, cancelled, refunded) com códigos A1..A7 + S
PSQL "select status || '|' || count(*) from tickets where event_id = '$E3' group by status order by status;"
cancel_event "$E3"
sleep 1
PSQL "select status || '|' || count(*) from tickets where event_id = '$E3' group by status order by status;"
PSQL "select count(*) from tickets where event_id = '$E3' and status = 'confirmed';"
PSQL "select count(*) from tickets where event_id = '$E3';"
PSQL "select status, (checked_in_at is not null) from tickets where event_id = '$E3' and code = 'A2c917df6f';"
```

Evidência:

- E3=`evt_O0zs3b5IRsQP` publicado (`303`); `P_ID=usr_seed_participant`; códigos `A1c917df6f`..`A7c917df6f`.
- Antes do cancelamento:
  ```text
  cancelled|1
  confirmed|2
  declined|1
  pending|2
  refunded|1
  ```
- Cancelamento: `303 http://localhost:3000/organizer/events/evt_O0zs3b5IRsQP?cancelled=1`; tempo medido até a leitura após `sleep 1` = `1052 ms` (muito abaixo de 10 s).
- Depois do cancelamento:
  ```text
  cancelled|3
  declined|1
  refunded|3
  ```
- `confirmed_after=0`; `total_tickets=7` (nenhum ingresso deletado; `declined` inalterado).
- Ingresso confirmado com check-in histórico (`A2c917df6f`) ficou `refunded|t` (transicionado mantendo `checked_in_at`).

## C06 — Callback tardio de gateway (R11)

**Veredito: APROVADO**

Comandos:

```bash
E4_NAME="EVAL010 E4 $RUN"
E4=$(create_event "$E4_NAME" 1 "90.00")
publish_event "$E4"
purchase_web "$E4" 4000000000000003
T4=$(PSQL "select id from tickets where event_id = '$E4' order by created_at desc, id desc limit 1;")
PSQL "select status from tickets where id = '$T4';"
cancel_event "$E4"
sleep 45
PSQL "select status from tickets where id = '$T4';"
PSQL "select count(*) from tickets where event_id = '$E4' and status = 'confirmed';"
PSQL "select status from events where id = '$E4';"
```

Evidência:

- E4=`evt_0UWGFxn2Spyb` publicado (`303`).
- Compra na vitrine com cartão lento `4000000000000003`: `303 .../tickets?purchased=tkt_sRNEG_jCKvqp&status=pending`; T4=`tkt_sRNEG_jCKvqp`; status antes do cancelamento `pending`.
- Cancelamento de E4: `303 .../evt_0UWGFxn2Spyb?cancelled=1`; status de T4 logo após cancelar: `cancelled`.
- Aguardados 45 s reais (faixa do `0003`: 30–40 s): `T4_after_45s=cancelled`; `E4_confirmed=0`; `E4_status=cancelled`.
- O callback lento de aprovação não alterou o ingresso cancelado.

## C07 — Corrida aprovação × cancelamento (R11)

**Veredito: APROVADO**

Comandos:

```bash
E5_NAME="EVAL010 E5 $RUN"
E5=$(create_event "$E5_NAME" 1 "90.00")
publish_event "$E5"
purchase_web "$E5" 4000000000000001
T5=$(PSQL "select id from tickets where event_id = '$E5' order by created_at desc, id desc limit 1;")
cancel_event "$E5"
sleep 6
T5_STATUS=$(PSQL "select status from tickets where id = '$T5';")
PSQL "select count(*) from tickets where event_id = '$E5' and status = 'confirmed';"
PSQL "select status from events where id = '$E5';"
```

Evidência:

- E5=`evt_xSRANlcVTnUV` publicado (`303`); compra com `4000000000000001` → `303 .../tickets?purchased=tkt_omPPuSdiMTm8&status=pending`; T5=`tkt_omPPuSdiMTm8`; status antes do cancelamento `pending`.
- Cancelamento de E5: `303 .../evt_xSRANlcVTnUV?cancelled=1`; status de T5 logo após cancelar: `cancelled`.
- Após `sleep 6`: `T5_status_after_6s=cancelled`; `estado_terminal_correto`; `E5_confirmed=0`; `E5_status=cancelled`.
- Resultado final terminal (`cancelled`), nunca `confirmed` em evento cancelado.

## C08 — Vitrine após cancelamento (R02, R11)

**Veredito: APROVADO**

Comandos:

```bash
curl -sS "$BASE/" -o "$WORK/f05-home.html"
grep -cF "data-event-id=\"$E1\"" "$WORK/f05-home.html"
curl -sS -o /dev/null -w '%{http_code}' "$BASE/events/$E1"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_P" -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' --data-urlencode 'cardNumber=4000000000000001'
```

Evidência:

- `data-event-id="evt_hnRlgt5cr277"` na vitrine: `home_e1_count=0` (evento ausente).
- `GET /events/evt_hnRlgt5cr277` → `404`.
- `POST /events/evt_hnRlgt5cr277/purchase` (participante autenticado, cartão válido) → `404`.

## C09 — API de parceiros após cancelamento (R02, R11; XF-09)

**Veredito: APROVADO**

Comandos:

```bash
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o "$WORK/f05-api-list.json"
docker compose exec -T app node -e 'const a=JSON.parse(require("fs").readFileSync(0,"utf8"));const id=process.argv[1];console.log("events_count="+a.length,"contains_E1="+a.some(e=>e.id===id))' "$E1" < "$WORK/f05-api-list.json"
curl -sS -o "$WORK/f05-api-buy.json" -w '%{http_code}' \
  -X POST "$API_BASE/events/$E1/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"x@example.com","cardNumber":"4000000000000001"}'
cat "$WORK/f05-api-buy.json"
grep -cF '{"error":"event_not_available"}' "$WORK/f05-api-buy.json"
```

Evidência:

- `GET /api/partner/events` com `X-Api-Key: catraca-partner-key`: `events_count=60 contains_E1=false` (`evt_hnRlgt5cr277` ausente).
- `POST /api/partner/events/evt_hnRlgt5cr277/purchases` → `404` com corpo exato `{"error":"event_not_available"}` (`api_buy_exact_match=1`).

## C10 — Tickets cancelados na API (R11; XF-09)

**Veredito: APROVADO**

Comandos:

```bash
T_REF=$(PSQL "select id from tickets where event_id = '$E3' and status = 'refunded' order by id limit 1;")
T_CAN=$(PSQL "select id from tickets where event_id = '$E3' and status = 'cancelled' order by id limit 1;")
curl -sS -o "$WORK/f05-api-tref.json" -w '%{http_code}' -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T_REF"
curl -sS -o "$WORK/f05-api-tcan.json" -w '%{http_code}' -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T_CAN"
```

Evidência:

- `T_REF=tkt_eval010_conf_p_eval0101797685184`; `GET /api/partner/tickets/tkt_eval010_conf_p_eval0101797685184` → `200`:
  `{"ticketId":"tkt_eval010_conf_p_eval0101797685184","code":"A1c917df6f","eventId":"evt_O0zs3b5IRsQP","status":"refunded","checkedIn":false}`.
- `T_CAN=tkt_eval010_canc_eval0101797685184`; `GET /api/partner/tickets/tkt_eval010_canc_eval0101797685184` → `200`:
  `{"ticketId":"tkt_eval010_canc_eval0101797685184","code":"A6c917df6f","eventId":"evt_O0zs3b5IRsQP","status":"cancelled","checkedIn":false}`.
- A API reflete os status finais `refunded` e `cancelled`.

## C11 — Check-in de evento cancelado (R10, R11; XF-08)

**Veredito: APROVADO**

Comandos:

```bash
checkin "$E3" "$F2" "$WORK/f05-checkin.html"
grep -cF 'Evento cancelado' "$WORK/f05-checkin.html"
grep -cF 'Entrada liberada' "$WORK/f05-checkin.html"
PSQL "select status, (checked_in_at is not null) from tickets where event_id = '$E3' and code = '$F2';"
```

Evidência:

- `POST /organizer/events/evt_O0zs3b5IRsQP/check-in` com código `A2c917df6f` (ingresso convertido para `refunded`) → HTTP `200`.
- HTML contém `<p><strong>Evento cancelado</strong></p>`; `grep -cF 'Evento cancelado'` = `1`; `grep -cF 'Entrada liberada'` = `0`. O campo de check-in não é exibido no evento cancelado (a página mantém o `data-checkin-message="Ingresso inválido para este evento"` do template, sem liberar entrada).
- Ingresso permaneceu `refunded|t` (estado e check-in histórico inalterados; nenhuma entrada liberada).

## C12 — Painel de evento cancelado (R11, R12; XF-08)

**Veredito: APROVADO**

Comandos:

```bash
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E3" -o "$WORK/f05-panel.html" -w '%{http_code}'
panel_val "$WORK/f05-panel.html" confirmed
panel_val "$WORK/f05-panel.html" pending
panel_val "$WORK/f05-panel.html" checkins
panel_val "$WORK/f05-panel.html" available
panel_val "$WORK/f05-panel.html" revenue-cents
panel_val "$WORK/f05-panel.html" refunded
```

Evidência:

- `GET /organizer/events/evt_O0zs3b5IRsQP` como organizador A → `200`.
- Valores dos atributos `data-panel-*`:
  ```text
  confirmados=0
  pendentes=0
  checkins=0
  disponiveis=0
  receita=0
  estornados=3
  ```
- Correspondem ao esperado (0/0/0/0/0/3).

## C13 — Cancelamento idempotente (R11)

**Veredito: APROVADO**

Comandos:

```bash
BEFORE=$(PSQL "select string_agg(status, ',') from (select status from tickets where event_id = '$E3' order by id) s;")
CANCEL_AT_BEFORE=$(PSQL "select cancelled_at from events where id = '$E3';")
cancel_event "$E3"
AFTER=$(PSQL "select string_agg(status, ',') from (select status from tickets where event_id = '$E3' order by id) s;")
CANCEL_AT_AFTER=$(PSQL "select cancelled_at from events where id = '$E3';")
[ "$BEFORE" = "$AFTER" ] && echo "tickets_inalterados"
[ "$CANCEL_AT_BEFORE" = "$CANCEL_AT_AFTER" ] && echo "cancelled_at_inalterado"
PSQL "select status, (cancelled_at is not null) from events where id = '$E3';"
```

Evidência:

- `BEFORE=cancelled,refunded,refunded,declined,cancelled,cancelled,refunded`.
- Segundo `POST /organizer/events/evt_O0zs3b5IRsQP/cancel` → `303 http://localhost:3000/organizer/events/evt_O0zs3b5IRsQP?cancelled=1` (no-op).
- `AFTER=cancelled,refunded,refunded,declined,cancelled,cancelled,refunded`; `tickets_inalterados`; `cancelled_at_inalterado`.
- SQL do evento: `cancelled|t`.

## C14 — Acesso ao cancelamento (R13; XF-06)

**Veredito: APROVADO**

Comandos:

```bash
E6_NAME="EVAL010 E6 $RUN"
E6=$(create_event "$E6_NAME" 2 "30.00")
publish_event "$E6"
curl -sS -o "$WORK/f05-e6-b.html" -w '%{http_code}' -b "$JAR_B" -X POST "$BASE/organizer/events/$E6/cancel"
grep -cF "$E6_NAME" "$WORK/f05-e6-b.html"
curl -sS -o "$WORK/f05-e6-p.html" -w '%{http_code}' -b "$JAR_P" -X POST "$BASE/organizer/events/$E6/cancel"
grep -cF "$E6_NAME" "$WORK/f05-e6-p.html"
curl -sS -o "$WORK/f05-e6-v.html" -w '%{http_code} %{redirect_url}' -X POST "$BASE/organizer/events/$E6/cancel"
grep -cF "$E6_NAME" "$WORK/f05-e6-v.html"
curl -sS -o "$WORK/f05-e6-bget.html" -w '%{http_code}' -b "$JAR_B" "$BASE/organizer/events/$E6"
grep -cF "$E6_NAME" "$WORK/f05-e6-bget.html"
PSQL "select status from events where id = '$E6';"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_A" "$BASE/organizer/events/$E6"
cancel_event "$E6"
PSQL "select status from events where id = '$E6';"
```

Evidência:

- E6=`evt_1dUjWAETpK6_`, publicado (`303`).
- Organizador B cancelando evento de A: `404`; corpo sem ocorrência do nome `EVAL010 E6 eval0101797685184` (`grep` = `0`); `GET /organizer/events/evt_1dUjWAETpK6_` como B → `404` e sem o nome (`0`).
- Participante cancelando: `403`; corpo sem ocorrência do nome de E6 (`0`).
- Visitante: `303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_1dUjWAETpK6_%2Fcancel`; corpo sem nome (`0`).
- Após as tentativas não autorizadas, SQL de E6: `published` (nenhuma alteração).
- Organizador A: `GET /organizer/events/evt_1dUjWAETpK6_` → `200`; `POST .../cancel` → `303 ...?cancelled=1`; SQL final de E6: `cancelled`.

---

## Conclusão

C01–C14 aprovados sem ressalvas (14 aprovados, 0 reprovados). Os gates de integração da Wave 3 (C09–C12) foram executados na `main` com F03 e F04 presentes e passaram, confirmando XF-08 e XF-09 do lado da F05. Nenhum item do contrato foi reprovado ou deixado de verificar.

## Imutabilidade do relatório

Este relatório (`reports/eval-010.md`) é imutável após o commit que o criar. Não deve ser editado, renomeado, corrigido nem receber `git commit --amend`; qualquer correção futura gera um novo relatório com novo número sequencial. A prova de imutabilidade é:

```bash
git log --format="%h %ad" --date=iso -- reports/eval-010.md
```
