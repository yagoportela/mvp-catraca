# Relatório de Avaliação Independente — eval-002

## Metadados

| Campo | Valor |
|---|---|
| Relatório | `reports/eval-002.md` |
| Feature | `F02-purchase-gateway` |
| Wave | 2 |
| Data | 2026-12-15 |
| Commit avaliado | `d47f89007c148e72469a1169647678b7f914f247` |
| Ferramenta | OpenCode |
| Modelo | DeepSeek V4.1 Flash 1214 |
| Ambiente | Ubuntu (WSL) + Docker/Podman Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Avaliador | Subagente independente, em sessão/contexto separado do implementador |
| Contrato | `docs/features/F02-purchase-gateway/contract.md` (C01–C25) |

## Resumo e veredito geral

**Veredito geral: APROVADO — 25/25 itens aprovados (C01–C25).**

A avaliação executou todos os itens C01–C25 do contrato da F02 contra o produto em execução e contra o banco `catraca`, usando um `RUN` único (`179737567926071`) para isolar os fixtures. Foram lidos `AGENTS.md`, `docs/prd.md`, `docs/features/F02-purchase-gateway/contract.md`, `spec.md` e `plan.md`. Observação: `docs/brief.md` não existe neste checkout e não foi usado como fonte nem teve conteúdo inventado.

Identificadores criados durante a avaliação:

- Eventos: `E1=evt_QzlgwZvQ6EIH`, `E2=evt_HcCvJzE2GYht`, `E3=evt_LdFF8y74Yzv3`, `E4=evt_CNKnqRL_9U0Y`, `E5=evt_099fXA7sTLoz`, `E6=evt_Xvod-XhHz-dj`, `E7=evt_6Q8SRcEN3Pl1`, `E8=evt_DQiBp3S4lYGl`, `E9=evt_uVtWU1Y0oWAj`, `E10=evt_dTTL9QyxcmY6`, `E11=evt_vU1PdgQE67Sx`, `E12=evt_qLWXo59gFdSS`, `E13=evt_W7_Ld9rAnKhQ`, `E14=evt_Ak0ReY0MOaj_`.
- Ingressos principais: `T1=tkt_LuXKtcomOpb3`, `T2=tkt_696Om7CUeRwr`, `T3=tkt_VAyv41izYm7j`, `T4=tkt_I55uoQ0tzX46`, `T5=tkt_Ocm_UNcs7OfY`, `T9=tkt_d8US5r5SUTsr`, `T9B=tkt_yHfRhf1AEl4x`, `T11=tkt_FgcgViHr5Soc`.

Os gates críticos C01, C02 e C14 passaram. O gateway lento (C10/C11) e o callback tardio (C20) foram exercitados com `GATEWAY_DELAY_SCALE=1` e os tempos reais de 30–40 s. O produto foi deixado no ar ao final (`catraca-app-1` e `catraca-db-1` em execução; `/health/ready` respondendo 200).

**Nota de ambiente sobre C15.** O banco `catraca` já continha, antes desta avaliação, 3 ingressos com código fora do formato `^[A-Z0-9]{8}$`: `tkt_dup_17973754901278_1` (`DUP17973754901278`), `tkt_f01_17973754901278_1` (`F0117973754901278A`) e `tkt_f01_17973754901278_2` (`F0117973754901278B`). Eles são fixtures manuais da avaliação independente da F01 registrados em `reports/eval-001.md` C24, não foram gerados pelo produto/F02 e não têm relação com esta feature. A consulta literal do contrato sobre toda a tabela é reportada em C15 junto com as consultas que isolam os ingressos gerados pelo produto (todos com 8 caracteres, únicos, 0 inválidos).

---

## Itens do contrato

### C01 — Subida e vitrine acessível — **APROVADO**

