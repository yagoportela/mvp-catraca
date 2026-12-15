# Contrato — F01-foundation-events

| Campo | Valor |
|---|---|
| Feature | `F01-foundation-events` |
| Wave | 1 |
| Spec | `docs/features/F01-foundation-events/spec.md` |
| Plano | `docs/features/F01-foundation-events/plan.md` |
| PRD | `docs/prd.md` §5.1, §6, §7, §8 |
| Status | Contrato congelado e implementado |

Este contrato é o acordo entre implementador e avaliador. Ele descreve o que deve existir no ambiente e como provar cada item. A F01 só é aprovada quando C01–C30 passam e o relatório independente registra as evidências.

> **Escopo dos cross-feature.** C25–C28 verificam o **lado F01** de XF-01, XF-02, XF-04 e XF-06. A verificação integral de cada XF acontece nos contratos das features consumidoras (F02, F03, F04 e F05) e no Fluxo do avaliador na `main`. A F01 não antecipa compra, API de parceiros, check-in, painel ou cancelamento.
>
> **Fora do contrato da F01.** Ação de cancelamento, transições de ingressos, gateway, compra, check-in e painel pertencem às features seguintes. Fixtures SQL de `tickets` são permitidas apenas para provar R03 e o schema de fundação.

## 1. Pré-requisitos de ambiente

- Linux, macOS ou WSL.
- Docker com `docker compose`, ou Podman com `podman compose`.
- Node.js LTS disponível no host para ferramentas auxiliares (a aplicação roda no compose).
- `git`, `bash`, `curl`, `grep`, `mktemp`.
- Clone limpo do repositório, sem containers do projeto rodando.
- Porta `3000` livre no host.
- `./scripts/up.sh` implementado e funcional; `./scripts/down.sh` e `./scripts/gates.sh` idempotentes.
- O modo padrão do gateway é `GATEWAY_DELAY_SCALE=1` (a F01 não usa o gateway, mas o ambiente deve manter o padrão).
- Banco local: serviço `db`, banco `catraca`, usuário `catraca`, senha `catraca` (defaults do `.env.example`).
- Credenciais da seed:
  - Organizador A: `organizador.a@catraca.local` / `catraca123`
  - Organizador B: `organizador.b@catraca.local` / `catraca123`
  - Participante: `participante@catraca.local` / `catraca123`
- Chave de parceiro: `catraca-partner-key`.
- As credenciais acima devem estar no `README.md`; a chave também em `.env.example`.

### 1.1 Preparação do shell

Execute uma vez na sessão do avaliador:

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
```

`PSQL` usa o banco de desenvolvimento. Fixtures de contrato usam nomes/IDs com `$RUN` e não dependem de dados de execuções anteriores.

### 1.2 Evidência

Para cada item, o avaliador registra:

- comando exato executado;
- status HTTP ou saída SQL relevante;
- trecho de resposta/HTML quando o item exigir ausência ou presença de dado;
- commit avaliado, data, ferramenta e modelo no relatório `reports/eval-NNN.md`.

O relatório é imutável após o commit. Não edite um relatório existente para marcar um item como aprovado.

## 2. Harness e seed

### Item 1 — C01 — Subida em clone limpo

**Objetivo:** provar que um único comando deixa o produto acessível, com banco, migrations e seed.

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health"         # 200
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health/ready"   # 200
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/"               # 200
"${COMPOSE[@]}" ps
```

**Esperado**

- `up.sh` retorna 0.
- `/health` e `/health/ready` respondem 200.
- `/` responde 200.
- `compose ps` mostra `db` e `app` em execução.
- Nenhuma chave real de pagamento é necessária.

### Item 2 — C02 — Gates automatizados

**Objetivo:** provar que o comando oficial de gates passa e roda testes.

```bash
./scripts/gates.sh
echo "exit=$?"   # exit=0
```

**Esperado**

- Saída contém a execução de typecheck/testes.
- Exit code 0.
- O comando não depende de dados deixados por uma execução anterior.
- Nenhuma migration/seed destrutiva no banco `catraca`.

### Item 3 — C03 — Seed canônica

**Objetivo:** provar as três contas, os dois papéis e a chave de parceiro.

```bash
PSQL "select email || '|' || role from users
      where email in ('organizador.a@catraca.local',
                      'organizador.b@catraca.local',
                      'participante@catraca.local')
      order by email;"

PSQL "select label, length(key_hash) from partner_api_keys
      where label = 'seed';"
```

**Esperado**

