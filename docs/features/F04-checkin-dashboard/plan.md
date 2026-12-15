# Plano — F04-checkin-dashboard

| Campo | Valor |
|---|---|
| Feature | `F04-checkin-dashboard` |
| Wave | 3 — paralela |
| Spec | `docs/features/F04-checkin-dashboard/spec.md` |
| Contrato | `docs/features/F04-checkin-dashboard/contract.md` |
| Depende de | F01, F02 |
| Status | Executado; entrega concluída |

## 1. Estratégia

A F04 adiciona duas seções à página de gestão da F01, lendo tickets da F02. A ordem é: domínio do check-in (mensagens exatas), atomicidade, UI, painel, casos de cancelamento e concorrência.

Regras:

- Branch `feat/F04-checkin-dashboard`, mesma base da Wave 3.
- Não importar código de F05; ler apenas estado compartilhado.
- Não criar compra, API de parceiros ou transições de status.
- Não adicionar tabela/coluna/migration.
- Cada etapa termina com verificação executável.
- Strings de R10 são exatas.

## 2. Etapas

### Etapa 1 — Baseline F01/F02

**Entrega**

- Confirmar F01 e F02 na base da Wave 3.
- Confirmar página `/organizer/events/:id`, guard de dono, `tickets.status`, `checked_in_at`, `price_paid_cents` e disponibilidade.
- Nenhuma migration nova.

**Verificação**

```bash
./scripts/up.sh
./scripts/gates.sh
docker compose exec -T db psql -U catraca -d catraca -Atc \
  "select column_name from information_schema.columns where table_name='tickets' order by ordinal_position"
```

**Critérios:** pré-requisito de toda a F04.

---

### Etapa 2 — Domínio do check-in e ordem R10

**Entrega**

- Função que recebe evento + código e retorna uma das cinco situações.
- Lookup escopado por `event_id` e `code`.
- Ordem: inválido → cancelado → não confirmado → já utilizado → liberado.
- Testes unitários de todas as combinações.

**Verificação**

```bash
npm test -- --run
# código de outro evento -> Ingresso inválido para este evento
# evento cancelado -> Evento cancelado
# pending/declined/cancelled/refunded -> Ingresso não confirmado
# confirmed com checked_in_at -> Ingresso já utilizado
# confirmed sem checked_in_at -> Entrada liberada
```

**Critérios:** AC-F04-02..07, R10.

---

### Etapa 3 — Check-in atômico e serialização com cancelamento

**Entrega**

- Transação com lookup, `FOR SHARE` no evento, validações e update condicional.
- `UPDATE ... WHERE status='confirmed' AND checked_in_at IS NULL`.
- Reavaliação quando `rowCount=0`.
- Teste de concorrência e fixture de evento cancelado.

**Verificação**

```bash
npm test -- --run
# duas tentativas simultâneas: uma libera, a outra já utilizado
# checked_in_at preenchido uma única vez
# evento cancelado: Evento cancelado, sem update
```

**Critérios:** AC-F04-03, AC-F04-06, AC-F04-08; R10/R11 (leitura).

---

### Etapa 4 — UI de check-in e mensagens

**Entrega**

- Formulário `POST /organizer/events/:id/check-in` com campo `code`.
- Renderização da página com a mensagem exata.
- Em evento cancelado, esconder o formulário e mostrar `Evento cancelado`; POST direto continua retornando a mensagem.
- Acesso por dono; 404/403/303.

**Verificação**

```bash
# A: POST código válido -> 200 + Entrada liberada
# A: repetir -> 200 + Ingresso já utilizado
# B: 404; participante 403; visitante 303
```

**Critérios:** AC-F04-01..07, R13; lado F04 de XF-04.

---

### Etapa 5 — Agregação do painel

**Entrega**

- Consulta agregada por evento:
  - confirmados, pendentes, check-ins, receita e estornados;
  - disponibilidade por R05.
- Receita com `SUM(price_paid_cents)` apenas de confirmed.
- Evento cancelado: zeros e refunded.
- Testes com fixtures de todos os status e parceiro.

**Verificação**

```bash
npm test -- --run
# confirmados inclui checked-in; check-ins é subconjunto confirmado
# pendentes separados; refunded não entra na receita
# disponível = capacidade - pending - confirmed
```

