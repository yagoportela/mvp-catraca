# Spec — F01-foundation-events

| Campo | Valor |
|---|---|
| Feature | `F01-foundation-events` |
| Wave | 1 — sequencial |
| Regras donas | R01, R02, R03, R04, R13 |
| Fonte de produto | `docs/brief.md` |
| PRD | `docs/prd.md` §5.1, §6, §7, §8.1–8.5 |
| Contrato | `docs/features/F01-foundation-events/contract.md` |
| Plano | `docs/features/F01-foundation-events/plan.md` |
| Status | Implementado e avaliado |

## 1. Objetivo e fronteira

A F01 entrega a fundação executável do produto:

- harness com `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh`;
- PostgreSQL 16 com migrations versionadas e runner próprio;
- seed idempotente com dois organizadores, um participante e a chave de parceiro;
- cadastro/login/logout de participante, login de organizador e sessões;
- CRUD de eventos (criação, leitura e edição; exclusão fora do MVP);
- rascunho por padrão e publicação;
- validação de R01 e piso de lotação de R03;
- página de gestão com URL própria (`/organizer/events/:id`);
- controle de acesso por organizador e por papel (R13).

A F01 **não implementa**:

- compra, disponibilidade comercial, gateway, vitrine ou “Meus ingressos” — F02;
- rotas `/api/partner/*` — F03;
- check-in e painel — F04;
- ação de cancelamento, transições de ingressos e bloqueio de callback tardio — F05.

A tabela `tickets` nasce na fundação porque R03 precisa contar ingressos pendentes e confirmados. A semântica de criação, transição e leitura comercial dessa tabela pertence à F02. A F01 apenas cria o schema, os índices e as constraints que as demais features usarão.

## 2. Decisões de arquitetura

| Decisão | Escolha |
|---|---|
| Runtime | Node.js LTS, TypeScript em modo `strict`. |
| Servidor | Um processo Fastify serve a interface e, nas waves seguintes, a API de parceiros no mesmo origin. |
| Interface | EJS renderizado no servidor; HTML + formulários clássicos; sem SPA. |
| Banco | PostgreSQL 16 em serviço `db` do `compose.yml`. |
| Acesso a dados | `pg` com SQL explícito; sem ORM que esconda transações. |
| Migrations | Runner SQL próprio, forward-only, com advisory lock e checksum. |
| Sessão | Token opaco aleatório; hash SHA-256 armazenado no banco; cookie `HttpOnly`/`SameSite=Lax`. |
| Senha | `scrypt` do módulo `crypto` do Node, com salt aleatório e comparação em tempo constante. |
| Dinheiro | Inteiro em centavos no banco; formulário aceita reais; interface formata em BRL. |
| Datas | `timestamptz` no banco; entrada e exibição em UTC neste MVP. |
| IDs | Strings opacas com prefixos `usr_`, `evt_`, `tkt_`, `key_`; sessões usam hash do token como chave. |
| Testes | Vitest para unidade/integração, `fastify.inject` para rotas e `pg` para fixtures de banco. |
| Execução | `compose.yml` sobe `db` e `app`; o app roda migrate + seed + servidor. |
| CSRF | Sem token CSRF no MVP; cookie `SameSite=Lax` e aplicação local. Formulários usam POST e não alteram estado por GET. |
| Fuso | UTC; o avaliador usa datas com folga e o brief permite qualquer fuso. |

### 2.1 Por que o app fica no compose

`./scripts/up.sh` precisa deixar o produto acessível a partir de um clone limpo sem outro passo. Com `db` e `app` no mesmo compose:

- `up.sh` constrói a imagem, sobe os serviços e espera o healthcheck;
- `down.sh` derruba app e banco com um único `compose down --remove-orphans`;
- não há processo Node órfão no host;
- a seed roda no entrypoint do app, antes de o servidor aceitar tráfego.