Comandos executados:

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health/ready
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/
login organizador.a@catraca.local "$JAR_A"
login participante@catraca.local "$JAR_P"
docker compose ps
```

Evidência:

```text
up_exit=0
Catraca pronta: http://localhost:3000
health=200
health_ready=200
root=200
login_A=303
login_P=303
catraca-app-1 app Up
catraca-db-1 db Up  (PostgreSQL 16-alpine)
```

`./scripts/up.sh` retornou 0, o produto respondeu 200 em `/health`, `/health/ready` e `/`, e os logins do organizador A e do participante retornaram 303.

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

 ✓ tests/f02.integration.test.ts (16 tests)
   ✓ processa gateway lento: 0003 e 0004 ficam pendentes e depois transicionam
   ✓ 30 compras simultâneas em 5 vagas: 5 aceites e 25 recusas em duas rodadas
   ✓ isola “Meus ingressos” por participante e não vaza ingresso de parceiro
   ✓ callback tardio não sobrescreve ingresso cancelado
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
Gates concluídos com sucesso.
gates_exit=0
```

Typecheck sem erros e todos os 97 testes em 10 arquivos passaram, incluindo os testes de F02 (integração, gateway lento, concorrência 30/5 em duas rodadas, callback tardio e isolamento de “Meus ingressos”), com exit 0.

### C03 — Rascunho/publição na vitrine (R02, R05) — **APROVADO**

Comandos executados:

```bash
E1_NAME="F02 E1 $RUN"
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
create_E1: 303 http://localhost:3000/organizer/events/evt_QzlgwZvQ6EIH?created=1
E1=evt_QzlgwZvQ6EIH
draft_in_home=NO
draft_status=draft
publish_E1=303
<article class="event-card" data-event-id="evt_QzlgwZvQ6EIH" data-available-seats="5">
home_has_avail5=1
```

O rascunho não apareceu na vitrine e estava `draft`; após publicação (303), o card de E1 apareceu com `data-available-seats="5"`.

### C04 — Detalhe e formulário — **APROVADO**

Comandos executados:

```bash
curl -sS -b "$JAR_P" "$BASE/events/$E1" -o /tmp/f02-e1-p.html -w '%{http_code}\n'
grep -F 'name="cardNumber"' /tmp/f02-e1-p.html
grep -F 'data-available-seats="5"' /tmp/f02-e1-p.html
curl -sS "$BASE/events/$E1" -o /tmp/f02-e1-v.html -w '%{http_code}\n'
grep -F '/auth/login' /tmp/f02-e1-v.html
! grep -F 'name="cardNumber"' /tmp/f02-e1-v.html
```

Evidência:

```text
detail_participant_http=200
<input id="cardNumber" name="cardNumber" type="text" inputmode="numeric" autocomplete="cc-number" maxlength="16" pattern="[0-9]{16}" placeholder="4000000000000001" required />
<section class="card" data-event-id="evt_QzlgwZvQ6EIH" data-available-seats="5">
detail_visitor_http=200
href="/auth/login?next=%2Fevents%2Fevt_QzlgwZvQ6EIH"
visitor_has_card_form=NO
```

