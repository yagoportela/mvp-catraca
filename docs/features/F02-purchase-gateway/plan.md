# Plano — F02-purchase-gateway

| Campo | Valor |
|---|---|
| Feature | `F02-purchase-gateway` |
| Wave | 2 — sequencial |
| Spec | `docs/features/F02-purchase-gateway/spec.md` |
| Contrato | `docs/features/F02-purchase-gateway/contract.md` |
| Depende de | F01-foundation-events |
| Status | Executado; entrega concluída |

## 1. Estratégia

A F02 será implementada sobre a F01 já integrada e avaliada. O schema de `tickets` e as rotas de evento/auth já existem; a F02 adiciona o motor de compra, o gateway, a vitrine e “Meus ingressos”.

Ordem:

1. confirmar a base F01 e o schema;
2. construir a disponibilidade e o motor de compra antes da UI;
3. construir o gateway assíncrono antes da vitrine;
4. expor vitrine/compra/Meus ingressos;
5. provar concorrência, preço, esgotado e estados do gateway;
6. rodar gates e contrato.

Regras:

- Branch `feat/F02-purchase-gateway`.
- Não criar rotas `/api/partner/*`; isso é F03.
- Não criar check-in, painel ou transição de cancelamento; F04/F05.
- Não duplicar a contagem de vagas: uma única função para vitrine, compra e futura API.
- Não adicionar tabela/coluna nova sem necessidade; o schema da F01 é a base.
- Cada etapa termina com verificação executável.
- Testes rápidos podem usar `GATEWAY_DELAY_SCALE` pequeno; o contrato de aceite usa 1.

## 2. Etapas

### Etapa 1 — Baseline da F01

**Entrega**

- Confirmar que F01 está na `main` (ou branch base), com migrations, seed, auth e eventos.
- Confirmar a tabela `tickets` e as colunas `code`, `status`, `price_paid_cents`, `checked_in_at`.
- Nenhuma migration nova.

**Verificação**

```bash
./scripts/up.sh
./scripts/gates.sh
docker compose exec -T db psql -U catraca -d catraca -Atc \
  "select column_name from information_schema.columns where table_name='tickets' order by ordinal_position"
```

**Critérios:** pré-requisito de toda a F02.

---

### Etapa 2 — Disponibilidade e consultas de leitura

**Entrega**

- Função única `availableSeats(eventId)` / query agregada.
- Contagem `pending + confirmed`; zero para cancelado; nunca negativa.
- Consulta de eventos publicados para a vitrine, com disponibilidade.
- Testes unitários/integração da contagem.

**Verificação**

```bash
npm test -- --run
# com 0, 1, 2, 3 ingressos pending/confirmed, disponibilidade cai na proporção
# declined/cancelled/refunded não contam
# evento cancelado -> 0
```

**Critérios:** AC-F02-03, AC-F02-04; base de R05.

---

### Etapa 3 — Cartão, resultado e delay do gateway

**Entrega**

- Parser `^\d{16}$`.
- Mapeamento final → approved/declined.
- Faixas 2–5 s / 30–40 s e `GATEWAY_DELAY_SCALE` com default 1.
- Função pura de decisão, sem banco.
- Testes de todos os finais e da escala.

**Verificação**

```bash
npm test -- --run
# 0001 approved fast; 0002 declined fast; 0003 approved slow; 0004 declined slow
# outros declined fast; cartão inválido rejeitado
# scale=1 respeita as faixas; scale menor reduz
```

**Critérios:** AC-F02-07, AC-F02-08, AC-F02-09, AC-F02-10.

---

### Etapa 4 — IDs, códigos e snapshot de preço

**Entrega**

- Gerador de `tkt_...` e código de 8 caracteres.
- Tratamento de colisão de código.
- Função de compra que lê `events.price_cents` e grava `tickets.price_paid_cents`.
- Testes de formato e unicidade.

**Verificação**

