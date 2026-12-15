# Contrato — F02-purchase-gateway

| Campo | Valor |
|---|---|
| Feature | `F02-purchase-gateway` |
| Wave | 2 |
| Spec | `docs/features/F02-purchase-gateway/spec.md` |
| Plano | `docs/features/F02-purchase-gateway/plan.md` |
| PRD | `docs/prd.md` §5.2, §6, §7, §8 |
| Depende de | F01-foundation-events |
| Status | Contrato congelado e implementado |

Este contrato é o acordo entre implementador e avaliador. A F02 só é aprovada quando C01–C25 passam e o relatório independente registra as evidências.

> **Cross-feature.** XF-01 é verificado integralmente neste contrato, pois a F01 já existe. XF-03, XF-05 e XF-07 são verificados aqui no **lado F02 (provider)**; a verificação integral fica nos contratos de F03, F04 e F05 e no Fluxo do avaliador na `main`.
>
> **Fora do contrato da F02.** Rotas `/api/partner/*`, check-in, painel e a ação real de cancelamento pertencem a F03, F04 e F05. Fixtures SQL de cancelamento/parceiro são permitidas para provar o motor e o guard.

## 1. Pré-requisitos de ambiente

- F01 implementada, integrada e com migrations/seed funcionando.
- Docker/Podman com Compose, `bash`, `curl`, `grep`, `mktemp`.
- `./scripts/up.sh` funcional; `./scripts/down.sh` e `./scripts/gates.sh` idempotentes.
- Porta `3000` livre.
- Gateway no modo padrão: `GATEWAY_DELAY_SCALE=1`. O contrato C10/C11/C20 usa os tempos reais de 30–40 s. Para iteração local, pode-se usar escala menor em uma execução separada; a aprovação exige uma execução com escala 1.
- Credenciais da seed:
  - Organizador A: `organizador.a@catraca.local` / `catraca123`
  - Participante: `participante@catraca.local` / `catraca123`
- A F02 deve expor a vitrine `/`, o detalhe `/events/:id`, a compra `POST /events/:id/purchase` e “Meus ingressos” `/tickets`.
- Cards da vitrine usam `data-event-id` e `data-available-seats`; linhas de ingresso usam `data-ticket-code` e `data-ticket-status`.

### 1.1 Preparação do shell

```bash
BASE=http://localhost:3000
COMPOSE=(docker compose)       # use (podman compose) no Podman
RUN="$(date +%s)$RANDOM"
JAR_A=$(mktemp)
JAR_P=$(mktemp)
JAR_P2=$(mktemp)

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
  event_post /organizer/events "$JAR_A" "$name" "Local F02" \
    "2030-06-01T20:00" "$capacity" "$price" >/dev/null
  PSQL "select id from events where name = '$name';"
}

purchase() {
  local event="$1" jar="$2" card="$3"
  curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
    -b "$jar" -c "$jar" \
    -X POST "$BASE/events/$event/purchase" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "cardNumber=$card"
}

available() {
  PSQL "select case
          when e.status = 'cancelled' then 0
          else greatest(e.capacity - count(t.id), 0)
        end
        from events e
        left join tickets t
          on t.event_id = e.id and t.status in ('pending', 'confirmed')
        where e.id = '$1'
        group by e.capacity, e.status;"
}
```

`create_event` cria um rascunho; publique com `publish_event "$E"` antes de comprar.

### 1.2 Evidência

Para cada item, registrar:

- comando e status HTTP;
- saída SQL (status, preço, contagem, disponibilidade);
- trecho de HTML com `data-*` ou mensagem exata;
- commit, data, ferramenta e modelo no relatório `reports/eval-NNN.md`.

## 2. Baseline e disponibilidade

### Item 1 — C01 — Subida e vitrine acessível

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health"        # 200
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health/ready"  # 200
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/"              # 200
login organizador.a@catraca.local "$JAR_A"                      # 303
login participante@catraca.local "$JAR_P"                       # 303
```

**Esperado:** F01 em execução, vitrine 200, logins 303.

### Item 2 — C02 — Gates

```bash
./scripts/gates.sh
echo "exit=$?"   # 0
```

**Esperado:** typecheck e testes da F02 passam, incluindo concorrência e gateway.

### Item 3 — C03 — Rascunho/publição na vitrine (R02, R05)

```bash
E1_NAME="F02 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F02" \
  "2030-06-10T20:00" 5 "100.00"                    # 303