Participante recebeu 200 com o formulário `cardNumber` e disponibilidade 5; visitante recebeu 200 com link para `/auth/login` e sem formulário de compra.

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
purchase_T1=303 http://localhost:3000/tickets?purchased=tkt_LuXKtcomOpb3&status=pending
T1=tkt_LuXKtcomOpb3
T1_row=pending|10000|8
available_E1=4
```

Resposta imediata 303 para `/tickets?purchased=...&status=pending`; ingresso criado `pending`, preço pago 10000 centavos, código com 8 caracteres e disponibilidade reduzida de 5 para 4.

### C06 — Cartão inválido antes do ingresso (R06) — **APROVADO**

Comandos executados:

```bash
BEFORE=$(PSQL "select count(*) from tickets where event_id = '$E1';")
purchase "$E1" "$JAR_P" 123
AFTER=$(PSQL "select count(*) from tickets where event_id = '$E1';")
[ "$BEFORE" = "$AFTER" ] && echo "sem ticket novo"
available "$E1"
PSQL "select count(*) from information_schema.columns where table_name = 'tickets' and column_name ilike '%card%';"
```

Evidência:

```text
tickets_before=1
purchase_invalid_card=422
tickets_after=1
sem ticket novo
available_E1=4
card_columns=0
```

Cartão com 3 dígitos retornou 422 sem criar ingresso, sem consumir vaga e sem alterar a disponibilidade; não existe coluna `%card%` em `tickets`.

### C07 — Cartão 0001 confirma em 2–5 s (R08) — **APROVADO**

Comandos executados:

```bash
sleep 6
PSQL "select status from tickets where id = '$T1';"
available "$E1"
```

Evidência:

```text
T1_status=confirmed
available_E1=4
```

Após 6 s o ingresso do cartão `0001` estava `confirmed` e a vaga continuava ocupada (disponibilidade 4).

### C08 — Cartão 0002 recusa e libera vaga (R05, R08) — **APROVADO**

Comandos executados:

```bash
E2_NAME="F02 E2 $RUN"
E2=$(create_event "$E2_NAME" 2 "100.00")
publish_event "$E2"
purchase "$E2" "$JAR_P" 4000000000000002
T2=$(PSQL "select id from tickets where event_id = '$E2' order by created_at desc, id desc limit 1;")
PSQL "select status from tickets where id = '$T2';"
sleep 6
PSQL "select status from tickets where id = '$T2';"
available "$E2"
purchase "$E2" "$JAR_P" 4000000000000001
sleep 6
PSQL "select count(*) from tickets where event_id = '$E2' and status = 'confirmed';"
```

Evidência:

```text
E2=evt_HcCvJzE2GYht
publish_E2=303
purchase_E2_0002=303 http://localhost:3000/tickets?purchased=tkt_696Om7CUeRwr&status=pending
T2=tkt_696Om7CUeRwr
T2_status_immediate=pending
T2_status_after_6s=declined
available_E2=2
purchase_E2_0001=303 http://localhost:3000/tickets?purchased=tkt_QcCSHkrRKkBI&status=pending
E2_confirmed_count=1
```

O ingresso `0002` nasceu `pending`, virou `declined` em 6 s, liberou a vaga (disponibilidade voltou a 2) e a compra seguinte com `0001` foi aceita e confirmou (1 confirmado).

### C09 — Final desconhecido recusa rápido (R08) — **APROVADO**

Comandos executados:

```bash
E3_NAME="F02 E3 $RUN"
E3=$(create_event "$E3_NAME" 1 "50.00")
publish_event "$E3"
purchase "$E3" "$JAR_P" 4000000000009999
T3=$(PSQL "select id from tickets where event_id = '$E3' order by created_at desc, id desc limit 1;")
sleep 6
PSQL "select status from tickets where id = '$T3';"
available "$E3"
```

Evidência:

```text
E3=evt_LdFF8y74Yzv3
publish_E3=303
purchase_E3_9999=303 http://localhost:3000/tickets?purchased=tkt_VAyv41izYm7j&status=pending
T3=tkt_VAyv41izYm7j
T3_status_after_6s=declined
available_E3=1
```

Final `9999` recusou em 6 s e liberou a única vaga.

### C10 — Cartão 0003 lento confirma (R06, R08) — **APROVADO**

Comandos executados:

```bash
E4_NAME="F02 E4 $RUN"
E4=$(create_event "$E4_NAME" 1 "80.00")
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
E4=evt_CNKnqRL_9U0Y
publish_E4=303
purchase_E4_0003=303 http://localhost:3000/tickets?purchased=tkt_I55uoQ0tzX46&status=pending
T4=tkt_I55uoQ0tzX46
T4_at_5s=pending
available_E4_at_5s=0
T4_elapsed_s=46
T4_after_45s=confirmed
available_E4_after_45s=0
```

Aos 5 s o ingresso `0003` ainda estava `pending` ocupando a única vaga (disponibilidade 0). Após os 40 s adicionais de espera (46 s de tempo de parede incluindo a sobrecarga dos comandos), estava `confirmed` e a vaga continuou ocupada.

### C11 — Cartão 0004 lento recusa (R06, R08) — **APROVADO**

Comandos executados:

```bash
E5_NAME="F02 E5 $RUN"
E5=$(create_event "$E5_NAME" 1 "80.00")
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
E5=evt_099fXA7sTLoz
publish_E5=303
purchase_E5_0004=303 http://localhost:3000/tickets?purchased=tkt_Ocm_UNcs7OfY&status=pending
T5=tkt_Ocm_UNcs7OfY
T5_at_5s=pending
available_E5_at_5s=0
T5_elapsed_s=47
T5_after_45s=declined
available_E5_after_45s=1
```

Aos 5 s o ingresso `0004` estava `pending` ocupando a vaga; após os 40 s adicionais (47 s de tempo de parede com a sobrecarga dos comandos) estava `declined` e a vaga foi liberada (disponibilidade 1).

### C12 — Escala padrão do gateway — **APROVADO**

Comandos executados:

```bash
docker compose exec -T app printenv GATEWAY_DELAY_SCALE
grep -E '^GATEWAY_DELAY_SCALE=1$' .env.example
```

Evidência:

```text
app_GATEWAY_DELAY_SCALE=1
GATEWAY_DELAY_SCALE=1
env_example_scale1=OK
```

O app em execução estava com escala 1 (confirmado também no `compose.yml`) e `.env.example` contém `GATEWAY_DELAY_SCALE=1`.

### C13 — Pendente bloqueia e recusa libera (R05, R07, R08) — **APROVADO**

Comandos executados:

```bash
E6_NAME="F02 E6 $RUN"
E6=$(create_event "$E6_NAME" 1 "30.00")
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
E6=evt_Xvod-XhHz-dj
publish_E6=303
purchase_E6_0002=303 http://localhost:3000/tickets?purchased=tkt_PEsJb4H44AWY&status=pending
purchase_E6_0001_while_pending=409
available_E6_while_pending=0
available_E6_after_decline=1
purchase_E6_0001_after_release=303 http://localhost:3000/tickets?purchased=tkt_NHjPZDmvRvt5&status=pending
E6_confirmed_count=1
```

Enquanto o primeiro ingresso estava `pending`, a nova compra recebeu 409 e disponibilidade 0; após a recusa, a disponibilidade voltou a 1, a nova compra foi aceita (303) e confirmou.

### C14 — Rajada 30/5 em duas rodadas (R07) — **APROVADO**

Comandos executados:

```bash
E7_NAME="F02 E7 $RUN"
E7=$(create_event "$E7_NAME" 5 "10.00")
publish_event "$E7"
seq 30 | xargs -P 30 -I{} curl -sS -o /dev/null -w '%{http_code}\n' \
  -b "$JAR_P" -X POST "$BASE/events/$E7/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001' | sort | uniq -c
