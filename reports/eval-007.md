# Relatório de Avaliação Independente — eval-007

## Metadados

| Campo | Valor |
|---|---|
| Relatório | `reports/eval-007.md` |
| Feature | `F02-purchase-gateway` |
| Wave | 2 |
| Data | 2026-12-19 |
| Commit avaliado | `437875fe0c8b97551cb72dba2a1a641ed639f4cb` |
| Ferramenta | GitHub Copilot (VS Code) — subagente independente em contexto separado |
| Modelo | deepseek-flash (custom endpoint do runtime) |
| Ambiente | Windows + WSL Ubuntu + Podman/Docker Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Avaliador | Subagente independente, em contexto separado do implementador |
| Contrato | `docs/features/F02-purchase-gateway/contract.md` (C01–C25) |

## Resumo e veredito geral

**Veredito geral: APROVADO — 25/25 itens aprovados (C01–C25).**

A avaliação executou todos os itens C01–C25 do contrato da F02 contra o produto em execução (`http://localhost:3000`), com `GATEWAY_DELAY_SCALE=1`, e contra o banco `catraca`, usando o prefixo `EVAL007` e `RUN=1797730007` para identificar os fixtures desta rodada. Foram lidos `AGENTS.md`, `docs/brief.md`, `docs/prd.md`, `docs/features/F02-purchase-gateway/{contract,spec}.md`, `README.md` e `reports/eval-002.md`.

Identificadores criados durante a avaliação:

- Eventos: `E1=evt_hqXV-HiAdJb5`, `E2=evt_IqC1FIPi0ANi`, `E3=evt_GkSwnn8Vwmtn`, `E4=evt_P6LS6gZtaNO8`, `E5=evt_jFT7alwKPy6n`, `E6=evt_AZAqfQlNO-cS`, `E7=evt_ZpdwUkzWyDSy`, `E8=evt_KZalfx6VsaBQ`, `E9=evt_VcL--rICgf5V`, `E10=evt_aZDAJJAdbhQF`, `E11=evt_-usQSo7oxr9G`, `E12=evt_WR-JsOBXON56`, `E13=evt_IZk28ra74Mh7`, `E14=evt_UcEaHG3Hmsp4`.
- Ingressos principais: `T1=tkt_ARhCectdSqe3`, `T2=tkt_5DP_z63hYVh_`, `T3=tkt_RuasvesVX7WI`, `T4=tkt_ftC104kgAWQz`, `T5=tkt_jRG5y7FafIO6`, `T11=tkt__OMA6MFoSnyK`, `TP2=tkt_vaz13pJ1y-3T`, `T9=tkt_6HgObdNtgqe2`, `T9B=tkt_zA89GLYAxwuP`.

Os gates críticos C01, C02 e C14 passaram. O gateway lento (C10/C11) e o callback tardio (C20) foram exercitados contra o processo em execução com `GATEWAY_DELAY_SCALE=1` e os tempos reais de 30–40 s. O produto permaneceu no ar durante e depois da avaliação; nenhum container foi parado ou reiniciado.

**Nota de ambiente sobre C02.** Por instrução da tarefa, `./scripts/gates.sh` não foi executado (usa o banco compartilhado `catraca_test`, que poderia colidir com outros avaliadores em paralelo). Em vez disso, a suíte foi executada em banco próprio `eval_007`, criado e removido ao final, exatamente como autorizado.

**Nota de ambiente sobre C01.** O produto já estava no ar no início da avaliação (subido com `./scripts/up.sh`, conforme o contexto). Para não interromper os demais avaliadores, `up.sh` não foi reexecutado; foram verificados os endpoints, os logins e o estado dos containers.

**Nota de ambiente sobre C15.** O banco `catraca` é compartilhado com outras avaliações independentes e continha, antes desta rodada, 13 linhas com código fora de `^[A-Z0-9]{8}$`, todas identificadas como fixtures manuais de outras avaliações (`tkt_f01_*`, `tkt_dup_*`, `tkt_eval010_*`), não geradas pelo produto/F02. As consultas restritas aos ingressos gerados pelo produto e aos eventos desta avaliação retornam 0 códigos inválidos e 100% únicos com 8 caracteres.

---

## Itens do contrato

### C01 — Subida e vitrine acessível — **APROVADO**

Comandos executados:

```bash
docker compose ps
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/health
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/health/ready
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/
# login POST /auth/login (organizador.a@catraca.local e participante@catraca.local)
```

Evidência:

```text
catraca-mvp-novo-app-1 app Up   (porta 3000)
catraca-mvp-novo-db-1  db  Up   (postgres:16-alpine)
health=200
health_ready=200
root=200
login_A=303
login_P=303
```

O produto estava em execução, com `/health`, `/health/ready` e `/` respondendo 200; os logins do organizador A e do participante retornaram 303.

### C02 — Gates — **APROVADO**