O banco usa volume nomeado `catraca_pgdata`. `down.sh` não remove o volume por padrão; a seed é idempotente e a subida seguinte funciona com ou sem o volume.

### 2.2 Dependências de bibliotecas

- `fastify`, `@fastify/cookie`, `@fastify/formbody`, `ejs`, `pg`;
- `zod` para parsing/validação dos formulários;
- `vitest` para testes;
- `typescript`, `tsx` e tipos de desenvolvimento.

Nenhuma biblioteca de sessão, ORM ou autenticação é obrigatória. A sessão e a senha são implementadas com `crypto` e SQL.

## 3. Modelo de dados

### 3.1 Diagrama

```mermaid
erDiagram
  users ||--o{ sessions : possui
  users ||--o{ events : organiza
  users ||--o{ tickets : compra
  events ||--o{ tickets : contem
```

### 3.2 Tabelas

#### `users`

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | `text` | PK; `usr_...` |
| `name` | `text` | obrigatório; trim; 1–120 caracteres |
| `email` | `text` | obrigatório; normalizado para minúsculas; único por `lower(email)` |
| `password_hash` | `text` | obrigatório; formato `scrypt$...` |
| `role` | `text` | `organizer` ou `participant` |
| `created_at` | `timestamptz` | default `now()` |

Índice único `users_email_lower_uq` em `lower(email)`. O cadastro público cria apenas `participant`; organizadores vêm da seed.

#### `sessions`

| Coluna | Tipo | Regra |
|---|---|---|
| `token_hash` | `text` | PK; SHA-256 hexadecimal do token do cookie |
| `user_id` | `text` | FK `users(id)`; `ON DELETE CASCADE` |
| `created_at` | `timestamptz` | default `now()` |
| `expires_at` | `timestamptz` | obrigatório; 7 dias após a criação |

Índices em `user_id` e `expires_at`. Sessões expiradas são ignoradas e removidas de forma oportunista no acesso.

#### `partner_api_keys`

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | `text` | PK; `key_...` |
| `label` | `text` | único; a seed usa `seed` |
| `key_hash` | `text` | SHA-256 hexadecimal da chave; único |
| `created_at` | `timestamptz` | default `now()` |

A chave em texto puro existe apenas em `.env.example`/README e no ambiente. A F03 validará a chave recebida calculando SHA-256 e comparando com `key_hash`.

#### `events`

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | `text` | PK; `evt_...` |
| `organizer_id` | `text` | FK `users(id)`; `ON DELETE RESTRICT` |
| `name` | `text` | obrigatório; trim; 1–200 caracteres |
| `starts_at` | `timestamptz` | obrigatório; futuro na criação/edição |
| `venue` | `text` | obrigatório; trim; 1–200 caracteres |
| `capacity` | `integer` | `>= 1` |
| `price_cents` | `integer` | `> 0` |
| `status` | `text` | `draft`, `published` ou `cancelled`; default `draft` |
| `cancelled_at` | `timestamptz` | nulo fora de `cancelled`; preenchido pela F05 |
| `created_at` | `timestamptz` | default `now()` |
| `updated_at` | `timestamptz` | default `now()`; atualizado pela aplicação |

Constraints:

- `events_capacity_positive_chk`: `capacity >= 1`;
- `events_price_positive_chk`: `price_cents > 0`;
- `events_status_chk`: `status IN ('draft','published','cancelled')`;
- `events_name_not_blank_chk`: `length(btrim(name)) > 0`;
- `events_venue_not_blank_chk`: `length(btrim(venue)) > 0`;
- índices em `organizer_id`, `status` e `starts_at`.

A data futura não é constraint de banco porque depende de `now()`; é validada na aplicação no create e no update.

#### `tickets`

