# Spec — F03-partner-api

| Campo | Valor |
|---|---|
| Feature | `F03-partner-api` |
| Wave | 3 — paralela |
| Regras observadas | R02, R05–R09; estado de R11 para cancelamento |
| Fonte de produto | `docs/brief.md` |
| PRD | `docs/prd.md` §4.3, §5.3, §6, §7, §8.1–8.5 |
| Depende de | F01 — foundation-events; F02 — purchase-gateway |
| Specs relacionadas | `docs/features/F01-foundation-events/spec.md`, `docs/features/F02-purchase-gateway/spec.md` |
| Contrato | `docs/features/F03-partner-api/contract.md` |
| Plano | `docs/features/F03-partner-api/plan.md` |
| Status | Implementado e avaliado |

## 1. Objetivo e fronteira

A F03 expõe o contrato fixo da API de parceiros:

- `GET /api/partner/events` — eventos publicados e não cancelados, com `availableSeats` de R05;
- `POST /api/partner/events/{eventId}/purchases` — compra de um ingresso, com resposta `202` e status `pending`;
- `GET /api/partner/tickets/{ticketId}` — consulta de um ingresso de qualquer canal.

A F03 é um **adaptador HTTP fino**:

- autentica `X-Api-Key` contra a chave criada pela seed da F01;
- valida o corpo JSON;
- consulta eventos e ingressos usando as leituras da F01/F02;
- chama o mesmo motor de compra da F02;
- traduz erros de domínio para o contrato HTTP;
- serializa JSON exato.

A F03 **não implementa**:

- uma segunda contagem de vagas, um segundo motor de compra ou uma tabela de ingressos;
- UI, vitrine, “Meus ingressos” ou check-in;
- a ação de cancelamento — F05; a F03 apenas reflete o estado `cancelled`/`refunded`;
- a marcação de check-in — F04; a F03 apenas serializa `checkedIn`;
- onboarding, rotação de chave, rate limiting, paginação ou versionamento da API.

## 2. Decisões de arquitetura

| Decisão | Escolha |
|---|---|
| Servidor | O mesmo processo Fastify da F01/F02; API sob `/api/partner`. |
| Autenticação | Cabeçalho `X-Api-Key` em todas as rotas; hash SHA-256 comparado com `partner_api_keys.key_hash`. |
| Sessão | Nenhuma; a API não usa cookie, CSRF ou sessão de participante. |
| Corpo | JSON `application/json`; erros de parse/campos em `422 invalid_request`. |
| Compra | Chama o serviço `purchaseTicket` da F02 com `buyerEmail` e `cardNumber`; `user_id` fica `NULL`. |
| Disponibilidade | Usa a função/consulta única da F02; nunca conta ingressos por conta própria. |
| Leitura de ingresso | Usa o repositório/leitura da F02; não acessa tabelas de negócio com lógica duplicada. |
| Erros | Envelope JSON `{"error":"..."}`; nenhum HTML no prefixo `/api/partner`. |
| IDs | Strings opacas; `evt_...`, `tkt_...`. |
| Datas | ISO 8601 com `Z`/offset; `startsAt` serializado a partir de `timestamptz`. |
| Dinheiro | Inteiro em centavos (`priceCents`). |
| Schema | Nenhuma tabela/coluna/migration nova; consome F01/F02. |
| Wave 3 | Contrato congelado antes do código; não importa código de F04/F05. O estado de cancelamento/check-in é lido dos campos compartilhados. |

## 3. Contrato fixo

### 3.1 Autenticação

Todas as três rotas exigem:

```http
X-Api-Key: catraca-partner-key
```

Sem o cabeçalho, com valor vazio ou com chave inválida:

```http
401
Content-Type: application/json

{"error":"unauthorized"}
```

A verificação de chave ocorre antes de qualquer leitura de corpo, evento ou vaga. A chave em texto puro fica no README/`.env.example`; o banco guarda apenas o hash SHA-256 na tabela `partner_api_keys`, label `seed`.

### 3.2 `GET /api/partner/events`

Resposta `200` com um array de eventos:

- apenas `status='published'` e não cancelados;
- inclui eventos com `availableSeats: 0` (publicados e esgotados);
- rascunhos e cancelados não aparecem;
- campos exatos: `id`, `name`, `startsAt`, `priceCents`, `availableSeats`;
- sem `venue`, sem `status`, sem campos internos;
- `availableSeats` calculado por R05;
- ordenação estável (por `starts_at` e `id`); a ordem não é um critério de contrato, mas não deve variar entre chamadas iguais;
- array vazio é `200 []`.

Exemplo:

```json
[
  {
    "id": "evt_8f2k",
    "name": "Jazz no Porão",
    "startsAt": "2030-12-05T21:00:00.000Z",
    "priceCents": 10000,
    "availableSeats": 2
  }
]
```

### 3.3 `POST /api/partner/events/{eventId}/purchases`

Corpo:

```json
{
  "buyerEmail": "ana@example.com",
  "cardNumber": "4000000000000001"
}
```

Resposta de sucesso:

```http
202
Content-Type: application/json

{"ticketId":"tkt_51xq","code":"K7Q2M9XA","status":"pending"}
```

Regras:

- exatamente um ingresso por chamada;
- compra não vinculada a conta de participante: `user_id = NULL`, `buyer_email = buyerEmail`;
- `buyerEmail` é obrigatório, string, formato de e-mail básico;
- `cardNumber` é obrigatório, string, exatamente 16 dígitos;
- campos extras são ignorados; campos ausentes/inválidos → `422 invalid_request`;
- a compra chama o motor da F02 e responde sem esperar o gateway;
- o ingresso nasce `pending` e ocupa vaga;
- `ticketId` e `code` são os gerados pela F02;
- o código é único e tem 8 caracteres maiúsculos;
- o parceiro não recebe cookie nem sessão.

### 3.4 `GET /api/partner/tickets/{ticketId}`

Resposta `200` para ingresso existente, de qualquer canal:

```json
{
  "ticketId": "tkt_51xq",
  "code": "K7Q2M9XA",
  "eventId": "evt_8f2k",
  "status": "confirmed",
  "checkedIn": false
}
```

- `status` usa os valores de API (`pending`, `confirmed`, `declined`, `cancelled`, `refunded`);
- `checkedIn` é booleano derivado de `tickets.checked_in_at IS NOT NULL`;
- ingresso inexistente → `404` `{"error":"ticket_not_found"}`;
- ingresso de compra de participante, de parceiro ou cancelado é consultável;
- não expõe `buyerEmail`, `userId`, preço ou dados internos.

## 4. Ordem de validação e erros

Depois da autenticação, a ordem é normativa:

1. **Chave inválida** → `401 unauthorized`.
2. **Corpo inválido** → `422 invalid_request`.
3. **Evento inexistente/rascunho/cancelado** → `404 event_not_available`.
4. **Sem vaga** → `409 sold_out`.
5. **Sucesso** → `202 pending`.

Consequências:

- Sem chave + corpo inválido → `401`, não `422`.
- Corpo inválido + evento inexistente → `422`, não `404`.
- Evento rascunho + sem vaga → `404`, não `409`.
- Evento publicado e lotado + corpo válido → `409`.
- Se a corrida de vaga ocorrer entre a leitura e o insert, o motor da F02 retorna `sold_out`; a F03 traduz para `409`.
- Nenhuma validação de corpo pode criar ingresso.

### 4.1 Corpo inválido

`422` com:

```json
{"error":"invalid_request"}
```

Casos:

- JSON malformado;
- corpo não é objeto;
- `buyerEmail` ausente, nulo, não string ou sem formato básico de e-mail;
- `cardNumber` ausente, nulo, não string ou fora de `^\d{16}$`;
- campos obrigatórios faltando.

### 4.2 Evento indisponível

`404` com:

```json
{"error":"event_not_available"}
```

Casos:

- ID não existe;
- evento `draft`;
- evento `cancelled` (F05 pode produzir esse estado; a F03 apenas o lê);
- evento não publicado por qualquer motivo.

### 4.3 Esgotado

`409` com:

```json
{"error":"sold_out"}
```

Casos:

- `pending + confirmed >= capacity` no momento do lock da F02;
- corrida de compra;
- evento publicado com `availableSeats = 0`.

### 4.4 Ingresso inexistente

`404` com:

```json
{"error":"ticket_not_found"}
```

### 4.5 Rota desconhecida no prefixo