E1=$(PSQL "select id from events where name = '$E1_NAME';")

curl -sS "$BASE/" | grep -F "data-event-id=\"$E1\"" && echo "ERRO: rascunho listado"
PSQL "select status from events where id = '$E1';"  # draft

publish_event "$E1"                                # 303
curl -sS "$BASE/" | grep -F "data-event-id=\"$E1\""
curl -sS "$BASE/" | grep -F 'data-available-seats="5"'
```

**Esperado:** rascunho ausente, publicado presente e disponibilidade 5.

### Item 4 — C04 — Detalhe e formulário

```bash
curl -sS -b "$JAR_P" "$BASE/events/$E1" -o /tmp/f02-e1-p.html -w '%{http_code}\n'  # 200
grep -F 'name="cardNumber"' /tmp/f02-e1-p.html
grep -F "data-available-seats=\"5\"" /tmp/f02-e1-p.html

curl -sS "$BASE/events/$E1" -o /tmp/f02-e1-v.html -w '%{http_code}\n'              # 200
grep -F '/auth/login' /tmp/f02-e1-v.html
! grep -F 'name="cardNumber"' /tmp/f02-e1-v.html
```

**Esperado:** participante vê formulário de compra; visitante vê login. O detalhe mostra disponibilidade.

## 3. Compra, concorrência e preço

### Item 5 — C05 — Compra válida nasce pendente e ocupa vaga (R06)

```bash
purchase "$E1" "$JAR_P" 4000000000000001
# 303 http://localhost:3000/tickets?purchased=...