Tabela de fundação. A F02 é a dona da criação/transição; a F01 só a cria e consulta para R03.

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | `text` | PK; `tkt_...` |
| `event_id` | `text` | FK `events(id)`; `ON DELETE RESTRICT` |
| `user_id` | `text` | FK `users(id)`; nulo para compra de parceiro |
| `buyer_email` | `text` | e-mail do comprador; nulo quando só há conta |
| `code` | `text` | único global; código de check-in |
| `status` | `text` | `pending`, `confirmed`, `declined`, `cancelled` ou `refunded` |
| `price_paid_cents` | `integer` | `> 0`; preço congelado da compra |
| `checked_in_at` | `timestamptz` | nulo até o check-in; fonte de `checkedIn` |
| `created_at` | `timestamptz` | default `now()` |
| `updated_at` | `timestamptz` | default `now()`; atualizado pela aplicação |

Constraints e índices:

- `tickets_status_chk`: conjunto de status acima;
- `tickets_price_positive_chk`: `price_paid_cents > 0`;
- `tickets_buyer_identity_chk`: `user_id IS NOT NULL OR buyer_email IS NOT NULL`;
- `tickets_code_uq`: código único;
- `tickets_event_status_idx`: `(event_id, status)` — usado por R03/R05;
- `tickets_user_idx`: `user_id` — usado por “Meus ingressos” na F02;
- `tickets_checked_in_idx`: `checked_in_at` — usado pela F04.

A F01 não define triggers de transição de status nem altera `price_paid_cents` depois da inserção. O preço do evento (`events.price_cents`) é o preço vigente; o preço do ingresso é histórico.

#### `schema_migrations`

| Coluna | Tipo | Regra |
|---|---|---|
| `version` | `text` | PK; nome do arquivo de migration |
| `checksum` | `text` | SHA-256 do conteúdo aplicado |
| `applied_at` | `timestamptz` | default `now()` |

O runner cria essa tabela antes da primeira migration. Se um arquivo já aplicado tiver checksum diferente, a subida falha: migrations são imutáveis depois de aplicadas.

### 3.3 Relações e ordem de criação

1. `users`;
2. `sessions` e `partner_api_keys`;
3. `events`;
4. `tickets`;
5. índices e constraints nomeadas.

Nenhuma tabela usa `ON DELETE CASCADE` para eventos/ingressos. Não há exclusão de evento no MVP; isso preserva o histórico do painel e do check-in.

## 4. Migrations e seed

### 4.1 Runner de migrations

- Comando interno: `npm run migrate`.
- Lê `migrations/*.sql` em ordem lexicográfica (`001_...`, `002_...`).
- Obtém `pg_advisory_lock` exclusivo antes de verificar/aplicar.
- Cria `schema_migrations` se não existir.
- Verifica checksum dos arquivos já registrados; divergência aborta.
- Aplica cada migration pendente em sua própria transação e registra versão/checksum.
- Libera o advisory lock no `finally`.
- Migrations são forward-only; não há `down` no MVP.
- A subida do app executa `npm run migrate` antes de `npm run seed` e antes de ouvir na porta.

### 4.2 Seed

Comando interno: `npm run seed`. A seed roda no entrypoint do app e é idempotente.

Contas canônicas:

| Papel | Nome | E-mail | Senha |
|---|---|---|---|
| Organizador A | Organizador A | `organizador.a@catraca.local` | `catraca123` |
| Organizador B | Organizador B | `organizador.b@catraca.local` | `catraca123` |
| Participante | Participante Seed | `participante@catraca.local` | `catraca123` |

Chave de parceiro canônica: `catraca-partner-key`, label `seed`.

Regras:

- Emails são normalizados para minúsculas.
- A seed faz upsert por e-mail (ou por label, no caso da chave), atualizando nome, papel, hash de senha e hash da chave.
- Rodar novamente não cria duplicatas e mantém as credenciais canônicas funcionando.
- A seed não cria eventos; eventos são criados pelo organizador nos testes.
- A seed não cria sessões.
- A senha é hasheada com `scrypt`; a chave é hasheada com SHA-256. Nenhum segredo em texto puro é gravado.
- As credenciais e a chave acima devem ser espelhadas no `README.md` e a chave em `.env.example`.

