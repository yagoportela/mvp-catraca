# Contrato — F03-partner-api

| Campo | Valor |
|---|---|
| Feature | `F03-partner-api` |
| Wave | 3 |
| Spec | `docs/features/F03-partner-api/spec.md` |
| Plano | `docs/features/F03-partner-api/plan.md` |
| PRD | `docs/prd.md` §4.3, §5.3, §6, §7, §8 |
| Depende de | F01, F02 |
| Status | Contrato congelado e implementado |

Este contrato é o acordo entre implementador e avaliador. A F03 só é aprovada quando C01–C21 passam e o relatório independente registra as evidências.

> **Cross-feature.** XF-02 (F01 → F03) e XF-03 (F02 → F03) são verificados integralmente neste contrato, pois F01/F02 já existem. XF-09 (F05 + F03) é verificado no **lado F03** com fixture de cancelamento; a ação real e a integração final ficam no contrato da F05 e no Fluxo do avaliador.
>
> **Fora do contrato da F03.** Ação de cancelamento, transições de ingressos e check-in real pertencem a F05/F04. Fixtures SQL de `events.status`, `tickets.status` e `tickets.checked_in_at` são permitidas para provar a leitura da API.

## 1. Pré-requisitos de ambiente

- F01 e F02 implementadas e integradas.
- `./scripts/up.sh` funcional; `./scripts/down.sh` e `./scripts/gates.sh` idempotentes.
- Porta `3000` livre; app em `http://localhost:3000`.
- Chave de parceiro da seed: `catraca-partner-key`, documentada no `README.md`.
- Credenciais da seed:
  - Organizador A: `organizador.a@catraca.local` / `catraca123`
  - Participante: `participante@catraca.local` / `catraca123`
- `GATEWAY_DELAY_SCALE=1` no modo padrão.
- Endpoints da F03:
  - `GET /api/partner/events`
  - `POST /api/partner/events/{eventId}/purchases`
  - `GET /api/partner/tickets/{ticketId}`

### 1.1 Preparação do shell

```bash
BASE=http://localhost:3000
API_BASE="$BASE/api/partner"
KEY=catraca-partner-key
COMPOSE=(docker compose)       # use (podman compose) no Podman
RUN="$(date +%s)$RANDOM"
JAR_A=$(mktemp)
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
  event_post /organizer/events "$JAR_A" "$name" "Local F03" \
    "2030-07-01T20:00" "$capacity" "$price" >/dev/null
  PSQL "select id from events where name = '$name';"
}

purchase_web() {
  local event="$1" card="$2"
  curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
    -b "$JAR_P" -c "$JAR_P" \
    -X POST "$BASE/events/$event/purchase" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "cardNumber=$card"
}

api_purchase() {
  local event="$1" email="$2" card="$3" out="$4"
  curl -sS -o "$out" -w '%{http_code}' \
    -X POST "$API_BASE/events/$event/purchases" \
    -H "X-Api-Key: $KEY" \
    -H 'Content-Type: application/json' \
    -d "{\"buyerEmail\":\"$email\",\"cardNumber\":\"$card\"}"
}

jsonval() {
  node -e 'const fs=require("fs"); const o=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log(o[process.argv[2]]);' "$1" "$2"
}

jsonkeys() {
  node -e 'const fs=require("fs"); const o=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log(Object.keys(o).sort().join(","));' "$1"
}

listkeys() {
  node -e 'const fs=require("fs"); const a=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); const e=a.find(x=>x.id===process.argv[2]); console.log(e?Object.keys(e).sort().join(","):"MISSING");' "$1" "$2"
}
```

### 1.2 Evidência

Registrar por item: comando, status, corpo JSON (ou trecho), saída SQL, e no relatório o commit, data, ferramenta, modelo e veredito com evidência.

## 2. Autenticação e listagem

