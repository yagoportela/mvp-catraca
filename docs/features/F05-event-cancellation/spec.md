# Spec — F05-event-cancellation

| Campo | Valor |
|---|---|
| Feature | `F05-event-cancellation` |
| Wave | 3 — paralela |
| Regras donas | R11 |
| Regras observadas | R02, R05, R10, R12, R13 |
| Fonte de produto | `docs/brief.md` |
| PRD | `docs/prd.md` §5.5, §6, §7, §8.1–8.5 |
| Depende de | F01 — foundation-events; F02 — purchase-gateway |
| Integra com | F03 — partner-api; F04 — checkin-dashboard (estado compartilhado) |
| Specs relacionadas | `docs/features/F01-foundation-events/spec.md`, `docs/features/F02-purchase-gateway/spec.md` |
| Contrato | `docs/features/F05-event-cancellation/contract.md` |
| Plano | `docs/features/F05-event-cancellation/plan.md` |
| Status | Implementado e avaliado |

## 1. Objetivo e fronteira

A F05 implementa o cancelamento irreversível de evento publicado e todas as transições de ingresso de R11:

- ação de cancelamento na página de gestão, exclusiva do organizador dono;
- evento `published` → `cancelled`;
- ingressos `confirmed` → `refunded`;
- ingressos `pending` → `cancelled`;
- remoção da vitrine e da API de parceiros;
- bloqueio de respostas tardias do gateway;
- página read-only e painel zerado/estornado;
- check-in de evento cancelado com `Evento cancelado`.

A F05 **não implementa**:

- compra, gateway ou contagem de vagas — F02;
- rotas `/api/partner/*` — F03;
- check-in e painel — F04; a F05 apenas produz o estado que eles leem;
- edição/republicação;
- cancelamento de rascunho;
- exclusão física de evento ou ingressos;
- reembolso financeiro real, e-mail ou notificação.

A F05 usa o schema da F01/F02. Não cria tabela, coluna ou migration.

## 2. Decisões de arquitetura

| Decisão | Escolha |
|---|---|
| Rota | `POST /organizer/events/:id/cancel`, exclusiva do organizador dono. |
| Estado do evento | `events.status = 'cancelled'`, `events.cancelled_at = now()`. |
| Transição do evento | Condicional `WHERE id=$1 AND organizer_id=$2 AND status='published'`. |
| Lock | Linha do evento com `SELECT ... FOR UPDATE` antes da transição; compras e edições serializam. |
| Tickets | Um único `UPDATE ... CASE` para `pending`/`confirmed`, evitando a corrida de dois updates. |
| Callback tardio | O callback da F02 é condicional `WHERE status='pending'`; a F05 não o reescreve. |
| Irreversibilidade | `cancelled` é terminal; F01 rejeita edição/publicação; a UI fica read-only. |
| Idempotência | Segundo cancelamento de evento já cancelado é no-op; não altera tickets/receita. |
| UI | Botão com confirmação; depois do cancelamento, página sem edição/publicação/cancelamento. |
| API/vitrine | F03/F02 filtram `published`; a F05 só grava o estado. |
| Check-in/painel | F04 lê `events.status`/`tickets.status`; a F05 não importa código da F04. |
| Schema | Nenhuma tabela/coluna/migration nova. |
| Tempo | Transação imediata; a transição deve estar concluída em até 10 s. |

### 2.1 Wave 3 e integração

A F05 pode ser implementada com F01/F02. F03 e F04 são branches paralelas: a F05 não importa código delas, mas o contrato de integração C09–C12 só pode ser executado depois que F03/F04 estiverem na `main`. A F05 grava o estado compartilhado; F03/F04 apenas o leem.

## 3. Máquina de estados

### 3.1 Evento

```text
draft ──x──> cancelled        (R11 só permite cancelar published)
published ──> cancelled       (terminal)
cancelled ──x──> published    (irreversível)
cancelled ──x──> draft
```

- `draft` não é cancelável.
- `published` é o único ponto de entrada.
- `cancelled` não pode editar, republicar, reabrir ou vender.
- Cancelar novamente um evento `cancelled` é no-op.

### 3.2 Ingresso

```text
pending ──> cancelled     (evento cancelado)
confirmed ──> refunded    (evento cancelado)
declined / cancelled / refunded: inalterados
```

- O status `checkedIn` não existe; `checked_in_at` pode permanecer preenchido em um `confirmed` que vira `refunded`.
- O ingresso `refunded` não ocupa vaga nem entra em receita.
- O ingresso `cancelled` não ocupa vaga.
- Nenhum ingresso é deletado.

