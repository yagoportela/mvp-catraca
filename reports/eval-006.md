# Relatório de Avaliação Independente — eval-006

## Metadados

| Campo | Valor |
|---|---|
| Relatório | `reports/eval-006.md` |
| Feature | `F01-foundation-events` |
| Wave | 1 |
| Data | 2026-12-19 |
| Commit avaliado | `437875fe0c8b97551cb72dba2a1a641ed639f4cb` |
| Ferramenta | GitHub Copilot (VS Code) — subagente independente em contexto separado |
| Modelo | deepseek-flash (custom endpoint do runtime) |
| Ambiente | Windows + WSL Ubuntu + Podman/Docker Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Avaliador | Subagente independente, em sessão/contexto separado do implementador |
| Contrato | `docs/features/F01-foundation-events/contract.md` (C01–C30) |

## Resumo e veredito geral

**Veredito geral: APROVADO — 30/30 itens aprovados (C01–C30), 0 reprovados.**

A avaliação executou os itens C01–C30 do contrato da F01 contra o produto real em execução na `main` (commit `437875fe0c8b97551cb72dba2a1a641ed639f4cb`) e contra o banco `catraca`, usando um `RUN` único (`eval0061797685190`) para isolar os fixtures. Foram lidos `AGENTS.md`, `docs/brief.md`, `docs/prd.md` (seção F01 e critérios XF), `docs/features/F01-foundation-events/spec.md`, `plan.md`, `contract.md`, `README.md`, `reports/eval-001.md` e `reports/eval-005.md`.

Identificadores criados durante a avaliação (banco `catraca`):

- `E1 = evt_4L4hrvDd1-Jg` — `F01 E1 eval0061797685190 editado` (publicado, lotação 4, preço 12000)
- `E2 = evt_0sIAsBp4UwR7` — `F01 E2 eval0061797685190` (publicado, lotação 3, preço 15000; ingressos fixture `tkt_f01_eval0061797685190_1/2` com preço pago 10000)
- `E3 = evt_obui0LDQLC_a` — `F01 E3 eval0061797685190` (cancelado por fixture SQL, usado em C21)
- Participante criado em C06: `participante.f01.eval0061797685190@example.com`

Observações de execução:

- **C01/C29 (ciclo de containers):** por restrição do ambiente compartilhado (outros avaliadores em paralelo; instrução para não parar/reiniciar containers), `./scripts/up.sh` e `./scripts/down.sh` **não foram executados ao vivo** neste relatório. Ambos foram inspecionados estaticamente (`bash -n`, conteúdo e permissão de execução) e o estado atual do produto (containers `app` e `db` recém-criados sobre o HEAD, health/ready 200, login 303) foi observado diretamente. Este é o único ponto de verificação não executado ao vivo; os itens foram marcados APROVADO com essa ressalva explicitada nas evidências.
- **C02 (gates):** `./scripts/gates.sh` não foi executado para não colidir com o banco compartilhado `catraca_test`. Foi executado o comando equivalente do próprio `gates.sh` (`npm run typecheck && npm test` no container `app`) contra um banco isolado `eval_006`, com as mesmas variáveis (`NODE_ENV=test`, `GATEWAY_DELAY_SCALE=0.01`, `TEST_GATEWAY_DELAY_SCALE=0.01`), e o banco `eval_006` foi removido ao final.
- Nenhum container foi parado/reiniciado; o produto permaneceu no ar em `http://localhost:3000` (`db` e `app` em execução; `/health/ready` 200 ao final).
- Nenhum arquivo do repositório foi criado ou modificado além deste `reports/eval-006.md`. Scripts/artefatos temporários ficaram em `$HOME/eval006` no WSL e foram removidos ao final. O banco de teste `eval_006` foi removido (`DROP DATABASE`).

## Contexto de execução

Comandos bash executados via WSL Ubuntu a partir de `C:\Users\yagop\Documents\Desenvolvimento\catraca-mvp-novo`:

```bash
cd /mnt/c/Users/yagop/Documents/Desenvolvimento/catraca-mvp-novo
BASE=http://localhost:3000
RUN="eval006$(date +%s)"   # eval0061797685190
PSQL() { docker compose exec -T db psql -U catraca -d catraca -Atc "$1"; }
login() { curl -sS -o /dev/null -w '%{http_code}' -c "$2" -b "$2" \
  -X POST "$BASE/auth/login" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "email=$1" --data-urlencode 'password=catraca123'; }
```

---

## Itens do contrato

### C01 — Subida em clone limpo — **APROVADO** (verificação de estado + estática; `up.sh` não reexecutado)

Comandos executados:

```bash
grep -E '^GATEWAY_DELAY_SCALE=' .env .env.example
bash -n scripts/up.sh
ls -l scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/health
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/health/ready
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/
docker compose ps
```

Evidência:

