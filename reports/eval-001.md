# Relatório de Avaliação Independente — eval-001

## Metadados

| Campo | Valor |
|---|---|
| Relatório | `reports/eval-001.md` |
| Feature | `F01-foundation-events` |
| Wave | 1 |
| Data | 2026-12-15 |
| Commit avaliado | `d47f89007c148e72469a1169647678b7f914f247` |
| Ferramenta | OpenCode |
| Modelo | DeepSeek V4.1 Flash 1214 |
| Ambiente | Ubuntu (WSL) + Docker/Podman Compose, PostgreSQL 16, app em `http://localhost:3000`, `GATEWAY_DELAY_SCALE=1` |
| Avaliador | Subagente independente, em sessão/contexto separado do implementador |
| Contrato | `docs/features/F01-foundation-events/contract.md` (C01–C30) |

## Resumo e veredito geral

**Veredito geral: APROVADO — 30/30 itens aprovados (C01–C30).**

A avaliação executou todos os itens C01–C30 do contrato da F01 contra o produto em execução e contra o banco `catraca`, usando um `RUN` único (`17973754901278`) para isolar os fixtures. Foram lidos `AGENTS.md`, `docs/prd.md`, `docs/features/F01-foundation-events/contract.md`, `spec.md` e `plan.md`. Observação: `docs/brief.md` não existe neste checkout e não foi usado como fonte nem teve conteúdo inventado.

Identificadores criados durante a avaliação:

- `E1 = evt_EXKRCKTVkGdu` — `F01 E1 17973754901278 editado` (publicado, lotação 4, preço 12000)
- `E2 = evt_i_KL913onF76` — `F01 E2 17973754901278` (publicado, lotação 3, preço 15000; ingressos fixture com preço pago 10000)
- `E3 = evt_AwhhK2y8DCCf` — `F01 E3 17973754901278` (cancelado por fixture SQL, usado em C21)

Itens de ambiente críticos (C01, C02 e C29) passaram. O produto foi deixado no ar ao final, com `db` e `app` em execução e `/health/ready` respondendo 200.

---

## Itens do contrato

### C01 — Subida em clone limpo — **APROVADO**

Comandos executados:

```bash
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health/ready
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/
docker compose ps
```

Evidência:

```text
up_exit=0
Aguardando o produto responder em http://localhost:3000
Catraca pronta: http://localhost:3000
health=200
health_ready=200
root=200
NAME            IMAGE                                  COMMAND                SERVICE   STATUS
catraca-app-1   docker.io/library/catraca-app:latest   "node dist/index.js"   app       Up
catraca-db-1    docker.io/library/postgres:16-alpine   "postgres"             db        Up
```

`up.sh` retornou 0, construiu/tagueou a imagem do app, manteve `db` e `app` em execução e o produto respondeu 200 nas três rotas. Nenhuma chave real de pagamento foi necessária. (No início da avaliação os containers já estavam em execução; o ciclo completo de remoção e recriação foi exercitado em C29.)

### C02 — Gates automatizados — **APROVADO**

Comandos executados:

```bash
./scripts/gates.sh
echo "exit=$?"
```

Evidência (antes e depois da execução, no banco `catraca`):

```text
baseline: schema_migrations=1 users=3 events=6
RUN  v5.1.2 /app
> catraca@0.1.0 typecheck
> tsc --noEmit
> catraca@0.1.0 test
> vitest run
 Test Files  10 passed (10)
      Tests  97 passed (97)
Gates concluídos com sucesso.
gates_exit=0
after: schema_migrations=1 users=3 events=6
databases=catraca
```

A saída contém typecheck e execução dos testes (97 testes em 10 arquivos, incluindo F01, F02, F03, F04 e F05), exit code 0, banco descartável `catraca_test` criado e removido, sem alterar dados/migrations do banco `catraca` (`events` e `users` inalterados, `catraca_test` ausente ao final).

### C03 — Seed canônica — **APROVADO**

Comandos executados:

```bash
PSQL "select email || '|' || role from users
      where email in ('organizador.a@catraca.local',
                      'organizador.b@catraca.local',
                      'participante@catraca.local')
      order by email;"
PSQL "select label, length(key_hash) from partner_api_keys where label = 'seed';"
PSQL "select label || '|' || length(key_hash) || '|hex=' || (key_hash ~ '^[0-9a-f]{64}$') || '|plain=' || (key_hash = 'catraca-partner-key') from partner_api_keys where label = 'seed';"
printf '%s' 'catraca-partner-key' | sha256sum
```