```text
organizador.a@catraca.local|organizer
organizador.b@catraca.local|organizer
participante@catraca.local|participant
```

E uma linha `seed|64` para a chave (SHA-256 hexadecimal), sem chave em texto puro na tabela.

### Item 4 — C04 — Seed idempotente

**Objetivo:** provar que reexecutar a seed não duplica e mantém as credenciais.

```bash
"${COMPOSE[@]}" exec -T app npm run seed

PSQL "select count(*) from users
      where email in ('organizador.a@catraca.local',
                      'organizador.b@catraca.local',
                      'participante@catraca.local');"   # 3

PSQL "select count(*) from partner_api_keys where label = 'seed';"   # 1
```

**Esperado:** 3 contas canônicas e 1 chave `seed`, sem erro. O login de C05 continua funcionando depois da reexecução.

## 3. Autenticação, sessão e papéis

### Item 5 — C05 — Login do organizador A

```bash
login organizador.a@catraca.local "$JAR_A"        # 303
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" "$BASE/organizer/events"   # 200
```

**Esperado:** 303 no login, cookie gravado e lista do organizador acessível.

### Item 6 — C06 — Cadastro, login, logout e senha de participante

```bash
EMAIL_P="participante.f01.$RUN@example.com"

curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  -c "$JAR_P" -b "$JAR_P" \
  -X POST "$BASE/auth/register" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'name=Participante F01' \
  --data-urlencode "email=$EMAIL_P" \
  --data-urlencode 'password=catraca123'
# 303 ...

PSQL "select left(password_hash, 6),
             case when password_hash = 'catraca123' then 'true' else 'false' end
      from users where email = '$EMAIL_P';"
# scrypt|false

EMAIL_P_UPPER=$(printf '%s' "$EMAIL_P" | tr '[:lower:]' '[:upper:]')
curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST "$BASE/auth/register" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'name=Duplicado F01' \
  --data-urlencode "email=$EMAIL_P_UPPER" \
  --data-urlencode 'password=catraca123'            # 422

curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" -c "$JAR_P" \
  -X POST "$BASE/auth/logout"                       # 303

login "$EMAIL_P" "$JAR_P"                            # 303

curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST "$BASE/auth/login" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "email=$EMAIL_P" \
  --data-urlencode 'password=senha-errada'          # 401
```

**Esperado**

- Cadastro retorna 303 e autentica.
- Hash começa com `scrypt` e não é a senha em texto puro.
- Cadastro duplicado com variação de caixa retorna 422.
- Logout retorna 303.
- Login com a senha correta retorna 303.
- Senha errada retorna 401, sem sessão.

### Item 7 — C07 — Guards de papel

```bash
# Participante autenticado não acessa a área de organizador
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" "$BASE/organizer/events"   # 403

# Visitante é enviado ao login
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' "$BASE/organizer/events"
# 303 .../auth/login?next=...

# Participante também não acessa a página de gestão
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" \
  "$BASE/organizer/events/evt_inexistente"          # 403
```

**Esperado:** participante recebe 403; visitante recebe 303 para o login; 403 não contém dados de evento.

## 4. Eventos, R01 e R02

### Item 8 — C08 — Criação válida de rascunho (R01, R02)

```bash
E1_NAME="F01 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F01" \
  "2030-01-15T21:00" 2 "100.00"
# 303 http://localhost:3000/organizer/events/evt_...

E1=$(PSQL "select id from events where name = '$E1_NAME';")

PSQL "select status || '|' || capacity || '|' || price_cents
      from events where id = '$E1';"
# draft|2|10000
```

**Esperado:** criação 303; linha com status `draft`, lotação 2, preço 10000; ID `evt_...`.

### Item 9 — C09 — Criação inválida (R01)

```bash
INV="F01 invalido $RUN"

event_post /organizer/events "$JAR_A" "$INV data" "Local" \
  "2020-01-01T10:00" 2 "100.00"          # 422
event_post /organizer/events "$JAR_A" "$INV lotacao" "Local" \
  "2030-01-01T10:00" 0 "100.00"          # 422
event_post /organizer/events "$JAR_A" "$INV fracao" "Local" \
  "2030-01-01T10:00" 1.5 "100.00"        # 422
event_post /organizer/events "$JAR_A" "$INV preco" "Local" \
  "2030-01-01T10:00" 2 "0"               # 422
event_post /organizer/events "$JAR_A" "$INV casas" "Local" \
  "2030-01-01T10:00" 2 "100.001"         # 422
event_post /organizer/events "$JAR_A" "" "Local" \
  "2030-01-01T10:00" 2 "100.00"          # 422
event_post /organizer/events "$JAR_A" "$INV local" "" \
  "2030-01-01T10:00" 2 "100.00"          # 422

PSQL "select count(*) from events where name like 'F01 invalido $RUN%';"   # 0
```