### Item 1 — C01 — Subida e API acessível

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health"        # 200
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health/ready"  # 200
curl -sS -o /tmp/f03-events.json -w '%{http_code}\n' \
  -H "X-Api-Key: $KEY" "$API_BASE/events"                       # 200
```

**Esperado:** app e API de parceiros acessíveis; lista 200.

### Item 2 — C02 — Gates

```bash
./scripts/gates.sh
echo "exit=$?"   # 0
```

**Esperado:** testes da F03, incluindo auth, contrato e concorrência, passam.

### Item 3 — C03 — 401 em todas as rotas (contrato fixo)

```bash
# GET events sem chave
curl -sS -o /tmp/f03-401-a.json -w '%{http_code}\n' "$API_BASE/events"   # 401
cat /tmp/f03-401-a.json
# {"error":"unauthorized"}

# GET events com chave errada
curl -sS -o /tmp/f03-401-b.json -w '%{http_code}\n' \
  -H 'X-Api-Key: chave-errada' "$API_BASE/events"                       # 401
# {"error":"unauthorized"}

# POST sem chave e com corpo inválido
curl -sS -o /tmp/f03-401-c.json -w '%{http_code}\n' \
  -X POST "$API_BASE/events/evt_inexistente/purchases" \
  -H 'Content-Type: application/json' \
  -d '{"x":1}'                                                          # 401

# GET ticket sem chave
curl -sS -o /tmp/f03-401-d.json -w '%{http_code}\n' \
  "$API_BASE/tickets/tkt_inexistente"                                   # 401

for f in /tmp/f03-401-{a,b,c,d}.json; do
  grep -F '{"error":"unauthorized"}' "$f"
done
```

**Esperado:** 401 e `{"error":"unauthorized"}` nas três rotas; a chave é checada antes do corpo.

### Item 4 — C04 — Listagem publicada e campos (R02, R05)

```bash
login organizador.a@catraca.local "$JAR_A"        # 303

E1_NAME="F03 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F03" \
  "2030-07-10T20:00" 5 "100.00"                    # 303
E1=$(PSQL "select id from events where name = '$E1_NAME';")

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-draft.json
! node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.exit(a.some(e=>e.id===process.argv[2])?0:1)' /tmp/f03-list-draft.json "$E1"

publish_event "$E1"                                # 303
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-pub.json
listkeys /tmp/f03-list-pub.json "$E1"
# availableSeats,id,name,priceCents,startsAt

node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const e=a.find(x=>x.id===process.argv[2]);console.log(e.availableSeats,e.priceCents,e.startsAt,typeof e.priceCents);' /tmp/f03-list-pub.json "$E1"
# 5 10000 <ISO> number
```

**Esperado:** rascunho ausente; publicado presente com exatamente os cinco campos, `availableSeats` 5 e `startsAt` ISO.

### Item 5 — C05 — Compra pela API (R06)

```bash
STATUS=$(api_purchase "$E1" "ana@example.com" "4000000000000001" /tmp/f03-buy1.json)
echo "$STATUS"   # 202
cat /tmp/f03-buy1.json
# {"ticketId":"tkt_...","code":"...","status":"pending"}

T1=$(jsonval /tmp/f03-buy1.json ticketId)
CODE1=$(jsonval /tmp/f03-buy1.json code)
jsonkeys /tmp/f03-buy1.json
# code,status,ticketId

PSQL "select status,
             case when user_id is null then 'true' else 'false' end,
             buyer_email,
             price_paid_cents
      from tickets where id = '$T1';"
# pending|true|ana@example.com|10000
```

**Esperado:** 202, campos exatos, ingresso pendente de parceiro, preço 10000, sem conta de participante.

## 3. Validação e erros

### Item 6 — C06 — Corpo inválido (contrato fixo)

```bash
BEFORE=$(PSQL "select count(*) from tickets where event_id = '$E1';")

