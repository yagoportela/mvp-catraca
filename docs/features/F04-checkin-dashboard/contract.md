# Contrato — F04-checkin-dashboard

| Campo | Valor |
|---|---|
| Feature | `F04-checkin-dashboard` |
| Wave | 3 |
| Spec | `docs/features/F04-checkin-dashboard/spec.md` |
| Plano | `docs/features/F04-checkin-dashboard/plan.md` |
| PRD | `docs/prd.md` §4.1, §5.4, §6, §7, §8 |
| Depende de | F01, F02 |
| Status | Contrato congelado e implementado |

Este contrato é o acordo entre implementador e avaliador. A F04 só é aprovada quando C01–C17 passam e o relatório independente registra as evidências.

> **Cross-feature.** XF-04 (F01 → F04) e XF-05 (F02 → F04) são verificados integralmente neste contrato, pois F01/F02 já existem. XF-08 (F05 + F04) é verificado no **lado F04** com fixture de evento cancelado; a ação real de cancelamento fica no contrato da F05 e no Fluxo do avaliador.
>
> **Fora do contrato da F04.** Compra, gateway, API de parceiros e ação de cancelamento pertencem a F02/F03/F05. Fixtures SQL de `events.status` e `tickets.*` são permitidas para provar as leituras e o painel.

## 1. Pré-requisitos de ambiente

- F01 e F02 implementadas e integradas.
- `./scripts/up.sh` funcional; `./scripts/down.sh` e `./scripts/gates.sh` idempotentes.
- Porta `3000` livre.
- Credenciais da seed:
  - Organizador A: `organizador.a@catraca.local` / `catraca123`
  - Organizador B: `organizador.b@catraca.local` / `catraca123`
  - Participante: `participante@catraca.local` / `catraca123`
- `GATEWAY_DELAY_SCALE=1` (não usado diretamente, mas o ambiente padrão).
- A página `/organizer/events/:id` e o guard de dono da F01 existem.
- O check-in está em `POST /organizer/events/:id/check-in` com campo `code`.
- O painel expõe:
  - `data-panel-confirmed`
  - `data-panel-pending`
  - `data-panel-checkins`
  - `data-panel-available`
  - `data-panel-revenue-cents`
  - `data-panel-refunded`

### 1.1 Preparação do shell

```bash
BASE=http://localhost:3000
COMPOSE=(docker compose)       # use (podman compose) no Podman
RUN="$(date +%s)$RANDOM"
JAR_A=$(mktemp)
JAR_B=$(mktemp)
JAR_P=$(mktemp)

PSQL() {
  "${COMPOSE[@]}" exec -T db psql -U catraca -d catraca -Atc "$1"
}

login() {
  local email="$1" jar="$2"
  curl -sS -o /dev/null -w '%{http_code}' -c "$jar" -b "$jar" \
    -X POST "$BASE/auth/login" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "email=$email" \
    --data-urlencode 'password=catraca123'
}

event_post() {
  local path="$1" jar="$2" name="$3" venue="$4" starts="$5" capacity="$6" price="$7"
  curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
    -b "$jar" -c "$jar" \
    -X POST "$BASE$path" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "name=$name" \
    --data-urlencode "venue=$venue" \
    --data-urlencode "startsAt=$starts" \
    --data-urlencode "capacity=$capacity" \
    --data-urlencode "price=$price"
}

publish_event() {
  curl -sS -o /dev/null -w '%{http_code}' \
    -b "$JAR_A" -c "$JAR_A" \
    -X POST "$BASE/organizer/events/$1/publish"
}

create_event() {
  local name="$1" capacity="$2" price="$3"
  event_post /organizer/events "$JAR_A" "$name" "Local F04" \
    "2030-08-01T20:00" "$capacity" "$price" >/dev/null
  PSQL "select id from events where name = '$name';"
}

checkin() {
  local event="$1" code="$2" out="$3"
  curl -sS -o "$out" -w '%{http_code}' \
    -b "$JAR_A" -c "$JAR_A" \
    -X POST "$BASE/organizer/events/$event/check-in" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "code=$code"
}

panel_val() {
  grep -o "data-panel-$2=\"[0-9]*\"" "$1" | head -1 | sed 's/.*="//;s/"$//'
}
```

### 1.2 Evidência