sleep 6
PSQL "select status, count(*) from tickets where event_id = '$E7' group by status order by status;"
available "$E7"
# Repetição em E8 com o mesmo procedimento
```

Evidência:

```text
E7=evt_6Q8SRcEN3Pl1
publish_E7=303
E7_burst_counts:
      5 303
     25 409
E7_303=5 E7_409=25
E7_status_counts:
confirmed|5
available_E7=0
E8=evt_DQiBp3S4lYGl
publish_E8=303
E8_burst_counts:
      5 303
     25 409
E8_303=5 E8_409=25
E8_status_counts:
confirmed|5
available_E8=0
```

As duas rodadas em eventos novos distintos produziram exatamente 5 aceites (303) e 25 recusas por esgotado (409); após 6 s cada evento tinha exatamente 5 ingressos `confirmed` e disponibilidade 0, sem overbook.

### C15 — Código único e formato (R09) — **APROVADO**

Comandos executados:

```bash
PSQL "select count(*), count(distinct code), min(length(code)), max(length(code)) from tickets;"
PSQL "select count(*) from tickets where code !~ '^[A-Z0-9]{8}$';"
PSQL "select id || '|' || event_id || '|' || code || '|' || length(code)
      from tickets where code !~ '^[A-Z0-9]{8}$' order by id;"