```bash
npm test -- --run
# código com 8 caracteres A-Z0-9; dois tickets não repetem código
# price_paid_cents = preço do evento no momento da compra
```

**Critérios:** AC-F02-11, AC-F02-13, R09.

---

### Etapa 5 — Motor de compra transacional

**Entrega**

- `purchaseTicket` com `BEGIN`, `SELECT ... FOR UPDATE`, contagem, insert e commit.
- Erros de domínio `invalid_card`, `event_not_available`, `sold_out`.
- Compra de um ingresso por chamada, status `pending`, resposta imediata.
- Testes de integração com banco.

**Verificação**

```bash
npm test -- --run
# capacidade 1: primeira compra aceita, segunda sold_out
# evento draft/cancelado -> event_not_available
# cartão inválido -> invalid_card sem ticket
# ticket criado pending e ocupa vaga
```

**Critérios:** AC-F02-02, AC-F02-05, AC-F02-14, R06–R08.

---

### Etapa 6 — Gateway assíncrono e callback condicional

**Entrega**

- Agendamento após commit com timer.
- Callback `UPDATE ... WHERE id=$1 AND status='pending'`.
- Aprovação, recusa, liberação de vaga e no-op em status terminal.
- Testes com fake timers/escala pequena.

**Verificação**

```bash
npm test -- --run
# 0001 -> confirmed; 0002 -> declined; vaga liberada
# 0003/0004 pendentes até o delay; depois confirmed/declined
# status cancelled/refunded não é sobrescrito pelo callback
```

**Critérios:** AC-F02-01, AC-F02-07, AC-F02-08, AC-F02-12, AC-F02-15.

---

### Etapa 7 — Vitrine pública

**Entrega**

- Home `/` substitui o placeholder da F01.
- Cards de eventos publicados com `data-event-id` e `data-available-seats`.
- Detalhe `/events/:id` com formulário/CTA de compra.
- `Ingressos esgotados` quando disponibilidade 0.
- Rascunho/cancelado ausentes; 404 no detalhe indisponível.

**Verificação**

```bash
curl -sS http://localhost:3000/ | grep 'data-event-id'
curl -sS http://localhost:3000/events/<E1> -o /tmp/e1.html
grep 'data-available-seats' /tmp/e1.html
```

**Critérios:** AC-F02-04, R02, R05, R07.

---

### Etapa 8 — Compra do participante

**Entrega**

- `POST /events/:id/purchase` com sessão de participante.
- Validação de cartão e mensagens.
- 303 para `/tickets?purchased=...`; 409 esgotado; 404 indisponível; 303 login; 403 organizador.
- Ingresso pendente visível imediatamente.

**Verificação**

```bash
# participante com 0001 -> 303 /tickets...
# visitante -> 303 login
# organizador -> 403
# cartão 123 -> 422; esgotado -> 409 com "Ingressos esgotados"
```

**Critérios:** AC-F02-02, AC-F02-10, AC-F02-14, R06–R08.

---

### Etapa 9 — “Meus ingressos”

**Entrega**

- `GET /tickets` para participante.
- Lista somente `user_id` da sessão, com evento, status e código.
- `data-ticket-code`/`data-ticket-status`, rótulos em português.
- Estado vazio; ingresso de parceiro/outro participante não aparece.
- Visitante 303; organizador 403.

**Verificação**

```bash
curl -sS -b /tmp/f02-p.jar http://localhost:3000/tickets -o /tmp/tickets.html
grep 'data-ticket-code' /tmp/tickets.html
grep -E 'pendente|confirmado|recusado' /tmp/tickets.html
```

**Critérios:** AC-F02-11, AC-F02-16, R09; lado F02 de XF-05.

---

### Etapa 10 — Preço, evento indisponível e cancelamento tardio

**Entrega**

- Snapshot de preço: mudança posterior não altera ingresso.
- Evento draft/cancelado não vende.
- Fixture de cancelamento para provar guard do callback.
- Parceiro (`user_id NULL`) não aparece em “Meus ingressos”, mas conta na disponibilidade.
- Piso de lotação integrado: compras da F02 e edição de capacidade da F01 (C25).