Evidência:

```text
organizador.a@catraca.local|organizer
organizador.b@catraca.local|organizer
participante@catraca.local|participant
seed|64
seed|64|hex=true|plain=false
sha256(catraca-partner-key)=b839be8476ac526d3c670c60b171a3795e848feae3e4da82493bb068e9e81074
stored key_hash=b839be8476ac526d3c670c60b171a3795e848feae3e4da82493bb068e9e81074
key_hash_matches_sha256=true
```

As três contas canônicas existem com os papéis corretos. A chave `seed` tem hash SHA-256 hexadecimal de 64 caracteres, igual ao SHA-256 de `catraca-partner-key`, sem a chave em texto puro.

### C04 — Seed idempotente — **APROVADO**

Comandos executados:

```bash
docker compose exec -T app npm run seed
PSQL "select count(*) from users where email in (...);"
PSQL "select count(*) from partner_api_keys where label = 'seed';"
```

Evidência:

```text
> catraca@0.1.0 seed
> node dist/cli/seed.js
Seed aplicada (idempotente).
seed_exit=0
users=3
partner_keys_seed=1
```

Reexecução sem erro e sem duplicação; o login do organizador A continuou funcionando em C05 logo após a reexecução.

### C05 — Login do organizador A — **APROVADO**

Comandos executados:

```bash
login organizador.a@catraca.local "$JAR_A"
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" http://localhost:3000/organizer/events
```

Evidência:

```text
login_A=303
organizer_events=200
cookie_jar catraca_session presente=1
#HttpOnly_localhost | FALSE | / | FALSE | ... | catraca_session | <redacted>
```

Login retornou 303, gravou o cookie `catraca_session` com `HttpOnly` no jar e a lista do organizador respondeu 200.

### C06 — Cadastro, login, logout e senha de participante — **APROVADO**

Comandos executados: cadastro de `participante.f01.$RUN@example.com`, consulta do hash, cadastro duplicado em maiúsculas, logout, login correto e login com senha errada (conforme o contrato).

Evidência:

```text
register=303 http://localhost:3000/
hash: scrypt|false
register_duplicate_upper=422
logout=303
login_registered=303
login_wrong_password=401
wrong_password_session_cookie_count=0
wrong_password_body_message=E-mail ou senha inválidos
```

Cadastro autenticou e redirecionou 303; senha persistida com prefixo `scrypt` e diferente do texto puro; duplicidade com variação de caixa retornou 422; logout 303; login correto 303; senha errada 401 sem cookie de sessão.

### C07 — Guards de papel — **APROVADO**