Registrar por item: comando, status, trecho de HTML/mensagem, atributo do painel, saída SQL e, no relatório, commit, data, ferramenta, modelo e veredito.

## 2. Preparação do evento e fixtures

### Item 1 — C01 — Subida e gates

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health"        # 200
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health/ready"  # 200
./scripts/gates.sh
echo "exit=$?"                                                   # 0
```

**Esperado:** app pronto, gates verdes.

### Item 2 — C02 — Página de gestão com check-in e painel (R04, R10, R12)

```bash
login organizador.a@catraca.local "$JAR_A"        # 303
login organizador.b@catraca.local "$JAR_B"        # 303
login participante@catraca.local "$JAR_P"         # 303

E1_NAME="F04 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F04" \
  "2030-08-10T20:00" 10 "100.00"                  # 303
E1=$(PSQL "select id from events where name = '$E1_NAME';")
publish_event "$E1"                                # 303

curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f04-e1.html -w '%{http_code}\n' # 200
grep -F 'name="code"' /tmp/f04-e1.html
grep -F 'data-panel-confirmed' /tmp/f04-e1.html
grep -F 'data-panel-pending' /tmp/f04-e1.html
grep -F 'data-panel-checkins' /tmp/f04-e1.html
grep -F 'data-panel-available' /tmp/f04-e1.html
grep -F 'data-panel-revenue-cents' /tmp/f04-e1.html
grep -F 'data-panel-refunded' /tmp/f04-e1.html
```

**Esperado:** página do dono contém formulário de check-in e os seis atributos do painel; sem tickets, painel 0/0/0/10/0/0.

### Item 3 — C03 — Fixtures de status para o painel

```bash
P_ID=$(PSQL "select id from users where email = 'participante@catraca.local';")
C1="C1${RUN: -6}"
C2="C2${RUN: -6}"
C3="C3${RUN: -6}"
C4="C4${RUN: -6}"
C5="C5${RUN: -6}"
C6="C6${RUN: -6}"
C7="C7${RUN: -6}"

PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in_at)
      values
        ('tkt_f04_c1_${RUN}', '$E1', '$P_ID', null, '$C1', 'confirmed', 10000, null),
        ('tkt_f04_c2_${RUN}', '$E1', '$P_ID', null, '$C2', 'confirmed', 15000, now()),
        ('tkt_f04_c3_${RUN}', '$E1', '$P_ID', null, '$C3', 'pending', 10000, null),
        ('tkt_f04_c4_${RUN}', '$E1', null, 'declined@example.com', '$C4', 'declined', 10000, null),
        ('tkt_f04_c5_${RUN}', '$E1', null, 'cancelled@example.com', '$C5', 'cancelled', 10000, null),
        ('tkt_f04_c6_${RUN}', '$E1', null, 'refunded@example.com', '$C6', 'refunded', 10000, null),
        ('tkt_f04_c7_${RUN}', '$E1', null, 'partner@example.com', '$C7', 'confirmed', 20000, null);"

PSQL "select status, count(*) from tickets where event_id = '$E1' group by status order by status;"
# cancelled|1
# confirmed|3
# declined|1
# pending|1
# refunded|1
```

**Esperado:** 3 confirmados, 1 pendente, 1 recusado, 1 cancelado e 1 estornado no evento E1.

### Item 4 — C04 — Código inválido ou de outro evento (R10)

```bash
E2_NAME="F04 E2 $RUN"
E2=$(create_event "$E2_NAME" 2 "50.00")
publish_event "$E2"                                # 303
O1="O1${RUN: -6}"
PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values ('tkt_f04_other_${RUN}', '$E2', '$P_ID', null, '$O1', 'confirmed', 10000);"

checkin "$E1" "$O1" /tmp/f04-invalid-other.html     # 200
grep -F 'Ingresso inválido para este evento' /tmp/f04-invalid-other.html

checkin "$E1" ZZZZZZZZ /tmp/f04-invalid.html        # 200
grep -F 'Ingresso inválido para este evento' /tmp/f04-invalid.html
```

**Esperado:** código de outro evento e código inexistente exibem `Ingresso inválido para este evento`; nenhum check-in.

### Item 5 — C05 — Evento cancelado e ordem 2 (R10, R11)

```bash
E3_NAME="F04 E3 $RUN"
E3=$(create_event "$E3_NAME" 2 "60.00")
publish_event "$E3"                                # 303
X1="X1${RUN: -6}"
PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values ('tkt_f04_canceled_${RUN}', '$E3', null, 'cancel@example.com',
              '$X1', 'confirmed', 10000);"