### 4.3 Variáveis de ambiente

| Variável | Default local | Uso |
|---|---|---|
| `DATABASE_URL` | `postgres://catraca:catraca@db:5432/catraca` | Conexão do app. |
| `POSTGRES_DB` | `catraca` | Banco do serviço `db`. |
| `POSTGRES_USER` | `catraca` | Usuário do serviço `db`. |
| `POSTGRES_PASSWORD` | `catraca` | Senha local do serviço `db`. |
| `PORT` | `3000` | Porta HTTP do app. |
| `NODE_ENV` | `development` | Ambiente local. |
| `APP_TIMEZONE` | `UTC` | Fuso de exibição/parse do formulário. |
| `PARTNER_API_KEY` | `catraca-partner-key` | Chave usada pelo seed; documentada no README. |
| `GATEWAY_DELAY_SCALE` | `1` | Padrão global do gateway; não usada pela F01, mas parte do ambiente. |

## 5. Autenticação e sessão

### 5.1 Senha

- Hash `scrypt` com parâmetros `N=16384`, `r=8`, `p=1`, salt de 16 bytes e chave de 64 bytes.
- Formato persistido: `scrypt$16384$8$1$<salt_base64>$<hash_base64>`.
- Verificação com `crypto.timingSafeEqual`; hash inválido ou senha errada retorna falso sem detalhes.
- Senha de cadastro: mínimo 8 caracteres, máximo 200. Não há requisito de composição.
- A senha nunca aparece em log, HTML, query string ou relatório de erro.

### 5.2 Sessão

- Token: 32 bytes aleatórios, base64url; o cookie recebe o token bruto.
- Banco: `SHA-256(token)` em hexadecimal; o token bruto não é persistido.
- Cookie: `catraca_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=604800`.
- `Secure` habilitado quando `NODE_ENV=production`; no ambiente local HTTP fica desabilitado.
- Expiração: 7 dias. Sessão expirada é tratada como inexistente e removida.
- Login cria uma nova sessão e remove a sessão antiga do cookie, evitando fixation.
- Logout apaga a linha e limpa o cookie.
- Requisições de organizador fazem join `sessions` + `users` e exigem `role='organizer'`.

### 5.3 Papéis e guards

| Guard | Comportamento |
|---|---|
| `requireUser` | Sem sessão válida: 303 para `/auth/login?next=<caminho-local>`. Sessão inválida/expirada: limpa cookie e redireciona. |
| `requireOrganizer` | Sem sessão: 303 login. Autenticado com papel `participant`: 403. |
| `requireEventOwner` | Depois de `requireOrganizer`, busca o evento por `id` e `organizer_id` da sessão. Inexistente ou de outro organizador: 404 sem dados. |

O `next` do login só aceita caminho local iniciado por `/`, sem `//` e sem esquema externo. Outro valor é ignorado e o usuário vai para a home do papel.

### 5.4 Cadastro de participante

- Campos: `name`, `email`, `password`.
- Papel sempre `participant`; tentativa de enviar `role` é ignorada.
- E-mail normalizado (trim + lowercase); duplicidade em qualquer caixa retorna 422 com `E-mail já cadastrado`.
- Sucesso autentica o participante e redireciona para `/` (a F02 poderá redirecionar para a vitrine).
- Organizador não tem formulário de cadastro; contas de organizador vêm exclusivamente da seed.

## 6. Domínio de eventos

### 6.1 Validação de entrada