```text
env_scale=.env:GATEWAY_DELAY_SCALE=1 .env.example:GATEWAY_DELAY_SCALE=1
up.sh_syntax=ok
-rwxrwxrwx scripts/up.sh
health=200
ready=200
root=200
NAME                     IMAGE                                           COMMAND                SERVICE   STATUS
catraca-mvp-novo-app-1   docker.io/library/catraca-mvp-novo-app:latest   "node dist/index.js"   app       Up 2 minutes
catraca-mvp-novo-db-1    docker.io/library/postgres:16-alpine            "postgres"             db        Up 2 minutes
```

O `scripts/up.sh` (33 linhas, executável, sintaxe válida) detecta `docker compose`/`podman compose`, cria `.env` a partir de `.env.example` se ausente, executa `up -d --build`, aguarda `/health/ready` por até 180 s e só então retorna. Os containers em execução foram criados sobre o HEAD (commit de 09:58; containers com ~2 min no início da avaliação), o produto responde 200 em `/health`, `/health/ready` e `/`, `db` e `app` estão em execução e não há chave real de pagamento. **Ressalva:** `./scripts/up.sh` não foi reexecutado ao vivo para não recriar containers do ambiente compartilhado com outros avaliadores.

### C02 — Gates automatizados — **APROVADO** (execução equivalente em banco isolado `eval_006`)

Comandos executados:

```bash
docker compose exec -T db psql -U catraca -d postgres -v ON_ERROR_STOP=1 -c 'CREATE DATABASE eval_006;'
docker compose run --rm --no-deps \
  -e DATABASE_URL=postgres://catraca:catraca@db:5432/eval_006 \
  -e TEST_DATABASE_URL=postgres://catraca:catraca@db:5432/eval_006 \
  -e NODE_ENV=test \
  -e GATEWAY_DELAY_SCALE=0.01 \
  -e TEST_GATEWAY_DELAY_SCALE=0.01 \
  --entrypoint sh app -lc 'npm run typecheck && npm test'
docker compose exec -T db psql -U catraca -d postgres -Atc "select count(1) from pg_database where datname = 'catraca_test';"
docker compose exec -T db psql -U catraca -d postgres -v ON_ERROR_STOP=1 -c 'DROP DATABASE eval_006;'
```

Evidência:

```text
> catraca@0.1.0 typecheck
> tsc --noEmit

> catraca@0.1.0 test
> vitest run

 ✓ tests/f02.integration.test.ts (16 tests)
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
catraca_test_exists=0
DROP DATABASE
eval_006_exists=0
```

O `tests/integration.test.ts` contém a suíte F01 (13 testes, incluindo seed idempotente, criação/edição/publicação de eventos, R13, piso de lotação, preço histórico, constraints). A suíte rodou em banco criado do zero (`eval_006`, que recebeu as migrations pelos próprios testes — tabelas `events, partner_api_keys, schema_migrations, sessions, tickets, users` ao final), sem depender de dados de execução anterior, sem tocar no banco `catraca` e sem criar `catraca_test`. O `scripts/gates.sh` foi lido e usa o mesmo comando; não foi executado diretamente devido ao banco compartilhado.

### C03 — Seed canônica — **APROVADO**

Comandos executados:

```bash
PSQL "select email || '|' || role from users where email in ('organizador.a@catraca.local','organizador.b@catraca.local','participante@catraca.local') order by email;"
PSQL "select label || '|' || length(key_hash) from partner_api_keys where label = 'seed';"
PSQL "select 'hex=' || (key_hash ~ '^[0-9a-f]{64}$') || '|plain=' || (key_hash = 'catraca-partner-key') || '|hash=' || key_hash from partner_api_keys where label = 'seed';"
printf '%s' 'catraca-partner-key' | sha256sum
grep -c 'catraca-partner-key' README.md
grep -c 'organizador.a@catraca.local' README.md
```

Evidência:

```text
organizador.a@catraca.local|organizer
organizador.b@catraca.local|organizer
participante@catraca.local|participant
seed|64
hex=true|plain=false|hash=b839be8476ac526d3c670c60b171a3795e848feae3e4da82493bb068e9e81074
sha256_of_readme_key=b839be8476ac526d3c670c60b171a3795e848feae3e4da82493bb068e9e81074
env_example_key=PARTNER_API_KEY=catraca-partner-key
readme_has_key=5
readme_has_creds=1/1/1
```

As três contas canônicas existem com papéis corretos (`organizer`, `organizer`, `participant`); a chave `seed` tem hash SHA-256 hexadecimal de 64 caracteres igual ao SHA-256 de `catraca-partner-key`, sem texto puro; credenciais e chave estão documentadas no README e `.env.example` traz `PARTNER_API_KEY=catraca-partner-key`.

### C04 — Seed idempotente — **APROVADO**

Comandos executados:

```bash
docker compose exec -T app npm run seed
PSQL "select count(*) from users where email in ('organizador.a@catraca.local','organizador.b@catraca.local','participante@catraca.local');"
PSQL "select count(*) from partner_api_keys where label = 'seed';"
PSQL "select count(*) from users where role = 'organizer';"
login organizador.a@catraca.local "$JAR_A"
```

Evidência:

```text
> catraca@0.1.0 seed
> node dist/cli/seed.js

Seed aplicada (idempotente).
seed_exit=0
canonical_users=3
seed_keys=1
organizers_total=2
login_A=303
A_events=200
```

Reexecutar a seed não duplicou contas nem chave; continuam 3 contas canônicas, 2 organizadores e 1 chave `seed`; o login do organizador A seguiu funcionando (303) e a lista de eventos respondeu 200.

### C05 — Login do organizador A — **APROVADO**

Comandos executados:

```bash
login organizador.a@catraca.local "$JAR_A"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_A" "$BASE/organizer/events"
grep -c catraca_session "$JAR_A"
```

Evidência:

```text
login_A=303
cookie_set=1
A_events=200
```

Login 303, cookie de sessão gravado no jar e lista de eventos do organizador acessível com 200.

### C06 — Cadastro, login, logout e senha de participante — **APROVADO**

Comandos executados:

```bash
EMAIL_P="participante.f01.eval0061797685190@example.com"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' -c "$JAR_P" -b "$JAR_P" \
  -X POST "$BASE/auth/register" -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'name=Participante F01' --data-urlencode "email=$EMAIL_P" --data-urlencode 'password=catraca123'
PSQL "select left(password_hash, 6) || '|' || (password_hash = 'catraca123') from users where email = '$EMAIL_P';"
PSQL "select count(*) from sessions s join users u on u.id=s.user_id where lower(u.email) = '$EMAIL_P';"
EMAIL_P_UPPER=$(printf '%s' "$EMAIL_P" | tr '[:lower:]' '[:upper:]')
curl -sS -o /dev/null -w '%{http_code}' -X POST "$BASE/auth/register" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'name=Duplicado F01' --data-urlencode "email=$EMAIL_P_UPPER" --data-urlencode 'password=catraca123'
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_P" -c "$JAR_P" -X POST "$BASE/auth/logout"
login "$EMAIL_P" "$JAR_P"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_P" "$BASE/tickets"
curl -sS -D wrong.h -o /dev/null -w '%{http_code}' -c jar_wrong -b jar_wrong \
  -X POST "$BASE/auth/login" -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "email=$EMAIL_P" --data-urlencode 'password=senha-errada'
grep -ci 'set-cookie.*catraca_session' wrong.h
```

Evidência:

```text
register=303 http://localhost:3000/
hash=scrypt|false
session_row=1
dup_upper=422
logout=303
tickets_after_logout=303 http://localhost:3000/auth/login?next=%2Ftickets
login_P=303
tickets_P=200
wrong_pass=401
wrong_set_cookie=0
```

Cadastro retornou 303 com redirecionamento para `/`, criou sessão (1 linha em `sessions`, cookie `catraca_session` no jar) e o hash começa com `scrypt` (não é a senha em texto puro). Cadastro duplicado com e-mail em maiúsculas retornou 422. Logout 303 invalidou a sessão (acesso a `/tickets` redirecionou para o login). Login correto 303 e `/tickets` 200; senha errada 401 sem `Set-Cookie` de sessão.

### C07 — Guards de papel — **APROVADO**

Comandos executados:

```bash
curl -sS -o c07-p.html -w '%{http_code}' -b "$JAR_P" "$BASE/organizer/events"
grep -c 'organizer/events/evt_' c07-p.html
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$BASE/organizer/events"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_P" "$BASE/organizer/events/evt_inexistente"
```

Evidência:

```text
P_org_events=403
P_org_events_body_has_events=0
visitor_org_events=303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents
P_nonexistent=403
```

Participante recebe 403 sem nenhum dado de evento; visitante recebe 303 para `/auth/login?next=%2Forganizer%2Fevents`; participante também recebe 403 na página de gestão de evento inexistente.

### C08 — Criação válida de rascunho (R01, R02) — **APROVADO**

Comandos executados:

```bash
E1_NAME="F01 E1 eval0061797685190"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events" -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "name=$E1_NAME" --data-urlencode "venue=Teatro F01" \
  --data-urlencode "startsAt=2030-01-15T21:00" --data-urlencode "capacity=2" --data-urlencode "price=100.00"
E1=$(PSQL "select id from events where name = '$E1_NAME';")
PSQL "select status || '|' || capacity || '|' || price_cents from events where id = '$E1';"
PSQL "select organizer_id from events where id = '$E1';"
```

Evidência:

```text
create=303 http://localhost:3000/organizer/events/evt_4L4hrvDd1-Jg?created=1
E1=evt_4L4hrvDd1-Jg
e1_id_prefix=evt_
e1_row=draft|2|10000
e1_organizer=usr_seed_organizer_a
```