**Esperado:** sete respostas 422 e nenhuma linha criada. As mensagens de data contêm “futuro”; as de lotação contêm “maior ou igual a 1”; as de preço contêm “maior que zero”; nome/local vazio é rejeitado.

### Item 10 — C10 — Edição válida (R01)

```bash
event_post "/organizer/events/$E1" "$JAR_A" "$E1_NAME editado" \
  "Teatro F01" "2030-02-15T21:00" 4 "120.00"
# 303 ...

PSQL "select name || '|' || capacity || '|' || price_cents
      from events where id = '$E1';"
# F01 E1 <RUN> editado|4|12000
```

**Esperado:** edição 303 e banco atualizado.

### Item 11 — C11 — Edição com data passada (R01)

```bash
BEFORE=$(PSQL "select starts_at from events where id = '$E1';")

event_post "/organizer/events/$E1" "$JAR_A" "$E1_NAME editado" \
  "Teatro F01" "2020-01-01T10:00" 4 "120.00"   # 422

AFTER=$(PSQL "select starts_at from events where id = '$E1';")
[ "$BEFORE" = "$AFTER" ] && echo "starts_at inalterado"
```

**Esperado:** 422 e `starts_at` inalterado.

### Item 12 — C12 — Rascunho e publicação (R02)

```bash
PSQL "select count(*) from events where id = '$E1' and status = 'published';"
# 0

curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events/$E1/publish"
# 303 .../organizer/events/evt_...

PSQL "select status from events where id = '$E1';"
# published
```

**Esperado:** o rascunho não satisfaz o predicado de publicado; o publish retorna 303 e o status vira `published`.

### Item 13 — C13 — Publicação repetida é conflito

```bash
curl -sS -o /dev/null -w '%{http_code}\n' \
  -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events/$E1/publish"   # 409
```

**Esperado:** 409, status e dados inalterados.

### Item 14 — C14 — Página de gestão do dono (R04)

```bash
curl -sS -b "$JAR_A" "$BASE/organizer/events/$E1" -o /tmp/f01-e1.html \
  -w '%{http_code}\n'                             # 200

grep -F "$E1_NAME editado" /tmp/f01-e1.html
grep -F "Teatro F01" /tmp/f01-e1.html
grep -F "publicado" /tmp/f01-e1.html
grep -F 'id="event-operations"' /tmp/f01-e1.html
grep -F 'name="capacity"' /tmp/f01-e1.html
```

**Esperado:** 200 e a página contém nome, local, status, formulário de edição e o contêiner `#event-operations`. As seções de cancelamento/check-in/painel são adicionadas pelas F05/F04; a F01 reserva o contêiner.

## 5. Isolamento de organizador (R13)

### Item 15 — C15 — B não vê o evento de A na lista

```bash
login organizador.b@catraca.local "$JAR_B"         # 303

curl -sS -b "$JAR_B" "$BASE/organizer/events" -o /tmp/f01-b-list.html \
  -w '%{http_code}\n'                              # 200

! grep -F "$E1_NAME editado" /tmp/f01-b-list.html
# Nenhuma ocorrência; o comando deve terminar com 0.
```

**Esperado:** a lista de B não contém nome nem ID de E1.

### Item 16 — C16 — B não abre nem altera o evento de A

```bash
curl -sS -b "$JAR_B" "$BASE/organizer/events/$E1" -o /tmp/f01-b-e1.html \
  -w '%{http_code}\n'                              # 404

! grep -F "$E1_NAME editado" /tmp/f01-b-e1.html
! grep -F "Teatro F01" /tmp/f01-b-e1.html

BEFORE_NAME=$(PSQL "select name from events where id = '$E1';")

event_post "/organizer/events/$E1" "$JAR_B" "Tentativa B" \
  "Outro local" "2030-03-01T10:00" 4 "120.00"      # 404

AFTER_NAME=$(PSQL "select name from events where id = '$E1';")
[ "$BEFORE_NAME" = "$AFTER_NAME" ] && echo "evento de A inalterado"
```

**Esperado:** 404 no GET e no POST; nenhuma ocorrência de nome/local de E1; banco inalterado.

### Item 17 — C17 — Participante e visitante não acessam a gestão