api_purchase "$E1" "" "4000000000000001" /tmp/f03-422-a.json   # 422
api_purchase "$E1" "email-invalido" "4000000000000001" /tmp/f03-422-b.json # 422
api_purchase "$E1" "ana@example.com" "123" /tmp/f03-422-c.json # 422
api_purchase "$E1" "ana@example.com" "400000000000000" /tmp/f03-422-d.json # 422

curl -sS -o /tmp/f03-422-e.json -w '%{http_code}\n' \
  -X POST "$API_BASE/events/$E1/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"ana@example.com"'          # 422, JSON malformado

curl -sS -o /tmp/f03-422-f.json -w '%{http_code}\n' \
  -X POST "$API_BASE/events/$E1/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '[]'                                        # 422, array

for f in /tmp/f03-422-{a,b,c,d,e,f}.json; do
  grep -F '{"error":"invalid_request"}' "$f"
done

AFTER=$(PSQL "select count(*) from tickets where event_id = '$E1';")
[ "$BEFORE" = "$AFTER" ] && echo "sem ticket novo"
```

**Esperado:** todos 422 `invalid_request`; nenhuma compra criada.

### Item 7 — C07 — Evento indisponível (R02)

```bash
E2_NAME="F03 E2 $RUN"
E2=$(create_event "$E2_NAME" 2 "100.00")           # draft

api_purchase "$E2" "ana@example.com" "4000000000000001" /tmp/f03-404-a.json # 404
api_purchase "evt_inexistente_$RUN" "ana@example.com" "4000000000000001" /tmp/f03-404-b.json # 404

grep -F '{"error":"event_not_available"}' /tmp/f03-404-a.json
grep -F '{"error":"event_not_available"}' /tmp/f03-404-b.json
PSQL "select count(*) from tickets where event_id = '$E2';" # 0
```

**Esperado:** 404 `event_not_available` para rascunho e inexistente; nenhum ingresso.

### Item 8 — C08 — Esgotado (R07)

```bash
E3_NAME="F03 E3 $RUN"
E3=$(create_event "$E3_NAME" 1 "50.00")
publish_event "$E3"                                # 303

api_purchase "$E3" "a@example.com" "4000000000000001" /tmp/f03-sold1.json # 202
sleep 6
STATUS=$(api_purchase "$E3" "b@example.com" "4000000000000001" /tmp/f03-sold2.json)
echo "$STATUS"   # 409
cat /tmp/f03-sold2.json
# {"error":"sold_out"}

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-sold.json
node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const e=a.find(x=>x.id===process.argv[2]);console.log(e&&e.availableSeats)' /tmp/f03-list-sold.json "$E3"
# 0
```

**Esperado:** segundo POST 409 `sold_out`; listagem do evento com `availableSeats: 0`.

### Item 9 — C09 — Precedência de erros

```bash
# 401 antes de 422
curl -sS -o /tmp/f03-order-401.json -w '%{http_code}\n' \
  -X POST "$API_BASE/events/evt_inexistente/purchases" \
  -H 'Content-Type: application/json' -d '{"x":1}'   # 401

# 422 antes de 404
api_purchase "evt_inexistente_$RUN" "" "4000000000000001" /tmp/f03-order-422.json
# 422 invalid_request

# 404 antes de 409
E4_NAME="F03 E4 $RUN"
E4=$(create_event "$E4_NAME" 1 "10.00")              # draft, capacidade 1
PSQL "insert into tickets (id,event_id,user_id,buyer_email,code,status,price_paid_cents)
      values ('tkt_f03_draft_${RUN}','$E4',null,'f@example.com',
              'D${RUN: -7}','pending',10000);"
api_purchase "$E4" "a@example.com" "4000000000000001" /tmp/f03-order-404.json
# 404 event_not_available (evento draft, apesar de lotado)

