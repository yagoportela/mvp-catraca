# Plano — F05-event-cancellation

| Campo | Valor |
|---|---|
| Feature | `F05-event-cancellation` |
| Wave | 3 — paralela |
| Spec | `docs/features/F05-event-cancellation/spec.md` |
| Contrato | `docs/features/F05-event-cancellation/contract.md` |
| Depende de | F01, F02 |
| Integra com | F03, F04 |
| Status | Executado; entrega concluída |

## 1. Estratégia

A F05 implementa o cancelamento no domínio da F01 e as transições nos tickets da F02. A ordem é: transação/idempotência, UI, transições, gateway tardio, integrações F02/F03/F04.

Regras:

- Branch `feat/F05-event-cancellation`, mesma base da Wave 3.
- Não importar código de F03/F04; a integração é por estado compartilhado.
- Não duplicar callback/gateway da F02.
- Não criar tabela/coluna/migration.
- Cada etapa termina com verificação executável.
- O contrato C09–C12 (API/check-in/painel) só roda após F03/F04 na `main`.

## 2. Etapas

### Etapa 1 — Baseline F01/F02

**Entrega**

- Confirmar evento/status/página/guard e tickets/status/callback.
- Confirmar schema de `events.cancelled_at` e status de tickets.
- Nenhuma migration nova.

**Verificação**

```bash
./scripts/up.sh
./scripts/gates.sh
docker compose exec -T db psql -U catraca -d catraca -Atc \
  "select status, cancelled_at from events limit 1;"
```

**Critérios:** pré-requisito de toda a F05.

---

### Etapa 2 — Domínio do cancelamento e transações

**Entrega**

- Serviço `cancelEvent(eventId, organizerId)`.
- Lock da linha do evento, transição condicional e idempotência.
- Update único `CASE` dos tickets.
- Testes unitários/integração da máquina de estados.

**Verificação**

```bash
npm test -- --run
# published -> cancelled; draft -> 409; cancelled -> no-op
# pending -> cancelled; confirmed -> refunded; declined/refunded inalterados
# nenhum ticket deletado
```

**Critérios:** AC-F05-01..04, AC-F05-10, R11.

---

### Etapa 3 — Rota, acesso e UI de cancelamento

**Entrega**

- `POST /organizer/events/:id/cancel`.
- Botão de cancelar somente em published/dono, com confirmação.
- 303 para página; 409 draft; 404 alheio; 403/303 papéis.
- Página read-only após cancelar.

**Verificação**

```bash
# A cancela E1 -> 303; SQL status cancelled
# GET page: sem formulário de edição, sem publicar/cancelar
# B -> 404; participante -> 403; visitante -> 303
```

**Critérios:** AC-F05-01, AC-F05-02, AC-F05-12, R13.

---

### Etapa 4 — Transições em massa

**Entrega**

- Cancelar E com tickets confirmed/pending de vitrine e parceiro.
- Em até 10 s: confirmed→refunded, pending→cancelled.
- Check-in histórico preservado; nenhum ticket deletado.
- Teste com ticket checked-in confirmed.

**Verificação**

```bash
PSQL "select status, count(*) from tickets where event_id='<E>' group by status;"
# refunded|cancelled conforme os estados anteriores
```

**Critérios:** AC-F05-04, AC-F05-11; R11.

---

### Etapa 5 — Idempotência e casos de borda

**Entrega**

- Segundo cancelamento no-op.
- Evento draft, sem tickets, evento alheio, evento já cancelado.
- Página read-only e painel coerente.
- Testes de double submit.

**Verificação**

```bash
# segundo POST -> 303/no-op; tickets/receita não mudam
# draft -> 409; nada muda
# evento sem tickets -> cancela; painel zeros
```

**Critérios:** AC-F05-10, AC-F05-01, AC-F05-02.

---

### Etapa 6 — Gateway tardio e corrida

**Entrega**

