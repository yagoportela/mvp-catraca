# Contrato — F05-event-cancellation

| Campo | Valor |
|---|---|
| Feature | `F05-event-cancellation` |
| Wave | 3 |
| Spec | `docs/features/F05-event-cancellation/spec.md` |
| Plano | `docs/features/F05-event-cancellation/plan.md` |
| PRD | `docs/prd.md` §5.5, §6, §7, §8 |
| Depende de | F01, F02 |
| Integra com | F03, F04 |
| Status | Contrato congelado e implementado |

Este contrato é o acordo entre implementador e avaliador. A F05 só é aprovada quando C01–C14 passam e o relatório independente registra as evidências.

> **Wave 3.** C01–C08, C13 e C14 rodam com F01/F02. C09–C12 são gates de integração e exigem F03/F04 na `main`; são obrigatórios para a aprovação final da F05 e para XF-08/XF-09.
>
> **Fora do contrato da F05.** Compra/gateway, API, check-in e painel pertencem a F02/F03/F04. Fixtures SQL são permitidas para montar estados; a ação real de cancelamento é a F05.

## 1. Pré-requisitos de ambiente

- F01 e F02 implementadas e integradas.
- F03 e F04 disponíveis para C09–C12.
- `./scripts/up.sh` funcional; `./scripts/down.sh` e `./scripts/gates.sh` idempotentes.
- Porta `3000` livre.
- Credenciais da seed:
  - Organizador A: `organizador.a@catraca.local` / `catraca123`
  - Organizador B: `organizador.b@catraca.local` / `catraca123`
  - Participante: `participante@catraca.local` / `catraca123`
- Chave de parceiro: `catraca-partner-key`.
- `GATEWAY_DELAY_SCALE=1` para C06/C07.
- Rota de cancelamento: `POST /organizer/events/:id/cancel`.

### 1.1 Preparação do shell

```bash
BASE=http://localhost:3000
API_BASE="$BASE/api/partner"
KEY=catraca-partner-key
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
  event_post /organizer/events "$JAR_A" "$name" "Local F05" \
    "2030-09-01T20:00" "$capacity" "$price" >/dev/null
  PSQL "select id from events where name = '$name';"
}

cancel_event() {
  curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
    -b "$JAR_A" -c "$JAR_A" \
    -X POST "$BASE/organizer/events/$1/cancel"
}

purchase_web() {
  curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
    -b "$JAR_P" -c "$JAR_P" \
    -X POST "$BASE/events/$1/purchase" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "cardNumber=$2"
}

checkin() {
  curl -sS -o "$3" -w '%{http_code}' \
    -b "$JAR_A" -c "$JAR_A" \
    -X POST "$BASE/organizer/events/$1/check-in" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "code=$2"
}

panel_val() {
  grep -o "data-panel-$2=\"[0-9]*\"" "$1" | head -1 | sed 's/.*="//;s/"$//'
}
```

### 1.2 Evidência

Registrar por item: comando, status, SQL, mensagem/data attribute, e no relatório o commit, data, ferramenta, modelo e veredito.

## 2. Cancelamento e estados

### Item 1 — C01 — Subida

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health"        # 200
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health/ready"  # 200
login organizador.a@catraca.local "$JAR_A"                      # 303
login organizador.b@catraca.local "$JAR_B"                      # 303
login participante@catraca.local "$JAR_P"                       # 303
```

### Item 2 — C02 — Gates

```bash
./scripts/gates.sh
echo "exit=$?"   # 0
```

**Esperado:** suíte da F05 e integrações aplicáveis passam.

### Item 3 — C03 — Cancelar publicado, irreversível e read-only (R11, R13; XF-06)

```bash
E1_NAME="F05 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F05" \
  "2030-09-10T20:00" 5 "100.00"                    # 303
E1=$(PSQL "select id from events where name = '$E1_NAME';")
publish_event "$E1"                                # 303

curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f05-before.html -w '%{http_code}\n' # 200
grep -F 'Cancelar evento' /tmp/f05-before.html
grep -F '/cancel' /tmp/f05-before.html

