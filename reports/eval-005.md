# Avaliação Independente — F05-event-cancellation

## Metadados

| Campo | Valor |
|---|---|
| Feature | `F05-event-cancellation` |
| Wave | 3 |
| Data | 2026-12-15 |
| Commit avaliado | `d47f89007c148e72469a1169647678b7f914f247` |
| Ferramenta | OpenCode |
| Modelo | DeepSeek V4.1 Flash 1214 |
| Ambiente | Ubuntu (WSL) + Docker/Podman Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Contrato | `docs/features/F05-event-cancellation/contract.md` |
| Execução | `RUN=179737630523790` (E1=`evt_YliuG_9zo65H`, E2=`evt_2ND3n2IxcCPW`, E3=`evt_Te23Hl8ma5zX`, E4=`evt_maKf_H3pIUi1`, E5=`evt_CHLTHKTw5Y0N`, E6=`evt_HWOzx6JT7sfl`) |

## Resumo e veredito geral

**Veredito geral: APROVADO.**

Todos os itens C01–C14 do contrato da F05 foram executados de fato contra o produto em execução na `main` (com F03 e F04 integradas) e passaram. O cancelamento é exclusivo do organizador dono, restrito a eventos `published`, irreversível e idempotente; as transições em massa (`confirmed` → `refunded`, `pending` → `cancelled`) ocorrem em cerca de 1 s, preservam `declined`/`cancelled`/`refunded` e o check-in histórico; callbacks tardios após 45 s e a corrida com aprovação nunca deixam ingresso `confirmed` em evento cancelado; vitrine, API de parceiros, check-in e painel refletem corretamente o estado cancelado. Nenhum item foi reprovado.

## Contexto de execução

O produto já estava no ar e foi reerguido com `./scripts/up.sh` (idempotente). Os itens foram executados com scripts temporários fora do repositório (`/mnt/c/Users/yagop/AppData/Local/Temp/opencode/f05eval`), usando `BASE=http://localhost:3000`, `API_BASE=http://localhost:3000/api/partner`, `KEY=catraca-partner-key`, `COMPOSE=(docker compose)` e:

```bash
PSQL() { docker compose exec -T db psql -U catraca -d catraca -Atc "$1"; }
```

Sessões distintas em cookie jars (`JAR_A`, `JAR_B`, `JAR_P`) obtidas via `POST /auth/login`. O host WSL não possui `node` no PATH; a inspeção/parse dos JSONs do contrato C09/C10 foi feita com o `node` da própria imagem da aplicação via `docker compose exec -T app node -e ...`. O runtime da aplicação permaneceu com `GATEWAY_DELAY_SCALE=1`; os sleeps reais de 45 s e 6 s foram respeitados em C06/C07. Os `scripts/gates.sh` usam `GATEWAY_DELAY_SCALE=0.01` apenas no ambiente de teste, conforme o próprio script.

---

## C01 — Subida

**Veredito: APROVADO**

Comandos:

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health/ready
# POST /auth/login para organizador A, organizador B e participante da seed
```

Evidência:

- `./scripts/up.sh` compilou/confirmou a imagem, subiu `catraca-db-1` (healthy) e `catraca-app-1` e imprimiu `Catraca pronta: http://localhost:3000`.
- `health=200`; `ready=200`.
- Logins: `organizador.a@catraca.local` → `303`; `organizador.b@catraca.local` → `303`; `participante@catraca.local` → `303`.

## C02 — Gates

**Veredito: APROVADO**

Comandos:

```bash
./scripts/gates.sh
echo "exit=$?"
```

Evidência:

- `npm run typecheck` (`tsc --noEmit`) concluiu sem erros.
- `vitest run`: `Test Files 10 passed (10)`, `Tests 97 passed (97)`.
- Suíte da F05 presente e verde: `tests/f05.integration.test.ts (7 tests)` — incluindo `bloqueia callbacks tardios e nunca deixa confirmed após cancelar` e `serializa compras concorrentes com o cancelamento` — e `tests/f05.unit.test.ts (5 tests)`.
- Saída final: `Gates concluídos com sucesso.` e `exit=0`.

## C03 — Cancelar publicado, irreversível e read-only (R11, R13; XF-06)

**Veredito: APROVADO**

Comandos:

```bash
E1_NAME="F05 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F05" "2030-09-10T20:00" 5 "100.00"
E1=$(PSQL "select id from events where name = '$E1_NAME';")
publish_event "$E1"
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f05-before.html -w '%{http_code}\n'
grep -F 'Cancelar evento' /tmp/f05-before.html
grep -F '/cancel' /tmp/f05-before.html
cancel_event "$E1"
PSQL "select status, (cancelled_at is not null) from events where id = '$E1';"
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f05-after.html -w '%{http_code}\n'
grep -cF 'Cancelar evento' /tmp/f05-after.html
grep -cF 'name="name"' /tmp/f05-after.html
PSQL "select status from events where id = '$E1';"
```