PSQL "select count(*), count(distinct code), min(length(code)), max(length(code))
      from tickets where id not like 'tkt_f01_%' and id not like 'tkt_dup_%';"
PSQL "select count(*) from tickets
      where code !~ '^[A-Z0-9]{8}$'
        and id not like 'tkt_f01_%' and id not like 'tkt_dup_%';"
PSQL "select count(*), count(distinct code), min(length(code)), max(length(code))
      from tickets where event_id in ('$E1','$E2','$E3','$E4','$E5','$E6','$E7','$E8');"
PSQL "select count(*) from tickets
      where code !~ '^[A-Z0-9]{8}$'
        and event_id in ('$E1','$E2','$E3','$E4','$E5','$E6','$E7','$E8');"
```

Evidência:

```text
# Consulta literal sobre toda a tabela (inclui fixtures pré-existentes da avaliação da F01)
all_tickets=30|30|8|18
all_invalid_codes=3
invalid_code_rows:
tkt_dup_17973754901278_1|evt_EXKRCKTVkGdu|DUP17973754901278|17
tkt_f01_17973754901278_1|evt_i_KL913onF76|F0117973754901278A|18
tkt_f01_17973754901278_2|evt_i_KL913onF76|F0117973754901278B|18

# Ingressos gerados pelo produto (excluindo apenas os fixtures manuais da avaliação F01)
product_generated_tickets=27|27|8|8
product_generated_invalid_codes=0