cancel_event "$E1"                                 # 303 ...?cancelled=1
PSQL "select status, (cancelled_at is not null) from events where id = '$E1';"
# cancelled|t

curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f05-after.html -w '%{http_code}\n' # 200
! grep -F 'Cancelar evento' /tmp/f05-after.html
! grep -F 'name="name"' /tmp/f05-after.html
PSQL "select status from events where id = '$E1';" # cancelled
```

**Esperado:** 303, evento `cancelled`, botão/formulários de edição e cancelamento ausentes; a página continua acessível e read-only.

### Item 4 — C04 — Rascunho não é cancelável (R11)

```bash
E2_NAME="F05 E2 $RUN"
E2=$(create_event "$E2_NAME" 3 "40.00")            # draft

cancel_event "$E2"                                 # 409
PSQL "select status from events where id = '$E2';" # draft
```

**Esperado:** 409 `Evento não publicado`; nada muda.

### Item 5 — C05 — Transições em massa (R11)

```bash
E3_NAME="F05 E3 $RUN"
E3=$(create_event "$E3_NAME" 10 "50.00")
publish_event "$E3"                                # 303
P_ID=$(PSQL "select id from users where email = 'participante@catraca.local';")

F1="F1${RUN: -6}"; F2="F2${RUN: -6}"; F3="F3${RUN: -6}"; F4="F4${RUN: -6}"
F5="F5${RUN: -6}"; F6="F6${RUN: -6}"; F7="F7${RUN: -6}"

PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents, checked_in_at)
      values
        ('tkt_f05_conf_p_${RUN}', '$E3', '$P_ID', null, '$F1', 'confirmed', 10000, null),
        ('tkt_f05_conf_part_${RUN}', '$E3', null, 'confirmed@example.com', '$F2', 'confirmed', 15000, now()),
        ('tkt_f05_pend_p_${RUN}', '$E3', '$P_ID', null, '$F3', 'pending', 10000, null),
        ('tkt_f05_pend_part_${RUN}', '$E3', null, 'pending@example.com', '$F4', 'pending', 10000, null),
        ('tkt_f05_decl_${RUN}', '$E3', null, 'declined@example.com', '$F5', 'declined', 10000, null),
        ('tkt_f05_canc_${RUN}', '$E3', null, 'cancelled@example.com', '$F6', 'cancelled', 10000, null),
        ('tkt_f05_ref_${RUN}', '$E3', null, 'refunded@example.com', '$F7', 'refunded', 10000, null);"

PSQL "select status, count(*) from tickets where event_id = '$E3' group by status order by status;"
# cancelled|1, confirmed|2, declined|1, pending|2, refunded|1

cancel_event "$E3"                                 # 303
sleep 1
PSQL "select status, count(*) from tickets where event_id = '$E3' group by status order by status;"
# cancelled|3, declined|1, refunded|3

PSQL "select count(*) from tickets where event_id = '$E3' and status = 'confirmed';" # 0
```

**Esperado:** confirmed (2) → refunded, pending (2) → cancelled, cancelled original + pending = 3 cancelled, refunded original + confirmed = 3 refunded; declined inalterado; nenhum confirmed.

### Item 6 — C06 — Callback tardio de gateway (R11)

```bash
E4_NAME="F05 E4 $RUN"
E4=$(create_event "$E4_NAME" 1 "90.00")
publish_event "$E4"                                # 303

