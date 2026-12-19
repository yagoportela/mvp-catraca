# Avaliação Independente — F04-checkin-dashboard

## Metadados

| Campo | Valor |
|---|---|
| Feature | `F04-checkin-dashboard` |
| Wave | 3 |
| Data | 2026-12-19 |
| Commit avaliado | `437875fe0c8b97551cb72dba2a1a641ed639f4cb` |
| Ferramenta | GitHub Copilot (VS Code) — subagente independente em contexto separado |
| Modelo | deepseek-flash (custom endpoint do runtime) |
| Ambiente | Windows + WSL Ubuntu + Podman/Docker Compose, PostgreSQL 16, app em http://localhost:3000, GATEWAY_DELAY_SCALE=1 |
| Contrato | `docs/features/F04-checkin-dashboard/contract.md` (C01–C17) |
| Execução | `RUN=1797685194` (`SUF=685194`; E1=`evt_4xJTwyiCYzDi`, E2=`evt_Y21LKfj46q9u`, E3=`evt_EyZxw2Iw1QPn`, E4=`evt_RtvXMoficqlJ`, E5=`evt_kGC5MarxqSIZ`) |

## Resumo e veredito geral

**Veredito geral: APROVADO.**

Todos os itens C01–C17 do contrato da F04 foram verificados contra o produto em execução na `main` (commit `437875f`) e passaram. As cinco mensagens exatas de R10, a ordem normativa 1–5, a atomicidade do check-in concorrente (1 `Entrada liberada` e 9 `Ingresso já utilizado` em 10 POSTs simultâneos), os seis números do painel de R12 (incluindo receita por `price_paid_cents`, ambos os canais e evento cancelado) e o isolamento por dono/papel correspondem ao contrato. Não há itens reprovados nem não verificados.

## Contexto de execução

- `git rev-parse HEAD` → `437875fe0c8b97551cb72dba2a1a641ed639f4cb` (inicia com `437875f`, conforme exigido).
- Produto já no ar via `./scripts/up.sh` (containers `catraca-mvp-novo-app-1` e `catraca-mvp-novo-db-1` `Up`); `GET /health` → `200`, `GET /health/ready` → `200`.
- Autenticação por cookie de sessão extraído do `Set-Cookie` de `POST /auth/login` (status `303` para os três usuários da seed).
- Banco de dados do produto: `docker compose exec -T db psql -U catraca -d catraca -Atc "..."`.
- Suíte automatizada executada em banco isolado `eval_009` (criado e removido ao final), sem tocar o banco compartilhado `catraca_test` e sem executar `./scripts/gates.sh`. Os containers do produto não foram parados nem reiniciados.
- Fixtures identificadas com prefixos `tkt_f04_*_1797685194` e códigos `C1..C7`/`O1`/`X1`/`Q1` + sufixo `685194`.

---

## C01 — Subida e gates

**Veredito: APROVADO**

Comandos:

```bash
curl -sS -o /dev/null -w 'health=%{http_code}' http://localhost:3000/health
curl -sS -o /dev/null -w 'ready=%{http_code}'  http://localhost:3000/health/ready
docker compose ps --format '{{.Name}} {{.Status}}'
docker compose exec -T db psql -U catraca -d catraca -Atc 'CREATE DATABASE eval_009;'
docker compose run --rm --no-deps \
  -e DATABASE_URL=postgres://catraca:catraca@db:5432/eval_009 \
  -e TEST_DATABASE_URL=postgres://catraca:catraca@db:5432/eval_009 \
  -e NODE_ENV=test -e GATEWAY_DELAY_SCALE=0.01 -e TEST_GATEWAY_DELAY_SCALE=0.01 \
  --entrypoint sh app -lc 'npm run typecheck && npm test'
docker compose exec -T db psql -U catraca -d catraca -Atc 'DROP DATABASE IF EXISTS eval_009;'
```

Evidência:

- Produto no ar: `catraca-mvp-novo-app-1 Up`, `catraca-mvp-novo-db-1 Up`; `/health` → `200`; `/health/ready` → `200`.
- `npm run typecheck` (`tsc --noEmit`): sem erros.
- `vitest run`: `Test Files 10 passed (10)`, `Tests 97 passed (97)`, incluindo `tests/f04.integration.test.ts (7 tests)` (check-in/painel vazio, cinco mensagens R10, receita por preço pago, ordem em evento cancelado, 10 check-ins concorrentes, isolamento por organizador/papel, painel vazio) e `tests/f04.unit.test.ts (9 tests)` (ordem R10, strings normativas, derivação do painel). Exit code `0`. (O bloco `./scripts/gates.sh` não foi executado diretamente para não colidir com outros avaliadores no banco compartilhado `catraca_test`, conforme orientação; a suíte equivalente rodou em banco próprio `eval_009`, já removido.) Observação: `./scripts/up.sh` já havia sido executado para subir o ambiente; o comando não foi reexecutado para não reiniciar os containers em uso.

## C02 — Página de gestão com check-in e painel (R04, R10, R12)

**Veredito: APROVADO**

Comandos:

```bash
login organizador.a@catraca.local / organizador.b@catraca.local / participante@catraca.local  # 303
POST /organizer/events  (nome "F04 E1 685194", local "Teatro F04", startsAt 2030-08-10T20:00, capacity 10, price 100.00)
POST /organizer/events/$E1/publish
GET  /organizer/events/$E1  (como organizador A)
grep -F 'name="code"' ; grep dos seis data-panel-*
```

Evidência:

- Logins dos três usuários: `303`; criação de E1=`evt_4xJTwyiCYzDi` → `303 ...?created=1`; publicação → `303`.
- `GET /organizer/events/evt_4xJTwyiCYzDi` → `200`.
- `grep -cF 'name="code"'` → `1` (formulário de check-in presente).
- Painel sem ingressos:
  ```text
  confirmed=0
  pending=0
  checkins=0
  available=10
  revenue-cents=0
  refunded=0
  ```
- Resultado 0/0/0/10/0/0 conforme esperado.

## C03 — Fixtures de status para o painel

**Veredito: APROVADO**

Comandos:

```sql
insert into tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in_at) values
  ('tkt_f04_c1_1797685194', 'evt_4xJTwyiCYzDi', '<participante>', null, 'C1685194', 'confirmed', 10000, null),
  ('tkt_f04_c2_1797685194', 'evt_4xJTwyiCYzDi', '<participante>', null, 'C2685194', 'confirmed', 15000, now()),
  ('tkt_f04_c3_1797685194', 'evt_4xJTwyiCYzDi', '<participante>', null, 'C3685194', 'pending',   10000, null),
  ('tkt_f04_c4_1797685194', 'evt_4xJTwyiCYzDi', null, 'declined@example.com',  'C4685194', 'declined',  10000, null),
  ('tkt_f04_c5_1797685194', 'evt_4xJTwyiCYzDi', null, 'cancelled@example.com', 'C5685194', 'cancelled', 10000, null),
  ('tkt_f04_c6_1797685194', 'evt_4xJTwyiCYzDi', null, 'refunded@example.com',  'C6685194', 'refunded',  10000, null),
  ('tkt_f04_c7_1797685194', 'evt_4xJTwyiCYzDi', null, 'partner@example.com',   'C7685194', 'confirmed', 20000, null);
select status, count(*) from tickets where event_id = 'evt_4xJTwyiCYzDi' group by status order by status;
```

Evidência:

- `INSERT 0 7`.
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
# E2=evt_Y21LKfj46q9u criado (capacity 2, price 50.00) e publicado (303)
# insert ticket confirmado 'O1685194' em E2
POST /organizer/events/$E1/check-in  code=O1685194
POST /organizer/events/$E1/check-in  code=ZZZZZZZZ
select (checked_in_at is null) from tickets where id = 'tkt_f04_other_1797685194';
```

Evidência:

- Código de outro evento (E2) em E1: HTTP `200`, `data-checkin-message="Ingresso inválido para este evento"`; `grep -cF 'Ingresso inválido para este evento'` = `2`.
- Código inexistente `ZZZZZZZZ` em E1: HTTP `200`, mesma mensagem exata; `grep -cF` = `2`.
- Ingresso de E2 permaneceu intocado (`checked_in_at IS NULL` → `t`).

## C05 — Evento cancelado e ordem 2 (R10, R11)

**Veredito: APROVADO**

Comandos:

```bash
# E3=evt_EyZxw2Iw1QPn criado (capacity 2, price 60.00) e publicado (303)
# insert ticket confirmado 'X1685194' em E3
update events set status = 'cancelled', cancelled_at = now() where id = 'evt_EyZxw2Iw1QPn';
update tickets set status = 'refunded' where id = 'tkt_f04_canceled_1797685194';
POST /organizer/events/$E3/check-in  code=X1685194
select status, (checked_in_at is null) from tickets where id = 'tkt_f04_canceled_1797685194';
```

Evidência:

- Fixture: `UPDATE 1` no evento e `UPDATE 1` no ingresso; estado `refunded|t`.
- Check-in: HTTP `200`, `data-checkin-message="Evento cancelado"`; `grep -cF 'Evento cancelado'` = `3` (banner da página + mensagem).

## C06 — Ingresso não confirmado (R10)

**Veredito: APROVADO**

Comandos:

```bash
POST /organizer/events/$E1/check-in  code=C3685194 / C4685194 / C5685194 / C6685194
```

Evidência (HTTP `200` em todos; `data-checkin-message="Ingresso não confirmado"`, grep = `2` em todos):

```text
C3685194 (pending)   -> 200 Ingresso não confirmado
C4685194 (declined)  -> 200 Ingresso não confirmado
C5685194 (cancelled) -> 200 Ingresso não confirmado
C6685194 (refunded)  -> 200 Ingresso não confirmado
```

## C07 — Ingresso já utilizado (R10)

**Veredito: APROVADO**

Comandos:

```bash
POST /organizer/events/$E1/check-in  code=C2685194
```

Evidência:

- HTTP `200`; `data-checkin-message="Ingresso já utilizado"`; `grep -cF 'Ingresso já utilizado'` = `2`. C2 é `confirmed` com `checked_in_at` preenchido pela fixture.

## C08 — Entrada liberada e atomicidade (R10)

**Veredito: APROVADO**

Comandos:

```bash
POST /organizer/events/$E1/check-in  code=C1685194
select status, (checked_in_at is not null) from tickets where id = 'tkt_f04_c1_1797685194';
GET /organizer/events/$E1   # panel_val checkins
```

Evidência:

- HTTP `200`; `data-checkin-message="Entrada liberada"`; `grep -cF 'Entrada liberada'` = `2`.
- SQL: `confirmed|t` (status permaneceu `confirmed`; `checked_in_at` preenchido).
- Painel após C08: `checkins_after_c08=2` (C1 + C2).

## C09 — Ordem completa de R10

**Veredito: APROVADO**

Comandos: os cinco POSTs do contrato em sequência, com grep da mensagem correspondente.

Evidência:

```text
1 other-in-canceled (E3, O1685194) -> 200 data-checkin-message="Ingresso inválido para este evento" (grep=2)
2 canceled          (E3, X1685194) -> 200 data-checkin-message="Evento cancelado"                    (grep=3)
3 not-confirmed     (E1, C3685194) -> 200 data-checkin-message="Ingresso não confirmado"            (grep=2)
4 used              (E1, C2685194) -> 200 data-checkin-message="Ingresso já utilizado"              (grep=2)
5 released          (E1, C7685194) -> 200 data-checkin-message="Entrada liberada"                   (grep=2)
```

Cada situação retornou a mensagem da sua posição na ordem, sem antecipar mensagem posterior.

## C10 — Check-in concorrente (R10)

**Veredito: APROVADO**

Comandos:

```bash
# E4=evt_RtvXMoficqlJ criado (capacity 5, price 70.00) e publicado (303)
# insert ticket confirmado 'Q1685194' em E4
for i in $(seq 1 10); do curl -sS -o "$TMPD/c-$i.html" -H "Cookie: $CA" \
  -X POST "$BASE/organizer/events/evt_RtvXMoficqlJ/check-in" \
  -H 'Content-Type: application/x-www-form-urlencoded' --data-urlencode 'code=Q1685194' & done; wait