# 409 com evento publicado e lotado
api_purchase "$E3" "c@example.com" "4000000000000001" /tmp/f03-order-409.json
# 409 sold_out
```

**Esperado:** a ordem 401 → 422 → 404 → 409 é respeitada; nada é criado fora do caso válido.

### Item 10 — C10 — Consulta de ingresso (R08, R09)

```bash
sleep 6
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T1" -o /tmp/f03-ticket1.json -w '%{http_code}\n' # 200
cat /tmp/f03-ticket1.json
jsonkeys /tmp/f03-ticket1.json
# checkedIn,code,eventId,status,ticketId

node -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(o.status,o.checkedIn,o.code)' /tmp/f03-ticket1.json "$T1"
# confirmed false <CODE1>
```

**Esperado:** 200 com exatamente `ticketId`, `code`, `eventId`, `status`, `checkedIn`; status confirmado após o gateway e `checkedIn` false.

### Item 11 — C11 — Ingresso inexistente

```bash
curl -sS -o /tmp/f03-ticket404.json -w '%{http_code}\n' \
  -H "X-Api-Key: $KEY" "$API_BASE/tickets/tkt_inexistente"   # 404
cat /tmp/f03-ticket404.json
# {"error":"ticket_not_found"}
```

**Esperado:** 404 `ticket_not_found`.

## 4. Gateway, canais e concorrência

### Item 12 — C12 — 202 imediato e confirmação posterior (R06, R08)

```bash
E5_NAME="F03 E5 $RUN"
E5=$(create_event "$E5_NAME" 1 "90.00")
publish_event "$E5"                                # 303

api_purchase "$E5" "e5@example.com" "4000000000000001" /tmp/f03-fast.json # 202
T5=$(jsonval /tmp/f03-fast.json ticketId)
PSQL "select status from tickets where id = '$T5';" # pending
sleep 6
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T5" | \
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).status))'
# confirmed
```

**Esperado:** 202 pending imediato; GET posterior confirmado.

### Item 13 — C13 — Recusa libera vaga (R05, R08)

```bash
E6_NAME="F03 E6 $RUN"
E6=$(create_event "$E6_NAME" 1 "90.00")
publish_event "$E6"                                # 303

api_purchase "$E6" "e6@example.com" "4000000000000002" /tmp/f03-decline.json # 202
T6=$(jsonval /tmp/f03-decline.json ticketId)
sleep 6
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T6" | \
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).status))'
# declined

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-e6.json
node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const e=a.find(x=>x.id===process.argv[2]);console.log(e.availableSeats)' /tmp/f03-list-e6.json "$E6"
# 1
```

**Esperado:** 202, depois `declined`; disponibilidade volta a 1.

### Item 14 — C14 — Ingresso de qualquer canal

```bash
login participante@catraca.local "$JAR_P"          # 303
E7_NAME="F03 E7 $RUN"
E7=$(create_event "$E7_NAME" 2 "80.00")
publish_event "$E7"                                # 303