- Teste com 0003/0004: purchase pending, cancelar, esperar 45 s; status não muda para confirmed/declined.
- Teste de corrida aprovação×cancelamento: final refunded/cancelled, nunca confirmed.
- Revisão do callback condicional da F02.

**Verificação**

```bash
# 0003 pending -> cancel -> 45s -> cancelled
# 0001 + cancel imediato -> após 6s, status in (refunded,cancelled)
# evento cancelado sem confirmed
```

**Critérios:** AC-F05-05, AC-F05-06; XF-07.

---

### Etapa 7 — Vitrine e API após cancelamento

**Entrega**

- Verificar F02: evento ausente da vitrine, detalhe 404, sem compra.
- Verificar F03: evento fora da listagem, compra 404 `event_not_available`, ticket refunded/cancelled.
- Nenhum código novo em F02/F03; estado compartilhado.

**Verificação**

```bash
# vitrine não contém o evento
# GET /api/partner/events não contém o evento
# POST compra -> 404
# GET ticket -> refunded/cancelled
```

**Critérios:** AC-F05-03, AC-F05-09; XF-09 (após F03).

---

### Etapa 8 — Check-in e painel após cancelamento

**Entrega**

- Verificar F04: check-in `Evento cancelado`.
- Painel Confirmados 0, Pendentes 0, Check-ins 0, disponíveis 0, Receita 0, Estornados = refunded.
- Página read-only.

**Verificação**

```bash
# checkin E code -> Evento cancelado
# data-panel-* -> 0/0/0/0/0/refunded
```

**Critérios:** AC-F05-07, AC-F05-08, AC-F05-12; XF-08 (após F04).

---

### Etapa 9 — Gates, contrato e evidências

**Entrega**

- `./scripts/gates.sh` verde.
- Contrato C01–C14 executado (C09–C12 após F03/F04).
- Nenhum relatório produzido; status não `done`.

**Verificação**

```bash
./scripts/down.sh
./scripts/up.sh
./scripts/gates.sh
# executar C01–C14 e salvar evidências
```

**Critérios:** todos os AC-F05 e XF do contrato.

---

### Etapa 10 — Handoff da Wave 3

**Entrega**

- Branch pronta para PR.
- Evidências de domínio + integrações.
- `project-state.json` em `in_progress`/`implemented`, nunca `done` sem relatório.
- Avaliação independente; integração final no Fluxo do avaliador.

**Verificação**

```bash
git status
git log --oneline --max-count=10
# PR aberto; gates verdes; contrato apontado
```

## 3. Testes por camada

| Camada | Cobertura | Quando |
|---|---|---|
| Unitário | máquina de estados, CASE, idempotência | Etapas 2–5. |
| Integração | rota, transições, acesso, read-only | Etapas 3–5. |
| Gateway | tardio, corrida | Etapa 6. |
| Wave 3 | vitrine/API/check-in/painel | Etapas 7–8. |
| Contrato | C01–C14 | Etapa 9 e avaliação. |

## 4. Riscos

| Risco | Mitigação |
|---|---|
| Dois updates de tickets | Um CASE ou lock de linhas. |
| Aprovação tardia | Callback condicional + teste 0003/0004. |
| Compra concorrente | Event row lock; status check. |
| Cancelamento duplicado | Idempotência. |
| Edição após cancelar | F01 já rejeita; UI read-only. |
| API/vitrine com evento | F02/F03 filtram; teste. |
| Check-in/painel antigos | F04 lê estado; teste. |
| Sem F03/F04 na branch | Integração após merges; fixtures. |
| Reembolso real | Fora de escopo; status apenas. |

## 5. Critérios de parada

- Etapas 1–9 concluídas.
- `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh` verdes.
- Contrato C01–C14 com evidências; integrações após F03/F04.
- Nenhuma tabela/coluna/migration nova.
- Feature pronta para avaliação independente, sem `done` no estado.
