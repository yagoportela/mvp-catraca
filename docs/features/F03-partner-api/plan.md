# Plano — F03-partner-api

| Campo | Valor |
|---|---|
| Feature | `F03-partner-api` |
| Wave | 3 — paralela |
| Spec | `docs/features/F03-partner-api/spec.md` |
| Contrato | `docs/features/F03-partner-api/contract.md` |
| Depende de | F01, F02 |
| Status | Executado; entrega concluída |

## 1. Estratégia

A F03 é um adaptador HTTP sobre contratos já existentes. O trabalho começa validando que F01 e F02 estão congeladas; depois implementa auth, leitura, compra e consulta na ordem do contrato. Não há tela, migration ou regra de negócio nova.

Regras:

- Branch `feat/F03-partner-api`, parte da mesma `main` da Wave 3.
- Não importar código de F04/F05; ler apenas `events.status`, `tickets.status` e `tickets.checked_in_at`.
- Não duplicar contagem de vagas, compra ou status.
- O prefixo `/api/partner` sempre responde JSON.
- Cada etapa termina com `curl`/teste verificável.
- O contrato fixo não muda por conveniência de implementação.

## 2. Etapas

### Etapa 1 — Baseline F01/F02

**Entrega**

- Confirmar F01 e F02 na `main` (ou base da Wave 3).
- Confirmar `partner_api_keys` com label `seed`, serviço de compra, disponibilidade e leitura de tickets.
- Confirmar que a F03 não precisa de schema novo.

**Verificação**

```bash
./scripts/up.sh
./scripts/gates.sh
docker compose exec -T db psql -U catraca -d catraca -Atc \
  "select label, length(key_hash) from partner_api_keys where label='seed';"
# seed|64
```

**Critérios:** pré-requisito de toda a F03.

---

### Etapa 2 — Guard de chave e error handler JSON

**Entrega**

- Middleware/guard `X-Api-Key` no prefixo `/api/partner`.
- Hash SHA-256 da chave recebida comparado com `partner_api_keys.key_hash`.
- 401 `{"error":"unauthorized"}` antes de parse.
- Error handler do prefixo retornando JSON, inclusive 404/500.
- Redação de `x-api-key` nos logs.

**Verificação**

```bash
curl -sS -o /tmp/f03-401.json -w '%{http_code}\n' \
  http://localhost:3000/api/partner/events                 # 401
cat /tmp/f03-401.json                                      # {"error":"unauthorized"}

curl -sS -H 'X-Api-Key: chave-errada' \
  -o /dev/null -w '%{http_code}\n' \
  http://localhost:3000/api/partner/events                 # 401
```

**Critérios:** AC-F03-01.

---

### Etapa 3 — `GET /api/partner/events`

**Entrega**

- Consulta de eventos publicados e não cancelados.
- `availableSeats` calculado pela F02.
- Serialização exata `id`, `name`, `startsAt`, `priceCents`, `availableSeats`.
- Array vazio 200; sold out com 0.
- Sem `venue`, `status` ou dados internos.

**Verificação**

```bash
curl -sS -H "X-Api-Key: catraca-partner-key" \
  http://localhost:3000/api/partner/events | node -e \
  'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=JSON.parse(s);console.log(a.length,a[0]&&Object.keys(a[0]).join(","))})'
```

**Critérios:** AC-F03-02, R02, R05; XF-02.

---

### Etapa 4 — `POST /api/partner/events/{eventId}/purchases`

**Entrega**

- Parse JSON e validação de `buyerEmail`/`cardNumber`.
- Ordem 401 → 422 → 404 → 409.
- Chamada ao serviço `purchaseTicket` da F02 com `buyerEmail`.
- `202` com `ticketId`, `code`, `status: pending`.
- Tradução de `invalid_card`/`event_not_available`/`sold_out`.
- Nenhuma conta de participante.

**Verificação**

```bash
curl -sS -o /tmp/f03-buy.json -w '%{http_code}\n' \
  -X POST http://localhost:3000/api/partner/events/<E1>/purchases \
  -H "X-Api-Key: catraca-partner-key" \
  -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}'
# 202; JSON com ticketId, code, status=pending
```

**Critérios:** AC-F03-03, AC-F03-04, AC-F03-06, AC-F03-10, R06–R08; XF-03.

---

### Etapa 5 — Leitura de ingresso

**Entrega**

- `GET /api/partner/tickets/{ticketId}`.
- Busca de qualquer canal (vitrine/parceiro).
- Serialização `ticketId`, `code`, `eventId`, `status`, `checkedIn`.
- 404 `ticket_not_found`.
- `checkedIn` derivado de `checked_in_at`.

**Verificação**

```bash
curl -sS -H "X-Api-Key: catraca-partner-key" \
  http://localhost:3000/api/partner/tickets/<T1>
# 200 JSON com exatamente os cinco campos
```

**Critérios:** AC-F03-05, AC-F03-12; XF-03.

---

### Etapa 6 — Validação de corpo e precedência

**Entrega**