**Critérios:** AC-F04-09, AC-F04-10, AC-F04-11, AC-F04-12; R12.

---

### Etapa 6 — UI do painel

**Entrega**

- Seção de painel na página da F01.
- Rótulos `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`.
- Data attributes `data-panel-*`.
- Receita em BRL e centavos no atributo.
- Atualização no reload após check-in.

**Verificação**

```bash
curl -sS -b /tmp/f04-a.jar http://localhost:3000/organizer/events/<E1> -o /tmp/f04-e1.html
grep 'data-panel-confirmed' /tmp/f04-e1.html
grep 'data-panel-revenue-cents' /tmp/f04-e1.html
```

**Critérios:** AC-F04-09..12.

---

### Etapa 7 — Evento cancelado e estados de borda

**Entrega**

- Fixture de evento cancelado + tickets refunded/pending.
- Página read-only, mensagem de cancelamento, painel zerado/refunded.
- Testes de código inválido em evento cancelado, código de outro evento, ingresso não confirmado e já utilizado.
- Sem alteração de status no check-in.

**Verificação**

```bash
# evento cancelado: GET painel 0/0/0/0/0/refunded
# POST check-in -> Evento cancelado
# código inválido -> Ingresso inválido para este evento (ordem 1)
```

**Critérios:** AC-F04-03, AC-F04-12; lado F04 de XF-08.

---

### Etapa 8 — Concorrência de check-in

**Entrega**

- Teste com N requisições simultâneas no mesmo código.
- Exatamente uma `Entrada liberada`; as demais `Ingresso já utilizado`.
- `checked_in_at` preenchido uma vez; status continua confirmed.

**Verificação**

```bash
# 10 POSTs simultâneos no mesmo código
# grep Entrada liberada -> 1 arquivo
# grep Ingresso já utilizado -> 9 arquivos
# SQL: count(checked_in_at) = 1
```

**Critérios:** AC-F04-08, R10.

---

### Etapa 9 — Gates, contrato e evidências

**Entrega**

- `./scripts/gates.sh` verde com a suíte da F04.
- Contrato C01–C17 executado em ambiente F01+F02.
- Nenhum relatório produzido; status não `done`.

**Verificação**

```bash
./scripts/down.sh
./scripts/up.sh
./scripts/gates.sh
# executar C01–C17 e salvar evidências
```

**Critérios:** todos os AC-F04 e XF do contrato.

---

### Etapa 10 — Handoff da Wave 3

**Entrega**

- Branch pronta para PR.
- Evidências anexadas.
- `project-state.json` em `in_progress`/`implemented`, nunca `done` sem relatório.
- Avaliação independente.
- XF-08 completo só após F05; XF-04/XF-05 já verificáveis.

**Verificação**

```bash
git status
git log --oneline --max-count=10
# PR aberto; gates verdes; contrato apontado
```

## 3. Testes por camada

| Camada | Cobertura | Quando |
|---|---|---|
| Unitário | ordem R10, mensagens, agregação, receita | Etapas 2–5. |
| Integração | GET/POST, acesso, painel, cancelado | Etapas 4–7. |
| Concorrência | check-in simultâneo | Etapa 8. |
| Contrato | C01–C17, curl/SQL/HTML | Etapa 9 e avaliação. |
| Regressão | Fluxo do avaliador na `main` | Após merge. |

## 4. Riscos

| Risco | Mitigação |
|---|---|
| Mensagem/ordem divergente | Testes de precedência e strings exatas. |
| Double check-in | Update condicional + transação. |
| Check-in após cancelamento | `FOR SHARE` no evento; F05 serializa. |
| Receita somar refunded | `SUM` só confirmed. |
| Receita usar preço atual | `price_paid_cents`. |
| Painel divergente | Uma agregação/derivação única. |
| Evento alheio visível | Guard + 404 sem dados. |
| Check-in virar status | Só `checked_in_at`. |
| Canceled panel | Estado lido do banco; fixture/ F05. |
| Sem F05 na wave | Ler estado e testar com fixture; integração final no Fluxo do avaliador. |

## 5. Critérios de parada

- Etapas 1–9 concluídas.
- `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh` verdes.
- Contrato C01–C17 com evidências.
- Nenhuma compra/API/cancelamento adicionado.
- Feature pronta para avaliação independente, sem `done` no estado.
