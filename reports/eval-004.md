# Avaliação Independente — F04-checkin-dashboard

## Metadados

| Campo | Valor |
|---|---|
| Feature | `F04-checkin-dashboard` |
| Wave | 3 |
| Data | 2026-12-15 |
| Commit avaliado | `d47f89007c148e72469a1169647678b7f914f247` |
| Ferramenta | OpenCode |
| Modelo | DeepSeek V4.1 Flash 1214 |
| Ambiente | Ubuntu (WSL) + Docker Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Contrato | `docs/features/F04-checkin-dashboard/contract.md` |
| Execução | `RUN=179737622128267` (IDs: E1=`evt_nHvUlbjeTXVs`, E2=`evt_GwHsDLgTckc2`, E3=`evt_DWiKSlTAfcRM`, E4=`evt__aW-dg4ENqrb`, E5=`evt_DNEn8Yg4U9oW`) |

## Resumo e veredito geral

**Veredito geral: APROVADO.**

Todos os itens C01–C17 do contrato da F04 foram executados de fato contra o produto em execução e passaram. As cinco mensagens exatas de R10, a ordem normativa 1–5, a atomicidade do check-in concorrente (1 `Entrada liberada` e 9 `Ingresso já utilizado` em 10 requisições simultâneas) e os seis números do painel de R12 (incluindo receita pelo preço pago e evento cancelado) correspondem ao contrato. Não há itens reprovados.

## Contexto de execução

Scripts temporários executados fora do repositório (`/tmp` e `C:\Users\yagop\AppData\Local\Temp\opencode`) usando `BASE=http://localhost:3000`, `COMPOSE=(docker compose)` e `PSQL() { docker compose exec -T db psql -U catraca -d catraca -Atc "$1"; }`. Login dos três usuários da seed retornou `303` (`organizador.a@catraca.local`, `organizador.b@catraca.local`, `participante@catraca.local`).

---

## C01 — Subida e gates

**Veredito: APROVADO**

Comandos:

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health/ready
./scripts/gates.sh
```

Evidência:

- `./scripts/up.sh` subiu PostgreSQL 16 + app, aguardou `/health/ready` e imprimiu `Catraca pronta: http://localhost:3000`.
- `GET /health` → `200`; `GET /health/ready` → `200`.
- `./scripts/gates.sh` executou `npm run typecheck` (`tsc --noEmit`, sem erros) e `vitest run`: `Test Files 10 passed (10)`, `Tests 97 passed (97)`, incluindo `tests/f04.integration.test.ts (7 tests)` e `tests/f04.unit.test.ts (9 tests)`; saída final `Gates concluídos com sucesso.` (exit 0).

## C02 — Página de gestão com check-in e painel (R04, R10, R12)

**Veredito: APROVADO**

Comandos:

```bash
login organizador.a@catraca.local "$JAR_A"   # 303
login organizador.b@catraca.local "$JAR_B"   # 303
login participante@catraca.local "$JAR_P"    # 303
event_post /organizer/events "$JAR_A" "F04 E1 $RUN" "Teatro F04" "2030-08-10T20:00" 10 "100.00"  # 303
publish_event "$E1"  # 303
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f04-e1.html -w '%{http_code}\n'
grep -F 'name="code"' /tmp/f04-e1.html
# grep dos seis data-panel-*
```

Evidência:

- Logins: A=`303`, B=`303`, P=`303`; criação de E1=`evt_nHvUlbjeTXVs` retornou `303`; publicação retornou `303`.
- `GET /organizer/events/evt_nHvUlbjeTXVs` → `200`.
- `grep -cF 'name="code"'` → `1` (formulário de check-in presente).
- Painel no evento sem ingressos (valores extraídos do HTML):
  - `data-panel-confirmed="0"`
  - `data-panel-pending="0"`
  - `data-panel-checkins="0"`
  - `data-panel-available="10"`
  - `data-panel-revenue-cents="0"`
  - `data-panel-refunded="0"`
- Resultado 0/0/0/10/0/0 conforme esperado.

## C03 — Fixtures de status para o painel

**Veredito: APROVADO**

Comandos:

```sql
insert into tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in_at)
values
  ('tkt_f04_c1_179737622128267', 'evt_nHvUlbjeTXVs', 'usr_seed_participant', null, 'C1128267', 'confirmed', 10000, null),
  ('tkt_f04_c2_179737622128267', 'evt_nHvUlbjeTXVs', 'usr_seed_participant', null, 'C2128267', 'confirmed', 15000, now()),
  ('tkt_f04_c3_179737622128267', 'evt_nHvUlbjeTXVs', 'usr_seed_participant', null, 'C3128267', 'pending', 10000, null),
  ('tkt_f04_c4_179737622128267', 'evt_nHvUlbjeTXVs', null, 'declined@example.com', 'C4128267', 'declined', 10000, null),
  ('tkt_f04_c5_179737622128267', 'evt_nHvUlbjeTXVs', null, 'cancelled@example.com', 'C5128267', 'cancelled', 10000, null),
  ('tkt_f04_c6_179737622128267', 'evt_nHvUlbjeTXVs', null, 'refunded@example.com', 'C6128267', 'refunded', 10000, null),
  ('tkt_f04_c7_179737622128267', 'evt_nHvUlbjeTXVs', null, 'partner@example.com', 'C7128267', 'confirmed', 20000, null);

select status, count(*) from tickets where event_id = 'evt_nHvUlbjeTXVs' group by status order by status;
```

Evidência:

- Inserção: `INSERT 0 7`, exit 0.
- Saída SQL:
  ```text
  cancelled|1
  confirmed|3
  declined|1
  pending|1
  refunded|1
  ```
- 3 confirmados, 1 pendente, 1 recusado, 1 cancelado e 1 estornado no E1.

## C04 — Código inválido ou de outro evento (R10)

**Veredito: APROVADO**

Comandos:

```bash
E2=$(create_event "F04 E2 $RUN" 2 "50.00")   # evt_GwHsDLgTckc2
publish_event "$E2"  # 303
# insere ticket confirmado 'O1128267' no E2 com checked_in_at null
checkin "$E1" "O1128267" /tmp/f04-invalid-other.html   # 200
checkin "$E1" "ZZZZZZZZ" /tmp/f04-invalid.html         # 200
grep -F 'Ingresso inválido para este evento' /tmp/f04-invalid-other.html
grep -F 'Ingresso inválido para este evento' /tmp/f04-invalid.html
```

Evidência:

- Código de outro evento (E2) submetido em E1: HTTP `200`, `<p data-checkin-message="Ingresso inválido para este evento">` e `<strong>Ingresso inválido para este evento</strong>`; `grep -cF` = `2`. O ingresso de E2 permaneceu com `checked_in_at IS NULL` → `t` (nenhum check-in).
- Código inexistente `ZZZZZZZZ` em E1: HTTP `200`, mesma mensagem exata; `grep -cF` = `2`.

## C05 — Evento cancelado e ordem 2 (R10, R11)

**Veredito: APROVADO**

Comandos:

```bash
E3=$(create_event "F04 E3 $RUN" 2 "60.00")   # evt_DWiKSlTAfcRM
publish_event "$E3"  # 303
# insere ticket confirmado 'X1128267' em E3
# fixture SQL: events.status='cancelled', cancelled_at=now(); tickets.status='refunded'
checkin "$E3" "X1128267" /tmp/f04-canceled.html  # 200
grep -F 'Evento cancelado' /tmp/f04-canceled.html
```

Evidência:

- Fixture aplicada: `UPDATE 1` no evento e `UPDATE 1` no ingresso; estado do ingresso: `refunded|t` (`checked_in_at` nulo).
- Check-in com código válido em evento cancelado: HTTP `200`, `<p data-checkin-message="Evento cancelado">` e `<strong>Evento cancelado</strong>`; `grep -cF 'Evento cancelado'` = `3` (banner da página + mensagem).

## C06 — Ingresso não confirmado (R10)

**Veredito: APROVADO**

Comandos:

```bash
for code in C3128267 C4128267 C5128267 C6128267; do
  checkin "$E1" "$code" "/tmp/f04-notconfirmed-$code.html"
  grep -F 'Ingresso não confirmado' "/tmp/f04-notconfirmed-$code.html"
done
```

Evidência (HTTP `200` em todos; `grep -cF 'Ingresso não confirmado'` = `2` em todos):

```text
C3128267 (pending)   -> Ingresso não confirmado
C4128267 (declined)  -> Ingresso não confirmado
C5128267 (cancelled) -> Ingresso não confirmado
C6128267 (refunded)  -> Ingresso não confirmado
```

## C07 — Ingresso já utilizado (R10)

**Veredito: APROVADO**

Comandos:

```bash
checkin "$E1" "C2128267" /tmp/f04-used.html  # 200
grep -F 'Ingresso já utilizado' /tmp/f04-used.html
```

Evidência:

- HTTP `200`; mensagem exata `Ingresso já utilizado`; `grep -cF` = `2`. O ingresso C2 é `confirmed` com `checked_in_at` preenchido pela fixture.