Evidência:

- Criação de E1=`evt_YliuG_9zo65H`: `303` → `?created=1`; publicação: `303`.
- Página antes: HTTP `200`; `grep -cF 'Cancelar evento'` = `1`; `grep -cF '/cancel'` = `1`, com `<form method="post" action="/organizer/events/evt_YliuG_9zo65H/cancel" onsubmit="return confirm('Cancelar este evento? Esta ação é irreversível.');">`.
- Cancelamento: `303 http://localhost:3000/organizer/events/evt_YliuG_9zo65H?cancelled=1`.
- SQL do evento: `cancelled|t` (`status=cancelled`, `cancelled_at` preenchido).
- Página depois: HTTP `200`; `grep -cF 'Cancelar evento'` = `0`; `grep -cF 'name="name"'` = `0`; SQL status `cancelled`.
- Página permanece acessível e read-only, sem ações de edição/publicação/cancelamento.

## C04 — Rascunho não é cancelável (R11)

**Veredito: APROVADO**

Comandos:

```bash
E2_NAME="F05 E2 $RUN"
E2=$(create_event "$E2_NAME" 3 "40.00")
cancel_event "$E2"
curl -sS -o /tmp/f05-c04-draft.html -w '%{http_code}' -b "$JAR_A" -X POST "$BASE/organizer/events/$E2/cancel"
grep -oF 'Evento não publicado' /tmp/f05-c04-draft.html
PSQL "select status from events where id = '$E2';"
```

Evidência:

- E2=`evt_2ND3n2IxcCPW`, status inicial `draft`.
- `POST /organizer/events/evt_2ND3n2IxcCPW/cancel` → `409`; corpo contém a mensagem `Evento não publicado`.
- SQL após a tentativa: `draft` (nada mudou).

## C05 — Transições em massa (R11)

**Veredito: APROVADO**

Comandos:

```bash
E3_NAME="F05 E3 $RUN"
E3=$(create_event "$E3_NAME" 10 "50.00")
publish_event "$E3"
P_ID=$(PSQL "select id from users where email = 'participante@catraca.local';")
# INSERT das 7 fixtures de tickets (confirmed com e sem check-in, pending vitrine/parceiro,
# declined, cancelled, refunded) com os códigos F1..F7 da RUN
PSQL "select status, count(*) from tickets where event_id = '$E3' group by status order by status;"
cancel_event "$E3"
sleep 1
PSQL "select status, count(*) from tickets where event_id = '$E3' group by status order by status;"
PSQL "select count(*) from tickets where event_id = '$E3' and status = 'confirmed';"
```

Evidência:

- E3=`evt_Te23Hl8ma5zX` publicado (`303`); `P_ID=usr_seed_participant`; `INSERT 0 7` nas fixtures.
- Antes do cancelamento:
  ```text
  cancelled|1
  confirmed|2
  declined|1
  pending|2
  refunded|1
  ```
- Cancelamento: `303 .../evt_Te23Hl8ma5zX?cancelled=1`; tempo decorrido até a leitura após `sleep 1` ≈ `1.02 s` (muito abaixo de 10 s).
- Depois do cancelamento:
  ```text
  cancelled|3
  declined|1
  refunded|3
  ```
- `confirmed count=0`; total de tickets permaneceu `7` (nenhum ingresso deletado).
- Ingresso confirmado com check-in histórico (`F2`) foi para `refunded` mantendo `checked_in_at` (`refunded|t`).

## C06 — Callback tardio de gateway (R11)

**Veredito: APROVADO**

Comandos:

```bash
E4_NAME="F05 E4 $RUN"
E4=$(create_event "$E4_NAME" 1 "90.00")
publish_event "$E4"
purchase_web "$E4" 4000000000000003
T4=$(PSQL "select id from tickets where event_id = '$E4' order by created_at desc, id desc limit 1;")
PSQL "select status from tickets where id = '$T4';"
cancel_event "$E4"
sleep 45
PSQL "select status from tickets where id = '$T4';"
```

Evidência:

- E4=`evt_maKf_H3pIUi1` publicado (`303`).
- Compra com cartão lento `4000000000000003`: `303 .../tickets?purchased=tkt_VYjJ0ueYCBlF&status=pending`; T4=`tkt_VYjJ0ueYCBlF`; status antes do cancelamento `pending`.
- Cancelamento de E4: `303 .../evt_maKf_H3pIUi1?cancelled=1`; status imediatamente após cancelar `cancelled`; evento `cancelled`.
- Aguardados 45 s reais (faixa de resposta do `0003`: 30–40 s): status após 45 s = `cancelled`; `confirmed count on E4 = 0`.
- O callback lento de aprovação não sobrescreveu o ingresso cancelado.