**Verificação**

```bash
# comprar a 100; mudar evento para 150; ticket antigo continua 10000
# evento cancelado -> 404/409; nenhum ticket
# ticket pending marcado cancelled via SQL antes do callback -> permanece cancelled
# 2 compras confirmed; reduzir lotação para 1 -> 422; aumentar para 3 -> 303
```

**Critérios:** AC-F02-13, AC-F02-14, AC-F02-15, AC-F02-16; XF-01 integral e lados F02 de XF-07.

---

### Etapa 11 — Concorrência e testes de aceite

**Entrega**

- Teste de 30 compras simultâneas em lotação 5, duas rodadas.
- Exatamente 5 aceites e 25 recusas; nenhum overbook.
- Teste de gateway lento e liberação de vaga.
- Correções de corrida, logs e mensagens.

**Verificação**

```bash
# 30 POSTs simultâneos na vitrine
# saída: 5 respostas 303 e 25 respostas 409
# após 6s: 5 confirmed; disponibilidade 0
# repetir em evento novo com o mesmo resultado
```

**Critérios:** AC-F02-06, R07; lado F02 de XF-03.

---

### Etapa 12 — Gates, contrato e evidências

**Entrega**

- `./scripts/gates.sh` verde.
- Contrato C01–C25 executado em clone limpo.
- README atualizado com a vitrine e a compra, se necessário.
- Nenhum relatório produzido e status ainda não `done`.

**Verificação**

```bash
./scripts/down.sh
./scripts/up.sh
./scripts/gates.sh
# executar C01–C25 e salvar as evidências
```

**Critérios:** todos os AC-F02 e lados F02 dos XF.

---

### Etapa 13 — Handoff para avaliação independente

**Entrega**

- Branch pronta para PR.
- Evidências do contrato anexadas ao PR.
- `project-state.json` em `in_progress`/`implemented`, nunca `done` sem relatório.
- Avaliação por agente separado, contexto vazio.

**Verificação**

```bash
git status
git log --oneline --max-count=10
# PR aberto; gates verdes; contrato apontado
```

## 3. Testes por camada

| Camada | Cobertura | Quando |
|---|---|---|
| Unitário | cartão, delay, código, disponibilidade, preço | Etapas 2–4. |
| Integração | transação, gateway, vitrine, compra, Meus ingressos | Etapas 5–10. |
| Concorrência | 30/5 em duas rodadas | Etapa 11. |
| Contrato | C01–C25, curl/SQL/HTTP | Etapa 12 e avaliação. |
| Regressão | Fluxo do avaliador na `main` | Após merge. |

## 4. Riscos

| Risco | Mitigação |
|---|---|
| Overbook por corrida | Lock de evento + count + insert na mesma transação; teste 30/5 repetido. |
| Timer perdido em restart | Limitação aceita e documentada; não reintroduzir tabela sem atualizar PRD/contratos. |
| Gateway lento deixa testes longos | Testes automatizados usam escala pequena; aceite usa default. |
| Código duplicado | Constraint única + retry. |
| UI mostrar disponibilidade antiga | Cálculo sempre no request; sem cache. |
| Evento cancelado durante pending | Callback condicional + integração F05. |
| Duplicação de compra na F03 | F03 deve importar o mesmo serviço; revisão de contrato F03. |
| Vazamento de ingressos entre participantes | Query por `user_id` e teste com segundo participante. |
| Preço atual usado na receita | `price_paid_cents` congelado; F04 consome. |

## 5. Critérios de parada

- Etapas 1–12 concluídas.
- `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh` verdes.
- Contrato C01–C25 com evidências; 5/25 em duas rodadas.
- Nenhuma rota de parceiro, check-in, painel ou cancelamento adicionada.
- Feature pronta para avaliação independente, sem `done` no estado.