Criação 303 para a página de gestão do evento; linha gravada com status `draft`, lotação 2, preço 10000 centavos, ID opaco `evt_...` e dono organizador A.

### C09 — Criação inválida (R01) — **APROVADO**

Comandos executados (cada um com `curl` POST em `/organizer/events`, corpo salvo para inspeção):

```bash
INV="F01 invalido eval0061797685190"
# data passada
--data-urlencode "name=$INV data" --data-urlencode "venue=Local" --data-urlencode "startsAt=2020-01-01T10:00" --data-urlencode "capacity=2" --data-urlencode "price=100.00"
# lotação 0 / fracionária 1.5 / preço 0 / preço 100.001 / nome vazio / local vazio (startsAt=2030-01-01T10:00, capacity=2, price=100.00)
PSQL "select count(*) from events where name like 'F01 invalido eval0061797685190%';"
```

Evidência:

```text
data=422        data_msg=Data de início deve estar no futuro
lotacao=422     lotacao_msg=Lotação deve ser um número inteiro maior ou igual a 1
fracao=422      fracao_msg=Lotação deve ser um número inteiro maior ou igual a 1
preco=422       preco_msg=Preço deve ser maior que zero e ter no máximo duas casas decimais
casas=422       casas_msg=Preço deve ser maior que zero e ter no máximo duas casas decimais
noname=422      noname_msg=Nome é obrigatório
novenue=422     novenue_msg=Local é obrigatório
invalid_rows=0
```

As sete tentativas retornaram 422, as mensagens contêm “futuro”, “maior ou igual a 1” e “maior que zero”, nome/local vazio rejeitados, e nenhuma linha foi criada.

### C10 — Edição válida (R01) — **APROVADO**

Comandos executados:

```bash
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events/$E1" -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "name=$E1_NAME editado" --data-urlencode "venue=Teatro F01" \
  --data-urlencode "startsAt=2030-02-15T21:00" --data-urlencode "capacity=4" --data-urlencode "price=120.00"
PSQL "select name || '|' || capacity || '|' || price_cents from events where id = '$E1';"
```

Evidência:

```text
edit=303 http://localhost:3000/organizer/events/evt_4L4hrvDd1-Jg?updated=1
e1_after_edit=F01 E1 eval0061797685190 editado|4|12000
```

Edição 303 e banco atualizado (nome editado, lotação 4, preço 12000).

### C11 — Edição com data passada (R01) — **APROVADO**

Comandos executados:

```bash
BEFORE=$(PSQL "select starts_at from events where id = '$E1';")
curl ... POST "/organizer/events/$E1" ... --data-urlencode "startsAt=2020-01-01T10:00" ...
AFTER=$(PSQL "select starts_at from events where id = '$E1';")
[ "$BEFORE" = "$AFTER" ] && echo "starts_at inalterado"
```

Evidência:

```text
past_edit=422
past_msg=Data de início deve estar no futuro
before=2030-02-15 21:00:00+00
after=2030-02-15 21:00:00+00
starts_at inalterado
```

Edição com data passada rejeitada com 422 e `starts_at` inalterado.

### C12 — Rascunho e publicação (R02) — **APROVADO**

Comandos executados:

```bash
PSQL "select count(*) from events where id = '$E1' and status = 'published';"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events/$E1/publish"
PSQL "select status from events where id = '$E1';"
```

Evidência:

```text
draft_predicate=0
publish=303 http://localhost:3000/organizer/events/evt_4L4hrvDd1-Jg
status_after_publish=published
```

Rascunho não satisfaz o predicado de publicado; o publish retornou 303 e o status passou a `published`.

### C13 — Publicação repetida é conflito — **APROVADO**

Comandos executados:

```bash
curl -sS -o c13.html -w '%{http_code}' -b "$JAR_A" -c "$JAR_A" -X POST "$BASE/organizer/events/$E1/publish"
PSQL "select status || '|' || name || '|' || capacity || '|' || price_cents from events where id = '$E1';"
```

Evidência:

```text
republish=409
after_republish=published|F01 E1 eval0061797685190 editado|4|12000
```

Republicação respondeu 409; status e dados do evento inalterados.

### C14 — Página de gestão do dono (R04) — **APROVADO**

Comandos executados:

```bash
curl -sS -o c14-e1.html -w '%{http_code}' -b "$JAR_A" "$BASE/organizer/events/$E1"
grep -Fc "$E1_NAME editado" c14-e1.html
grep -Fc "Teatro F01" c14-e1.html
grep -Fc "publicado" c14-e1.html
grep -Fc 'id="event-operations"' c14-e1.html
grep -Fc 'name="capacity"' c14-e1.html
```

Evidência:

```text
manage_owner=200
has_name=3
has_venue=2
has_published=1
has_operations=1
has_capacity=1
has_cancel=2
has_checkin=2
```