- Testes das combinações de erro:
  - sem chave + corpo inválido → 401;
  - corpo inválido + evento inexistente → 422;
  - evento rascunho + corpo válido → 404;
  - evento publicado lotado + corpo válido → 409;
  - evento inexistente + corpo válido → 404.
- JSON malformado, array/null, email malformado, cartão com 15/17 dígitos e não string.
- Envelopes exatos.

**Verificação**

```bash
# matriz de status: 401, 422, 404, 409 nas combinações do contrato
# nenhuma requisição inválida cria ticket
```

**Critérios:** AC-F03-01, AC-F03-04, AC-F03-10.

---

### Etapa 7 — Campos exatos e tipos

**Entrega**

- Teste de chaves exatas:
  - lista: `id`, `name`, `startsAt`, `priceCents`, `availableSeats`;
  - compra: `ticketId`, `code`, `status`;
  - ticket: `ticketId`, `code`, `eventId`, `status`, `checkedIn`.
- `startsAt` ISO 8601, `priceCents`/`availableSeats` inteiros, `checkedIn` booleano.
- Content-Type JSON.
- Sem campos internos.

**Verificação**

```bash
# Node/JSON: comparar Object.keys().sort() com o esperado
```

**Critérios:** AC-F03-12.

---

### Etapa 8 — Concorrência e canais

**Entrega**

- Rajada de 30 POSTs na API em evento de lotação 5, duas rodadas.
- Exatamente 5 × 202 e 25 × 409.
- Após 6 s, 5 confirmados; disponibilidade 0.
- Compras de parceiro contam na disponibilidade e não aparecem em “Meus ingressos”.
- Consulta de ticket de ambos os canais.

**Verificação**

```bash
# saída: 5 202 / 25 409
# SQL: 5 confirmed no evento
# GET /api/partner/events: availableSeats=0
```

**Critérios:** AC-F03-08, AC-F03-09, R07; XF-03.

---

### Etapa 9 — Cancelamento e check-in por estado compartilhado

**Entrega**

- Fixture de evento cancelado: lista exclui, compra 404, ticket existente `cancelled`/`refunded`.
- Fixture de `checked_in_at`: GET retorna `checkedIn: true`.
- Nenhum código de F05/F04 importado; apenas leitura do schema.

**Verificação**

```bash
# SQL: evento status cancelled
# GET /api/partner/events não contém o evento
# POST compra -> 404 event_not_available
# GET ticket -> refunded/cancelled
# SQL: checked_in_at=now(); GET ticket -> checkedIn=true
```

**Critérios:** AC-F03-09, AC-F03-05; lado F03 de XF-09.

---

### Etapa 10 — Gates e contrato

**Entrega**

- `./scripts/gates.sh` verde, com testes da F03.
- Contrato C01–C21 executado em ambiente F01+F02.
- README com a chave de parceiro e o endereço da API.
- Nenhum relatório produzido; status não `done`.

**Verificação**

```bash
./scripts/down.sh
./scripts/up.sh
./scripts/gates.sh
# executar C01–C21 e salvar evidências
```

**Critérios:** todos os AC-F03 e XF do contrato.

---

### Etapa 11 — Handoff da Wave 3

**Entrega**

- Branch pronta para PR.
- Evidências anexadas ao PR.
- `project-state.json` em `in_progress`/`implemented`, nunca `done` sem relatório.
- Avaliação independente em contexto separado.
- XF-09 completo só após F05; check-in/painel completo após F04.

**Verificação**

```bash
git status
git log --oneline --max-count=10
# PR aberto; gates verdes; contrato apontado
```

## 3. Testes por camada

| Camada | Cobertura | Quando |
|---|---|---|
| Unitário | email/cartão, JSON, serialização, erro | Etapas 2–7. |
| Integração | auth, três rotas, ordem de erros, compra, consulta | Etapas 2–9. |
| Concorrência | 30/5 em duas rodadas | Etapa 8. |
| Contrato | C01–C21, curl/SQL/JSON | Etapa 10 e avaliação. |
| Regressão | Fluxo do avaliador na `main` | Após merge. |

## 4. Riscos

| Risco | Mitigação |
|---|---|
| Duplicar compra/estoque | Adaptador chama F02; revisão de imports e contrato. |
| Ordem de erro errada | Matriz 401/422/404/409. |
| Campo extra no JSON | Teste de chaves exatas. |
| 401 depois do parse | Guard antes do body parser/handler da rota. |
| Chave em log | Redigir header. |
| HTML em erro | Error handler JSON no prefixo. |
| `availableSeats` divergente | Função única F02. |
| Cancelamento/check-in antes de F04/F05 | Fixtures de estado; integração final no Fluxo do avaliador. |
| Concorrência | Teste 30/5 duas vezes. |
| Contrato mudar | PRD/contrato antes de código. |

## 5. Critérios de parada

- Etapas 1–10 concluídas.
- `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh` verdes.
- Contrato C01–C21 com evidências; 5/25 em duas rodadas.
- Nenhuma rota/tela/migration fora do contrato.
- Feature pronta para avaliação independente, sem `done` no estado.