## C07 — Corrida aprovação × cancelamento (R11)

**Veredito: APROVADO**

Comandos:

```bash
E5_NAME="F05 E5 $RUN"
E5=$(create_event "$E5_NAME" 1 "90.00")
publish_event "$E5"
purchase_web "$E5" 4000000000000001
T5=$(PSQL "select id from tickets where event_id = '$E5' order by created_at desc, id desc limit 1;")
cancel_event "$E5"
sleep 6
T5_STATUS=$(PSQL "select status from tickets where id = '$T5';")
PSQL "select count(*) from tickets where event_id = '$E5' and status = 'confirmed';"
```

Evidência:

- E5=`evt_CHLTHKTw5Y0N` publicado (`303`); compra com `4000000000000001` → `303 .../tickets?purchased=tkt_CqKIvQOB1eFK&status=pending`; T5=`tkt_CqKIvQOB1eFK`; status após compra `pending`.
- Cancelamento de E5: `303 .../evt_CHLTHKTw5Y0N?cancelled=1`; status imediatamente após cancelar `cancelled`.
- Após `sleep 6`: `T5_STATUS=cancelled`; `estado terminal correto`; `confirmed count on E5=0`; evento `cancelled`.
- Resultado final terminal (`cancelled`), nunca `confirmed` em evento cancelado.

## C08 — Vitrine após cancelamento (R02, R11)

**Veredito: APROVADO**

Comandos:

```bash
curl -sS "$BASE/" -o /tmp/f05-home.html
grep -cF "data-event-id=\"$E1\"" /tmp/f05-home.html
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/events/$E1"
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' --data-urlencode 'cardNumber=4000000000000001'
```

Evidência:

- `data-event-id="evt_YliuG_9zo65H"` na vitrine: contagem `0` (evento ausente).
- `GET /events/evt_YliuG_9zo65H` → `404`.
- `POST /events/evt_YliuG_9zo65H/purchase` (participante autenticado, cartão válido) → `404`.

## C09 — API de parceiros após cancelamento (R02, R11; XF-09)

**Veredito: APROVADO**

Comandos:

```bash
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f05-api-list.json
docker compose exec -T app node -e 'const a=JSON.parse(require("fs").readFileSync(0,"utf8"));const id=process.argv[1];console.log("events_count="+a.length,"contains_E1="+a.some(e=>e.id===id))' "$E1" < /tmp/f05-api-list.json
curl -sS -o /tmp/f05-api-buy.json -w '%{http_code}\n' \
  -X POST "$API_BASE/events/$E1/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"x@example.com","cardNumber":"4000000000000001"}'
grep -F '{"error":"event_not_available"}' /tmp/f05-api-buy.json
```

Evidência:

- `GET /api/partner/events` com `X-Api-Key: catraca-partner-key`: `events_count=26`, `contains_E1=false` (`evt_YliuG_9zo65H` ausente).
- `POST /api/partner/events/evt_YliuG_9zo65H/purchases` → `404` com corpo exato `{"error":"event_not_available"}` (`grep -cF` = `1`).

## C10 — Tickets cancelados na API (R11; XF-09)

**Veredito: APROVADO**

Comandos:

```bash
T_REF=$(PSQL "select id from tickets where event_id = '$E3' and status = 'refunded' order by id limit 1;")
T_CAN=$(PSQL "select id from tickets where event_id = '$E3' and status = 'cancelled' order by id limit 1;")
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T_REF" | (parse node: .status)
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T_CAN" | (parse node: .status)
```

Evidência:

- `T_REF=tkt_f05_conf_p_179737630523790`; `GET /api/partner/tickets/tkt_f05_conf_p_179737630523790` → `200`:
  `{"ticketId":"tkt_f05_conf_p_179737630523790","code":"F1523790","eventId":"evt_Te23Hl8ma5zX","status":"refunded","checkedIn":false}`.
- `T_CAN=tkt_f05_canc_179737630523790`; `GET /api/partner/tickets/tkt_f05_canc_179737630523790` → `200`:
  `{"ticketId":"tkt_f05_canc_179737630523790","code":"F6523790","eventId":"evt_Te23Hl8ma5zX","status":"cancelled","checkedIn":false}`.
- A API reflete os status finais `refunded` e `cancelled`.

## C11 — Check-in de evento cancelado (R10, R11; XF-08)