## C08 — Entrada liberada e atomicidade (R10)

**Veredito: APROVADO**

Comandos:

```bash
checkin "$E1" "C1128267" /tmp/f04-success.html  # 200
grep -F 'Entrada liberada' /tmp/f04-success.html
PSQL "select status, (checked_in_at is not null) from tickets where id = 'tkt_f04_c1_179737622128267';"
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f04-after-c08.html
echo "checkins=$(panel_val /tmp/f04-after-c08.html checkins)"
```

Evidência:

- HTTP `200`; `<p data-checkin-message="Entrada liberada">` e `<strong>Entrada liberada</strong>`; `grep -cF` = `2`.
- SQL do ingresso: `confirmed|t` (status permaneceu `confirmed` e `checked_in_at` foi preenchido).
- Painel após C08: `checkins=2` (C1 + C2).

## C09 — Ordem completa de R10

**Veredito: APROVADO**

Comandos: os cinco POSTs do contrato em sequência, cada um com `# 200` e grep da mensagem correspondente.

Evidência:

1. `checkin "$E3" "O1128267"` (código de E2 em evento cancelado E3): HTTP `200`, mensagem de check-in `Ingresso inválido para este evento` (`<p data-checkin-message="Ingresso inválido para este evento">`). A página também exibe o banner estático `Evento cancelado` do evento cancelado, mas a resposta do check-in é a ordem 1, sem antecipar a ordem 2.
2. `checkin "$E3" "X1128267"` (evento cancelado): HTTP `200`, `Evento cancelado`.
3. `checkin "$E1" "C3128267"` (pending): HTTP `200`, `Ingresso não confirmado`.
4. `checkin "$E1" "C2128267"` (já utilizado): HTTP `200`, `Ingresso já utilizado`.
5. `checkin "$E1" "C7128267"` (confirmed não utilizado, parceiro): HTTP `200`, `Entrada liberada`.

Cada situação retornou a mensagem da sua posição na ordem.

## C10 — Check-in concorrente (R10)

**Veredito: APROVADO**

Comandos:

```bash
E4=$(create_event "F04 E4 $RUN" 5 "70.00")  # evt__aW-dg4ENqrb
publish_event "$E4"  # 303
# insere ticket confirmado 'Q1128267' em E4
for i in $(seq 1 10); do
  curl -sS -o "/tmp/f04-conc-$i.html" -b "$JAR_A" \
    -X POST "$BASE/organizer/events/$E4/check-in" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "code=Q1128267" &
done
wait
grep -l 'Entrada liberada' /tmp/f04-conc-*.html | wc -l
grep -l 'Ingresso já utilizado' /tmp/f04-conc-*.html | wc -l
PSQL "select count(*) from tickets where event_id = 'evt__aW-dg4ENqrb' and checked_in_at is not null;"
```

Evidência:

- `liberadas=1`
- `utilizadas=9`
- Nenhuma resposta com outra mensagem (`other_msgs=` vazio).
- SQL `count(*)` de ingressos com `checked_in_at` preenchido no evento = `1`.
- Estado do ingresso: `confirmed|t`.
- Exatamente uma `Entrada liberada` e nove `Ingresso já utilizado`; `checked_in_at` gravado uma única vez.

## C11 — Definições do painel (R12, R05)

**Veredito: APROVADO**

Comandos:

```bash
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f04-panel.html -w '%{http_code}\n'
# panel_val para os seis atributos
# grep -F para os seis rótulos
```

Evidência:

- HTTP `200`.
- Atributos:
  ```text
  confirmados=3
  pendentes=1
  checkins=3
  disponiveis=6
  receita=45000
  estornados=1
  ```
- Rótulos presentes (grep `-cF` = `1` para cada): `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`.
- Bate com o esperado: Confirmados 3 (C1/C2/C7), Pendentes 1 (C3), Check-ins 3 (C1/C2/C7), disponíveis 6 (10 − 1 pending − 3 confirmed), receita 45000, estornados 1 (C6).

## C12 — Receita pelo preço pago (R03, R12)

**Veredito: APROVADO**

Comandos:

```bash
PSQL "select price_paid_cents from tickets
      where id in ('tkt_f04_c1_179737622128267', 'tkt_f04_c2_179737622128267', 'tkt_f04_c7_179737622128267')
      order by price_paid_cents;"
echo "receita=$(panel_val /tmp/f04-panel.html revenue-cents)"
```

Evidência:

- Saída SQL:
  ```text
  10000
  15000
  20000
  ```