Rota não mapeada sob `/api/partner` responde `404` com:

```json
{"error":"not_found"}
```

O prefixo não pode devolver HTML de 404.

### 4.6 Erro inesperado

`500` com envelope genérico, sem stack trace:

```json
{"error":"internal_error"}
```

Erros internos não podem vazar SQL, caminho, connection string ou chave.

## 5. Dados e mapeamento

### 5.1 Evento

| Origem F01/F02 | JSON |
|---|---|
| `events.id` | `id` string |
| `events.name` | `name` string |
| `events.starts_at` | `startsAt` ISO 8601 |
| `events.price_cents` | `priceCents` inteiro |
| disponibilidade R05 | `availableSeats` inteiro |

A F03 não retorna eventos draft/cancelados. A F03 não calcula `availableSeats` de forma independente; usa a função/consulta da F02.

### 5.2 Ingresso

| Origem F02 | JSON |
|---|---|
| `tickets.id` | `ticketId` |
| `tickets.code` | `code` |
| `tickets.event_id` | `eventId` |
| `tickets.status` | `status` |
| `tickets.checked_in_at IS NOT NULL` | `checkedIn` |
| criação | `status: pending`, `ticketId`, `code` no `202` |

A F03 não expõe `buyer_email`, `user_id` ou `price_paid_cents`.

### 5.3 Compra de parceiro

- `buyerEmail` é armazenado em `tickets.buyer_email`.
- `user_id` é `NULL`.
- `price_paid_cents` é o snapshot da F02.
- O ingresso conta em lotação, painel, check-in e cancelamento exatamente como os da vitrine.
- Ele não aparece em “Meus ingressos” de nenhum participante.
- A F03 não cria conta de participante nem vincula a uma conta existente.

## 6. Integração com F04/F05

A F03 é Wave 3 e não importa código de F04/F05.

- **Check-in (F04):** a F03 lê `checked_in_at` e serializa `checkedIn`. Se a F04 ainda não existir, o campo é `false`; se um fixture/check-in marcar o instante, a F03 retorna `true`. A integração completa é XF-05/F04.
- **Cancelamento (F05):** a F03 lê `events.status='cancelled'`, `tickets.status='refunded'` e `tickets.status='cancelled'`. A ação real e as transições são F05; a F03 só reflete. A integração completa é XF-09/F05.

A F03 não deve consultar `events.status` em uma cópia local nem manter cache; cada request lê o estado atual do banco.

## 7. Endpoints e telas

A F03 não possui telas. Endpoints:

| Método | Rota | Auth | Sucesso | Erros |
|---|---|---|---|---|
| GET | `/api/partner/events` | `X-Api-Key` | 200 array | 401 |
| POST | `/api/partner/events/{eventId}/purchases` | `X-Api-Key` | 202 pending | 401, 422, 404, 409, 500 |
| GET | `/api/partner/tickets/{ticketId}` | `X-Api-Key` | 200 ticket | 401, 404, 500 |

O prefixo inteiro deve retornar JSON, inclusive 404 de rota desconhecida e 500. Nenhuma resposta do prefixo pode ser uma página HTML.

## 8. Edge cases

- **Chave ausente/inválida em qualquer rota:** 401 antes de parse.
- **Chave válida, corpo inválido e evento inexistente:** 422.
- **Evento rascunho e corpo válido:** 404.
- **Evento cancelado por F05:** 404 e fora da listagem; ingressos existentes continuam consultáveis.
- **Evento publicado lotado:** 409; listagem com `availableSeats: 0`.
- **Compra concorrente:** exatamente a lotação; nunca overbook.
- **Cartão 16 dígitos com final desconhecido:** compra 202 pending; gateway recusa depois.
- **Cartão 0003/0004:** 202 pending; status final em até 45 s.
- **Compra de parceiro:** `user_id NULL`, `buyer_email`; não aparece em “Meus ingressos”.
- **Consulta de ingresso de qualquer canal:** retorna o mesmo formato.
- **Check-in via F04:** `checkedIn` true na próxima consulta.
- **Cancelamento via F05:** ticket `refunded`/`cancelled` na próxima consulta; campos não expõem detalhes internos.
- **Evento vendido com pending:** `availableSeats` já descontado.
- **Declínio:** `availableSeats` volta a subir na próxima consulta.
- **ID inexistente:** 404 `event_not_available` ou `ticket_not_found`, sem distinguir evento alheio (não há dono na API).
- **JSON com campos extras:** ignorados; não viram erro nem são persistidos.
- **JSON com tipos errados:** 422.
- **Array/null no corpo:** 422.
- **Content-Type diferente:** 422 `invalid_request`; o contrato fixo usa JSON.
- **Body grande:** 413 do Fastify; não é um sucesso.
- **Erro de banco:** 500 genérico; sem detalhes.
- **Chave em log:** proibido; redigir `x-api-key`.
- **Concorrência entre compra e cancelamento:** F02/F05; a API lê o resultado.
- **Paginação:** não existe; a listagem sempre retorna o conjunto completo.
- **Rate limiting:** fora do escopo.
- **CORS:** fora do escopo; parceiro é server-to-server.