# Ingressos criados nesta avaliação (eventos E1–E8 desta rodada)
run_events_codes=18|18|8|8
run_events_invalid_codes=0
```

Não há códigos duplicados em nenhuma das consultas (`count(*) = count(distinct code)` em todas). Todos os 27 ingressos gerados pelo produto (incluindo os 18 desta avaliação e os gerados por F03/F04/F05/testes) têm exatamente 8 caracteres e 0 violações de `^[A-Z0-9]{8}$`. As 3 linhas inválidas da tabela são comprovadamente fixtures manuais pré-existentes da avaliação da F01 (`tkt_f01_*` e `tkt_dup_*`, registrados em `reports/eval-001.md` C24) e não foram geradas pela F02. O comportamento de geração de código da F02 cumpre o contrato.

### C16 — “Meus ingressos” e isolamento (R09) — **APROVADO**

Comandos executados:

```bash
CODE1=$(PSQL "select code from tickets where id = '$T1';")
curl -sS -b "$JAR_P" "$BASE/tickets" -o /tmp/f02-tickets-p.html -w '%{http_code}\n'
grep -F "$CODE1" /tmp/f02-tickets-p.html
grep -F 'data-ticket-code' /tmp/f02-tickets-p.html
grep -F 'confirmado' /tmp/f02-tickets-p.html
# Registro do segundo participante, compra em E1 e verificação de isolamento
curl ... -X POST "$BASE/auth/register" --data-urlencode "email=$EMAIL_P2" ...
purchase "$E1" "$JAR_P2" 4000000000000001
# consulta TP2/CODE2 e sleep 6
curl -sS -b "$JAR_P2" "$BASE/tickets" | grep -F "$CODE2"
curl -sS -b "$JAR_P" "$BASE/tickets" -o /tmp/f02-tickets-p2.html
! grep -F "$CODE2" /tmp/f02-tickets-p2.html
```

Evidência:

```text
CODE1=AR50GLLP
tickets_participant_http=200
CODE1_visible=YES
<tr data-ticket-code="AR50GLLP" data-ticket-status="confirmed">
data-ticket-code_present=YES
confirmado_label_present=YES
register_P2_http=303
purchase_E1_P2=303 http://localhost:3000/tickets?purchased=tkt_t0EOZaepXm_I&status=pending
TP2=tkt_t0EOZaepXm_I CODE2=MN87ZPMU
P2_sees_CODE2=YES
P_sees_CODE2=NO
```

O participante da seed viu em “Meus ingressos” (200) o próprio ingresso com evento, status `confirmado` e código `AR50GLLP`, com `data-ticket-code`/`data-ticket-status`. O segundo participante registrado (303) viu o próprio código `MN87ZPMU`, enquanto o participante da seed não vê o código alheio.

### C17 — Preço congelado (R03, R12) — **APROVADO**

Comandos executados:

```bash
E9_NAME="F02 E9 $RUN"
E9=$(create_event "$E9_NAME" 2 "100.00")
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
E9=evt_uVtWU1Y0oWAj
publish_E9=303
purchase_E9_first=303 http://localhost:3000/tickets?purchased=tkt_d8US5r5SUTsr&status=pending
T9=tkt_d8US5r5SUTsr
edit_E9_price150=303 http://localhost:3000/organizer/events/evt_uVtWU1Y0oWAj?updated=1
T9_price_paid=10000
E9_price_cents=15000
purchase_E9_second=303 http://localhost:3000/tickets?purchased=tkt_yHfRhf1AEl4x&status=pending
T9B=tkt_yHfRhf1AEl4x
T9B_price_paid=15000
```

O ingresso antigo manteve `price_paid_cents=10000` após o preço do evento passar a 15000; a compra posterior registrou 15000.

### C18 — Rascunho/cancelado não vendem (R02, R11) — **APROVADO**

Comandos executados:

```bash
E10_NAME="F02 E10 $RUN"
E10=$(create_event "$E10_NAME" 3 "40.00")
curl -sS "$BASE/" | grep -F "data-event-id=\"$E10\""
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/events/$E10"
purchase "$E10" "$JAR_P" 4000000000000001
publish_event "$E10"
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/events/$E10"
PSQL "update events set status = 'cancelled', cancelled_at = now() where id = '$E10';"
curl -sS "$BASE/" | grep -F "data-event-id=\"$E10\""
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/events/$E10"
purchase "$E10" "$JAR_P" 4000000000000001
PSQL "select count(*) from tickets where event_id = '$E10';"
```

Evidência:

```text
E10=evt_dTTL9QyxcmY6
draft_in_home=NO
draft_detail_http=404
draft_purchase=404
publish_E10=303
published_detail_http=200
UPDATE 1
cancelled_in_home=NO
cancelled_detail_http=404
cancelled_purchase=404
E10_tickets=0
```

Rascunho e cancelado ficaram fora da vitrine, com detalhe e compra retornando 404; após publicar, o detalhe respondeu 200; o cancelamento por fixture SQL não afetou ingressos (0 ingressos).

### C19 — Ingresso de parceiro não vaza para o participante (R06, R09, R12) — **APROVADO**

Comandos executados:

```bash
BEFORE=$(available "$E1")
PARTNER_CODE="P${RUN: -7}"
PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values
        ('tkt_f02_partner_${RUN}', '$E1', null, 'partner@example.com',
         '$PARTNER_CODE', 'pending', 10000);"