Comandos executados:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" http://localhost:3000/organizer/events
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' http://localhost:3000/organizer/events
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" http://localhost:3000/organizer/events/evt_inexistente
```

Evidência:

```text
participant_events=403
visitor_events=303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents
participant_manage=403
403 contém "Acesso restrito ao organizador" (sem dados de evento)
```

Participante recebeu 403 na lista e na gestão, sem dados de evento; visitante foi redirecionado 303 para `/auth/login?next=...`.

### C08 — Criação válida de rascunho (R01, R02) — **APROVADO**

Comandos executados:

```bash
E1_NAME="F01 E1 $RUN"
event_post /organizer/events "$JAR_A" "$E1_NAME" "Teatro F01" "2030-01-15T21:00" 2 "100.00"
PSQL "select id from events where name = '$E1_NAME';"
PSQL "select status || '|' || capacity || '|' || price_cents from events where id = '$E1';"
```

Evidência:

```text
create_E1=303 http://localhost:3000/organizer/events/evt_EXKRCKTVkGdu?created=1
E1=evt_EXKRCKTVkGdu (prefixo evt_)
draft|2|10000
```

Criação 303 com ID opaco `evt_...`; evento persistido como `draft`, lotação 2 e preço 10000 centavos.

### C09 — Criação inválida (R01) — **APROVADO**

Comandos executados: sete POSTs em `/organizer/events` com data passada, lotação 0, lotação fracionária, preço 0, preço com 3 casas, nome vazio e local vazio; depois contagem dos eventos inválidos.

Evidência:

```text
data_passada=422
lotacao_zero=422
lotacao_fracao=422
preco_zero=422
preco_3casas=422
nome_vazio=422
local_vazio=422
msg_futuro=1 ("Data de início deve estar no futuro")
msg_lotacao=2 ("Lotação deve ser um número inteiro maior ou igual a 1")
msg_preco=2 ("Preço deve ser maior que zero e ter no máximo duas casas decimais")
msg_nome=Nome é obrigatório
msg_local=Local é obrigatório
select count(*) from events where name like 'F01 invalido $RUN%' -> 0
```

Sete respostas 422, mensagens exigidas presentes e nenhuma linha criada.

### C10 — Edição válida (R01) — **APROVADO**

Comandos executados:

```bash
event_post /organizer/events/$E1 "$JAR_A" "$E1_NAME editado" "Teatro F01" "2030-02-15T21:00" 4 "120.00"
PSQL "select name || '|' || capacity || '|' || price_cents from events where id = '$E1';"
```

Evidência:

```text
edit_E1=303 http://localhost:3000/organizer/events/evt_EXKRCKTVkGdu?updated=1
F01 E1 17973754901278 editado|4|12000
```

Edição retornou 303 e o banco refletiu os novos dados.

### C11 — Edição com data passada (R01) — **APROVADO**

Comandos executados:

```bash
BEFORE=$(PSQL "select starts_at from events where id = '$E1';")
event_post /organizer/events/$E1 "$JAR_A" "$E1_NAME editado" "Teatro F01" "2020-01-01T10:00" 4 "120.00"
AFTER=$(PSQL "select starts_at from events where id = '$E1';")
[ "$BEFORE" = "$AFTER" ] && echo "starts_at inalterado"
```

Evidência:

```text
starts_before=2030-02-15 21:00:00+00
edit_past_date=422
starts_after=2030-02-15 21:00:00+00
starts_at inalterado
msg_futuro_edit=1
```

Data passada rejeitada com 422 e `starts_at` inalterado.

### C12 — Rascunho e publicação (R02) — **APROVADO**

Comandos executados:

```bash
PSQL "select count(*) from events where id = '$E1' and status = 'published';"
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' -b "$JAR_A" -c "$JAR_A" -X POST http://localhost:3000/organizer/events/$E1/publish
PSQL "select status from events where id = '$E1';"
```

Evidência:

```text
published_count_before_publish=0
publish=303 http://localhost:3000/organizer/events/evt_EXKRCKTVkGdu
status=published
```

Rascunho não satisfazia o predicado de publicado; publish retornou 303 e o status virou `published`.

### C13 — Publicação repetida é conflito — **APROVADO**

Comandos executados:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" -c "$JAR_A" -X POST http://localhost:3000/organizer/events/$E1/publish
```

Evidência:

```text
republish=409
before=published|4|12000|2026-12-15 22:58:28.511301+00
after =published|4|12000|2026-12-15 22:58:28.511301+00
dados inalterados
```

Republicação retornou 409 e status, lotação, preço e `updated_at` permaneceram inalterados.

### C14 — Página de gestão do dono (R04) — **APROVADO**

Comandos executados:

```bash
curl -sS -b "$JAR_A" http://localhost:3000/organizer/events/$E1 -o /tmp/f01-e1.html -w '%{http_code}\n'
grep -F "$E1_NAME editado" /tmp/f01-e1.html
grep -F "Teatro F01" /tmp/f01-e1.html
grep -F "publicado" /tmp/f01-e1.html
grep -F 'id="event-operations"' /tmp/f01-e1.html
grep -F 'name="capacity"' /tmp/f01-e1.html
```

Evidência:

```text
200
present: F01 E1 17973754901278 editado
present: Teatro F01
present: publicado
present: id="event-operations"
present: name="capacity"
```

Página de gestão do dono respondeu 200 com nome, local, status, formulário de edição e contêiner `#event-operations`.

### C15 — B não vê o evento de A na lista — **APROVADO**

Comandos executados:

```bash
login organizador.b@catraca.local "$JAR_B"
curl -sS -b "$JAR_B" http://localhost:3000/organizer/events -o /tmp/f01-b-list.html -w '%{http_code}\n'
grep -F "$E1_NAME editado" /tmp/f01-b-list.html
grep -F "$E1" /tmp/f01-b-list.html
```