- `receita=45000` (soma 10000+15000+20000); o ingresso `refunded` de 10000 (C6) não entra na receita.

## C13 — Check-in incrementa só Check-ins (R10, R12)

**Veredito: APROVADO**

Comandos:

```bash
echo "antes=$(panel_val /tmp/f04-after-c08.html checkins)"
echo "depois=$(panel_val /tmp/f04-panel.html checkins)"
echo "confirmados=$(panel_val /tmp/f04-panel.html confirmed)"
echo "receita=$(panel_val /tmp/f04-panel.html revenue-cents)"
```

Evidência:

- `antes=2` (após C08, C1 e C2 com check-in)
- `depois=3` (após C09, C7 também com check-in)
- `confirmados=3` (inalterado)
- `receita=45000` (inalterada)
- O check-in não removeu confirmados nem receita; apenas incrementou Check-ins.

## C14 — Ambos os canais (R12)

**Veredito: APROVADO**

Comandos:

```bash
PSQL "select
        count(*) filter (where user_id is not null) as participante,
        count(*) filter (where user_id is null) as parceiro
      from tickets
      where event_id = 'evt_nHvUlbjeTXVs' and status = 'confirmed';"
echo "confirmados=$(panel_val /tmp/f04-panel.html confirmed)"
```

Evidência:

- Saída SQL: `2|1` (dois confirmados de participante, um de parceiro).
- `confirmados=3` no painel; todos contam igualmente.

## C15 — Evento cancelado: painel e check-in (R10, R11, R12; lado F04 de XF-08)

**Veredito: APROVADO**

Comandos:

```bash
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E3" -o /tmp/f04-cancel-panel.html -w '%{http_code}\n'
# panel_val dos seis atributos
checkin "$E3" "X1128267" /tmp/f04-cancel-checkin.html  # 200
grep -F 'Evento cancelado' /tmp/f04-cancel-checkin.html
```

Evidência:

- `GET /organizer/events/evt_DWiKSlTAfcRM` → `200`.
- Painel do evento cancelado:
  ```text
  confirmados=0
  pendentes=0
  checkins=0
  disponiveis=0
  receita=0
  estornados=1
  ```
- A página contém `Evento cancelado` (grep `-cF` = `1`).
- POST de check-in em E3 com `X1128267`: HTTP `200`; `<p data-checkin-message="Evento cancelado">`; `grep -cF 'Evento cancelado'` = `3`.

## C16 — Acesso ao check-in e painel (R13; XF-04)

**Veredito: APROVADO**

Comandos: GET/POST de `/organizer/events/$E1` (e `/check-in`) como A, B, participante e visitante.

Evidência:

```text
A GET  -> 200
B GET  -> 404   (corpo sem nome de E1: grep=0; sem data-panel-*: grep=0)
B POST -> 404   (/organizer/events/evt_nHvUlbjeTXVs/check-in)
P GET  -> 403   (corpo sem nome de E1: grep=0; sem data-panel-*: grep=0)
P POST -> 403
V GET  -> 303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_nHvUlbjeTXVs
V POST -> 303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_nHvUlbjeTXVs%2Fcheck-in
```

- Nenhum dado de E1 exposto para B, participante ou visitante (visitante redirecionado ao login).

## C17 — Evento sem ingressos

**Veredito: APROVADO**

Comandos:

```bash
E5=$(create_event "F04 E5 $RUN" 3 "40.00")  # evt_DNEn8Yg4U9oW
publish_event "$E5"  # 303
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E5" -o /tmp/f04-empty.html -w '%{http_code}\n'
# panel_val para confirmed, pending, checkins, available, revenue-cents, refunded
```

Evidência:

- `GET /organizer/events/evt_DNEn8Yg4U9oW` → `200`.
- Valores:
  ```text
  confirmed=0
  pending=0
  checkins=0
  available=3
  revenue-cents=0
  refunded=0
  ```
- Painel vazio com disponibilidade igual à lotação (3), conforme esperado.

---

## Conclusão

C01–C17 aprovados sem ressalvas. A verificação do lado F04 de XF-08 em C05/C09/C15 usou fixtures SQL de evento cancelado/ingressos estornados, conforme permitido pelo contrato; a ação real de cancelamento pertence à F05.

## Imutabilidade do relatório

Este relatório (`reports/eval-004.md`) é imutável após o commit que o criar. Não deve ser editado, renomeado, corrigido nem receber `git commit --amend`; qualquer correção futura gera um novo relatório com novo número sequencial. A prova de imutabilidade é:

```bash
git log --format="%h %ad" --date=iso -- reports/eval-004.md
```