AFTER=$(available "$E1")
[ "$BEFORE" -eq $((AFTER + 1)) ] && echo "parceiro ocupa vaga"
curl -sS -b "$JAR_P" "$BASE/tickets" | grep -F "$PARTNER_CODE" && echo "ERRO: ingresso de parceiro visível"
```

Evidência:

```text
INSERT 0 1
BEFORE=3 AFTER=2 PARTNER_CODE=P7926071
parceiro ocupa vaga=YES
partner_visible_to_P=NO
```

A inserção de ingresso de parceiro (`user_id NULL`) reduziu a disponibilidade de 3 para 2 (ocupa vaga) e o código `P7926071` não apareceu em “Meus ingressos” do participante.

### C20 — Callback tardio não sobrescreve cancelado (R11) — **APROVADO**

Comandos executados:

```bash
E11_NAME="F02 E11 $RUN"
E11=$(create_event "$E11_NAME" 1 "60.00")
publish_event "$E11"
purchase "$E11" "$JAR_P" 4000000000000003
T11=$(PSQL "select id from tickets where event_id = '$E11' order by created_at desc, id desc limit 1;")
PSQL "update tickets set status = 'cancelled' where id = '$T11';"
sleep 45
PSQL "select status from tickets where id = '$T11';"
```

Evidência:

```text
E11=evt_vU1PdgQE67Sx
publish_E11=303
purchase_E11_0003=303 http://localhost:3000/tickets?purchased=tkt_FgcgViHr5Soc&status=pending
T11=tkt_FgcgViHr5Soc
UPDATE 1
T11_after_45s=cancelled
```

O ingresso pendente do cartão lento `0003` foi marcado `cancelled` logo após a compra; após 45 s (acima do máximo de 40 s da faixa lenta), o callback do gateway já havia ocorrido e o status permaneceu `cancelled`, comprovando o guard condicional da F02 (lado F02 de XF-07).

### C21 — Esgotado na vitrine e na compra (R05, R07) — **APROVADO**

Comandos executados:

```bash
E12_NAME="F02 E12 $RUN"
E12=$(create_event "$E12_NAME" 1 "20.00")
publish_event "$E12"
purchase "$E12" "$JAR_P" 4000000000000001
sleep 6
curl -sS -b "$JAR_P" "$BASE/events/$E12" -o /tmp/f02-e12.html
grep -F 'Ingressos esgotados' /tmp/f02-e12.html
grep -F 'data-available-seats="0"' /tmp/f02-e12.html
curl -sS -o /tmp/f02-e12-buy.html -w '%{http_code}\n' -b "$JAR_P" \
  -X POST "$BASE/events/$E12/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001'
grep -F 'Ingressos esgotados' /tmp/f02-e12-buy.html
PSQL "select count(*) from tickets where event_id = '$E12';"
```

Evidência:

```text
E12=evt_qLWXo59gFdSS
publish_E12=303
purchase_E12_0001=303 http://localhost:3000/tickets?purchased=tkt_aNfwW1DiUfqU&status=pending
E12_detail_http=200
detail_esgotado_present=YES
    <p><strong>Ingressos esgotados</strong></p>
<section class="card" data-event-id="evt_qLWXo59gFdSS" data-available-seats="0">
purchase_soldout_http=409
buy_body_esgotado=YES
  <p>Ingressos esgotados</p>
E12_tickets=1
```

O detalhe com 0 vagas exibiu `Ingressos esgotados` e `data-available-seats="0"`; novo POST respondeu 409 com `Ingressos esgotados` e nenhum ingresso novo foi criado.

### C22 — Rótulos de status em “Meus ingressos” (R08, R11) — **APROVADO**

Comandos executados:

```bash
E13_NAME="F02 E13 $RUN"
E13=$(create_event "$E13_NAME" 2 "70.00")
publish_event "$E13"
purchase "$E13" "$JAR_P" 4000000000000003
PSQL "insert into tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values
        ('tkt_f02_cancel_${RUN}', '$E13',
         (select id from users where email = 'participante@catraca.local'),
         null, 'CNCL${RUN: -4}', 'cancelled', 10000),
        ('tkt_f02_refund_${RUN}', '$E13',
         (select id from users where email = 'participante@catraca.local'),
         null, 'RFND${RUN: -4}', 'refunded', 10000);"