```bash
# Participante autenticado
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" \
  "$BASE/organizer/events/$E1"                     # 403

# Visitante
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  "$BASE/organizer/events/$E1"
# 303 .../auth/login?next=...
```

**Esperado:** 403 para participante e 303 para visitante; nenhuma resposta contém dados de E1.

## 6. R03: lotação e preço

### Item 18 — C18 — Piso de lotação com ingressos pendentes/confirmados

```bash
E2_NAME="F01 E2 $RUN"
event_post /organizer/events "$JAR_A" "$E2_NAME" "Auditório F01" \
  "2030-04-10T20:00" 2 "100.00"                    # 303

E2=$(PSQL "select id from events where name = '$E2_NAME';")

curl -sS -o /dev/null -w '%{http_code}\n' \
  -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events/$E2/publish"     # 303

PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values
        ('tkt_f01_${RUN}_1', '$E2', null, 'fixture1@example.com',
         'F01${RUN}A', 'pending', 10000),
        ('tkt_f01_${RUN}_2', '$E2', null, 'fixture2@example.com',
         'F01${RUN}B', 'confirmed', 10000);"

event_post "/organizer/events/$E2" "$JAR_A" "$E2_NAME" \
  "Auditório F01" "2030-04-10T20:00" 1 "100.00"    # 422

PSQL "select capacity from events where id = '$E2';"
# 2
```

**Esperado:** redução para 1 é rejeitada com 422; a lotação permanece 2. A contagem inclui `pending` e `confirmed`.

### Item 19 — C19 — Aumento de lotação é aceito

```bash
event_post "/organizer/events/$E2" "$JAR_A" "$E2_NAME" \
  "Auditório F01" "2030-04-10T20:00" 3 "100.00"    # 303

PSQL "select capacity from events where id = '$E2';"
# 3
```

**Esperado:** 303 e lotação 3.

### Item 20 — C20 — Preço histórico não muda ingressos existentes (R03)

```bash
PSQL "select distinct price_paid_cents from tickets
      where event_id = '$E2' order by 1;"
# 10000

event_post "/organizer/events/$E2" "$JAR_A" "$E2_NAME" \
  "Auditório F01" "2030-04-10T20:00" 3 "150.00"    # 303

PSQL "select price_cents from events where id = '$E2';"
# 15000

PSQL "select distinct price_paid_cents from tickets
      where event_id = '$E2' order by 1;"
# 10000
```

**Esperado:** o evento passa a valer 15000, mas os ingressos antigos mantêm 10000.

### Item 21 — C21 — Evento cancelado não é editável pela F01 (R11, lado F01)

Este item usa um fixture de status; a ação real de cancelamento é da F05.

```bash
E3_NAME="F01 E3 $RUN"
event_post /organizer/events "$JAR_A" "$E3_NAME" "Sala F01" \
  "2030-05-10T20:00" 5 "50.00"                     # 303
E3=$(PSQL "select id from events where name = '$E3_NAME';")

curl -sS -o /dev/null -w '%{http_code}\n' \
  -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events/$E3/publish"     # 303

PSQL "update events
      set status = 'cancelled', cancelled_at = now()
      where id = '$E3';"

BEFORE_NAME=$(PSQL "select name from events where id = '$E3';")

event_post "/organizer/events/$E3" "$JAR_A" "Nao pode editar" \
  "Sala F01" "2030-05-10T20:00" 5 "50.00"          # 409

AFTER_NAME=$(PSQL "select name from events where id = '$E3';")
[ "$BEFORE_NAME" = "$AFTER_NAME" ] && echo "cancelado inalterado"
```

**Esperado:** 409 e nenhuma alteração. A F05 substituirá o fixture por uma ação real, mas o guard da F01 já deve existir.

## 7. Schema, migrations e erros

### Item 22 — C22 — Tabelas, colunas e índices

```bash
PSQL "select table_name from information_schema.tables
      where table_schema = 'public' order by 1;"
# events, partner_api_keys, schema_migrations, sessions, tickets, users

PSQL "select column_name from information_schema.columns
      where table_name = 'events' order by ordinal_position;"
# id, organizer_id, name, starts_at, venue, capacity, price_cents,
# status, cancelled_at, created_at, updated_at

PSQL "select column_name from information_schema.columns
      where table_name = 'tickets' order by ordinal_position;"
# id, event_id, user_id, buyer_email, code, status, price_paid_cents,
# checked_in_at, created_at, updated_at

PSQL "select indexdef from pg_indexes
      where tablename = 'tickets' order by indexname;"
# inclui índice único de code e índice (event_id, status)
```