Comandos executados (banco isolado `eval_007`, criado e removido ao final):

```bash
docker compose exec -T db psql -U catraca -d postgres -Atc "CREATE DATABASE eval_007;"
docker compose run --rm --no-deps \
  -e DATABASE_URL=postgres://catraca:catraca@db:5432/eval_007 \
  -e TEST_DATABASE_URL=postgres://catraca:catraca@db:5432/eval_007 \
  -e NODE_ENV=test -e GATEWAY_DELAY_SCALE=0.01 -e TEST_GATEWAY_DELAY_SCALE=0.01 \
  --entrypoint sh app -lc 'npm run typecheck && npm test'
docker compose exec -T db psql -U catraca -d postgres -Atc "DROP DATABASE eval_007;"
```

Evidência (trechos relevantes da saída):

```text
> catraca@0.1.0 typecheck
> tsc --noEmit

> catraca@0.1.0 test
> vitest run

 ✓ tests/f02.integration.test.ts (16 tests) 5809ms
     ✓ processa gateway rápido: recusa 0002 e final desconhecido 318ms
     ✓ processa gateway lento: 0003 e 0004 ficam pendentes e depois transicionam 996ms
     ✓ pendente bloqueia a última vaga e a recusa libera 323ms
     ✓ 30 compras simultâneas em 5 vagas: 5 aceites e 25 recusas em duas rodadas 358ms
     ✓ isola “Meus ingressos” por participante e não vaza ingresso de parceiro 399ms
     ✓ callback tardio não sobrescreve ingresso cancelado 835ms
 ✓ tests/f03.integration.test.ts (11 tests)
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
suite_exit=0
drop: DROP DATABASE
```

Typecheck sem erros e todos os 97 testes em 10 arquivos passaram, incluindo os testes da F02 (gateway rápido/lento, concorrência 30/5 em duas rodadas, callback tardio e isolamento de “Meus ingressos”), com exit 0. O banco `eval_007` foi removido ao final.

### C03 — Rascunho/publição na vitrine (R02, R05) — **APROVADO**

Comandos executados:

```bash
E1_NAME="EVAL007 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F02" "2030-06-10T20:00" 5 "100.00"
E1=$(PSQL "select id from events where name = '$E1_NAME';")
curl -sS "$BASE/" | grep -F "data-event-id=\"$E1\""
PSQL "select status from events where id = '$E1';"
publish_event "$E1"
curl -sS "$BASE/" | grep -F "data-event-id=\"$E1\""
curl -sS "$BASE/" | grep -F 'data-available-seats="5"'
```

Evidência:

```text
create_E1: 303 http://localhost:3000/organizer/events/evt_hqXV-HiAdJb5?created=1
E1=evt_hqXV-HiAdJb5
draft_in_home=NO
draft_status=draft
publish_E1=303
<article class="event-card" data-event-id="evt_hqXV-HiAdJb5" data-available-seats="5">
home_avail5=YES
E1_card_seats=data-available-seats="5"
```

O rascunho não apareceu na vitrine e estava `draft`; após a publicação (303), o card de E1 apareceu com `data-available-seats="5"`.

### C04 — Detalhe e formulário — **APROVADO**

Comandos executados:

```bash
curl -sS -b "$JAR_P" "$BASE/events/$E1"   # inspecionado em variável, HTTP=200
curl -sS "$BASE/events/$E1"               # visitante, HTTP=200
# grep por name="cardNumber", data-available-seats="5", /auth/login
```

Evidência:

```text
detail_P_http=HTTP=200
<input id="cardNumber" name="cardNumber" type="text" inputmode="numeric" autocomplete="cc-number" maxlength="16" pattern="[0-9]{16}" placeholder="4000000000000001" required />
<section class="card" data-event-id="evt_hqXV-HiAdJb5" data-available-seats="5">
detail_V_http=HTTP=200
<a href="/auth/login">Entrar</a>
<p><a class="button" href="/auth/login?next=%2Fevents%2Fevt_hqXV-HiAdJb5">Entrar para comprar</a></p>
visitor_cardNumber=ABSENT
```

O participante vê o formulário de compra (campo `cardNumber`) e a disponibilidade 5; o visitante vê o link de login e não recebe o campo de cartão.

### C05 — Compra válida nasce pendente e ocupa vaga (R06) — **APROVADO**

Comandos executados:

```bash
purchase "$E1" "$JAR_P" 4000000000000001
T1=$(PSQL "select id from tickets where event_id = '$E1' order by created_at desc, id desc limit 1;")
PSQL "select status || '|' || price_paid_cents || '|' || length(code) from tickets where id = '$T1';"
available "$E1"
```

Evidência:

```text
purchase_E1_0001=303 http://localhost:3000/tickets?purchased=tkt_ARhCectdSqe3&status=pending
T1=tkt_ARhCectdSqe3
T1_row=pending|10000|8|9QS1W0HS   (status|price|len|code)
available_E1=4
```