PSQL "update events set status = 'cancelled', cancelled_at = now() where id = '$E3';"
PSQL "update tickets set status = 'refunded' where id = 'tkt_f04_canceled_${RUN}';"

checkin "$E3" "$X1" /tmp/f04-canceled.html          # 200
grep -F 'Evento cancelado' /tmp/f04-canceled.html
```

**Esperado:** check-in em evento cancelado exibe `Evento cancelado`, mesmo com código confirmado; a F05 produzirá esse estado na integração real.

### Item 6 — C06 — Ingresso não confirmado (R10)

```bash
for code in "$C3" "$C4" "$C5" "$C6"; do
  checkin "$E1" "$code" "/tmp/f04-notconfirmed-$code.html"   # 200
  grep -F 'Ingresso não confirmado' "/tmp/f04-notconfirmed-$code.html"
done
```

**Esperado:** pending, declined, cancelled e refunded exibem `Ingresso não confirmado`.

### Item 7 — C07 — Ingresso já utilizado (R10)

```bash
checkin "$E1" "$C2" /tmp/f04-used.html               # 200
grep -F 'Ingresso já utilizado' /tmp/f04-used.html
```

**Esperado:** ingresso confirmed com `checked_in_at` preenchido exibe `Ingresso já utilizado`.

### Item 8 — C08 — Entrada liberada e atomicidade (R10)

```bash
checkin "$E1" "$C1" /tmp/f04-success.html            # 200
grep -F 'Entrada liberada' /tmp/f04-success.html

PSQL "select status, (checked_in_at is not null)
      from tickets where id = 'tkt_f04_c1_${RUN}';"
# confirmed|t

curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f04-after-c08.html
echo "checkins=$(panel_val /tmp/f04-after-c08.html checkins)" # 2 (C1 + C2)
```

**Esperado:** `Entrada liberada`, `checked_in_at` preenchido, status `confirmed` e painel com 2 check-ins (C1 e C2).

### Item 9 — C09 — Ordem completa de R10

```bash
# 1) inválido (código de E2) em evento cancelado E3 continua inválido
checkin "$E3" "$O1" /tmp/f04-order-1.html            # 200
grep -F 'Ingresso inválido para este evento' /tmp/f04-order-1.html

# 2) cancelado
checkin "$E3" "$X1" /tmp/f04-order-2.html            # 200
grep -F 'Evento cancelado' /tmp/f04-order-2.html

# 3) não confirmado
checkin "$E1" "$C3" /tmp/f04-order-3.html            # 200
grep -F 'Ingresso não confirmado' /tmp/f04-order-3.html

# 4) já utilizado
checkin "$E1" "$C2" /tmp/f04-order-4.html            # 200
grep -F 'Ingresso já utilizado' /tmp/f04-order-4.html

# 5) liberado (parceiro confirmed ainda não usado)
checkin "$E1" "$C7" /tmp/f04-order-5.html            # 200
grep -F 'Entrada liberada' /tmp/f04-order-5.html
```

**Esperado:** cada situação retorna a mensagem da sua posição na ordem, sem antecipar uma mensagem posterior.

### Item 10 — C10 — Check-in concorrente (R10)

```bash
E4_NAME="F04 E4 $RUN"
E4=$(create_event "$E4_NAME" 5 "70.00")
publish_event "$E4"                                # 303
Q1="Q1${RUN: -6}"
PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values ('tkt_f04_conc_${RUN}', '$E4', '$P_ID', null, '$Q1', 'confirmed', 10000);"

rm -f /tmp/f04-conc-*.html
for i in $(seq 1 10); do
  curl -sS -o "/tmp/f04-conc-$i.html" \
    -b "$JAR_A" \
    -X POST "$BASE/organizer/events/$E4/check-in" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "code=$Q1" &
done
wait

echo "liberadas=$(grep -l 'Entrada liberada' /tmp/f04-conc-*.html | wc -l)"       # 1
echo "utilizadas=$(grep -l 'Ingresso já utilizado' /tmp/f04-conc-*.html | wc -l)" # 9
PSQL "select count(*) from tickets
      where event_id = '$E4' and checked_in_at is not null;" # 1