Evidência:

```text
login_B=303
200
nenhuma ocorrencia do nome de E1
nenhuma ocorrencia do id de E1
```

A lista de B não contém nome nem ID de E1.

### C16 — B não abre nem altera o evento de A — **APROVADO**

Comandos executados:

```bash
curl -sS -b "$JAR_B" http://localhost:3000/organizer/events/$E1 -o /tmp/f01-b-e1.html -w '%{http_code}\n'
grep -F "$E1_NAME editado" /tmp/f01-b-e1.html
grep -F "Teatro F01" /tmp/f01-b-e1.html
BEFORE_NAME=$(PSQL "select name from events where id = '$E1';")
event_post /organizer/events/$E1 "$JAR_B" "Tentativa B" "Outro local" "2030-03-01T10:00" 4 "120.00"
AFTER_NAME=$(PSQL "select name from events where id = '$E1';")
[ "$BEFORE_NAME" = "$AFTER_NAME" ] && echo "evento de A inalterado"
```

Evidência:

```text
GET_B_E1=404
404 sem nome de E1
404 sem local de E1
POST_B_edit=404
evento de A inalterado
```

B recebeu 404 no GET e no POST, sem dados de E1 no HTML; o evento permaneceu inalterado no banco.

### C17 — Participante e visitante não acessam a gestão — **APROVADO**

Comandos executados:

```bash
curl -sS -b "$JAR_P" http://localhost:3000/organizer/events/$E1 -o /tmp/eval001/c17-part.html -w '%{http_code}\n'
curl -sS -o /tmp/eval001/c17-visitor.html -w '%{http_code} %{redirect_url}\n' http://localhost:3000/organizer/events/$E1
```

Evidência:

```text
participant_manage_E1=403
403 sem dados de E1
visitor_manage_E1=303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_EXKRCKTVkGdu
303 sem dados de E1
```

Participante recebeu 403 e visitante 303 para o login; nenhuma resposta contém dados de E1.

### C18 — Piso de lotação com ingressos pendentes/confirmados — **APROVADO**

Comandos executados: criação e publicação de E2, inserção SQL de dois ingressos fixture (`pending` e `confirmed`), tentativa de reduzir a lotação para 1, consulta da lotação.

Evidência:

```text
create_E2=303 http://localhost:3000/organizer/events/evt_i_KL913onF76?created=1
publish_E2=303
INSERT 0 2
fixture_tickets=2
reduce_capacity_1=422
capacity=2
msg_floor="Lotação não pode ser menor que as vagas ocupadas"
```

Redução para 1 rejeitada com 422 e mensagem esperada; lotação permaneceu 2, contando `pending` + `confirmed`.

### C19 — Aumento de lotação é aceito — **APROVADO**

Comandos executados:

```bash
event_post /organizer/events/$E2 "$JAR_A" "$E2_NAME" "Auditório F01" "2030-04-10T20:00" 3 "100.00"
PSQL "select capacity from events where id = '$E2';"
```

Evidência:

```text
increase_capacity_3=303 http://localhost:3000/organizer/events/evt_i_KL913onF76?updated=1
capacity=3
```

Aumento aceito com 303 e lotação atualizada para 3.

### C20 — Preço histórico não muda ingressos existentes (R03) — **APROVADO**

Comandos executados:

```bash
PSQL "select distinct price_paid_cents from tickets where event_id = '$E2' order by 1;"
event_post /organizer/events/$E2 "$JAR_A" "$E2_NAME" "Auditório F01" "2030-04-10T20:00" 3 "150.00"
PSQL "select price_cents from events where id = '$E2';"
PSQL "select distinct price_paid_cents from tickets where event_id = '$E2' order by 1;"
```

Evidência:

```text
preco_pago_antes=10000
change_price_150=303 http://localhost:3000/organizer/events/evt_i_KL913onF76?updated=1
events.price_cents=15000
preco_pago_depois=10000
```

O preço vigente do evento passou a 15000 centavos, enquanto os ingressos existentes mantiveram `price_paid_cents = 10000`.

### C21 — Evento cancelado não é editável pela F01 (R11, lado F01) — **APROVADO**

Comandos executados: criação e publicação de E3, atualização SQL para `cancelled`, tentativa de edição e verificação do nome; como evidência suplementar de AC-F01-04, tentativa de republicação.