| Campo | Regra |
|---|---|
| `name` | Trim; 1–200 caracteres; obrigatório. |
| `venue` | Trim; 1–200 caracteres; obrigatório. |
| `startsAt` | Aceita `YYYY-MM-DDTHH:mm` (interpretado como UTC) ou ISO 8601 com `Z`/offset; deve ser estritamente futuro no servidor. |
| `capacity` | String de dígitos; inteiro; `>= 1`; rejeita fração, negativo, zero e texto. |
| `price` | Reais; aceita `100`, `100.00` ou `100,00`; no máximo 2 casas; converte para centavos; rejeita ≤ 0. |

O formulário de edição envia todos os campos; o servidor não faz update parcial. O parse é feito no servidor, nunca no navegador.

### 6.2 Criação

- Exige organizador autenticado.
- Valida todos os campos e grava `status='draft'` independentemente de qualquer campo enviado.
- Gera ID `evt_...` opaco.
- Responde 303 para `/organizer/events/{id}?created=1`.
- Erros de validação: 422 com formulário preenchido e mensagens por campo; nenhuma linha é criada.

### 6.3 Edição

- Exige organizador dono.
- Evento `cancelled`: 409, nenhuma escrita; a F05 mantém a página read-only.
- Valida os mesmos campos da criação.
- Atualização de lotação ocorre em transação que trava a linha do evento com `SELECT ... FOR UPDATE`, conta `tickets` com status `pending` ou `confirmed` e rejeita se `nova_lotação < ocupadas`.
- Atualização de preço altera apenas `events.price_cents`; nenhum `tickets.price_paid_cents` é tocado.
- `updated_at` é atualizado na mesma escrita.
- Responde 303 para `/organizer/events/{id}?updated=1`.

### 6.4 Publicação

- Exige organizador dono.
- Só aceita evento `draft`.
- Executa update condicional `status='published' WHERE id=$1 AND organizer_id=$2 AND status='draft'`.
- Se o update não afetar linha: 409 se o evento existe e pertence ao organizador; 404 se é inexistente/de outro organizador.
- Publicar duas vezes em sequência: uma resposta 303 e a outra 409. O estado final é `published`.
- Não há despublicação no MVP.

### 6.5 Listagem e página de gestão

- Lista apenas eventos do organizador da sessão, ordenados por `starts_at` ascendente e depois `created_at`.
- Rascunhos aparecem na lista do dono, com rótulo `rascunho`.
- A página `/organizer/events/:id` mostra nome, local, início, lotação, preço, status e as ações de edição/publicação.
- A página é o ponto de composição das seções de F04 (check-in/painel) e F05 (cancelamento). A F01 reserva o contêiner `#event-operations`; as waves seguintes o preenchem.
- Evento cancelado continua acessível ao dono para leitura, mas as rotas de edição/publicação da F01 o rejeitam.
- O rótulo de status na interface é `rascunho`, `publicado` ou `cancelado`; o valor persistido continua em inglês.

## 7. Endpoints e telas

Todas as rotas são HTML server-side, exceto `/health` e `/health/ready`, que retornam JSON. Formulários usam `application/x-www-form-urlencoded`.

| Método | Rota | Acesso | Sucesso | Erros |
|---|---|---|---|---|
| GET | `/` | público | 200; home mínima com links de login/cadastro | — |
| GET | `/health` | público | 200 `{"status":"ok"}` | — (processo vivo) |
| GET | `/health/ready` | público | 200 quando DB e migrations estão prontos | 503 com motivo sanitizado |
| GET | `/auth/register` | público | 200 formulário | — |
| POST | `/auth/register` | público | 303 `/`; cria sessão | 422 validação/duplicidade |
| GET | `/auth/login` | público | 200 formulário | — |
| POST | `/auth/login` | público | 303 para `next` seguro ou home do papel; cria sessão | 401 credenciais inválidas |
| POST | `/auth/logout` | autenticado | 303 `/`; limpa sessão | 303 login se já não houver sessão |
| GET | `/organizer/events` | organizador | 200 lista do dono | 303 login; 403 participante |
| GET | `/organizer/events/new` | organizador | 200 formulário | 303 login; 403 participante |
| POST | `/organizer/events` | organizador | 303 página do evento | 422 validação; 303/403 |
| GET | `/organizer/events/:id` | dono | 200 página de gestão | 303 login; 403 participante; 404 inexistente/de outro dono |
| POST | `/organizer/events/:id` | dono | 303 página do evento | 422 validação; 409 cancelado; 404 inexistente/de outro dono |
| POST | `/organizer/events/:id/publish` | dono | 303 página do evento | 409 já publicado; 404 inexistente/de outro dono |