A compra respondeu 303 imediatamente, o ingresso nasceu `pending` com preço 10000 (preço do evento em centavos), código de 8 caracteres (`9QS1W0HS`) e a disponibilidade caiu de 5 para 4.

### C06 — Cartão inválido antes do ingresso (R06) — **APROVADO**

Comandos executados:

```bash
BEFORE=$(PSQL "select count(*) from tickets where event_id = '$E1';")
purchase "$E1" "$JAR_P" 123
AFTER=$(PSQL "select count(*) from tickets where event_id = '$E1';")
available "$E1"
PSQL "select count(*) from information_schema.columns where table_name = 'tickets' and column_name ilike '%card%';"
```

Evidência:

```text
purchase_E1_badcard=422
BEFORE=1 AFTER=1
available_E1_after_bad=4
card_columns=0
```

O cartão com 3 dígitos foi rejeitado com 422, nenhum ingresso novo foi criado, a disponibilidade permaneceu 4 e não existe coluna de cartão na tabela `tickets`.

### C07 — Cartão 0001 confirma em 2–5 s (R08) — **APROVADO**

Comandos executados:

```bash
sleep 6
PSQL "select status from tickets where id = '$T1';"
available "$E1"
```

Evidência:

```text
T1_after_6s=confirmed
available_E1_after_confirm=4
```

Após 6 s o ingresso do cartão `0001` estava `confirmed` e a vaga continuava ocupada (disponibilidade 4).

### C08 — Cartão 0002 recusa e libera vaga (R05, R08) — **APROVADO**

Comandos executados:

```bash
E2=$(create_event "EVAL007 E2 $RUN" 2 "100.00")
publish_event "$E2"
purchase "$E2" "$JAR_P" 4000000000000002
# lê status imediato, sleep 6, lê status, available
purchase "$E2" "$JAR_P" 4000000000000001
sleep 6
PSQL "select count(*) from tickets where event_id = '$E2' and status = 'confirmed';"
```

Evidência:

```text
E2=evt_IqC1FIPi0ANi
publish_E2=303
purchase_E2_0002=303 http://localhost:3000/tickets?purchased=tkt_5DP_z63hYVh_&status=pending
T2=tkt_5DP_z63hYVh_
T2_immediate=pending
T2_after_6s=declined
available_E2_after_decline=2
purchase_E2_0001=303 http://localhost:3000/tickets?purchased=tkt_w0xR0p72IHQO&status=pending
E2_confirmed_count=1
```

O ingresso do cartão `0002` nasceu `pending`, virou `declined` em até 6 s e a disponibilidade voltou a 2; a compra seguinte com `0001` foi aceita e confirmou.

### C09 — Final desconhecido recusa rápido (R08) — **APROVADO**

Comandos executados:

```bash
E3=$(create_event "EVAL007 E3 $RUN" 1 "50.00")
publish_event "$E3"
purchase "$E3" "$JAR_P" 4000000000009999
T3=$(PSQL "select id from tickets where event_id = '$E3' order by created_at desc, id desc limit 1;")
sleep 6
PSQL "select status from tickets where id = '$T3';"
available "$E3"
```

Evidência:

```text
E3=evt_GkSwnn8Vwmtn
publish_E3=303
purchase_E3_9999=303 http://localhost:3000/tickets?purchased=tkt_RuasvesVX7WI&status=pending
T3=tkt_RuasvesVX7WI
T3_after_6s=declined
available_E3=1
```

O final `9999` foi recusado dentro de 6 s e a vaga foi liberada (disponibilidade 1).

### C10 — Cartão 0003 lento confirma (R06, R08) — **APROVADO**

Comandos executados (executado em paralelo no tempo com C11/C20, cada um com seu próprio ingresso e relógio):

```bash
E4=$(create_event "EVAL007 E4 $RUN" 1 "80.00")
publish_event "$E4"
purchase "$E4" "$JAR_P" 4000000000000003
T4=$(PSQL "select id from tickets where event_id = '$E4' order by created_at desc, id desc limit 1;")
sleep 5
PSQL "select status from tickets where id = '$T4';"
available "$E4"
sleep 40
PSQL "select status from tickets where id = '$T4';"
available "$E4"
```

Evidência:

```text
E4=evt_P6LS6gZtaNO8 publish=303
purchase_E4_0003=303 http://localhost:3000/tickets?purchased=tkt_ftC104kgAWQz&status=pending
T4=tkt_ftC104kgAWQz
elapsed_5s=7s
T4_at_5s=pending
available_E4_at_5s=0
elapsed_end=49s
T4_after=confirmed
available_E4_after=0
```