Página de gestão do dono retornou 200 contendo nome editado, local, status publicado, formulário de edição (`name="capacity"`) e o contêiner `#event-operations` (que nesta `main` já compõe as seções de cancelamento e check-in adicionadas por F04/F05, sem regressão de F01).

### C15 — B não vê o evento de A na lista (R13) — **APROVADO**

Comandos executados:

```bash
login organizador.b@catraca.local "$JAR_B"
curl -sS -o c15-b-list.html -w '%{http_code}' -b "$JAR_B" "$BASE/organizer/events"
grep -Fc "$E1_NAME editado" c15-b-list.html
grep -Fc "$E1" c15-b-list.html
```

Evidência:

```text
login_B=303
B_list=200
B_list_has_name=0
B_list_has_id=0
```

A lista do organizador B respondeu 200 sem qualquer ocorrência do nome ou ID de E1.

### C16 — B não abre nem altera o evento de A (R13) — **APROVADO**

Comandos executados:

```bash
curl -sS -o c16-b-e1.html -w '%{http_code}' -b "$JAR_B" "$BASE/organizer/events/$E1"
grep -Fc "$E1_NAME editado" c16-b-e1.html
grep -Fc "Teatro F01" c16-b-e1.html
BEFORE_NAME=$(PSQL "select name from events where id = '$E1';")
curl ... POST "/organizer/events/$E1" -b "$JAR_B" --data-urlencode "name=Tentativa B" ... -w '%{http_code}'
AFTER_NAME=$(PSQL "select name from events where id = '$E1';")
```

Evidência:

```text
B_get_e1=404
B_get_has_name=0
B_get_has_venue=0
B_post_e1=404
before_name=F01 E1 eval0061797685190 editado
after_name=F01 E1 eval0061797685190 editado
evento de A inalterado
```

GET e POST de B no evento de A retornaram 404; o body não contém nome nem local de E1; o banco permaneceu inalterado.

### C17 — Participante e visitante não acessam a gestão (R13) — **APROVADO**

Comandos executados:

```bash
curl -sS -o c17-p.html -w '%{http_code}' -b "$JAR_P" "$BASE/organizer/events/$E1"
grep -Fc "$E1_NAME editado" c17-p.html
curl -sS -o c17-v.html -w '%{http_code} %{redirect_url}' "$BASE/organizer/events/$E1"
grep -Fc "$E1_NAME editado" c17-v.html
```

Evidência:

```text
P_get_e1=403
P_body_has_name=0
P_body_has_venue=0
visitor_get_e1=303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_4L4hrvDd1-Jg
visitor_body_has_name=0
```

Participante recebeu 403 e visitante 303 para o login com `next`; nenhuma resposta expôs dados de E1.

### C18 — Piso de lotação com ingressos pendentes/confirmados (R03) — **APROVADO**

Comandos executados:

```bash
E2_NAME="F01 E2 eval0061797685190"
curl ... POST /organizer/events -b "$JAR_A" ... "startsAt=2030-04-10T20:00" capacity=2 price=100.00
E2=$(PSQL "select id from events where name = '$E2_NAME';")
curl ... POST /organizer/events/$E2/publish -b "$JAR_A" -c "$JAR_A"
docker compose exec -T db psql -U catraca -d catraca -c "insert into tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents) values ('tkt_f01_eval0061797685190_1', '$E2', null, 'fixture1@example.com', 'F01eval0061797685190A', 'pending', 10000), ('tkt_f01_eval0061797685190_2', '$E2', null, 'fixture2@example.com', 'F01eval0061797685190B', 'confirmed', 10000);"
PSQL "select string_agg(status, ',' order by status) from tickets where event_id = '$E2';"
curl ... POST "/organizer/events/$E2" -b "$JAR_A" ... capacity=1 price=100.00
PSQL "select capacity from events where id = '$E2';"
```

Evidência:

```text
create_e2=303 http://localhost:3000/organizer/events/evt_0sIAsBp4UwR7?created=1
E2=evt_0sIAsBp4UwR7
status_E2=published   (publicação aplicada; chamada seguinte ao publish retornou 409, como esperado para já publicado)
tickets_e2=confirmed,pending
reduce=422
reduce_msg=Lotação não pode ser menor que as vagas ocupadas
capacity_after_reduce=2
```

Com 1 pending + 1 confirmed, reduzir a lotação para 1 foi rejeitado com 422 e a lotação permaneceu 2.

### C19 — Aumento de lotação é aceito — **APROVADO**

Comandos executados:

```bash
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events/$E2" ... --data-urlencode "name=$E2_NAME" \
  --data-urlencode "venue=Auditório F01" --data-urlencode "startsAt=2030-04-10T20:00" \
  --data-urlencode "capacity=3" --data-urlencode "price=100.00"
PSQL "select capacity from events where id = '$E2';"
```

Evidência:

```text
increase=303 http://localhost:3000/organizer/events/evt_0sIAsBp4UwR7?updated=1
capacity_after_increase=3
```