grep -l 'Entrada liberada' ... | wc -l ; grep -l 'Ingresso já utilizado' ... | wc -l
select count(*) from tickets where event_id = 'evt_RtvXMoficqlJ' and checked_in_at is not null;
```

Evidência:

- `liberadas=1`
- `utilizadas=9`
- `other=0` (nenhuma resposta com outra mensagem)
- `checked_in_count=1`
- Estado do ingresso: `confirmed|t`
- Exatamente uma `Entrada liberada` e nove `Ingresso já utilizado`; `checked_in_at` gravado uma única vez.

## C11 — Definições do painel (R12, R05)

**Veredito: APROVADO**

Comandos:

```bash
GET /organizer/events/$E1  (como A); panel_val dos seis atributos; grep dos seis rótulos
```

Evidência:

- HTTP `200`.
- Atributos:
  ```text
  confirmed=3
  pending=1
  checkins=3
  available=6
  revenue-cents=45000
  refunded=1
  ```
- Rótulos presentes (`grep -cF` = `1` para cada): `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`.
- Bate com o esperado: Confirmados 3 (C1/C2/C7), Pendentes 1 (C3), Check-ins 3 (C1/C2/C7), disponíveis 6 (10 − 1 pending − 3 confirmed), receita 45000, estornados 1 (C6).

## C12 — Receita pelo preço pago (R03, R12)

**Veredito: APROVADO**

Comandos:

```sql
select price_paid_cents from tickets
where id in ('tkt_f04_c1_1797685194','tkt_f04_c2_1797685194','tkt_f04_c7_1797685194')
order by price_paid_cents;
```

Evidência:

- Saída SQL: `10000,15000,20000` (soma 45000).
- `revenue-cents=45000` no painel; o ingresso `refunded` de 10000 (C6) não entra na receita.

## C13 — Check-in incrementa só Check-ins (R10, R12)

**Veredito: APROVADO**

Comandos:

```bash
# painel após C08 vs painel após C09
```

Evidência:

- `antes_checkins=2` (após C08, C1 e C2 com check-in)
- `depois_checkins=3` (após C09, C7 também com check-in)
- `confirmed=3` (inalterado)
- `revenue-cents=45000` (inalterada)
- O check-in não removeu confirmados nem receita; apenas incrementou Check-ins.

## C14 — Ambos os canais (R12)

**Veredito: APROVADO**

Comandos:

```sql
select
  count(*) filter (where user_id is not null),
  count(*) filter (where user_id is null)
from tickets
where event_id = 'evt_4xJTwyiCYzDi' and status = 'confirmed';
```

Evidência:

- Saída SQL: `2|1` (dois confirmados de participante, um de parceiro).
- `confirmed=3` no painel; ambos os canais contam igualmente.

## C15 — Evento cancelado: painel e check-in (R10, R11, R12; lado F04 de XF-08)

**Veredito: APROVADO**

Comandos:

```bash
GET /organizer/events/$E3  (como A)
POST /organizer/events/$E3/check-in  code=X1685194
```

Evidência:

- `GET /organizer/events/evt_EyZxw2Iw1QPn` → `200`.
- Painel do evento cancelado:
  ```text
  confirmed=0
  pending=0
  checkins=0
  available=0
  revenue-cents=0
  refunded=1
  ```
- POST de check-in em E3: HTTP `200`; `data-checkin-message="Evento cancelado"`; `grep -cF 'Evento cancelado'` = `3`.

## C16 — Acesso ao check-in e painel (R13; XF-04)

**Veredito: APROVADO**

Comandos: GET `/organizer/events/$E1` e POST `/organizer/events/$E1/check-in` como A, B, participante e visitante.

Evidência:

```text
A GET  -> 200
B GET  -> 404   (name_leak=0; panel_leak=0)
B POST -> 404
P GET  -> 403   (name_leak=0; panel_leak=0)
P POST -> 403
V GET  -> 303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_4xJTwyiCYzDi
V POST -> 303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_4xJTwyiCYzDi%2Fcheck-in
```

- Nenhum dado nem `data-panel-*` de E1 exposto para B, participante ou visitante.

## C17 — Evento sem ingressos

**Veredito: APROVADO**

Comandos:

```bash
# E5=evt_kGC5MarxqSIZ criado (capacity 3, price 40.00) e publicado (303)
GET /organizer/events/$E5  (como A)
```

Evidência:

- `GET /organizer/events/evt_kGC5MarxqSIZ` → `200`.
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

C01–C17 aprovados sem ressalvas contra o commit `437875fe0c8b97551cb72dba2a1a641ed639f4cb`. A verificação do lado F04 de XF-08 em C05/C09/C15 usou fixtures SQL de evento cancelado/ingresso estornado, conforme permitido pelo contrato; a ação real de cancelamento pertence à F05.

## Imutabilidade do relatório

Este relatório (`reports/eval-009.md`) é imutável após o commit que o criar. Não deve ser editado, renomeado, corrigido nem receber `git commit --amend`; qualquer correção futura gera um novo relatório com novo número sequencial. A prova de imutabilidade é:

```bash
git log --format="%h %ad" --date=iso -- reports/eval-009.md
```