```

**Esperado:** exatamente uma `Entrada liberada` e nove `Ingresso já utilizado`; `checked_in_at` gravado uma vez.

## 3. Painel R12

### Item 11 — C11 — Definições do painel (R12, R05)

```bash
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f04-panel.html -w '%{http_code}\n' # 200

echo "confirmados=$(panel_val /tmp/f04-panel.html confirmed)"     # 3
echo "pendentes=$(panel_val /tmp/f04-panel.html pending)"         # 1
echo "checkins=$(panel_val /tmp/f04-panel.html checkins)"         # 3
echo "disponiveis=$(panel_val /tmp/f04-panel.html available)"     # 6
echo "receita=$(panel_val /tmp/f04-panel.html revenue-cents)"     # 45000
echo "estornados=$(panel_val /tmp/f04-panel.html refunded)"       # 1

grep -F 'Confirmados' /tmp/f04-panel.html
grep -F 'Pendentes' /tmp/f04-panel.html
grep -F 'Check-ins' /tmp/f04-panel.html
grep -F 'Vagas disponíveis' /tmp/f04-panel.html
grep -F 'Receita' /tmp/f04-panel.html
grep -F 'Estornados' /tmp/f04-panel.html
```

**Esperado:** Confirmados 3 (inclui C1/C7 usados e C2), Pendentes 1, Check-ins 3 (C1/C2/C7), disponíveis 6, receita 45000, estornados 1.

### Item 12 — C12 — Receita pelo preço pago (R03, R12)

```bash
PSQL "select price_paid_cents from tickets
      where id in ('tkt_f04_c1_${RUN}', 'tkt_f04_c2_${RUN}', 'tkt_f04_c7_${RUN}')
      order by price_paid_cents;"
# 10000, 15000, 20000
# soma 45000; refunded 10000 NÃO entra
echo "receita=$(panel_val /tmp/f04-panel.html revenue-cents)" # 45000
```

**Esperado:** a receita inclui os três confirmados (inclusive check-in) e exclui o refunded.

### Item 13 — C13 — Check-in incrementa só Check-ins (R10, R12)

```bash
# Antes de C09, após C08, o painel tinha C1 e C2 com check-in: 2.
echo "antes=$(panel_val /tmp/f04-after-c08.html checkins)"    # 2

# Depois de C09, C7 também tem check-in: 3.
echo "depois=$(panel_val /tmp/f04-panel.html checkins)"       # 3
echo "confirmados=$(panel_val /tmp/f04-panel.html confirmed)" # 3
echo "receita=$(panel_val /tmp/f04-panel.html revenue-cents)" # 45000
```

**Esperado:** o check-in não remove confirmados nem receita; apenas incrementa Check-ins. A evidência de C08 e C11 registra a transição.

### Item 14 — C14 — Ambos os canais (R12)

```bash
PSQL "select
        count(*) filter (where user_id is not null) as participante,
        count(*) filter (where user_id is null) as parceiro
      from tickets
      where event_id = '$E1' and status = 'confirmed';"
# 2|1

echo "confirmados=$(panel_val /tmp/f04-panel.html confirmed)" # 3
```

**Esperado:** dois confirmados de participante e um de parceiro; todos contam no painel.

### Item 15 — C15 — Evento cancelado: painel e check-in (R10, R11, R12; lado F04 de XF-08)

```bash
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E3" -o /tmp/f04-cancel-panel.html -w '%{http_code}\n' # 200

echo "confirmados=$(panel_val /tmp/f04-cancel-panel.html confirmed)"   # 0
echo "pendentes=$(panel_val /tmp/f04-cancel-panel.html pending)"       # 0
echo "checkins=$(panel_val /tmp/f04-cancel-panel.html checkins)"       # 0
echo "disponiveis=$(panel_val /tmp/f04-cancel-panel.html available)"   # 0
echo "receita=$(panel_val /tmp/f04-cancel-panel.html revenue-cents)"   # 0
echo "estornados=$(panel_val /tmp/f04-cancel-panel.html refunded)"     # 1

checkin "$E3" "$X1" /tmp/f04-cancel-checkin.html     # 200
grep -F 'Evento cancelado' /tmp/f04-cancel-checkin.html
```

**Esperado:** painel zerado com Estornados 1; check-in `Evento cancelado`. A ação real de cancelamento é F05; aqui é fixture.

### Item 16 — C16 — Acesso ao check-in e painel (R13; XF-04)

```bash
# A: 200
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" "$BASE/organizer/events/$E1" # 200