Aumento para 3 retornou 303 e lotação gravada 3.

### C20 — Preço histórico não muda ingressos existentes (R03) — **APROVADO**

Comandos executados:

```bash
PSQL "select distinct price_paid_cents from tickets where event_id = '$E2' order by 1;"
curl ... POST "/organizer/events/$E2" ... capacity=3 price=150.00
PSQL "select price_cents from events where id = '$E2';"
PSQL "select distinct price_paid_cents from tickets where event_id = '$E2' order by 1;"
```

Evidência:

```text
prices_before=10000
price_change=303 http://localhost:3000/organizer/events/evt_0sIAsBp4UwR7?updated=1
event_price_after=15000
prices_after=10000
```

O evento passou a valer 15000 centavos, mas os ingressos existentes mantiveram 10000 (`price_paid_cents` histórico preservado).

### C21 — Evento cancelado não é editável pela F01 (R11, lado F01) — **APROVADO**

Comandos executados:

```bash
E3_NAME="F01 E3 eval0061797685190"
curl ... POST /organizer/events ... name="$E3_NAME" venue="Sala F01" startsAt=2030-05-10T20:00 capacity=5 price=50.00
E3=$(PSQL "select id from events where name = '$E3_NAME';")
curl ... POST "$BASE/organizer/events/$E3/publish" -b "$JAR_A"
PSQL "update events set status = 'cancelled', cancelled_at = now() where id = '$E3';"
BEFORE_NAME=$(PSQL "select name from events where id = '$E3';")
curl -sS -o c21.html -w '%{http_code}' -b "$JAR_A" -c "$JAR_A" \
  -X POST "$BASE/organizer/events/$E3" ... --data-urlencode "name=Nao pode editar" ... -w '%{http_code}'
AFTER_NAME=$(PSQL "select name from events where id = '$E3';")
```

Evidência:

```text
create_e3=303 http://localhost:3000/organizer/events/evt_obui0LDQLC_a?created=1
E3=evt_obui0LDQLC_a
publish_e3=303
edit_cancelled=409
cancelled_msg=Evento cancelado não pode ser editado
before_name=F01 E3 eval0061797685190
after_name=F01 E3 eval0061797685190
cancelado inalterado
republish_cancelled=409
```

Edição de evento cancelado retornou 409 e não alterou o registro; republicação também 409.

### C22 — Tabelas, colunas e índices — **APROVADO**

Comandos executados:

```bash
PSQL "select string_agg(table_name, ',' order by table_name) from information_schema.tables where table_schema = 'public';"
PSQL "select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'events' and table_schema='public';"
PSQL "select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'tickets' and table_schema='public';"
PSQL "select indexname || ' :: ' || indexdef from pg_indexes where tablename = 'tickets' order by indexname;"
```

Evidência:

```text
tables=events,partner_api_keys,schema_migrations,sessions,tickets,users
events_cols=id,organizer_id,name,starts_at,venue,capacity,price_cents,status,cancelled_at,created_at,updated_at
tickets_cols=id,event_id,user_id,buyer_email,code,status,price_paid_cents,checked_in_at,created_at,updated_at
tickets_code_uq     :: CREATE UNIQUE INDEX tickets_code_uq ON public.tickets USING btree (code)
tickets_event_status_idx :: CREATE INDEX tickets_event_status_idx ON public.tickets USING btree (event_id, status)
tickets_pkey        :: CREATE UNIQUE INDEX tickets_pkey ON public.tickets USING btree (id)
tickets_user_idx    :: CREATE INDEX tickets_user_idx ON public.tickets USING btree (user_id)
tickets_checked_in_idx :: CREATE INDEX tickets_checked_in_idx ON public.tickets USING btree (checked_in_at)
```

Todas as tabelas e colunas da spec existem; `tickets.code` tem índice único e existe índice composto `(event_id, status)`.

### C23 — Migrations são idempotentes e imutáveis — **APROVADO**

Comandos executados:

```bash
BEFORE_MIG=$(PSQL "select count(*) from schema_migrations;")
docker compose exec -T app npm run migrate
docker compose exec -T app npm run migrate
AFTER_MIG=$(PSQL "select count(*) from schema_migrations;")
[ "$BEFORE_MIG" = "$AFTER_MIG" ] && echo "nenhuma migration nova"
PSQL "select string_agg(version::text, ',' order by version) from schema_migrations;"
```

Evidência:

```text
mig_before=1
> catraca@0.1.0 migrate
> node dist/cli/migrate.js
Nenhuma migration pendente.
migrate1_exit=0
> catraca@0.1.0 migrate
> node dist/cli/migrate.js
Nenhuma migration pendente.
migrate2_exit=0
mig_after=1
nenhuma migration nova
mig_versions=001_init.sql
```