**Veredito: APROVADO**

Comandos:

```bash
checkin "$E3" "$F2" /tmp/f05-checkin.html
grep -F 'Evento cancelado' /tmp/f05-checkin.html
grep -cF 'Entrada liberada' /tmp/f05-checkin.html
PSQL "select status, (checked_in_at is not null) from tickets where event_id = '$E3' and code = '$F2';"
```

Evidência:

- `POST /organizer/events/evt_Te23Hl8ma5zX/check-in` com código `F2523790` (ingresso convertido para `refunded`) → HTTP `200`.
- HTML contém `<p data-checkin-message="Evento cancelado">`; `grep -cF 'Evento cancelado'` = `3`; `grep -cF 'Entrada liberada'` = `0`.
- Ingresso permaneceu `refunded|t` (estado não mudou; nenhuma entrada liberada).

## C12 — Painel de evento cancelado (R11, R12; XF-08)

**Veredito: APROVADO**

Comandos:

```bash
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E3" -o /tmp/f05-panel.html -w '%{http_code}\n'
panel_val /tmp/f05-panel.html confirmed
panel_val /tmp/f05-panel.html pending
panel_val /tmp/f05-panel.html checkins
panel_val /tmp/f05-panel.html available
panel_val /tmp/f05-panel.html revenue-cents
panel_val /tmp/f05-panel.html refunded
```

Evidência:

- `GET /organizer/events/evt_Te23Hl8ma5zX` como organizador A → `200`.
- Valores extraídos dos atributos `data-panel-*`:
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
cancel_event "$E3"
AFTER=$(PSQL "select string_agg(status, ',') from (select status from tickets where event_id = '$E3' order by id) s;")
[ "$BEFORE" = "$AFTER" ] && echo "tickets inalterados"
PSQL "select status, (cancelled_at is not null) from events where id = '$E3';"
```

Evidência:

- `BEFORE=cancelled,refunded,refunded,declined,cancelled,cancelled,refunded`.
- Segundo `POST /organizer/events/evt_Te23Hl8ma5zX/cancel` → `303 http://localhost:3000/organizer/events/evt_Te23Hl8ma5zX?cancelled=1` (no-op).
- `AFTER=cancelled,refunded,refunded,declined,cancelled,cancelled,refunded`; `tickets inalterados`.
- `cancelled_at` permaneceu idêntico (`unchanged=yes`); SQL do evento: `cancelled|t`.

## C14 — Acesso ao cancelamento (R13; XF-06)

**Veredito: APROVADO**

Comandos:

```bash
E6_NAME="F05 E6 $RUN"
E6=$(create_event "$E6_NAME" 2 "30.00")
publish_event "$E6"
curl -sS -o /tmp/f05-e6-b.html -w '%{http_code}\n' -b "$JAR_B" -X POST "$BASE/organizer/events/$E6/cancel"
curl -sS -o /tmp/f05-e6-p.html -w '%{http_code}\n' -b "$JAR_P" -X POST "$BASE/organizer/events/$E6/cancel"
curl -sS -o /tmp/f05-e6-v.html -w '%{http_code} %{redirect_url}\n' -X POST "$BASE/organizer/events/$E6/cancel"
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" "$BASE/organizer/events/$E6"
cancel_event "$E6"
PSQL "select status from events where id = '$E6';"
```

Evidência:

- E6=`evt_HWOzx6JT7sfl`, publicado (`303`).
- Organizador B cancelando evento de A: `404`; corpo sem qualquer ocorrência do nome `F05 E6 179737630523790` (`grep` = `0`).
- Participante cancelando: `403`; corpo sem ocorrência do nome de E6 (`grep` = `0`).
- Visitante: `303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_HWOzx6JT7sfl%2Fcancel`.
- Após as tentativas não autorizadas, SQL de E6: `published` (nenhuma alteração).
- Organizador A: `GET /organizer/events/evt_HWOzx6JT7sfl` → `200`; `POST .../cancel` → `303 ...?cancelled=1`; SQL final de E6: `cancelled`.

---

## Conclusão

C01–C14 aprovados sem ressalvas. Os gates de integração da Wave 3 (C09–C12) foram executados na `main` com F03 e F04 presentes e passaram, confirmando XF-08 e XF-09 do lado da F05. Nenhum item do contrato foi reprovado.

## Imutabilidade do relatório

Este relatório (`reports/eval-005.md`) é imutável após o commit que o criar. Não deve ser editado, renomeado, corrigido nem receber `git commit --amend`; qualquer correção futura gera um novo relatório com novo número sequencial. A prova de imutabilidade é:

```bash
git log --format="%h %ad" --date=iso -- reports/eval-005.md
```