Campos dos formulários de evento: `name`, `venue`, `startsAt`, `capacity`, `price`. O formulário de edição mantém os mesmos nomes. Login: `email`, `password`, opcional `next`. Cadastro: `name`, `email`, `password`.

### 7.1 Telas

| Tela | Conteúdo mínimo |
|---|---|
| Home `/` | Marca Catraca, links “Entrar”, “Criar conta” e “Área do organizador”. A F02 substituirá a home pela vitrine. |
| Login | E-mail, senha, link para cadastro; erro genérico de credenciais. |
| Cadastro | Nome, e-mail, senha; erros por campo. |
| Lista do organizador | Nome, início, local, lotação, preço, status, link “Novo evento” e link para a gestão. |
| Novo evento | Formulário com os cinco campos e botão “Criar rascunho”. |
| Gestão do evento | Dados completos, status, formulário de edição, botão “Publicar” (somente rascunho) e contêiner para F04/F05. |
| 403 | “Acesso restrito ao organizador”, sem dados do evento. |
| 404 | “Página não encontrada” ou “Evento não encontrado”, sem dados de evento alheio. |
| 500 | Mensagem genérica; detalhes apenas no log do servidor. |

## 8. Tratamento de erros

| Situação | HTTP | Efeito e mensagem |
|---|---|---|
| Campo obrigatório vazio | 422 | Formulário re-renderizado com erro; nada é gravado. |
| Data passada/igual a agora | 422 | `Data de início deve estar no futuro`; nada é gravado. |
| Lotação inválida | 422 | `Lotação deve ser um número inteiro maior ou igual a 1`. |
| Preço inválido | 422 | `Preço deve ser maior que zero e ter no máximo duas casas decimais`. |
| Nome/local em branco | 422 | Mensagem por campo; nada é gravado. |
| E-mail já cadastrado | 422 | `E-mail já cadastrado`; não revela detalhes adicionais. |
| Credenciais inválidas | 401 | `E-mail ou senha inválidos`; sem sessão. |
| Sessão inválida/expirada | 303 | Limpa cookie e redireciona ao login. |
| Área de organizador sem sessão | 303 | Redireciona a `/auth/login?next=...`. |
| Participante na área de organizador | 403 | Sem dados de eventos. |
| Evento inexistente | 404 | Página genérica; nada é criado/alterado. |
| Evento de outro organizador | 404 | Mesma resposta de inexistente, sem nome, números ou ingressos. |
| Publicar evento não rascunho | 409 | `Evento não está em rascunho`; estado inalterado. |
| Editar evento cancelado | 409 | `Evento cancelado não pode ser editado`; estado inalterado. |
| Lotação abaixo do ocupado | 422 | `Lotação não pode ser menor que as vagas ocupadas`; transação revertida. |
| Rota inexistente | 404 | Página genérica. |
| Método não permitido | 405 | Resposta do Fastify, sem stack trace. |
| DB indisponível | 503/500 | `/health/ready` 503; páginas exibem erro genérico; log registra correlação. |
| Erro inesperado | 500 | Sem stack trace no HTML; detalhes apenas no log. |

Mensagens de validação são em português e podem ser associadas ao campo. O contrato verifica status HTTP e ausência/presença de dados, não a marcação HTML exata.

## 9. Edge cases