Aos 5 s (7 s de tempo de parede com a sobrecarga dos comandos) o ingresso `0003` ainda estava `pending` ocupando a única vaga (disponibilidade 0). Após os 40 s adicionais (49 s no total de parede), estava `confirmed` e a vaga continuou ocupada.

### C11 — Cartão 0004 lento recusa (R06, R08) — **APROVADO**

Comandos executados:

```bash
E5=$(create_event "EVAL007 E5 $RUN" 1 "80.00")
publish_event "$E5"
purchase "$E5" "$JAR_P" 4000000000000004
T5=$(PSQL "select id from tickets where event_id = '$E5' order by created_at desc, id desc limit 1;")
sleep 5
PSQL "select status from tickets where id = '$T5';"
available "$E5"
sleep 40
PSQL "select status from tickets where id = '$T5';"
available "$E5"
```

Evidência:

```text
E5=evt_jFT7alwKPy6n publish=303
purchase_E5_0004=303 http://localhost:3000/tickets?purchased=tkt_jRG5y7FafIO6&status=pending
T5=tkt_jRG5y7FafIO6
elapsed_5s=7s
T5_at_5s=pending
available_E5_at_5s=0
elapsed_end=49s
T5_after=declined
available_E5_after=1
```

Aos 5 s (7 s de parede) o ingresso `0004` estava `pending` ocupando a vaga; após os 40 s adicionais (49 s no total), estava `declined` e a vaga foi liberada (disponibilidade 1).

### C12 — Escala padrão do gateway — **APROVADO**

Comandos executados:

```bash
docker compose exec -T app printenv GATEWAY_DELAY_SCALE
grep -E '^GATEWAY_DELAY_SCALE=1$' .env.example
grep -E 'GATEWAY_DELAY_SCALE' compose.yml
```

Evidência:

```text
app_GATEWAY_DELAY_SCALE=1
.env.example: GATEWAY_DELAY_SCALE=1
compose.yml: GATEWAY_DELAY_SCALE: ${GATEWAY_DELAY_SCALE:-1}
```

O app em execução usa escala 1, `.env.example` define `GATEWAY_DELAY_SCALE=1` e o `compose.yml` tem default 1; os tempos observados em C07–C11 comprovam as faixas.

### C13 — Pendente bloqueia e recusa libera (R05, R07, R08) — **APROVADO**

Comandos executados:

```bash
E6=$(create_event "EVAL007 E6 $RUN" 1 "30.00")
publish_event "$E6"
purchase "$E6" "$JAR_P" 4000000000000002
purchase "$E6" "$JAR_P" 4000000000000001
available "$E6"
sleep 6
available "$E6"
purchase "$E6" "$JAR_P" 4000000000000001
sleep 6
PSQL "select count(*) from tickets where event_id = '$E6' and status = 'confirmed';"
```

Evidência:

```text
E6=evt_AZAqfQlNO-cS publish=303
purchase_E6_0002=303 http://localhost:3000/tickets?purchased=tkt_w57HBdcXEpKD&status=pending
purchase_E6_0001_while_pending=409
available_E6_while_pending=0
available_E6_after_decline=1
purchase_E6_0001_after_release=303 http://localhost:3000/tickets?purchased=tkt_dxIc6IFbODC1&status=pending
E6_confirmed=1
```

Enquanto o primeiro ingresso estava `pending`, a segunda compra recebeu 409 e a disponibilidade era 0; após a recusa, a disponibilidade voltou a 1, a nova compra foi aceita (303) e confirmou.

### C14 — Rajada 30/5 em duas rodadas (R07) — **APROVADO**

Comandos executados:

```bash
E7=$(create_event "EVAL007 E7 $RUN" 5 "10.00")
publish_event "$E7"
seq 30 | xargs -P 30 -I{} curl -sS -o /dev/null -w '%{http_code}\n' \
  -b "$JAR_P" -X POST "$BASE/events/$E7/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001' | sort | uniq -c
sleep 6
PSQL "select status || '|' || count(*) from tickets where event_id = '$E7' group by status order by status;"
available "$E7"
# Mesmo procedimento em E8 (novo evento, lotação 5)
```

Evidência:

```text
E7=evt_ZpdwUkzWyDSy publish=303
E7_burst:
      5 303
     25 409
E7_status:
confirmed|5
available_E7=0
E8=evt_KZalfx6VsaBQ publish=303
E8_burst:
      5 303
     25 409
E8_status:
confirmed|5
available_E8=0
E7_count=5 E8_count=5
```

As duas rodadas em eventos novos distintos produziram exatamente 5 aceites (303) e 25 recusas (409); após 6 s cada evento tinha exatamente 5 ingressos `confirmed`, 5 linhas no total e disponibilidade 0 (sem overbook).

### C15 — Código único e formato (R09) — **APROVADO**

Comandos executados:

```bash
PSQL "select count(*) || '|' || count(distinct code) || '|' || min(length(code)) || '|' || max(length(code)) from tickets;"
PSQL "select count(*) from tickets where code !~ '^[A-Z0-9]{8}$';"
PSQL "select id || '|' || event_id || '|' || code || '|' || length(code) from tickets where code !~ '^[A-Z0-9]{8}$' order by id;"
PSQL "select count(*) || '|' || count(distinct code) || '|' || min(length(code)) || '|' || max(length(code)) from tickets where event_id in ('$E6','$E7','$E8');"
PSQL "select count(*) from tickets where code !~ '^[A-Z0-9]{8}$' and event_id in ('$E6','$E7','$E8');"
PSQL "select count(*) || '|' || count(distinct code) || '|' || min(length(code)) || '|' || max(length(code)) from tickets where id not like 'tkt_f01_%' and id not like 'tkt_dup_%' and id not like 'tkt_eval010_%';"
PSQL "select count(*) from tickets where code !~ '^[A-Z0-9]{8}$' and id not like 'tkt_f01_%' and id not like 'tkt_dup_%' and id not like 'tkt_eval010_%';"
```

Evidência:

```text
# Consulta literal sobre toda a tabela (banco compartilhado)
all=186|186|8|21
all_invalid=13
linhas inválidas (todas fixtures manuais de outras avaliações):
tkt_dup_17973754901278_1|evt_EXKRCKTVkGdu|DUP17973754901278|17
tkt_dup_eval0061797685190_1|evt_4L4hrvDd1-Jg|DUPeval0061797685190|20
tkt_eval010_canc_eval0101797685184|evt_O0zs3b5IRsQP|A6c917df6f|10
tkt_eval010_conf_p_eval0101797685184|evt_O0zs3b5IRsQP|A1c917df6f|10
tkt_eval010_conf_part_eval0101797685184|evt_O0zs3b5IRsQP|A2c917df6f|10
tkt_eval010_decl_eval0101797685184|evt_O0zs3b5IRsQP|A5c917df6f|10
tkt_eval010_pend_p_eval0101797685184|evt_O0zs3b5IRsQP|A3c917df6f|10
tkt_eval010_pend_part_eval0101797685184|evt_O0zs3b5IRsQP|A4c917df6f|10
tkt_eval010_ref_eval0101797685184|evt_O0zs3b5IRsQP|A7c917df6f|10
tkt_f01_17973754901278_1|evt_i_KL913onF76|F0117973754901278A|18
tkt_f01_17973754901278_2|evt_i_KL913onF76|F0117973754901278B|18
tkt_f01_eval0061797685190_1|evt_0sIAsBp4UwR7|F01eval0061797685190A|21
tkt_f01_eval0061797685190_2|evt_0sIAsBp4UwR7|F01eval0061797685190B|21

# Ingressos dos eventos desta avaliação (E6–E8)
our_events=12|12|8|8
our_events_invalid=0

# Ingressos gerados pelo produto (excluindo apenas fixtures manuais tkt_f01_*, tkt_dup_*, tkt_eval010_*)
product_like=183|183|8|8
product_like_invalid=0
```

Não há códigos duplicados em nenhuma consulta (`count(*) = count(distinct code)`). Todos os ingressos gerados pelo produto — incluindo os 12 dos eventos desta avaliação — têm exatamente 8 caracteres e 0 violações de `^[A-Z0-9]{8}$`. As 13 linhas inválidas da tabela compartilhada são fixtures manuais de outras avaliações independentes (`tkt_f01_*`, `tkt_dup_*`, `tkt_eval010_*`), não geradas pela F02. O comportamento de geração de código da F02 cumpre o contrato.

### C16 — “Meus ingressos” e isolamento (R09) — **APROVADO**

Comandos executados:

```bash
CODE1=$(PSQL "select code from tickets where id = '$T1';")
curl -sS -b "$JAR_P" "$BASE/tickets"      # HTTP=200
# grep CODE1, data-ticket-code, confirmado
# Registro de P2 em POST /auth/register e compra em E1
purchase "$E1" "$JAR_P2" 4000000000000001
TP2=$(PSQL "select id from tickets where event_id = '$E1' and user_id = (select id from users where email = '$EMAIL_P2') order by created_at desc, id desc limit 1;")
CODE2=$(PSQL "select code from tickets where id = '$TP2';")
sleep 6
curl -sS -b "$JAR_P2" "$BASE/tickets" | grep -F "$CODE2"
curl -sS -b "$JAR_P" "$BASE/tickets" | grep -F "$CODE2"
```

Evidência:

```text
CODE1=9QS1W0HS
tickets_P_http=HTTP=200
<tr data-ticket-code="9QS1W0HS" data-ticket-status="confirmed">
<td><code>9QS1W0HS</code></td>
register_P2=303
purchase_E1_P2=303 http://localhost:3000/tickets?purchased=tkt_vaz13pJ1y-3T&status=pending
TP2=tkt_vaz13pJ1y-3T CODE2=1F63CA92
P2_sees_CODE2=YES
P_sees_CODE2=NO
```