purchase_web "$E4" 4000000000000003                # 303, pending
T4=$(PSQL "select id from tickets where event_id = '$E4'
            order by created_at desc, id desc limit 1;")
PSQL "select status from tickets where id = '$T4';" # pending

cancel_event "$E4"                                 # 303
sleep 45
PSQL "select status from tickets where id = '$T4';" # cancelled
```

**Esperado:** o callback lento 0003, 30–40 s depois, não muda o ticket cancelado.

### Item 7 — C07 — Corrida aprovação × cancelamento (R11)

```bash
E5_NAME="F05 E5 $RUN"
E5=$(create_event "$E5_NAME" 1 "90.00")
publish_event "$E5"                                # 303

purchase_web "$E5" 4000000000000001                # 303, pending
T5=$(PSQL "select id from tickets where event_id = '$E5'
            order by created_at desc, id desc limit 1;")
cancel_event "$E5"                                 # 303
sleep 6

T5_STATUS=$(PSQL "select status from tickets where id = '$T5';")
echo "$T5_STATUS"
case "$T5_STATUS" in
  cancelled|refunded) echo "estado terminal correto" ;;
  *) echo "ERRO: status inesperado $T5_STATUS"; exit 1 ;;
esac

PSQL "select count(*) from tickets
      where event_id = '$E5' and status = 'confirmed';" # 0
```

**Esperado:** o resultado final é `cancelled` ou `refunded`, nunca `confirmed` em evento cancelado.

### Item 8 — C08 — Vitrine após cancelamento (R02, R11)

```bash
curl -sS "$BASE/" -o /tmp/f05-home.html
! grep -F "data-event-id=\"$E1\"" /tmp/f05-home.html

curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/events/$E1"   # 404
curl -sS -o /dev/null -w '%{http_code}\n' \
  -b "$JAR_P" \
  -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001'               # 404
```

**Esperado:** evento cancelado fora da vitrine, detalhe 404 e compra 404.

### Item 9 — C09 — API de parceiros após cancelamento (R02, R11; XF-09)

```bash
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f05-api-list.json
! node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.exit(a.some(e=>e.id===process.argv[2])?0:1)' /tmp/f05-api-list.json "$E1"

curl -sS -o /tmp/f05-api-buy.json -w '%{http_code}\n' \
  -X POST "$API_BASE/events/$E1/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"x@example.com","cardNumber":"4000000000000001"}' # 404