Evidência:

```text
create_E3=303 http://localhost:3000/organizer/events/evt_AwhhK2y8DCCf?created=1
publish_E3=303
UPDATE 1
edit_cancelled=409
cancelado inalterado
msg_cancelled="Evento cancelado não pode ser editado"
republish_cancelled_extra=409
E3_status_after_republish=cancelled
```

Edição de evento cancelado retornou 409 sem alterar o registro; republicação também foi barrada com 409.

### C22 — Tabelas, colunas e índices — **APROVADO**

Comandos executados:

```bash
PSQL "select table_name from information_schema.tables where table_schema = 'public' order by 1;"
PSQL "select column_name from information_schema.columns where table_name = 'events' order by ordinal_position;"
PSQL "select column_name from information_schema.columns where table_name = 'tickets' order by ordinal_position;"
PSQL "select indexdef from pg_indexes where tablename = 'tickets' order by indexname;"
```

Evidência:

```text
tables: events, partner_api_keys, schema_migrations, sessions, tickets, users

events columns: id, organizer_id, name, starts_at, venue, capacity, price_cents,
                status, cancelled_at, created_at, updated_at

tickets columns: id, event_id, user_id, buyer_email, code, status, price_paid_cents,
                 checked_in_at, created_at, updated_at

tickets indexes:
CREATE INDEX tickets_checked_in_idx ON public.tickets USING btree (checked_in_at)
CREATE UNIQUE INDEX tickets_code_uq ON public.tickets USING btree (code)
CREATE INDEX tickets_event_status_idx ON public.tickets USING btree (event_id, status)
CREATE UNIQUE INDEX tickets_pkey ON public.tickets USING btree (id)
CREATE INDEX tickets_user_idx ON public.tickets USING btree (user_id)
```

Todas as tabelas/colunas esperadas existem; `tickets.code` tem índice único (`tickets_code_uq`) e há índice composto `(event_id, status)` (`tickets_event_status_idx`).

### C23 — Migrations são idempotentes e imutáveis — **APROVADO**

Comandos executados:

```bash
BEFORE_MIG=$(PSQL "select count(*) from schema_migrations;")
docker compose exec -T app npm run migrate
docker compose exec -T app npm run migrate
AFTER_MIG=$(PSQL "select count(*) from schema_migrations;")
[ "$BEFORE_MIG" = "$AFTER_MIG" ] && echo "nenhuma migration nova"
```

Evidência:

```text
before_migrations=1
migrate1_exit=0
> node dist/cli/migrate.js
Nenhuma migration pendente.
migrate2_exit=0
> node dist/cli/migrate.js
Nenhuma migration pendente.
after_migrations=1
nenhuma migration nova
```

As duas execuções não aplicaram migrations pendentes e o número de versões em `schema_migrations` permaneceu 1.

### C24 — Constraints de domínio — **APROVADO**

Comandos executados: inserções SQL diretas de evento com lotação 0, evento com status `bogus`, primeiro ingresso com código `DUP$RUN` e segundo ingresso com o mesmo código.

Evidência:

```text
capacity_exit=1
ERROR: new row for relation "events" violates check constraint "events_capacity_positive_chk"

status_exit=1
ERROR: new row for relation "events" violates check constraint "events_status_chk"

first_dup_exit=0
duplicate_code_exit=1
ERROR: duplicate key value violates unique constraint "tickets_code_uq"
```

Lotação 0, status inválido e código duplicado foram rejeitados pelo banco; a primeira inserção do código duplicado foi aceita, como previsto.

### C25 — Lado F01 de XF-01 (provider) — **APROVADO**

Comandos executados:

```bash
PSQL "select status || '|' || capacity || '|' || price_cents from events where id = '$E1';"
PSQL "select distinct price_paid_cents from tickets where event_id = '$E2' order by 1;"
```

Evidência:

```text
published|4|12000
10000
```

E1 está publicado com os campos finais (lotação 4, preço 12000) e E2 mantém o preço pago histórico 10000 nos ingressos antigos após o preço vigente passar a 15000.

### C26 — Lado F01 de XF-02 (provider) — **APROVADO**

Comandos executados:

```bash
PSQL "select id || '|' || name || '|' || starts_at || '|' || price_cents || '|' || capacity
      from events where id = '$E1' and status = 'published';"
PSQL "select label from partner_api_keys where label = 'seed';"
```