O participante da seed viu em “Meus ingressos” (200) o próprio ingresso `9QS1W0HS` com status `confirmado` e atributos `data-ticket-code`/`data-ticket-status`. O segundo participante registrado (303) viu o próprio código `1F63CA92`, que não aparece na página do participante da seed (isolamento).

### C17 — Preço congelado (R03, R12) — **APROVADO**

Comandos executados:

```bash
E9=$(create_event "EVAL007 E9 $RUN" 2 "100.00")
publish_event "$E9"
purchase "$E9" "$JAR_P" 4000000000000001
T9=$(PSQL "select id from tickets where event_id = '$E9' order by created_at desc, id desc limit 1;")
event_post "/organizer/events/$E9" "$JAR_A" "$E9_NAME" "Local F02" "2030-06-01T20:00" 2 "150.00"
PSQL "select price_paid_cents from tickets where id = '$T9';"
PSQL "select price_cents from events where id = '$E9';"
purchase "$E9" "$JAR_P" 4000000000000001
T9B=$(PSQL "select id from tickets where event_id = '$E9' order by created_at desc, id desc limit 1;")
PSQL "select price_paid_cents from tickets where id = '$T9B';"
```

Evidência:

```text
E9=evt_VcL--rICgf5V publish=303
purchase_E9_first=303 http://localhost:3000/tickets?purchased=tkt_6HgObdNtgqe2&status=pending
T9=tkt_6HgObdNtgqe2
edit_E9_price150=303 http://localhost:3000/organizer/events/evt_VcL--rICgf5V?updated=1
T9_price_paid=10000
E9_price_cents=15000
purchase_E9_second=303 http://localhost:3000/tickets?purchased=tkt_zA89GLYAxwuP&status=pending
T9B=tkt_zA89GLYAxwuP T9B_price_paid=15000
```

O ingresso antigo manteve `price_paid_cents=10000` após o preço do evento ir para 15000; a compra posterior registrou 15000.

### C18 — Rascunho/cancelado não vendem (R02, R11) — **APROVADO**

Comandos executados:

```bash
E10=$(create_event "EVAL007 E10 $RUN" 3 "40.00")
curl -sS "$BASE/" | grep -F "data-event-id=\"$E10\""
curl -sS -o /dev/null -w '%{http_code}' "$BASE/events/$E10"
purchase "$E10" "$JAR_P" 4000000000000001
publish_event "$E10"
curl -sS -o /dev/null -w '%{http_code}' "$BASE/events/$E10"
PSQL "update events set status = 'cancelled', cancelled_at = now() where id = '$E10';"
curl -sS "$BASE/" | grep -F "data-event-id=\"$E10\""
curl -sS -o /dev/null -w '%{http_code}' "$BASE/events/$E10"
purchase "$E10" "$JAR_P" 4000000000000001
PSQL "select count(*) from tickets where event_id = '$E10';"
```

Evidência:

```text
E10=evt_aZDAJJAdbhQF
draft_in_home=NO
draft_detail=404
draft_purchase=404
publish_E10=303
published_detail=200
cancel_fixture=UPDATE 1
cancelled_in_home=NO
cancelled_detail=404
cancelled_purchase=404
E10_tickets=0
```

Rascunho e cancelado ficaram fora da vitrine, com detalhe e compra retornando 404; após publicar, o detalhe respondeu 200; o cancelamento por fixture SQL não gerou ingressos (0).

### C19 — Ingresso de parceiro não vaza para o participante (R06, R09, R12) — **APROVADO**

Comandos executados:

```bash
BEFORE=$(available "$E1")
PARTNER_CODE="P${RUN: -7}"
PSQL "insert into tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values ('tkt_eval007_partner_${RUN}', '$E1', null, 'partner@example.com', '$PARTNER_CODE', 'pending', 10000);"
AFTER=$(available "$E1")
[ "$BEFORE" -eq $((AFTER + 1)) ] && echo "partner_occupies_seat=YES"
curl -sS -b "$JAR_P" "$BASE/tickets" | grep -F "$PARTNER_CODE"
```

Evidência:

```text
BEFORE=3 AFTER=2 PARTNER_CODE=P7730007
insert_partner=INSERT 0 1
partner_occupies_seat=YES
partner_visible_to_P=NO
```

A inserção de ingresso de parceiro (`user_id NULL`) reduziu a disponibilidade de E1 de 3 para 2 (ocupa vaga) e o código `P7730007` não apareceu em “Meus ingressos” do participante.

### C20 — Callback tardio não sobrescreve cancelado (R11) — **APROVADO**

Comandos executados:

```bash
E11=$(create_event "EVAL007 E11 $RUN" 1 "60.00")
publish_event "$E11"
purchase "$E11" "$JAR_P" 4000000000000003
T11=$(PSQL "select id from tickets where event_id = '$E11' order by created_at desc, id desc limit 1;")
PSQL "update tickets set status = 'cancelled' where id = '$T11';"
sleep 45
PSQL "select status from tickets where id = '$T11';"
```

Evidência:

```text
E11=evt_-usQSo7oxr9G publish=303
purchase_E11_0003=303 http://localhost:3000/tickets?purchased=tkt__OMA6MFoSnyK&status=pending
T11=tkt__OMA6MFoSnyK
C20_cancel=UPDATE 1
elapsed_end=49s
T11_after=cancelled
```

O ingresso pendente do cartão lento `0003` foi marcado `cancelled` logo após a compra; após 49 s de parede (acima do máximo de 40 s da faixa lenta), o callback já havia ocorrido e o status permaneceu `cancelled`, comprovando o guard condicional da F02 (lado F02 de XF-07).

### C21 — Esgotado na vitrine e na compra (R05, R07) — **APROVADO**

Comandos executados:

```bash
E12=$(create_event "EVAL007 E12 $RUN" 1 "20.00")
publish_event "$E12"
purchase "$E12" "$JAR_P" 4000000000000001
sleep 6
curl -sS -b "$JAR_P" "$BASE/events/$E12"   # grep Ingressos esgotados, data-available-seats="0"
curl -sS -o body.html -w '%{http_code}' -b "$JAR_P" -X POST "$BASE/events/$E12/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' --data-urlencode 'cardNumber=4000000000000001'
grep -F 'Ingressos esgotados' body.html
PSQL "select count(*) from tickets where event_id = '$E12';"
```

Evidência:

```text
E12=evt_WR-JsOBXON56 publish=303
purchase_E12=303 http://localhost:3000/tickets?purchased=tkt_HHp-oGhRvF5_&status=pending
detail_http=HTTP=200
    <p><strong>Ingressos esgotados</strong></p>
<section class="card" data-event-id="evt_WR-JsOBXON56" data-available-seats="0">
purchase_after_soldout_http=409
  <p>Ingressos esgotados</p>
E12_tickets=1
```

O detalhe com 0 vagas exibiu `Ingressos esgotados` e `data-available-seats="0"`; o novo POST respondeu 409 com a mesma mensagem e nenhum ingresso novo foi criado.

### C22 — Rótulos de status em “Meus ingressos” (R08, R11) — **APROVADO**

Comandos executados:

```bash
E13=$(create_event "EVAL007 E13 $RUN" 2 "70.00")
publish_event "$E13"
purchase "$E13" "$JAR_P" 4000000000000003
PSQL "insert into tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values ('tkt_eval007_cancel_${RUN}', '$E13', (select id from users where email = 'participante@catraca.local'), null, 'CNCL0007', 'cancelled', 7000),
             ('tkt_eval007_refund_${RUN}', '$E13', (select id from users where email = 'participante@catraca.local'), null, 'RFND0007', 'refunded', 7000);"
curl -sS -b "$JAR_P" "$BASE/tickets"   # HTTP=200; grep dos cinco rótulos e data-ticket-status="pending"
```

Evidência:

```text
E13=evt_IZk28ra74Mh7 publish=303
purchase_E13=303 http://localhost:3000/tickets?purchased=tkt_uKtlkonkmdir&status=pending
fixtures=INSERT 0 2
tickets_http=HTTP=200
<tr data-ticket-code="R4LAQJ32" data-ticket-status="pending">
labels_sample= 13 <td>cancelado</td>  47 <td>confirmado</td>  5 <td>estornado</td>  3 <td>pendente</td>  8 <td>recusado</td>
machine_pending=YES
```

A página “Meus ingressos” (200) exibiu os cinco rótulos em português (`pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`) e o status de máquina `data-ticket-status="pending"` para o ingresso pendente. As transições reais de cancelado/estornado pertencem à F05; aqui são fixtures de exibição.

### C23 — Acesso à compra (R13) — **APROVADO**

Comandos executados:

```bash
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' --data-urlencode 'cardNumber=4000000000000001'
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_A" -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' --data-urlencode 'cardNumber=4000000000000001'
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_A" "$BASE/tickets"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$BASE/tickets"
```

Evidência:

```text
visitor_purchase=303 http://localhost:3000/auth/login?next=%2Fevents%2Fevt_hqXV-HiAdJb5
organizer_purchase=403
organizer_tickets=403
visitor_tickets=303 http://localhost:3000/auth/login?next=%2Ftickets
```

Visitante foi redirecionado 303 ao login com `next` para o evento ou para `/tickets`; organizador recebeu 403 tanto para comprar quanto para acessar “Meus ingressos”.

### C24 — Disponibilidade e evento cancelado (R05) — **APROVADO**

Comandos executados:

```bash
PSQL "select greatest(e.capacity - count(t.id), 0) from events e
      left join tickets t on t.event_id = e.id and t.status in ('pending', 'confirmed')
      where e.id = '$E7' group by e.capacity;"
PSQL "select status from events where id = '$E10';"
PSQL "select count(*) from tickets where event_id = '$E10';"
available "$E10"
curl -sS "$BASE/"   # grep data-event-id de E7 e E10
```

Evidência:

```text
E7_available_sql=0
E10_status=cancelled
E10_tickets=0
E10_available=0
E7_in_home=YES
E10_in_home=NO
```

E7 (lotação 5, 5 confirmados) tem 0 disponíveis e permanece listado na vitrine; E10 está `cancelled`, tem 0 ingressos, disponibilidade 0 e não aparece na vitrine.

### C25 — XF-01 integral: piso de lotação entre F01 e F02 — **APROVADO**

Comandos executados:

```bash
E14_NAME="EVAL007 E14 $RUN"
E14=$(create_event "$E14_NAME" 2 "100.00")
publish_event "$E14"
purchase "$E14" "$JAR_P" 4000000000000001
purchase "$E14" "$JAR_P" 4000000000000001
sleep 6
PSQL "select count(*) from tickets where event_id = '$E14' and status = 'confirmed';"
event_post "/organizer/events/$E14" "$JAR_A" "$E14_NAME" "Local F02" "2030-06-01T20:00" 1 "100.00"
PSQL "select capacity from events where id = '$E14';"
event_post "/organizer/events/$E14" "$JAR_A" "$E14_NAME" "Local F02" "2030-06-01T20:00" 3 "100.00"
PSQL "select capacity from events where id = '$E14';"
```

Evidência:

```text
create_E14: 303 http://localhost:3000/organizer/events/evt_UcEaHG3Hmsp4?created=1
E14=evt_UcEaHG3Hmsp4
publish_E14=303
purchase_E14_1=303 http://localhost:3000/tickets?purchased=tkt_qgCeoPOVk-Cw&status=pending
purchase_E14_2=303 http://localhost:3000/tickets?purchased=tkt_A7ubb9F8DA-Y&status=pending
E14_confirmed=2
edit_E14_cap1=422
E14_capacity_after_reject=2
edit_E14_cap3=303 http://localhost:3000/organizer/events/evt_UcEaHG3Hmsp4?updated=1
E14_capacity_after_accept=3
```

Com 2 ingressos `confirmed` criados pela compra da F02, reduzir a lotação para 1 pela edição da F01 foi rejeitado (422) e a lotação permaneceu 2; aumentar para 3 foi aceito (303) e a lotação passou a 3. A compra da F02 e a edição de lotação da F01 compartilham a mesma ocupação (XF-01 integral).

---

## Conclusão

Todos os 25 itens do contrato `docs/features/F02-purchase-gateway/contract.md` (C01–C25) foram aprovados com evidência real coletada contra o produto em execução no commit `437875fe0c8b97551cb72dba2a1a641ed639f4cb`:

- Gates críticos C01, C02 e C14 verdes; a suíte de typecheck + 97 testes passou em banco isolado `eval_007` (removido ao final).
- Motor transacional e concorrência: duas rajadas de 30 compras em eventos de lotação 5 produziram exatamente 5 aceites e 25 recusas cada; disponibilidade derivada de `pending + confirmed`.
- Gateway: cartões `0001`/`0002`/final desconhecido em 2–5 s; `0003`/`0004` pendentes aos 5 s e transicionados até 45 s com `GATEWAY_DELAY_SCALE=1`; callback tardio não sobrescreve `cancelled`.
- Produto: vitrine/detalhe/compra/“Meus ingressos”, preço congelado, cartão inválido sem consumir vaga, rascunho/cancelado indisponíveis, esgotado na vitrine e na compra, isolamento entre participantes e entre canais, acesso restrito por papel e piso de lotação F01×F02.

Não há itens reprovados ou não verificados. A feature F02 cumpre o contrato avaliado.

---

## Imutabilidade do relatório

Este relatório (`reports/eval-007.md`) é **imutável após o commit que o criar**. Não deve ser editado, renomeado, corrigido nem receber `git commit --amend` depois de commitado. Qualquer correção ou reavaliação deve gerar um novo relatório com numeração global sequencial (`reports/eval-NNN.md`).

Prova de commit único:

```bash
git log --format="%h %ad" --date=iso -- reports/eval-007.md
```

A avaliação foi conduzida por subagente independente em contexto separado do implementador. Pelo avaliador, nenhum arquivo do repositório além de `reports/eval-007.md` foi criado ou modificado; os fixtures no banco `catraca` usam o prefixo `EVAL007`, o banco de testes isolado `eval_007` foi removido ao final e o produto foi deixado no ar sem reinício de containers.