T1=$(PSQL "select id from tickets where event_id = '$E1'
            order by created_at desc, id desc limit 1;")
PSQL "select status || '|' || price_paid_cents || '|' || length(code)
      from tickets where id = '$T1';"
# pending|10000|8
available "$E1"                                    # 4
```

**Esperado:** 303, ingresso `pending`, preço 10000, código de 8 caracteres, disponibilidade 4.

### Item 6 — C06 — Cartão inválido antes do ingresso (R06)

```bash
BEFORE=$(PSQL "select count(*) from tickets where event_id = '$E1';")
purchase "$E1" "$JAR_P" 123                       # 422
AFTER=$(PSQL "select count(*) from tickets where event_id = '$E1';")
[ "$BEFORE" = "$AFTER" ] && echo "sem ticket novo"
available "$E1"                                    # 4

PSQL "select count(*) from information_schema.columns
      where table_name = 'tickets' and column_name ilike '%card%';" # 0
```

**Esperado:** 422 e nenhum ingresso/vaga consumida.

### Item 7 — C07 — Cartão 0001 confirma em 2–5 s (R08)

```bash
sleep 6
PSQL "select status from tickets where id = '$T1';"   # confirmed
available "$E1"                                       # 4
```

**Esperado:** `confirmed`; a vaga continua ocupada.

### Item 8 — C08 — Cartão 0002 recusa e libera vaga (R05, R08)

```bash
E2_NAME="F02 E2 $RUN"
E2=$(create_event "$E2_NAME" 2 "100.00")
publish_event "$E2"                                # 303

purchase "$E2" "$JAR_P" 4000000000000002           # 303
T2=$(PSQL "select id from tickets where event_id = '$E2'
            order by created_at desc, id desc limit 1;")
PSQL "select status from tickets where id = '$T2';" # pending
sleep 6
PSQL "select status from tickets where id = '$T2';" # declined
available "$E2"                                     # 2

purchase "$E2" "$JAR_P" 4000000000000001           # 303
sleep 6
PSQL "select count(*) from tickets
      where event_id = '$E2' and status = 'confirmed';" # 1
```

**Esperado:** recusa em 2–5 s, vaga liberada e nova compra aceita.

### Item 9 — C09 — Final desconhecido recusa rápido (R08)

```bash
E3_NAME="F02 E3 $RUN"
E3=$(create_event "$E3_NAME" 1 "50.00")
publish_event "$E3"                                # 303

purchase "$E3" "$JAR_P" 4000000000009999           # 303
T3=$(PSQL "select id from tickets where event_id = '$E3'
            order by created_at desc, id desc limit 1;")
sleep 6
PSQL "select status from tickets where id = '$T3';" # declined
available "$E3"                                     # 1
```

**Esperado:** final diferente de 0001–0004 recusa em 2–5 s e libera a vaga.

### Item 10 — C10 — Cartão 0003 lento confirma (R06, R08)

```bash
E4_NAME="F02 E4 $RUN"
E4=$(create_event "$E4_NAME" 1 "80.00")
publish_event "$E4"                                # 303

purchase "$E4" "$JAR_P" 4000000000000003           # 303
T4=$(PSQL "select id from tickets where event_id = '$E4'
            order by created_at desc, id desc limit 1;")
sleep 5
PSQL "select status from tickets where id = '$T4';" # pending
available "$E4"                                     # 0
sleep 40
PSQL "select status from tickets where id = '$T4';" # confirmed
available "$E4"                                     # 0
```

**Esperado:** pendente aos 5 s, confirmado até 45 s, vaga ocupada durante e depois.

### Item 11 — C11 — Cartão 0004 lento recusa (R06, R08)

```bash
E5_NAME="F02 E5 $RUN"
E5=$(create_event "$E5_NAME" 1 "80.00")
publish_event "$E5"                                # 303

purchase "$E5" "$JAR_P" 4000000000000004           # 303
T5=$(PSQL "select id from tickets where event_id = '$E5'
            order by created_at desc, id desc limit 1;")
sleep 5
PSQL "select status from tickets where id = '$T5';" # pending
available "$E5"                                     # 0
sleep 40
PSQL "select status from tickets where id = '$T5';" # declined
available "$E5"                                     # 1
```

**Esperado:** pendente aos 5 s, recusado até 45 s e vaga liberada.

### Item 12 — C12 — Escala padrão do gateway

```bash
"${COMPOSE[@]}" exec -T app printenv GATEWAY_DELAY_SCALE   # 1
grep -E '^GATEWAY_DELAY_SCALE=1$' .env.example
```

**Esperado:** default 1; os tempos de C07–C11 comprovam as faixas.

### Item 13 — C13 — Pendente bloqueia e recusa libera (R05, R07, R08)

```bash
E6_NAME="F02 E6 $RUN"
E6=$(create_event "$E6_NAME" 1 "30.00")
publish_event "$E6"                                # 303

purchase "$E6" "$JAR_P" 4000000000000002           # 303
purchase "$E6" "$JAR_P" 4000000000000001           # 409
available "$E6"                                     # 0
sleep 6
available "$E6"                                     # 1
purchase "$E6" "$JAR_P" 4000000000000001           # 303
sleep 6
PSQL "select count(*) from tickets
      where event_id = '$E6' and status = 'confirmed';" # 1
```

**Esperado:** a tentativa enquanto o primeiro está pendente recebe 409; após a recusa, a vaga volta e a compra seguinte confirma.

### Item 14 — C14 — Rajada 30/5 em duas rodadas (R07)

```bash
E7_NAME="F02 E7 $RUN"
E7=$(create_event "$E7_NAME" 5 "10.00")
publish_event "$E7"                                # 303

seq 30 | xargs -P 30 -I{} curl -sS -o /dev/null -w '%{http_code}\n' \
  -b "$JAR_P" \
  -X POST "$BASE/events/$E7/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001' | sort | uniq -c
# 5 303
# 25 409

sleep 6
PSQL "select status, count(*) from tickets
      where event_id = '$E7' group by status order by status;"
# confirmed|5
available "$E7"                                     # 0

E8_NAME="F02 E8 $RUN"
E8=$(create_event "$E8_NAME" 5 "10.00")
publish_event "$E8"                                # 303
seq 30 | xargs -P 30 -I{} curl -sS -o /dev/null -w '%{http_code}\n' \
  -b "$JAR_P" \
  -X POST "$BASE/events/$E8/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001' | sort | uniq -c
```

**Esperado:** exatamente 5 × 303 e 25 × 409 nas duas rodadas; 5 confirmados por evento; nenhuma vaga acima da lotação.

### Item 15 — C15 — Código único e formato (R09)

```bash
PSQL "select count(*), count(distinct code), min(length(code)), max(length(code))
      from tickets;"
# total = distintos; min/max = 8

PSQL "select count(*) from tickets where code !~ '^[A-Z0-9]{8}$';"
# 0
```

**Esperado:** todo ingresso tem código de 8 caracteres maiúsculos e não há duplicata.

### Item 16 — C16 — “Meus ingressos” e isolamento (R09)

```bash
CODE1=$(PSQL "select code from tickets where id = '$T1';")

curl -sS -b "$JAR_P" "$BASE/tickets" -o /tmp/f02-tickets-p.html -w '%{http_code}\n' # 200
grep -F "$CODE1" /tmp/f02-tickets-p.html
grep -F 'data-ticket-code' /tmp/f02-tickets-p.html
grep -F 'confirmado' /tmp/f02-tickets-p.html

# Segundo participante, para provar isolamento
EMAIL_P2="participante.f02.$RUN@example.com"
curl -sS -o /dev/null -w '%{http_code}\n' -c "$JAR_P2" -b "$JAR_P2" \
  -X POST "$BASE/auth/register" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'name=Participante F02' \
  --data-urlencode "email=$EMAIL_P2" \
  --data-urlencode 'password=catraca123'            # 303

purchase "$E1" "$JAR_P2" 4000000000000001           # 303
TP2=$(PSQL "select id from tickets where event_id = '$E1'
            and user_id = (select id from users where email = '$EMAIL_P2')
            order by created_at desc, id desc limit 1;")
CODE2=$(PSQL "select code from tickets where id = '$TP2';")
sleep 6

curl -sS -b "$JAR_P2" "$BASE/tickets" | grep -F "$CODE2"
curl -sS -b "$JAR_P" "$BASE/tickets" -o /tmp/f02-tickets-p2.html
! grep -F "$CODE2" /tmp/f02-tickets-p2.html
```

**Esperado:** o dono vê evento/status/código; o outro participante não vê o código alheio.

### Item 17 — C17 — Preço congelado (R03, R12)

```bash
E9_NAME="F02 E9 $RUN"
E9=$(create_event "$E9_NAME" 2 "100.00")
publish_event "$E9"                                # 303

purchase "$E9" "$JAR_P" 4000000000000001           # 303
T9=$(PSQL "select id from tickets where event_id = '$E9'
            order by created_at desc, id desc limit 1;")

event_post "/organizer/events/$E9" "$JAR_A" "$E9_NAME" \
  "Local F02" "2030-06-01T20:00" 2 "150.00"        # 303

PSQL "select price_paid_cents from tickets where id = '$T9';" # 10000
PSQL "select price_cents from events where id = '$E9';"       # 15000

purchase "$E9" "$JAR_P" 4000000000000001           # 303
T9B=$(PSQL "select id from tickets where event_id = '$E9'
             order by created_at desc, id desc limit 1;")
PSQL "select price_paid_cents from tickets where id = '$T9B';" # 15000
```

**Esperado:** ingresso antigo mantém 10000; compra nova registra 15000.

## 4. Estados, eventos e casos de borda

### Item 18 — C18 — Rascunho/cancelado não vendem (R02, R11)

```bash
E10_NAME="F02 E10 $RUN"
E10=$(create_event "$E10_NAME" 3 "40.00")

curl -sS "$BASE/" | grep -F "data-event-id=\"$E10\"" && echo "ERRO: draft listado"
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/events/$E10"   # 404
purchase "$E10" "$JAR_P" 4000000000000001                      # 404

publish_event "$E10"                                # 303
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/events/$E10"   # 200

# Fixture de cancelamento; a ação real é F05
PSQL "update events set status = 'cancelled', cancelled_at = now()
      where id = '$E10';"

curl -sS "$BASE/" | grep -F "data-event-id=\"$E10\"" && echo "ERRO: cancelado listado"
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/events/$E10"   # 404
purchase "$E10" "$JAR_P" 4000000000000001                      # 404
PSQL "select count(*) from tickets where event_id = '$E10';"    # 0
```

**Esperado:** rascunho e cancelado ausentes, 404 no detalhe e na compra, nenhum ingresso.

### Item 19 — C19 — Ingresso de parceiro não vaza para o participante (R06, R09, R12)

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

**Esperado:** o ingresso de parceiro conta na disponibilidade e não aparece em “Meus ingressos” do participante.

### Item 20 — C20 — Callback tardio não sobrescreve cancelado (R11)

```bash
E11_NAME="F02 E11 $RUN"
E11=$(create_event "$E11_NAME" 1 "60.00")
publish_event "$E11"                               # 303

purchase "$E11" "$JAR_P" 4000000000000003          # 303
T11=$(PSQL "select id from tickets where event_id = '$E11'
             order by created_at desc, id desc limit 1;")

PSQL "update tickets set status = 'cancelled' where id = '$T11';"
sleep 45
PSQL "select status from tickets where id = '$T11';" # cancelled
```

**Esperado:** o callback do cartão 0003, que ocorre em 30–40 s, encontra `status='cancelled'` e não altera. Este é o lado F02 de XF-07; a ação real de cancelamento é F05.

### Item 21 — C21 — Esgotado na vitrine e na compra (R05, R07)

```bash
E12_NAME="F02 E12 $RUN"
E12=$(create_event "$E12_NAME" 1 "20.00")
publish_event "$E12"                               # 303

purchase "$E12" "$JAR_P" 4000000000000001          # 303
sleep 6

curl -sS -b "$JAR_P" "$BASE/events/$E12" -o /tmp/f02-e12.html
grep -F 'Ingressos esgotados' /tmp/f02-e12.html
grep -F 'data-available-seats="0"' /tmp/f02-e12.html

curl -sS -o /tmp/f02-e12-buy.html -w '%{http_code}\n' \
  -b "$JAR_P" \
  -X POST "$BASE/events/$E12/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001'   # 409
grep -F 'Ingressos esgotados' /tmp/f02-e12-buy.html
PSQL "select count(*) from tickets where event_id = '$E12';" # 1
```

**Esperado:** detalhe com 0 vagas exibe `Ingressos esgotados`; POST responde 409 com a mesma mensagem; nenhum ingresso novo.

### Item 22 — C22 — Rótulos de status em “Meus ingressos” (R08, R11)

```bash
E13_NAME="F02 E13 $RUN"
E13=$(create_event "$E13_NAME" 2 "70.00")
publish_event "$E13"                               # 303

purchase "$E13" "$JAR_P" 4000000000000003          # 303, pendente

PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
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

**Esperado:** a página contém os cinco rótulos e o status de máquina `pending` para o ingresso pendente. As transições reais de cancelado/estornado pertencem à F05; aqui são fixtures de exibição.

### Item 23 — C23 — Acesso à compra (R13)

```bash
# Visitante: login
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001'   # 303 .../auth/login?next=...

# Organizador: 403
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" \
  -X POST "$BASE/events/$E1/purchase" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'cardNumber=4000000000000001'   # 403

# “Meus ingressos” também é exclusivo de participante
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" "$BASE/tickets"   # 403
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' "$BASE/tickets"
# 303 .../auth/login?next=/tickets

# Participante: sucesso já coberto em C05
```

**Esperado:** visitante redirecionado ao login; organizador sem permissão para comprar nem para acessar “Meus ingressos”; participante compra.

### Item 24 — C24 — Disponibilidade e evento cancelado (R05)

```bash
PSQL "select greatest(e.capacity - count(t.id), 0)
      from events e
      left join tickets t on t.event_id = e.id
        and t.status in ('pending', 'confirmed')
      where e.id = '$E7'
      group by e.capacity;"                         # 0

PSQL "select status from events where id = '$E10';" # cancelled
PSQL "select count(*) from tickets where event_id = '$E10';" # 0
available "$E10"                                     # 0

curl -sS "$BASE/" -o /tmp/f02-home.html
grep -F "data-event-id=\"$E7\"" /tmp/f02-home.html
grep -F "data-event-id=\"$E10\"" /tmp/f02-home.html && echo "ERRO: cancelado listado"
```

**Esperado:** E7 com 0 disponíveis; E10 cancelado fora da vitrine e sem ingressos.

### Item 25 — C25 — XF-01 integral: piso de lotação entre F01 e F02

**Objetivo:** provar que a compra da F02 e a edição de lotação da F01 compartilham a mesma ocupação.

```bash
E14_NAME="F02 E14 $RUN"
E14=$(create_event "$E14_NAME" 2 "100.00")
publish_event "$E14"                               # 303

purchase "$E14" "$JAR_P" 4000000000000001          # 303
purchase "$E14" "$JAR_P" 4000000000000001          # 303
sleep 6
PSQL "select count(*) from tickets
      where event_id = '$E14' and status = 'confirmed';" # 2

event_post "/organizer/events/$E14" "$JAR_A" "$E14_NAME" \
  "Local F02" "2030-06-01T20:00" 1 "100.00"        # 422
PSQL "select capacity from events where id = '$E14';" # 2

event_post "/organizer/events/$E14" "$JAR_A" "$E14_NAME" \
  "Local F02" "2030-06-01T20:00" 3 "100.00"        # 303
PSQL "select capacity from events where id = '$E14';" # 3
```

**Esperado:** com 2 ingressos confirmed, reduzir a lotação para 1 é rejeitado e aumentar para 3 é aceito. Fecha o critério XF-01 em conjunto com C03/C05/C17/C18/C24.

## 5. Rastreabilidade — PRD × contrato

| Critério do PRD | Regras | Itens do contrato |
|---|---|---|
| AC-F02-01 — Status e rótulos | R08, R11 | C07, C08, C09, C10, C11, C22 |
| AC-F02-02 — Compra unitária imediata | R06 | C05 |
| AC-F02-03 — Disponibilidade | R05 | C13, C14, C24 |
| AC-F02-04 — Vitrine e esgotado | R02, R05, R07 | C03, C21 |
| AC-F02-05 — Recusa por falta de vaga | R07 | C14, C21 |
| AC-F02-06 — Invariante sob concorrência | R07 | C14 |
| AC-F02-07 — Gateway rápido | R08 | C07, C08, C09 |
| AC-F02-08 — Gateway lento | R06, R08 | C10, C11 |
| AC-F02-09 — Escala de atraso | — | C12 |
| AC-F02-10 — Cartão inválido antes do ingresso | R06 | C06 |
| AC-F02-11 — Código único e “Meus ingressos” | R09 | C15, C16 |
| AC-F02-12 — Recusa libera vaga | R05, R08 | C08, C13 |
| AC-F02-13 — Preço pago congelado | R03, R12 | C17 |
| AC-F02-14 — Evento indisponível | R02, R11 | C18 |
| AC-F02-15 — Callback condicional | R11 | C20 |
| AC-F02-16 — Vínculo por canal | R06, R09 | C16, C19 |
| XF-01 — F01 → F02 (integral) | R02, R03, R05, R06 | C03, C05, C17, C18, C24, C25 |
| XF-03 — lado F02 (provider) | R05, R06, R07, R08, R09 | C14, C15, C19 |
| XF-05 — lado F02 (provider) | R03, R05, R06, R08, R09, R10, R12 | C13, C16, C22, C24 |
| XF-07 — lado F02 (provider) | R05, R06, R08, R11, R12 | C08, C10, C11, C20 |

### 5.1 Cobertura cross-feature

| Cross-feature | Cobertura neste contrato | Verificação integral |
|---|---|---|
| XF-01 | C03, C05, C17, C18, C24, C25 | **Integral na F02** (F01 já existe). |
| XF-03 | C14, C15, C19 | Contrato da F03 e Fluxo do avaliador. |
| XF-05 | C13, C16, C22, C24 | Contrato da F04 e Fluxo do avaliador. |
| XF-07 | C08, C10, C11, C20 | Contrato da F05 e Fluxo do avaliador. |

**Notas de fronteira.**

- AC-F02-01: os valores de API (`pending`, `confirmed`, etc.) são expostos pela F03; este contrato verifica o modelo, os rótulos da interface e os dados de status.
- AC-F02-16: os efeitos em painel/check-in/cancelamento são verificados por F04/F05; este contrato verifica vínculo, disponibilidade e ausência em “Meus ingressos”.

## 6. Regras de aprovação

- Todos os itens C01–C25 são obrigatórios.
- C10, C11 e C20 pressupõem `GATEWAY_DELAY_SCALE=1`; uma execução com escala reduzida não substitui a execução padrão.
- Um item passa apenas com status, SQL, HTML ou efeito descrito; “os testes passaram” sem evidência não conta.
- O relatório registra data, commit, ferramenta, modelo e evidência por item.
- C01, C02 e C14 são gates críticos: sem eles, a avaliação dos demais itens não é confiável.
- XF-01 é integral neste contrato; XF-03/XF-05/XF-07 só são integrais após F03/F04/F05.
- A feature não pode ser marcada `done` sem relatório independente aprovando C01–C25.
- Nenhum relatório é editado após o commit; correções geram novo `reports/eval-NNN.md`.