purchase_web "$E7" 4000000000000001                # 303
T7=$(PSQL "select id from tickets where event_id = '$E7'
            and user_id is not null order by created_at desc, id desc limit 1;")

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T7" -o /tmp/f03-web-ticket.json -w '%{http_code}\n' # 200
node -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(o.ticketId===process.argv[2],o.checkedIn)' /tmp/f03-web-ticket.json "$T7"
# true false
```

**Esperado:** a API consulta ingresso comprado na vitrine, sem distinção de canal.

### Item 15 — C15 — Compra de parceiro não vira conta (R06, R09)

```bash
PSQL "select case when user_id is null then 'true' else 'false' end,
             buyer_email
      from tickets where id = '$T1';"
# true|ana@example.com

curl -sS -b "$JAR_P" "$BASE/tickets" -o /tmp/f03-meus.html
! grep -F "$CODE1" /tmp/f03-meus.html

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-partner.json
node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const e=a.find(x=>x.id===process.argv[2]);console.log(e&&e.availableSeats)' /tmp/f03-list-partner.json "$E1"
# 4
```

**Esperado:** ingresso de parceiro com `user_id NULL`, e-mail do comprador, fora de “Meus ingressos”; conta na disponibilidade.

### Item 16 — C16 — Rajada 30/5 pela API, duas rodadas (R07)

```bash
E8_NAME="F03 E8 $RUN"
E8=$(create_event "$E8_NAME" 5 "10.00")
publish_event "$E8"                                # 303

seq 30 | xargs -P 30 -I{} curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST "$API_BASE/events/$E8/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' \
  | sort | uniq -c
# 5 202
# 25 409

sleep 6
PSQL "select status, count(*) from tickets
      where event_id = '$E8' group by status order by status;"
# confirmed|5

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-e8.json
node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const e=a.find(x=>x.id===process.argv[2]);console.log(e.availableSeats)' /tmp/f03-list-e8.json "$E8"
# 0

E9_NAME="F03 E9 $RUN"
E9=$(create_event "$E9_NAME" 5 "10.00")
publish_event "$E9"                                # 303
seq 30 | xargs -P 30 -I{} curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST "$API_BASE/events/$E9/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' \
  | sort | uniq -c
```

**Esperado:** 5 × 202 e 25 × 409 nas duas rodadas; 5 confirmados; disponibilidade 0.

### Item 17 — C17 — Cancelamento fechado na API (R02, R11; lado F03 de XF-09)

```bash
E10_NAME="F03 E10 $RUN"
E10=$(create_event "$E10_NAME" 2 "70.00")
publish_event "$E10"                               # 303

api_purchase "$E10" "cancel@example.com" "4000000000000001" /tmp/f03-cancel.json # 202
T10=$(jsonval /tmp/f03-cancel.json ticketId)
sleep 6

# Fixture do estado que a F05 produzirá
PSQL "update events set status = 'cancelled', cancelled_at = now() where id = '$E10';"
PSQL "update tickets set status = 'refunded' where id = '$T10';"

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list-cancel.json
! node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.exit(a.some(e=>e.id===process.argv[2])?0:1)' /tmp/f03-list-cancel.json "$E10"

api_purchase "$E10" "x@example.com" "4000000000000001" /tmp/f03-cancel-buy.json # 404
grep -F '{"error":"event_not_available"}' /tmp/f03-cancel-buy.json

curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T10" | \
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).status))'
# refunded
```

**Esperado:** evento fora da lista, compra 404, ticket `refunded`. A ação real é da F05; este é o lado F03 de XF-09.

### Item 18 — C18 — `checkedIn` reflete o check-in (F04)

```bash
PSQL "update tickets set checked_in_at = now() where id = '$T1';"
curl -sS -H "X-Api-Key: $KEY" "$API_BASE/tickets/$T1" | \
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const o=JSON.parse(s);console.log(o.status,o.checkedIn)})'
# confirmed true
```

**Esperado:** o campo `checkedIn` é booleano e reflete `checked_in_at`; nenhum status novo é inventado.

## 5. Formato fixo e operação

### Item 19 — C19 — Campos, tipos e Content-Type

```bash
# Lista
curl -sS -D /tmp/f03-list.headers -H "X-Api-Key: $KEY" "$API_BASE/events" -o /tmp/f03-list.json
grep -i '^content-type: application/json' /tmp/f03-list.headers

node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const e=a[0];console.log(Object.keys(e).sort().join(","));console.log(typeof e.priceCents,typeof e.availableSeats,Date.parse(e.startsAt)>0)' /tmp/f03-list.json

# Compra
jsonkeys /tmp/f03-buy1.json
# code,status,ticketId
node -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(o.status,o.code.length)' /tmp/f03-buy1.json
# pending 8