**Esperado:** todas as tabelas/colunas da spec existem; `tickets.code` é único; existe índice por `event_id,status`.

### Item 23 — C23 — Migrations são idempotentes e imutáveis

```bash
BEFORE_MIG=$(PSQL "select count(*) from schema_migrations;")

"${COMPOSE[@]}" exec -T app npm run migrate
"${COMPOSE[@]}" exec -T app npm run migrate

AFTER_MIG=$(PSQL "select count(*) from schema_migrations;")
[ "$BEFORE_MIG" = "$AFTER_MIG" ] && echo "nenhuma migration nova"
```

**Esperado:** as duas execuções não aplicam migrations pendentes; o número de versões não muda. Alterar um arquivo já aplicado deve fazer a próxima execução falhar por checksum (verificação destrutiva opcional; não executar no banco de avaliação).

### Item 24 — C24 — Constraints de domínio

```bash
ORG_A=$(PSQL "select id from users where email = 'organizador.a@catraca.local';")

PSQL "insert into events
        (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
      values
        ('evt_bad_${RUN}_cap', '$ORG_A', 'bad', now() + interval '1 day',
         'x', 0, 100, 'draft');"
echo "capacity_exit=$?"        # != 0

PSQL "insert into events
        (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
      values
        ('evt_bad_${RUN}_status', '$ORG_A', 'bad', now() + interval '1 day',
         'x', 1, 100, 'bogus');"
echo "status_exit=$?"          # != 0

PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values
        ('tkt_dup_${RUN}_1', '$E1', null, 'dup1@example.com',
         'DUP${RUN}', 'pending', 10000);"

PSQL "insert into tickets
        (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
      values
        ('tkt_dup_${RUN}_2', '$E1', null, 'dup2@example.com',
         'DUP${RUN}', 'pending', 10000);"
echo "duplicate_code_exit=$?"  # != 0
```

**Esperado:** lotação 0, status inválido e código duplicado são rejeitados pelo banco. A primeira inserção de código duplicado pode permanecer; isso não afeta os demais itens.

### Item 25 — C25 — Lado F01 de XF-01 (provider)

**Objetivo:** provar que a F01 entrega ao consumidor F02 evento publicado com preço/lotação corretos e preço pago histórico preservado.

```bash
PSQL "select status || '|' || capacity || '|' || price_cents
      from events where id = '$E1';"
# published|4|12000

PSQL "select distinct price_paid_cents from tickets
      where event_id = '$E2' order by 1;"
# 10000
```

**Esperado:** E1 está publicado com os campos finais; E2 mantém o preço pago pelos ingressos antigos depois da mudança para 15000. A compra real, a criação do ingresso e a concorrência de R07 são verificadas no contrato da F02.

### Item 26 — C26 — Lado F01 de XF-02 (provider)

**Objetivo:** provar que a F01 entrega à F03 os campos de evento publicados e a chave da seed.

```bash
PSQL "select id || '|' || name || '|' || starts_at || '|' ||
             price_cents || '|' || capacity
      from events where id = '$E1' and status = 'published';"
# uma linha com os campos de E1

PSQL "select label from partner_api_keys where label = 'seed';"
# seed
```

**Esperado:** E1 publicado aparece com `id`, `name`, `starts_at`, `price_cents` e `capacity`; a chave `seed` existe. A serialização, o `availableSeats` e o HTTP `/api/partner/events` são verificados no contrato da F03.

### Item 27 — C27 — Lado F01 de XF-04 (provider)

**Objetivo:** provar que a F01 entrega à F04 a página de gestão e o isolamento de acesso.

```bash
# Dono: 200
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" \
  "$BASE/organizer/events/$E1"                     # 200

# Outro organizador: 404, sem dados
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_B" \
  "$BASE/organizer/events/$E1"                     # 404

# Participante: 403
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" \
  "$BASE/organizer/events/$E1"                     # 403

# Visitante: 303 para login
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  "$BASE/organizer/events/$E1"                     # 303 .../auth/login?next=...
```

**Esperado:** os quatro resultados acima. As seções de check-in e painel e a mensagem de evento cancelado são verificadas no contrato da F04.

### Item 28 — C28 — Lado F01 de XF-06 (provider)

**Objetivo:** provar que a F01 entrega à F05 evento publicado com dono identificado e que a autorização já barra outro organizador.