curl -sS -b "$JAR_P" "$BASE/tickets" -o /tmp/f02-tickets-status.html -w '%{http_code}\n'
grep -F 'pendente' /tmp/f02-tickets-status.html
grep -F 'confirmado' /tmp/f02-tickets-status.html
grep -F 'recusado' /tmp/f02-tickets-status.html
grep -F 'cancelado' /tmp/f02-tickets-status.html
grep -F 'estornado' /tmp/f02-tickets-status.html
grep -F 'data-ticket-status="pending"' /tmp/f02-tickets-status.html
```

Evidência:

```text
E13=evt_W7_Ld9rAnKhQ
publish_E13=303
purchase_E13_0003=303 http://localhost:3000/tickets?purchased=tkt_9N-I4ulFYx20&status=pending
INSERT 0 2
tickets_page_http=200
label_pendente=YES
label_confirmado=YES
label_recusado=YES
label_cancelado=YES
label_estornado=YES
data-ticket-status_pending=YES
<tr data-ticket-code="6GZJB212" data-ticket-status="pending">
<td>pendente</td> / <td>confirmado</td> / <td>recusado</td> / <td>cancelado</td> / <td>estornado</td>
```

A página “Meus ingressos” (200) exibiu os cinco rótulos em português e o status de máquina `data-ticket-status="pending"` para o ingresso pendente.

### C23 — Acesso à compra (R13) — **APROVADO**

Comandos executados:

```bash
# Visitante
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001'
# Organizador
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" \
  -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001'
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" "$BASE/tickets"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' "$BASE/tickets"
```

Evidência:

```text
visitor_purchase=303 http://localhost:3000/auth/login?next=%2Fevents%2Fevt_QzlgwZvQ6EIH
organizer_purchase=403
organizer_tickets=403
visitor_tickets=303 http://localhost:3000/auth/login?next=%2Ftickets
```

Visitante foi redirecionado 303 ao login com `next` para o evento ou para `/tickets`; organizador recebeu 403 tanto para comprar quanto para acessar “Meus ingressos”.

### C24 — Disponibilidade e evento cancelado (R05) — **APROVADO**

Comandos executados:

```bash
PSQL "select greatest(e.capacity - count(t.id), 0)
      from events e left join tickets t on t.event_id = e.id
        and t.status in ('pending', 'confirmed')
      where e.id = '$E7' group by e.capacity;"
PSQL "select status from events where id = '$E10';"
PSQL "select count(*) from tickets where event_id = '$E10';"
available "$E10"
curl -sS "$BASE/" -o /tmp/f02-home.html
grep -F "data-event-id=\"$E7\"" /tmp/f02-home.html
grep -F "data-event-id=\"$E10\"" /tmp/f02-home.html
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
E14_NAME="F02 E14 $RUN"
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
E14=evt_Ak0ReY0MOaj_
publish_E14=303
purchase_E14_1=303 http://localhost:3000/tickets?purchased=tkt_cIgG9z0Va-HU&status=pending
purchase_E14_2=303 http://localhost:3000/tickets?purchased=tkt_l4v_dDa7RihV&status=pending
E14_confirmed=2
edit_E14_capacity1=422
E14_capacity_after_reject=2
edit_E14_capacity3=303 http://localhost:3000/organizer/events/evt_Ak0ReY0MOaj_?updated=1
E14_capacity_after_accept=3
```

Com 2 ingressos `confirmed` criados pela compra da F02, reduzir a lotação para 1 pela edição da F01 foi rejeitado (422) e a lotação permaneceu 2; aumentar para 3 foi aceito (303) e a lotação passou a 3. A compra da F02 e a edição de lotação da F01 compartilham a mesma ocupação (XF-01 integral).

---

## Imutabilidade do relatório

Este relatório (`reports/eval-002.md`) é **imutável após o commit que o criar**. Não deve ser editado, renomeado, corrigido nem receber `git commit --amend` depois de commitado. Qualquer correção ou reavaliação deve gerar um novo relatório com numeração global sequencial (`reports/eval-NNN.md`).

A avaliação foi conduzida por subagente independente em sessão/contexto separado do implementador. Pelo avaliador, nenhum arquivo do repositório além de `reports/eval-002.md` foi criado ou modificado; scripts e arquivos temporários ficaram fora do repositório.