## 9. Harness e testes

- Nenhuma alteração no `compose.yml`, migration ou seed da F01.
- Nenhuma tela.
- `./scripts/up.sh` e `./scripts/down.sh` continuam os oficiais.
- `./scripts/gates.sh` inclui testes de contrato da API, auth, ordem de erros, concorrência e serialização.
- Testes unitários: validação de email/cartão, envelope de erro, serialização.
- Testes de integração: as três rotas, 401, 422/404/409, compra, consulta, `checkedIn`, cancelamento por fixture.
- Teste de concorrência: 30 POSTs simultâneos via API em evento de lotação 5, duas rodadas; 5 × 202 e 25 × 409.
- Teste de gateway: 202 pending, GET depois confirmed/declined; usar escala pequena nos testes automatizados; aceite usa 1.
- Teste de campos exatos: arrays/objetos sem campos extras.
- Teste de `startsAt` ISO e tipos numéricos.
- Nenhum teste depende de cookie/sessão para a API.

## 10. Handoffs

### 10.1 Consome da F01

- P01-SEED: chave de parceiro com hash.
- P01-EVENTS: evento, status, nome, início, preço e lotação.
- P01-AUTH não é usada pela API; a autenticação é por chave.

### 10.2 Consome da F02

- P02-AVAILABILITY: `availableSeats`.
- P02-PURCHASE: motor atômico e erros de domínio.
- P02-TICKETS: leitura por ID/código, status e `checkedIn`.

### 10.3 Provê ao produto

- P03-AUTH: guarda de chave.
- P03-LIST: listagem de eventos à venda.
- P03-BUY: compra de um ingresso.
- P03-TICKET: consulta de ingresso.

A F03 não provê dados para F04/F05; o relacionamento é de leitura de estado compartilhado. XF-09 é coberto no contrato da F05 e no Fluxo do avaliador.

## 11. Riscos e decisões aceitas

| Risco | Mitigação |
|---|---|
| Duplicar o motor de compra | F03 chama o serviço da F02; revisão de código/contrato. |
| Ordem de erro divergir do contrato | Testes de precedência 401 → 422 → 404 → 409. |
| Serialização incluir campos extras | Teste de chaves exatas. |
| `availableSeats` divergir da vitrine | Função única da F02. |
| Chave vazar em log | Redigir `x-api-key`; não logar headers sensíveis. |
| Cancelamento durante compra | F02/F05; a API lê o estado final. |
| `checkedIn` indisponível antes da F04 | Booleano false até o check-in; fixture no contrato. |
| API responder HTML em erro | Error handler JSON no prefixo `/api/partner`. |
| Contrato mudar por conveniência | Campos/status/erros fixos; mudança exige PRD/contrato. |
| Wave 3 sem F04/F05 | Estado compartilhado + fixtures; integração final no Fluxo do avaliador. |

## 12. Critérios de saída da spec

- As três rotas seguem exatamente o contrato fixo.
- A auth por chave ocorre antes de qualquer validação.
- A ordem 422 → 404 → 409 é observável.
- A compra usa o motor da F02, sem duplicação.
- `availableSeats` vem da função única de R05.
- `checkedIn` e estados de cancelamento são lidos do schema compartilhado.
- Nenhuma tela, tabela, coluna ou migration nova é necessária.
- O contrato cobre AC-F03-01 a AC-F03-12, XF-02, XF-03 e o lado F03 de XF-09.