- **Concorrência de publicação:** dois POSTs de publish no mesmo evento. O update condicional garante que apenas um altera; o outro recebe 409.
- **Concorrência de lotação:** uma compra da F02 (quando existir) e uma edição de lotação da F01 disputam a linha do evento. A edição trava a linha e reconta `pending + confirmed`; nunca reduz abaixo do ocupado.
- **Ingressos pendentes contam:** a checagem de R03 inclui `pending`, não apenas `confirmed`.
- **Ingressos cancelados/estornados/recusados não contam** para o piso de lotação.
- **Preço histórico:** editar o preço não altera `price_paid_cents`; a receita futura (F04) usará o preço congelado.
- **Evento cancelado por SQL/fixture:** a F01 já rejeita update; a F05 implementará a ação que produz esse estado.
- **Rascunho:** não é publicado por acidente; `status` é sempre `draft` na criação, ignorando campo forjado.
- **Publicado com data passada:** a data não pode ser passada na criação/edição; não há job de fechamento automático no MVP.
- **E-mail com maiúsculas/espaços:** normalizado; duplicidade é detectada por índice em `lower(email)`.
- **Cadastro concorrente do mesmo e-mail:** a constraint única decide; um sucesso e um 422.
- **Login com e-mail desconhecido ou senha errada:** mesma resposta 401, sem enumeração.
- **Sessão de outro usuário/após logout:** inválida; cookie limpo.
- **Open redirect em `next`:** valores externos são ignorados; apenas caminho local.
- **Input gigante:** acima do limite do body do Fastify retorna 413; abaixo disso, validação de tamanho retorna 422.
- **XSS:** EJS escapa por padrão; não usar `<%-` com dados do usuário.
- **SQL injection:** queries parametrizadas; IDs e textos nunca concatenados em SQL.
- **Seed reexecutada:** upserts não duplicam; credenciais canônicas continuam válidas.
- **Migração alterada depois de aplicada:** checksum divergente aborta a subida; não aplicar silenciosamente.
- **Volume preservado após down:** login continua válido; se o volume for removido, a seed recria as contas.
- **Evento de outro organizador:** 404 tanto no GET quanto no POST/publish, sem vazar existência ou dados.
- **Participante/visitante:** 403/303 antes de qualquer consulta a evento; não há dados na resposta.

## 10. Harness e gates

### 10.1 Serviços do compose

| Serviço | Responsabilidade |
|---|---|
| `db` | `postgres:16-alpine`, volume `catraca_pgdata`, healthcheck `pg_isready`, sem porta pública obrigatória. |
| `app` | Imagem Node LTS construída pelo `Dockerfile`; depende de `db` saudável; expõe `3000:3000`; entrypoint executa migrations, seed e servidor. |

O `app` usa `DATABASE_URL` interno (`db:5432`). O host acessa apenas `http://localhost:3000`.

### 10.2 Scripts

**`./scripts/up.sh`**

1. Detecta `docker compose` ou `podman compose` (mesmo bloco do `AGENTS.md`).
2. Cria `.env` a partir de `.env.example` se não existir.
3. Executa `compose up -d --build`.
4. Aguarda `GET /health/ready` responder 200 por até 120 segundos.
5. Em falha, imprime logs do app/db e sai com código diferente de zero.

**`./scripts/down.sh`**

1. Detecta o compose.
2. Executa `compose down --remove-orphans`.
3. É idempotente; não exige flags; não remove o volume por padrão.

**`./scripts/gates.sh`**

1. Detecta o compose.
2. Garante `db` no ar e cria um banco descartável `catraca_test`.
3. Executa, em container ou host, `npm ci`/`npm run typecheck` e a suíte Vitest contra `catraca_test`.
4. Remove `catraca_test` ao final e retorna o código da suíte.
5. Não toca no banco `catraca` nem exige uma stack já no ar.

### 10.3 Healthchecks