Evidência:

```text
evt_EXKRCKTVkGdu|F01 E1 17973754901278 editado|2030-02-15 21:00:00+00|12000|4
seed
```

E1 publicado aparece com `id`, `name`, `starts_at`, `price_cents` e `capacity`; a chave `seed` existe em `partner_api_keys`.

### C27 — Lado F01 de XF-04 (provider) — **APROVADO**

Comandos executados:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" http://localhost:3000/organizer/events/$E1
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_B" http://localhost:3000/organizer/events/$E1
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_P" http://localhost:3000/organizer/events/$E1
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' http://localhost:3000/organizer/events/$E1
```

Evidência:

```text
owner=200
other_organizer=404
participant=403
visitor=303 http://localhost:3000/auth/login?next=%2Forganizer%2Fevents%2Fevt_EXKRCKTVkGdu
```

Os quatro resultados esperados foram obtidos para a página de gestão de E1.

### C28 — Lado F01 de XF-06 (provider) — **APROVADO**

Comandos executados:

```bash
event_post /organizer/events/$E1 "$JAR_B" "Tentativa F05" "Teatro F01" "2030-01-15T21:00" 4 "120.00"
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_B" -X POST http://localhost:3000/organizer/events/$E1/publish
curl -sS -o /dev/null -w '%{http_code}\n' -b "$JAR_A" -X POST http://localhost:3000/organizer/events/$E1/publish
PSQL "select status from events where id = '$E1';"
```

Evidência:

```text
B_edit=404
B_publish=404
A_republish=409
status=published
```

B não altera nem publica o evento de A (404); republicação por A retorna 409 e o status permanece `published`.

### C29 — Derrubar e subir de novo — **APROVADO**

Comandos executados:

```bash
./scripts/down.sh
curl -sS --max-time 2 -o /dev/null http://localhost:3000/health/ready
echo "curl_exit=$?"
docker compose ps -q | wc -l
./scripts/up.sh
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/health/ready
login organizador.a@catraca.local "$JAR_A"
docker compose ps
```

Evidência:

```text
down_exit=0
Container catraca-app-1 Stopped / Removed
Container catraca-db-1 Stopped / Removed
Network catraca_default Removed
curl_exit=7
curl: (7) Failed to connect to localhost port 3000 after 0 ms: Could not connect to server
containers_running=0
up_exit=0
Container catraca-db-1 Created / Started / Healthy
Container catraca-app-1 Created / Started
Catraca pronta: http://localhost:3000
ready_after_up=200
login_A_after_up=303
NAME            SERVICE   STATUS
catraca-app-1   app       Up
catraca-db-1    db        Up
```

Após o down nenhuma porta do produto respondia (curl exit 7) e nenhum container do projeto estava rodando; após o up os containers foram recriados, a seed continuou válida, `/health/ready` respondeu 200 e o login do organizador A retornou 303.

### C30 — Rota inexistente — **APROVADO**

Comandos executados:

```bash
curl -sS -o /tmp/eval001/c30-body.html -w '%{http_code}\n' http://localhost:3000/rota-inexistente
grep -o 'Página não encontrada' /tmp/eval001/c30-body.html
grep -Eic 'at [A-Za-z0-9_$./]+:[0-9]+|node_modules|/app/|Error:|stack' /tmp/eval001/c30-body.html
grep -Eic 'postgres|DATABASE_URL|catraca_session|password_hash|SQL' /tmp/eval001/c30-body.html
```

Evidência:

```text
not_found=404
body_text=Página não encontrada
stack_trace_markers=0
internal_markers=0
```

Rota inexistente respondeu 404 com página genérica, sem stack trace nem dados internos.

---

## Imutabilidade do relatório

Este relatório (`reports/eval-001.md`) é **imutável após o commit que o criar**. Não deve ser editado, renomeado, corrigido nem receber `git commit --amend` depois de commitado. Qualquer correção ou reavaliação deve gerar um novo relatório com numeração global sequencial (`reports/eval-NNN.md`).

A avaliação foi conduzida por subagente independente em sessão/contexto separado do implementador. Pelo avaliador, nenhum arquivo do repositório além de `reports/eval-001.md` foi criado ou modificado; scripts e arquivos temporários ficaram fora do repositório.