```bash
# B não altera/publica o evento de A
event_post "/organizer/events/$E1" "$JAR_B" "Tentativa F05" \
  "Teatro F01" "2030-01-15T21:00" 4 "120.00"       # 404

curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_B" \
  -X POST "$BASE/organizer/events/$E1/publish"     # 404

# A já publicou; publicar de novo é conflito
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" \
  -X POST "$BASE/organizer/events/$E1/publish"     # 409

PSQL "select status from events where id = '$E1';"
# published
```

**Esperado:** 404 para B, 409 para republicação de A, status `published`. A ação de cancelamento e as transições de ingressos são verificadas no contrato da F05.

## 8. Ciclo de vida do harness

### Item 29 — C29 — Derrubar e subir de novo

```bash
./scripts/down.sh

curl -sS --max-time 2 -o /dev/null "$BASE/health/ready"
echo "curl_exit=$?"                                # != 0

"${COMPOSE[@]}" ps -q | wc -l                      # 0

./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health/ready"   # 200
login organizador.a@catraca.local "$JAR_A"         # 303
```

**Esperado:** após o down, nenhuma porta do produto responde e nenhum container do projeto está rodando; após o up, o produto volta, a seed continua válida e o login funciona.

### Item 30 — C30 — Rota inexistente

```bash
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/rota-inexistente"   # 404
```

**Esperado:** 404, sem stack trace e sem dados internos.

## 9. Rastreabilidade — PRD × contrato

| Critério do PRD | Regras | Itens do contrato |
|---|---|---|
| AC-F01-01 — Subida em clone limpo | — | C01, C02, C29 |
| AC-F01-02 — Contas e sessões | R13 | C03, C05, C06, C07 |
| AC-F01-03 — Criação válida de evento | R01, R02 | C08, C09 |
| AC-F01-04 — Edição e data futura | R01, R11 | C10, C11, C21 |
| AC-F01-05 — Rascunho e publicação | R02 | C12, C13 |
| AC-F01-06 — Página de gestão | R04 | C14 |
| AC-F01-07 — Piso de lotação | R03, R05 | C18, C19 |
| AC-F01-08 — Preço histórico | R03 | C20 |
| AC-F01-09 — Isolamento entre organizadores | R13 | C15, C16 |
| AC-F01-10 — Bloqueio de papéis | R13 | C07, C17 |
| AC-F01-11 — Seed idempotente | — | C03, C04 |
| AC-F01-12 — Banco e migrations | — | C22, C23, C24 |
| XF-01 — lado F01 (provider) | R02, R03, R05, R06 | C18, C19, C20, C25 |
| XF-02 — lado F01 (provider) | R02, R05 | C03, C26 |
| XF-04 — lado F01 (provider) | R04, R13 | C14, C15, C16, C17, C27 |
| XF-06 — lado F01 (provider) | R02, R04, R11, R13 | C12, C13, C28 |

### 9.1 Cobertura integral dos cross-feature

| Cross-feature | Contrato que faz a verificação integral |
|---|---|
| XF-01 F01 → F02 | `docs/features/F02-purchase-gateway/contract.md` |
| XF-02 F01 → F03 | `docs/features/F03-partner-api/contract.md` |
| XF-04 F01 → F04 | `docs/features/F04-checkin-dashboard/contract.md` |
| XF-06 F01 → F05 | `docs/features/F05-event-cancellation/contract.md` |

A F01 entrega os pré-requisitos do lado provedor. A verificação integral de cada aresta exige a feature consumidora e é registrada no contrato dela e/ou no Fluxo do avaliador na `main`.

**Observação sobre AC-F01-06.** C14 verifica a URL própria, os dados e o contêiner `#event-operations`; a presença final de cancelamento, check-in e painel é verificada por XF-04/XF-06 e pelo Fluxo do avaliador, pois essas seções são entregues por F04/F05.

## 10. Regras de aprovação

- Todos os itens C01–C30 são obrigatórios.
- Um item só passa com o status/efeito descrito; “o teste passou” sem evidência não conta.
- O relatório registra cada item, o commit avaliado, data, ferramenta, modelo e evidências.
- Falha em C01, C02 ou C29 bloqueia a avaliação dos demais itens de ambiente.
- C25–C28 podem ser executados na F01 para provar o lado provedor; a cobertura integral dos XF é concluída nos contratos das features consumidoras.
- A feature não pode ser marcada `done` no `project-state.json` sem relatório independente aprovando todos os itens C01–C30.
- Nenhum relatório é editado após o commit; correções geram novo `reports/eval-NNN.md`.