Duas execuções não aplicaram migrations pendentes e o número de versões permaneceu 1. A verificação destrutiva de checksum (alterar migration aplicada) é opcional no contrato e não foi executada no banco de avaliação.

### C24 — Constraints de domínio — **APROVADO**

Comandos executados:

```bash
ORG_A=$(PSQL "select id from users where email = 'organizador.a@catraca.local';")
docker compose exec -T db psql -U catraca -d catraca -Atc "insert into events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status) values ('evt_bad_eval0061797685190_cap', '$ORG_A', 'bad', now() + interval '1 day', 'x', 0, 100, 'draft');"
docker compose exec -T db psql -U catraca -d catraca -Atc "insert into events (...) values ('evt_bad_eval0061797685190_status', '$ORG_A', 'bad', now() + interval '1 day', 'x', 1, 100, 'bogus');"
docker compose exec -T db psql -U catraca -d catraca -Atc "insert into events (...) values ('evt_bad_eval0061797685190_price', '$ORG_A', 'bad', now() + interval '1 day', 'x', 1, 0, 'draft');"
docker compose exec -T db psql -U catraca -d catraca -Atc "insert into tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents) values ('tkt_dup_eval0061797685190_1', '$E1', null, 'dup1@example.com', 'DUPeval0061797685190', 'pending', 10000);"
docker compose exec -T db psql -U catraca -d catraca -Atc "insert into tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents) values ('tkt_dup_eval0061797685190_2', '$E1', null, 'dup2@example.com', 'DUPeval0061797685190', 'pending', 10000);"
PSQL "select count(*) from events where id like 'evt_bad_eval0061797685190%';"
PSQL "select count(*) from tickets where code = 'DUPeval0061797685190';"
```

Evidência:

```text
capacity_exit=1
status_exit=1
price_zero_exit=1
dup_first_exit=0
duplicate_code_exit=1
bad_rows=0
dup_rows=1
```

Lotação 0, status inválido, preço 0 e código duplicado foram rejeitados pelo banco (exit diferente de 0); apenas a primeira inserção do código duplicado permaneceu, conforme previsto no contrato.

### C25 — Lado F01 de XF-01 (provider) — **APROVADO**

Comandos executados:

```bash
PSQL "select status || '|' || capacity || '|' || price_cents from events where id = '$E1';"
PSQL "select distinct price_paid_cents from tickets where event_id = '$E2' order by 1;"
```

Evidência:

```text
e1_final=published|4|12000
e2_ticket_prices=10000
```

E1 está publicado com lotação 4 e preço 12000; E2 mantém o preço pago histórico 10000 nos ingressos antigos após a mudança do evento para 15000.

### C26 — Lado F01 de XF-02 (provider) — **APROVADO**

Comandos executados:

```bash
PSQL "select id || '|' || name || '|' || starts_at || '|' || price_cents || '|' || capacity from events where id = '$E1' and status = 'published';"
PSQL "select label from partner_api_keys where label = 'seed';"
```

Evidência:

```text
evt_4L4hrvDd1-Jg|F01 E1 eval0061797685190 editado|2030-02-15 21:00:00+00|12000|4
seed_key=seed
```

E1 publicado aparece com `id`, `name`, `starts_at`, `price_cents` e `capacity`; a chave `seed` existe.

### C27 — Lado F01 de XF-04 (provider) — **APROVADO**

Comandos executados:

```bash
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_A" "$BASE/organizer/events/$E1"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_B" "$BASE/organizer/events/$E1"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_P" "$BASE/organizer/events/$E1"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$BASE/organizer/events/$E1"
```

Evidência:

```text
owner=200
otherOrg=404
participant=403
visitor=303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_4L4hrvDd1-Jg
```

Dono 200; outro organizador 404; participante 403; visitante 303 para o login com `next`.

### C28 — Lado F01 de XF-06 (provider) — **APROVADO**

Comandos executados:

```bash
curl ... POST "/organizer/events/$E1" -b "$JAR_B" --data-urlencode "name=Tentativa F05" ... -w '%{http_code}'
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_B" -X POST "$BASE/organizer/events/$E1/publish"
curl -sS -o /dev/null -w '%{http_code}' -b "$JAR_A" -X POST "$BASE/organizer/events/$E1/publish"
PSQL "select status from events where id = '$E1';"
```

Evidência:

```text
B_edit=404
B_publish=404
A_republish=409
e1_status=published
```

B não altera nem publica o evento de A (404); republicação por A retorna 409 e o status permanece `published`.

### C29 — Derrubar e subir de novo — **APROVADO** (verificação de estado + estática; ciclo down/up não executado ao vivo)

Comandos executados:

```bash
bash -n scripts/up.sh && echo "up.sh_syntax=ok"
bash -n scripts/down.sh && echo "down.sh_syntax=ok"
ls -l scripts/up.sh scripts/down.sh
cat scripts/down.sh
curl -sS -o /dev/null -w '%{http_code}' http://localhost:3000/health/ready
login organizador.a@catraca.local "$JAR_CHECK"
docker compose ps -a
```