## 4. Algoritmo de cancelamento

1. Exigir sessão de organizador dono. Evento inexistente/de outro organizador → 404; participante → 403; visitante → 303.
2. Abrir transação.
3. `SELECT id, status, capacity FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE`.
4. Sem linha → rollback e 404.
5. Status `draft` → rollback e 409 `Evento não publicado`.
6. Status `cancelled` → rollback e 303 para a página (`already`), sem tocar em tickets.
7. Status `published`:
   - `UPDATE events SET status='cancelled', cancelled_at=now() WHERE id=$1 AND status='published'`.
   - `UPDATE tickets` com `CASE`:
     - `confirmed` → `refunded`;
     - `pending` → `cancelled`;
     - outros status permanecem.
8. Commit.
9. Redirecionar 303 para `/organizer/events/:id?cancelled=1`.
10. A página renderiza read-only, painel atualizado e mensagem de cancelamento.

### 4.1 SQL canônico das transições

```sql
UPDATE tickets
SET status = CASE
  WHEN status = 'confirmed' THEN 'refunded'
  WHEN status = 'pending'   THEN 'cancelled'
END
WHERE event_id = $1
  AND status IN ('pending', 'confirmed');
```

O update único é deliberado. Dois updates separados podem deixar um `confirmed` criado por uma aprovação concorrente entre “confirmados → estornados” e “pendentes → cancelados”. Alternativa aceitável: travar as linhas com `FOR UPDATE` antes de dois updates condicionais.

### 4.2 Corridas

- **Compra vs cancelamento:** a compra e o cancelamento disputam a linha do evento. Se a compra ganhar, o ingresso `pending` é inserido e o cancelamento o transiciona; se o cancelamento ganhar, a compra vê `cancelled` e não vende.
- **Aprovação vs cancelamento:** o callback e o cancelamento disputam a linha do ticket. O update `CASE` reavalia a linha após o lock; o resultado final é `refunded`/`cancelled`, nunca `confirmed` em evento cancelado.
- **Recusa vs cancelamento:** se a recusa ganhar, o ticket fica `declined` e não é tocado; se o cancelamento ganhar, vira `cancelled` e o callback tardio é no-op.
- **Callback tardio:** `UPDATE ... WHERE id=$1 AND status='pending'` afeta 0 linhas; status terminal preservado.

## 5. Callback tardio e F02

A F02 implementa o callback condicional:

```sql
UPDATE tickets SET status = $1 WHERE id = $2 AND status = 'pending';
```

A F05 garante e testa que:

- um ingresso `pending` que já virou `cancelled` não volta a `confirmed`/`declined`;
- um ingresso `confirmed` que virou `refunded` não é sobrescrito;
- cartões lentos `0003`/`0004`, respondidos 30–40 s depois, não mudam o status;
- o evento cancelado continua sem ingressos confirmados.

A F05 não cria um segundo callback nem um segundo motor de gateway.

## 6. UI e operação

### 6.1 Página de gestão

- Botão “Cancelar evento” visível apenas para evento `published` e organizador dono.
- Confirmação explícita antes do POST.
- Após cancelar:
  - status `cancelado`;
  - página read-only;
  - sem formulário de edição, botão de publicação ou cancelamento;
  - dados do evento e painel continuam visíveis ao dono;
  - check-in exibe `Evento cancelado` (F04);
  - painel: Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00, Estornados = refunded (F04).
- Evento `draft`: sem botão de cancelamento; a rota responde 409.
- Evento `cancelled`: botão ausente; POST direto é no-op/303.

### 6.2 Vitrine e API

- F02 remove o evento da vitrine e o detalhe público retorna 404.
- F03 remove o evento de `GET /api/partner/events` e a compra retorna 404 `event_not_available`.
- F03 consulta ingressos existentes e reflete `refunded`/`cancelled`.
- Nenhuma dessas features precisa de código novo para a F05; elas já filtram/leem o estado.

## 7. Endpoints e telas

A F05 não cria tela isolada; usa a página de gestão da F01.

| Método | Rota | Acesso | Sucesso | Erros |
|---|---|---|---|---|
| GET | `/organizer/events/:id` | organizador dono | 200; botão de cancelar se published; read-only se cancelled | 303 login; 403 participante; 404 inexistente/outro dono |
| POST | `/organizer/events/:id/cancel` | organizador dono | 303 página com `cancelled=1` ou `already` | 303 login; 403 participante; 404 inexistente/outro dono; 409 draft; 500 |