grep -F '{"error":"event_not_available"}' /tmp/f05-api-buy.json
```

**Esperado:** API exclui o evento e compra retorna 404 `event_not_available` (requer F03).

### Item 10 — C10 — Tickets cancelados na API (R11; XF-09)

```bash
T_REF=$(PSQL "select id from tickets
              where event_id = '$E3' and status = 'refunded' order by id limit 1;")
T_CAN=$(PSQL "select id from tickets
              where event_id = '$E3' and status = 'cancelled' order by id limit 1;")

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T_REF" | \
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).status))'
# refunded

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T_CAN" | \
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).status))'
# cancelled
```

**Esperado:** a API lê os status finais (requer F03).

## 3. Check-in e painel após cancelamento

### Item 11 — C11 — Check-in de evento cancelado (R10, R11; XF-08)

```bash
# F04 disponível
checkin "$E3" "$F2" /tmp/f05-checkin.html           # 200
grep -F 'Evento cancelado' /tmp/f05-checkin.html
```

**Esperado:** `Evento cancelado`; nenhuma entrada liberada (requer F04).

### Item 12 — C12 — Painel de evento cancelado (R11, R12; XF-08)

```bash
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E3" -o /tmp/f05-panel.html -w '%{http_code}\n' # 200

echo "confirmados=$(panel_val /tmp/f05-panel.html confirmed)"   # 0
echo "pendentes=$(panel_val /tmp/f05-panel.html pending)"       # 0
echo "checkins=$(panel_val /tmp/f05-panel.html checkins)"       # 0
echo "disponiveis=$(panel_val /tmp/f05-panel.html available)"   # 0
echo "receita=$(panel_val /tmp/f05-panel.html revenue-cents)"   # 0
echo "estornados=$(panel_val /tmp/f05-panel.html refunded)"     # 3
```

**Esperado:** painel zerado e Estornados igual aos refunded (3) (requer F04).

### Item 13 — C13 — Cancelamento idempotente (R11)

```bash
BEFORE=$(PSQL "select string_agg(status, ',') from (
  select status from tickets where event_id = '$E3' order by id
) s;")

cancel_event "$E3"                                 # 303 no-op
AFTER=$(PSQL "select string_agg(status, ',') from (
  select status from tickets where event_id = '$E3' order by id
) s;")

[ "$BEFORE" = "$AFTER" ] && echo "tickets inalterados"
PSQL "select status, (cancelled_at is not null) from events where id = '$E3';"
# cancelled|t
```

**Esperado:** segundo cancelamento não altera tickets/status; 303/no-op.

## 4. Acesso e operação

### Item 14 — C14 — Acesso ao cancelamento (R13; XF-06)

```bash
E6_NAME="F05 E6 $RUN"
E6=$(create_event "$E6_NAME" 2 "30.00")
publish_event "$E6"                                # 303

# B não cancela evento de A
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_B" \
  -X POST "$BASE/organizer/events/$E6/cancel"      # 404

# Participante: 403
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" \
  -X POST "$BASE/organizer/events/$E6/cancel"      # 403

# Visitante: 303 login
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  -X POST "$BASE/organizer/events/$E6/cancel"      # 303 .../auth/login

# A: 200 na página e 303 no cancelamento
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" \
  "$BASE/organizer/events/$E6"                     # 200
cancel_event "$E6"                                 # 303
PSQL "select status from events where id = '$E6';" # cancelled
```

**Esperado:** B 404, participante 403, visitante 303; A cancela. Nenhum dado de E6 para os não-donos.

## 5. Rastreabilidade — PRD × contrato

| Critério do PRD | Regras | Itens do contrato |
|---|---|---|
| AC-F05-01 — Elegibilidade do cancelamento | R11, R13 | C03, C04, C14 |
| AC-F05-02 — Irreversibilidade | R04, R11 | C03 |
| AC-F05-03 — Fora de venda | R02, R05, R11 | C08, C09 |
| AC-F05-04 — Transições em até 10 s | R11 | C05 |
| AC-F05-05 — Gateway tardio | R11 | C06 |
| AC-F05-06 — Corrida aprovação/cancelamento | R11 | C07 |
| AC-F05-07 — Painel após cancelamento | R11, R12 | C12 |
| AC-F05-08 — Check-in após cancelamento | R10, R11 | C11 |
| AC-F05-09 — API após cancelamento | R02, R11 | C09, C10 |
| AC-F05-10 — Cancelamento idempotente | R11 | C13 |
| AC-F05-11 — Todos os canais | R11, R12 | C05 |
| AC-F05-12 — Interface read-only | R04, R11 | C03, C14 |
| XF-06 — F01 → F05 (integral) | R02, R04, R11, R13 | C03, C04, C13, C14 |
| XF-07 — F02 → F05 (integral) | R05, R06, R08, R11, R12 | C05, C06, C07 |
| XF-08 — F05 + F04 (integral após F04) | R10, R11, R12 | C11, C12 |
| XF-09 — F05 + F03 (integral após F03) | R02, R05, R07, R11 | C08, C09, C10 |

### 5.1 Cobertura cross-feature

| Cross-feature | Cobertura neste contrato | Observação |
|---|---|---|
| XF-06 | C03, C04, C13, C14 | F01 já existe; integral. |
| XF-07 | C05, C06, C07 | F02 já existe; integral. |
| XF-08 | C11, C12 | Requer F04 na `main`; integração Wave 3. |
| XF-09 | C08, C09, C10 | Requer F03 na `main`; integração Wave 3. |

## 6. Regras de aprovação

- Todos os itens C01–C14 são obrigatórios.
- C06/C07 usam `GATEWAY_DELAY_SCALE=1`; os sleeps de 45 s/6 s cobrem as faixas.
- C09–C12 são gates de integração da Wave 3; a F05 não pode ser `done` sem eles.
- C03/C14 verificam a página read-only e o acesso; o painel é C12.
- O relatório registra item, status, SQL, mensagem/atributo e commit avaliado.
- A feature não pode ser marcada `done` sem relatório independente aprovando C01–C14.
- Nenhum relatório é editado após o commit.