# Ticket
jsonkeys /tmp/f03-ticket1.json
# checkedIn,code,eventId,status,ticketId
node -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(typeof o.checkedIn)' /tmp/f03-ticket1.json
# boolean
```

**Esperado:** JSON com campos exatos, tipos corretos, `startsAt` parseável e código de 8 caracteres.

### Item 20 — C20 — Chave da seed e README

```bash
PSQL "select label, length(key_hash)
      from partner_api_keys where label = 'seed';"
# seed|64

grep -F 'catraca-partner-key' README.md
grep -F 'X-Api-Key' README.md
```

**Esperado:** hash de 64 caracteres e chave documentada; sem chave em texto puro no banco.

### Item 21 — C21 — Rota desconhecida responde JSON

```bash
curl -sS -D /tmp/f03-404.headers -o /tmp/f03-404.json -w '%{http_code}\n' \
  -H "X-Api-Key: $KEY" "$API_BASE/rota-inexistente"   # 404
grep -i '^content-type: application/json' /tmp/f03-404.headers
cat /tmp/f03-404.json
# {"error":"not_found"}
```

**Esperado:** 404 JSON, sem HTML.

## 6. Rastreabilidade — PRD × contrato

| Critério do PRD | Regras | Itens do contrato |
|---|---|---|
| AC-F03-01 — Autenticação obrigatória | contrato fixo | C03, C09 |
| AC-F03-02 — Listagem exata | R02, R05 | C04, C17 |
| AC-F03-03 — Compra bem-sucedida | R06, R09 | C05, C15 |
| AC-F03-04 — Ordem de erros da compra | R02, R07 | C06, C07, C08, C09 |
| AC-F03-05 — Consulta de ingresso | R08, R09 | C10, C11, C14, C18 |
| AC-F03-06 — Resposta assíncrona | R06, R08 | C05, C12, C13 |
| AC-F03-07 — Vagas entre canais | R05, R07, R08 | C04, C13, C16, C17 |
| AC-F03-08 — Concorrência pela API | R07 | C16 |
| AC-F03-09 — Evento cancelado | R02, R11 | C17 |
| AC-F03-10 — Validação de corpo | R06 | C06 |
| AC-F03-11 — Chave da seed e README | contrato fixo | C20 |
| AC-F03-12 — Formato fixo | contrato fixo | C04, C05, C10, C19, C21 |
| XF-02 — F01 → F03 (integral) | R02, R05 | C04, C20 |
| XF-03 — F02 → F03 (integral) | R05–R09 | C05, C10, C12, C13, C15, C16 |
| XF-09 — lado F03 (provider/consumer) | R02, R11 | C17 |

### 6.1 Cobertura cross-feature

| Cross-feature | Cobertura neste contrato | Verificação integral |
|---|---|---|
| XF-02 | C04, C20 | **Integral na F03** (F01 já existe). |
| XF-03 | C05, C10, C12, C13, C15, C16 | **Integral na F03** (F02 já existe). |
| XF-09 | C17 | Contrato da F05 + Fluxo do avaliador (ação real de cancelamento). |

**Notas de fronteira.**

- AC-F03-07: a disponibilidade/painel/check-in/cancelamento usam os mesmos tickets; painel e check-in reais são verificados em F04/F05.
- AC-F03-09/XF-09: C17 usa o estado que a F05 produz; a ação real de cancelamento é da F05.
- AC-F03-05: C18 usa fixture de `checked_in_at`; o check-in real é da F04.

## 7. Regras de aprovação

- Todos os itens C01–C21 são obrigatórios.
- C12/C13 usam o gateway padrão `GATEWAY_DELAY_SCALE=1`; os sleeps de 6 s cobrem 2–5 s.
- C17 usa fixture de estado; a ação real de cancelamento é da F05 e é avaliada no contrato dela.
- C18 usa fixture de `checked_in_at`; a ação real é da F04.
- O relatório registra item, status, corpo/trecho, SQL e commit avaliado.
- A feature não pode ser marcada `done` sem relatório independente aprovando C01–C21.
- Nenhum relatório é editado após o commit.