- `GET /health` retorna 200 com `{"status":"ok"}` quando o processo está vivo.
- `GET /health/ready` verifica:
  - conexão com PostgreSQL;
  - `schema_migrations` contém todas as versões esperadas.
- A seed roda antes do servidor ouvir; portanto, se `/health/ready` está 200, as contas canônicas já foram aplicadas.
- Respostas de erro não expõem connection string, senha ou stack trace.

### 10.4 Gates automatizados

- Unitários: parser de preço, validação de data/lotação, normalização de e-mail, hash de senha, sessão, guards.
- Integração: migrations/seed, login, cadastro, CRUD de evento, R13, piso de lotação e preço histórico.
- Fixtures de `tickets` são permitidas nos testes de R03, pois a tabela é fundação da F01; a criação comercial real é da F02.
- Nenhum teste depende de gateway, chave real ou ordem de execução.
- `npm run gates` (ou alvo equivalente) é o que `gates.sh` executa.

## 11. Segurança e operação

- Queries sempre parametrizadas.
- EJS com escape padrão; nada de HTML cru com dados do usuário.
- Logs em JSON do Fastify; redigir `password`, `cookie`, `authorization` e `set-cookie`.
- Sessão e senha nunca aparecem em URLs.
- O cookie não é assinado; a segurança vem do token aleatório armazenado por hash no banco.
- Não há rate limiting, recuperação de senha, MFA, OAuth ou cadastro de organizador no MVP.
- CSRF: `SameSite=Lax`; formulários usam POST; ações de logout também usam POST.
- `GET` nunca altera estado.
- O app não serve arquivos fora de `public/` e não expõe `.env`, migrations ou segredos.

## 12. Handoffs para as próximas features

| Consumidor | O que a F01 entrega | Contrato estável |
|---|---|---|
| F02 | Tabela `tickets` com status, `price_paid_cents`, `checked_in_at`, `code` único; eventos com status/preço/lotação; seed do participante. | Colunas e status da seção 3; R02/R03. |
| F03 | Eventos com campos e status; `partner_api_keys` com hash da chave. | Tabela de eventos e chave da seção 3/4; R02. |
| F04 | URL `/organizer/events/:id`, página de gestão e guard de dono; `tickets.checked_in_at`. | Rota e guards da seção 7; R13. |
| F05 | Status `events.status='cancelled'`, `events.cancelled_at`, status de ingresso `cancelled`/`refunded` e guard de update cancelado. | Schema e rejeição de edição; R11. |

A F01 **não** cria a ação de cancelamento: deixa o campo/status e a rejeição de edição prontos. A F05 preenche a ação e as transições.

## 13. Riscos e decisões aceitas

- **App no compose:** aumenta o custo do primeiro build, mas garante um comando de subida e derrubada determinístico.
- **Runner de migrations próprio:** exige testes, mas evita dependência de ORM e mantém SQL explícito.
- **UTC:** simplifica o MVP; o brief permite qualquer fuso e o avaliador usa folga de datas.
- **Sem token CSRF:** aceitável para MVP local com `SameSite=Lax`; não é uma decisão de produção.
- **Sem job de encerramento de evento:** um evento publicado com data passada não é fechado automaticamente; fora de escopo.
- **Gateway não usado na F01:** a variável `GATEWAY_DELAY_SCALE` já existe no ambiente com default 1, mas só a F02 a consome.
- **Tickets na fundação:** a tabela nasce antes da F02 para permitir R03; a semântica comercial continua na F02.

## 14. Critérios de saída da spec

- O schema desta spec é suficiente para F02, F03, F04 e F05 sem alterar as colunas centrais.
- As rotas e os nomes de campos permitem ao contrato executar todas as verificações com `curl`.
- Todos os critérios AC-F01 e os lados F01 de XF-01, XF-02, XF-04 e XF-06 têm um caminho de verificação no contrato.
- Nenhuma decisão desta spec implementa comportamento de compra, check-in, painel ou cancelamento.