# B: 404 na página e no check-in
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_B" "$BASE/organizer/events/$E1" # 404
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_B" \
  -X POST "$BASE/organizer/events/$E1/check-in" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "code=$C1"                        # 404

# Participante: 403
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" "$BASE/organizer/events/$E1" # 403
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" \
  -X POST "$BASE/organizer/events/$E1/check-in" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "code=$C1"                        # 403

# Visitante: 303 login
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' "$BASE/organizer/events/$E1" # 303
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  -X POST "$BASE/organizer/events/$E1/check-in" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "code=$C1"                        # 303
```

**Esperado:** 200/404/403/303 conforme papel; nenhum dado de E1 para B/participante/visitante.

### Item 17 — C17 — Evento sem ingressos

```bash
E5_NAME="F04 E5 $RUN"
E5=$(create_event "$E5_NAME" 3 "40.00")
publish_event "$E5"                                # 303

curl -sS -b "$JAR_A" "$BASE/organizer/events/$E5" -o /tmp/f04-empty.html -w '%{http_code}\n' # 200
for attr in confirmed pending checkins available revenue-cents refunded; do
  echo "$attr=$(panel_val /tmp/f04-empty.html "$attr")"
done
# 0, 0, 0, 3, 0, 0
```

**Esperado:** painel vazio com disponibilidade igual à lotação (3).

## 4. Rastreabilidade — PRD × contrato

| Critério do PRD | Regras | Itens do contrato |
|---|---|---|
| AC-F04-01 — Check-in na gestão | R04, R10, R13 | C02, C16 |
| AC-F04-02 — Código inválido/outro evento | R10 | C04 |
| AC-F04-03 — Evento cancelado | R10, R11 | C05, C09, C15 |
| AC-F04-04 — Ingresso não confirmado | R10 | C06 |
| AC-F04-05 — Ingresso já utilizado | R10 | C07 |
| AC-F04-06 — Entrada liberada | R10 | C08 |
| AC-F04-07 — Ordem completa | R10 | C09 |
| AC-F04-08 — Check-in atômico | R10 | C10 |
| AC-F04-09 — Definições do painel | R05, R12 | C11, C13, C17 |
| AC-F04-10 — Receita pelo preço pago | R03, R12 | C12 |
| AC-F04-11 — Ambos os canais | R12 | C14 |
| AC-F04-12 — Painel de evento cancelado | R11, R12 | C15 |
| AC-F04-13 — Isolamento do painel/check-in | R13 | C16 |
| XF-04 — F01 → F04 (integral) | R04, R13 | C02, C16 |
| XF-05 — F02 → F04 (integral) | R03, R05, R06, R08, R09, R10, R12 | C11, C12, C13, C14 |
| XF-08 — lado F04 (consumer) | R10, R11, R12 | C05, C09, C15 |

### 4.1 Cobertura cross-feature

| Cross-feature | Cobertura neste contrato | Verificação integral |
|---|---|---|
| XF-04 | C02, C16 | **Integral na F04** (F01 já existe). |
| XF-05 | C11, C12, C13, C14 | **Integral na F04** (F02 já existe). |
| XF-08 | C05, C09, C15 | Contrato da F05 + Fluxo do avaliador (ação real de cancelamento). |

**Notas de fronteira.**

- AC-F04-09/AC-F04-12: o estado cancelado/refunded é produzido pela F05; C05/C15 usam fixture. O painel lê o schema compartilhado.
- XF-05: os tickets/status/preços/parceiro vêm da F02; C11–C14 usam fixtures e dados reais.
- XF-08: a ação real de cancelamento, a transição em até 10 s e o callback tardio são verificados no contrato da F05.

## 5. Regras de aprovação

- Todos os itens C01–C17 são obrigatórios.
- As mensagens de R10 são strings exatas; qualquer paráfrase reprova.
- O painel usa os data attributes e os rótulos; os números precisam bater com o SQL.
- C05/C15 usam fixture de cancelamento; a ação real é F05.
- O relatório registra item, status, mensagem, atributo, SQL e commit avaliado.
- A feature não pode ser marcada `done` sem relatório independente aprovando C01–C17.
- Nenhum relatório é editado após o commit.