O POST não recebe corpo obrigatório; a confirmação é da UI. Um segundo POST de um evento já cancelado não altera nada.

## 8. Tratamento de erros e edge cases

| Situação | Resposta/efeito |
|---|---|
| Cancelar publicado | 303; evento cancelled; tickets transicionados. |
| Cancelar draft | 409 `Evento não publicado`; nada muda. |
| Cancelar já cancelado | 303/no-op; nenhum ticket/receita muda. |
| Cancelar evento alheio/inexistente | 404; sem dados; nenhuma alteração. |
| Participante/visitante | 403/303; sem dados; nenhuma alteração. |
| Evento sem tickets | Cancela; painel zeros; nada a transicionar. |
| Tickets pending/confirmed | Cancelled/refunded em até 10 s. |
| Ticket declined/cancelled/refunded | Inalterado. |
| Ticket confirmed com check-in | Vira refunded; check-in histórico permanece. |
| Compra durante cancelamento | Serializa pelo event row lock; nunca overbook/confirmado após cancelado. |
| Aprovação durante cancelamento | Resultado final refunded ou cancelled, nunca confirmed. |
| Callback 0003/0004 tardio | No-op; status terminal preservado. |
| Loja/API após cancelamento | Evento ausente; compra 404; tickets refunded/cancelled. |
| Check-in após cancelamento | `Evento cancelado` (F04). |
| Painel após cancelamento | Zeros + Estornados (F04). |
| Edição/publicação após cancelamento | F01 rejeita; UI read-only. |
| Refresh/double submit do cancelamento | Idempotente; sem transição duplicada. |
| DB indisponível | 500 genérico; transação revertida. |
| Evento cancelado com tickets pendentes | Todos cancelled; nenhum confirmed. |

## 9. Integração e handoffs

### 9.1 Consome da F01

- P01-EVENTS: evento, status, página de gestão.
- P01-ACCESS: dono, 403/404/303.
- P01-DB: schema.

### 9.2 Consome da F02

- P02-TICKETS: status e tickets existentes.
- P02-GATEWAY: callback condicional.
- P02-AVAILABILITY: disponibilidade zero no cancelado.

### 9.3 Provê

- P05-CANCEL: ação e evento cancelled.
- P05-TRANSITIONS: confirmed→refunded, pending→cancelled.
- P05-GUARD: garantia de que callbacks tardios não mudam status terminal.
- P05-UI: confirmação, read-only e estado visual.

### 9.4 F03/F04

- F03 lê evento/ticket; XF-09 é a integração de cancelamento com a API.
- F04 lê evento/ticket; XF-08 é check-in/painel de cancelado.
- A F05 não importa código de F03/F04; o contrato de integração é executado após os merges da Wave 3.

## 10. Testes

- Unitários: máquina de estados, SQL/CASE, idempotência, guards.
- Integração: cancelamento publicado/draft, transições, acesso, evento sem tickets.
- Gateway: pending/confirmed, callback tardio 0003/0004, corrida aprovação×cancelamento.
- Canais: parceiro e vitrine.
- Integração Wave 3: vitrine/API (F02/F03), check-in/painel (F04).
- Concorrência: 30 compras e cancelamento concorrente; sem confirmed após cancelado.
- Gates: `./scripts/gates.sh` inclui a suíte.
- Nenhuma migration/tabela nova; nenhum código de F03/F04 importado.

## 11. Riscos e decisões aceitas

| Risco | Mitigação |
|---|---|
| Corrida de dois updates de ticket | Um único `CASE` ou lock de linhas. |
| Aprovação tardia | Callback condicional F02 + teste. |
| Compra após cancelamento | Event row lock + status check. |
| Cancelamento duplicado | Idempotente; sem transição duplicada. |
| Edição após cancelamento | F01 já rejeita; UI read-only. |
| API/vitrine mostrando cancelado | F02/F03 filtram published; teste de integração. |
| Check-in/painel com números antigos | F04 lê schema; teste após F04. |
| Reembolso real | Fora de escopo; apenas status. |
| Sem F03/F04 na branch | Testes de integração após merges; fixtures para estado. |
| Notificação | Fora de escopo. |

## 12. Critérios de saída da spec

- Cancelamento só de publicado, irreversível e idempotente.
- Transições exatas pending→cancelled e confirmed→refunded em até 10 s.
- Callback tardio no-op; corrida nunca termina em confirmed.
- Vitrine/API/check-in/painel refletem o estado compartilhado.
- Nenhuma tabela/coluna/migration nova.
- O contrato cobre AC-F05-01..12, XF-06, XF-07, XF-08 e XF-09.