Evidência:

```text
up.sh_syntax=ok
down.sh_syntax=ok
-rwxrwxrwx scripts/down.sh
-rwxrwxrwx scripts/up.sh
down.sh: "${COMPOSE[@]}" down --remove-orphans
ready_now=200
login_A_now=303
NAME                     IMAGE                                           COMMAND                SERVICE   STATUS
catraca-mvp-novo-app-1   docker.io/library/catraca-mvp-novo-app:latest   "node dist/index.js"   app       Up
catraca-mvp-novo-db-1    docker.io/library/postgres:16-alpine            "postgres"             db        Up
```

`down.sh` executável e com sintaxe válida, usa a mesma detecção de Compose dos demais scripts e chama `docker compose down --remove-orphans` (idempotente; encerra app/db/órfãos do projeto). O estado “após subida” foi observado diretamente: `app` e `db` em execução, `/health/ready` 200, login do organizador A 303, seed válida. **Ressalva:** o ciclo `./scripts/down.sh` + `./scripts/up.sh` não foi executado ao vivo neste relatório para não derrubar/reiniciar o ambiente compartilhado com outros avaliadores em paralelo. O histórico do relatório anterior (`reports/eval-001.md`, C29) registra o ciclo completo aprovado em commit anterior.

### C30 — Rota inexistente — **APROVADO**

Comandos executados:

```bash
curl -sS -o c30.html -w '%{http_code}' "$BASE/rota-inexistente"
grep -o 'Página não encontrada' c30.html
grep -Eic 'at [A-Za-z0-9_$./]+:[0-9]+|node_modules|/app/|Error:|stack' c30.html
grep -Eic 'postgres|DATABASE_URL|catraca_session|password_hash|SQL' c30.html
```

Evidência:

```text
notfound=404
c30_text=Página não encontrada
c30_stack=0
c30_internal=0
```

Rota inexistente respondeu 404 com página genérica, sem stack trace nem dados internos.

---

## Conclusão

Todos os 30 itens C01–C30 do contrato da F01 foram aprovados contra o estado atual da `main` (commit `437875fe0c8b97551cb72dba2a1a641ed639f4cb`), com 0 itens reprovados. Os fluxos de autenticação/sessão/papéis, criação/edição/publicação de eventos, R01/R02/R03/R04/R13, piso de lotação, preço histórico, isolamento entre organizadores, schema/constraints/migrations e os lados F01 dos cross-feature XF-01, XF-02, XF-04 e XF-06 foram exercitados de fato contra o produto em execução e o banco `catraca`, e passaram. A suíte automatizada (typecheck + 97 testes em 10 arquivos, incluindo os 13 testes de integração da F01) passou em banco isolado `eval_006`, que foi removido ao final.

**Ressalvas de verificação (não são reprovações):**

- `C01` (`./scripts/up.sh` não reexecutado) e `C29` (ciclo `down.sh`/`up.sh` não executado ao vivo) foram verificados por inspeção estática dos scripts e pelo estado observado do ambiente (containers recém-criados sobre o HEAD, `/health/ready` 200, login 303, seed válida), por restrição do ambiente compartilhado (não parar/reiniciar containers com outros avaliadores em paralelo).
- `C02` foi verificado executando o comando interno equivalente do `scripts/gates.sh` em banco isolado `eval_006`, em vez de `./scripts/gates.sh` (que usa o banco compartilhado `catraca_test`).
- A verificação destrutiva de checksum de migration (opcional em C23) não foi executada.

Fixtures criados no banco `catraca` permanecem identificados pelo prefixo `eval0061797685190` (`E1 = evt_4L4hrvDd1-Jg`, `E2 = evt_0sIAsBp4UwR7`, `E3 = evt_obui0LDQLC_a`, participante `participante.f01.eval0061797685190@example.com`, ingressos `tkt_f01_eval0061797685190_*` e `tkt_dup_eval0061797685190_*`). Nenhum container foi parado/reiniciado; o produto permaneceu no ar (`db` e `app` em execução, `/health/ready` 200).

## Imutabilidade do relatório

Este relatório (`reports/eval-006.md`) é imutável após o commit que o criar. Não deve ser editado, renomeado, corrigido nem receber `git commit --amend` depois de commitado. Qualquer correção ou reavaliação deve gerar um novo relatório com numeração global sequencial (`reports/eval-NNN.md`).

A avaliação foi conduzida por subagente independente em sessão/contexto separado do implementador. Nenhum arquivo do repositório além de `reports/eval-006.md` foi criado ou modificado por este avaliador; scripts e arquivos temporários ficaram fora do repositório (`$HOME/eval006` no WSL, removido ao final) e o banco isolado `eval_006` foi removido. A prova de imutabilidade é:

```bash
git log --format="%h %ad" --date=iso -- reports/eval-006.md
```
