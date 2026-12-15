# Spec — F04-checkin-dashboard

| Campo | Valor |
|---|---|
| Feature | `F04-checkin-dashboard` |
| Wave | 3 — paralela |
| Regras donas | R10, R12 |
| Regras observadas | R02, R03, R05, R11, R13 |
| Fonte de produto | `docs/brief.md` |
| PRD | `docs/prd.md` §4.1, §5.4, §6, §7, §8.1–8.5 |
| Depende de | F01 — foundation-events; F02 — purchase-gateway |
| Specs relacionadas | `docs/features/F01-foundation-events/spec.md`, `docs/features/F02-purchase-gateway/spec.md` |
| Contrato | `docs/features/F04-checkin-dashboard/contract.md` |
| Plano | `docs/features/F04-checkin-dashboard/plan.md` |
| Status | Implementado e avaliado |

## 1. Objetivo e fronteira

A F04 entrega, na página de gestão do organizador:

- **check-in por código**, com a ordem e as mensagens exatas de R10;
- **painel do evento**, com os seis números e as definições exatas de R12.

A F04 lê eventos da F01 e ingressos da F02. Ela **não**:

- cria compras, ingressos ou disponibilidade;
- altera status de ingresso;
- implementa a ação de cancelamento (F05);
- cria a API de parceiros (F03);
- adiciona tabelas, colunas ou migrations.

A página e o acesso por dono vêm da F01. O painel e o check-in são seções adicionadas ao contêiner `#event-operations` da gestão.

## 2. Decisões de arquitetura

| Decisão | Escolha |
|---|---|
| Rota do check-in | `POST /organizer/events/:id/check-in`, formulário `code`. |
| Resposta do check-in | 200 com a própria página de gestão renderizada e a mensagem exata; não há redirect. |
| Acesso | `requireOrganizer` + evento do organizador; evento alheio 404; participante 403; visitante 303. |
| Mensagens | Strings exatas de R10, sem tradução/paráfrase. |
| Atualização | `UPDATE tickets SET checked_in_at = now() WHERE id = $1 AND status = 'confirmed' AND checked_in_at IS NULL`. |
| Evento | A linha do evento é lida/travada na transação para serializar com o cancelamento da F05. |
| Painel | Uma agregação SQL por evento, sem cache; todos os canais. |
| Disponível | R05: `capacity - pending - confirmed`, zero se cancelado. |
| Receita | `SUM(price_paid_cents)` dos `confirmed`; inclui check-in; não soma refunded. |
| UI | Seções EJS na página da F01; rótulos em português; `data-*` estáveis para teste. |
| Cancelamento | A F04 lê `events.status` e `tickets.status`; não importa código da F05. |
| Schema | Nenhuma tabela/coluna/migration nova. |

### 2.1 Por que não há redirect no check-in

O formulário é uma ação curta e o resultado precisa ser exibido com a mensagem exata. A resposta 200 com a página renderizada permite ao contrato verificar a mensagem e o painel atualizado no mesmo request. O refresh do navegador pode reenviar o formulário; a atomicidade garante que a segunda tentativa resulte em `Ingresso já utilizado`, sem efeito duplicado.

## 3. Check-in (R10)

### 3.1 Ordem normativa

Na página de gestão, o organizador informa o código. A **primeira** situação verdadeira, nesta ordem, define a mensagem:

1. Código não existe ou é de outro evento → `Ingresso inválido para este evento`
2. Evento cancelado → `Evento cancelado`
3. Ingresso não confirmado → `Ingresso não confirmado`
4. Ingresso já passou pelo check-in → `Ingresso já utilizado`
5. Nenhuma das anteriores → `Entrada liberada`

A ordem é parte do contrato. Não se pode inverter “já utilizado” com “não confirmado”, nem checar o evento antes do código.

### 3.2 Algoritmo

1. Normalizar o código: trim; comparar com o código armazenado. Códigos são gerados em maiúsculas; a entrada pode ser normalizada para maiúsculas para conveniência.
2. Abrir transação.
3. Buscar o ingresso **escopado ao evento**: `WHERE event_id = $1 AND code = $2`.
4. Se não houver linha: rollback e `Ingresso inválido para este evento`.
5. Ler/travar a linha do evento: `SELECT status FROM events WHERE id = $1 FOR SHARE`.
6. Se o evento estiver `cancelled`: rollback e `Evento cancelado`.
7. Se o ingresso não estiver `confirmed`: rollback e `Ingresso não confirmado`.
8. Se `checked_in_at` não for `NULL`: rollback e `Ingresso já utilizado`.
9. Executar o update condicional:

```sql
UPDATE tickets
SET checked_in_at = now()
WHERE id = $1
  AND status = 'confirmed'
  AND checked_in_at IS NULL;
```

10. Se `rowCount = 0`, reavaliar as condições (evento/status/check-in) e devolver a primeira mensagem aplicável; nunca responder `Entrada liberada` sem update efetivo.
11. Commit e `Entrada liberada`.

### 3.3 Regras

- O check-in não muda o status do ingresso: continua `confirmed`.
- `checkedIn` é derivado de `checked_in_at`; não existe status `checked_in`.
- Check-in de `pending`, `declined`, `cancelled` ou `refunded` → `Ingresso não confirmado`.
- Em evento cancelado, a interface pode esconder o campo e mostrar `Evento cancelado`; se o campo continuar disponível, a lista acima vale integralmente.
- Código de outro evento é inválido mesmo que exista e esteja confirmado.
- Código inválido em evento cancelado continua `Ingresso inválido para este evento` (ordem 1).
- Código válido em evento cancelado → `Evento cancelado` (ordem 2), mesmo que o ingresso esteja pendente ou já utilizado.
- Duas requisições simultâneas com o mesmo código: no máximo uma `Entrada liberada`; as demais `Ingresso já utilizado`.
- A transação com `FOR SHARE` no evento serializa com a F05: se o cancelamento ganhar, o check-in vê `cancelled`; se o check-in ganhar, ele ocorre antes do cancelamento.
- O check-in não altera preço, evento, comprador ou código.
- O formulário usa POST; GET nunca faz check-in.

### 3.4 Mensagens exatas

| Situação | Mensagem |
|---|---|
| Código inválido/outro evento | `Ingresso inválido para este evento` |
| Evento cancelado | `Evento cancelado` |
| Status diferente de confirmado | `Ingresso não confirmado` |
| Check-in já realizado | `Ingresso já utilizado` |
| Sucesso | `Entrada liberada` |

As mensagens aparecem na página de gestão; não há JSON de check-in no MVP.

## 4. Painel (R12)

### 4.1 Definições

| Número | Definição |
|---|---|
| Confirmados | `COUNT(*) WHERE status = 'confirmed'`; inclui os que já passaram pelo check-in. |
| Pendentes | `COUNT(*) WHERE status = 'pending'`. |
| Check-ins | `COUNT(*) WHERE status = 'confirmed' AND checked_in_at IS NOT NULL`. |
| Vagas disponíveis | R05: `capacity - pending - confirmed`, nunca negativo; 0 se evento cancelado. |
| Receita | `SUM(price_paid_cents) WHERE status = 'confirmed'`; preço pago, não preço atual; inclui check-in; exclui refunded. |
| Estornados | `COUNT(*) WHERE status = 'refunded'`. |

### 4.2 Regras

- O painel conta todos os canais, sem filtrar `user_id`.
- Compras de parceiro e da vitrine entram igualmente.
- `declined` e `cancelled` não entram em nenhum dos seis números, exceto que `cancelled` não é `refunded`.
- `refunded` não é receita.
- Check-in não remove o ingresso dos confirmados nem da receita; apenas incrementa Check-ins.
- Evento cancelado: Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados = refunded.
- O painel é calculado no request; não há cache nem atualização em tempo real.
- A página de gestão do evento cancelado continua acessível ao dono, com painel zerado e mensagem de cancelamento.
- A receita é exibida em BRL; um `data-panel-revenue-cents` expõe o inteiro para teste.

### 4.3 Agregação

Uma consulta agregada por `event_id` calcula:

```text
confirmed, pending, checked_in_confirmed, revenue_cents, refunded
```

A disponibilidade combina `events.capacity` e os contadores, com `GREATEST(..., 0)` e zero para cancelado. A mesma consulta/derivação deve alimentar a página; não criar números divergentes entre seções.

## 5. Página e telas

A F04 não cria uma tela isolada. Ela adiciona duas seções à página `/organizer/events/:id`:

- **Check-in**: formulário com campo `code` e botão; resultado com a mensagem exata.
- **Painel**: os seis números com os rótulos `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`.

Data attributes estáveis:

| Elemento | Atributo |
|---|---|
| Confirmados | `data-panel-confirmed="<n>"` |
| Pendentes | `data-panel-pending="<n>"` |
| Check-ins | `data-panel-checkins="<n>"` |
| Vagas disponíveis | `data-panel-available="<n>"` |
| Receita (centavos) | `data-panel-revenue-cents="<n>"` |
| Estornados | `data-panel-refunded="<n>"` |
| Formulário | `name="code"` |
| Contêiner | `#event-operations` |

A interface pode esconder o formulário quando o evento estiver cancelado e mostrar `Evento cancelado`. O contrato pode chamar o POST diretamente para verificar a mensagem.

## 6. Endpoints e acesso

| Método | Rota | Acesso | Sucesso | Erros |
|---|---|---|---|---|
| GET | `/organizer/events/:id` | organizador dono | 200 com painel e check-in | 303 login; 403 participante; 404 inexistente/outro dono |
| POST | `/organizer/events/:id/check-in` | organizador dono | 200 com mensagem | 303 login; 403 participante; 404 inexistente/outro dono; 500 |

O POST recebe `application/x-www-form-urlencoded` com `code`. Não há rota de API pública para check-in.

### 6.1 Acesso

- Organizador A: vê e opera apenas os próprios eventos.
- Organizador B: 404 no GET e no POST de evento de A, sem dados.
- Participante: 403 nas duas rotas.
- Visitante: 303 para `/auth/login?next=...`.
- Evento cancelado: o dono continua vendo a página e o painel; o check-in responde `Evento cancelado`.

## 7. Tratamento de erros e edge cases

| Situação | Resposta/efeito |
|---|---|
| Código vazio | 200 com `Ingresso inválido para este evento`; nada muda. |
| Código inexistente | 200 com `Ingresso inválido para este evento`. |
| Código de outro evento | 200 com `Ingresso inválido para este evento`. |
| Evento cancelado com código válido | 200 com `Evento cancelado`; nenhum check-in. |
| Evento cancelado com código inválido | 200 com `Ingresso inválido para este evento` (ordem 1). |
| Ingresso pending/declined/cancelled/refunded | 200 com `Ingresso não confirmado`. |
| Ingresso confirmed já utilizado | 200 com `Ingresso já utilizado`. |
| Ingresso confirmed não utilizado | 200 com `Entrada liberada`; `checked_in_at` gravado. |
| Dois check-ins simultâneos | Um `Entrada liberada`; os demais `Ingresso já utilizado`. |
| Evento alheio | 404, sem nome/números; POST não altera. |
| Participante/visitante | 403/303; nenhum dado de evento. |
| Evento sem ingressos | Painel com 0 em tudo; disponível = lotação. |
| Evento com pendentes | Pendentes > 0; disponível desconta pendentes. |
| Evento com check-in | Confirmados inclui; Check-ins conta; receita inclui. |
| Evento cancelado | Confirmados 0, Pendentes 0, Check-ins 0, disponível 0, receita 0, Estornados = refunded. |
| Preço mudou após compra | Receita usa `price_paid_cents`, não `events.price_cents`. |
| Compra de parceiro | Conta no painel e no check-in; o código é o mesmo. |
| Código com espaços | Trim; normalização de caixa permitida. |
| Código de outro evento com mesmo sufixo | Escopo por `event_id` + `code`; inválido. |
| DB indisponível | 500 genérico; nenhum check-in parcial. |
| Refresh após sucesso | Segunda submissão → `Ingresso já utilizado`. |
| Evento cancelado durante o check-in | `FOR SHARE` no evento serializa com F05: ou o check-in ocorre antes, ou vê `cancelled`. |
| Sem atualização em tempo real | Recarregar a página. |

## 8. Integração e handoffs

### 8.1 Consome da F01

- P01-EVENTS: evento, status, lotação, preço, página `/organizer/events/:id`.
- P01-ACCESS: sessão, organizador dono, 403/404/303.
- P01-DB: schema compartilhado.

### 8.2 Consome da F02

- P02-TICKETS: status, `checked_in_at`, `price_paid_cents`, código e comprador.
- P02-AVAILABILITY: R05 para o painel.

### 8.3 Provê

- P04-CHECKIN: operação e mensagens de R10.
- P04-DASHBOARD: números de R12.
- P04-UI: seções na página da F01.

### 8.4 F05/F03

- F04 lê o estado `cancelled`/`refunded` que a F05 produz; não importa código da F05. XF-08 cobre o encontro.
- F04 não expõe API de parceiros; a F03 continua responsável pelo contrato `/api/partner/*`.

## 9. Testes

- Unitários: ordem das mensagens, decisão de status, agregação do painel, receita.
- Integração: GET/POST de check-in, acesso, mensagens, `checked_in_at`, painel, evento cancelado.
- Concorrência: dois/30 check-ins simultâneos no mesmo código; exatamente um `Entrada liberada`.
- Fixtures SQL: tickets em todos os status, `checked_in_at`, parceiro (`user_id NULL`), evento cancelado.
- Gates: `./scripts/gates.sh` inclui a suíte da F04.
- Nenhuma alteração em `compose.yml`, migrations ou seed.
- Nenhum teste depende de gateway real ou atualização em tempo real.

## 10. Riscos e decisões aceitas

| Risco | Mitigação |
|---|---|
| Inverter a ordem de R10 | Testes de precedência e strings exatas. |
| Double check-in concorrente | Update condicional + transação; teste simultâneo. |
| Check-in entrar após cancelamento | `FOR SHARE` no evento serializa com F05. |
| Painel somar refunded como receita | `SUM` só de `confirmed`; teste com refunded. |
| Receita usar preço atual | `price_paid_cents`; teste após mudança de preço. |
| Vazamento de evento alheio | Guard de dono + 404 sem dados. |
| Números divergentes entre seções | Uma agregação/derivação única. |
| Check-in virar status | `checked_in_at` é o dado; status permanece confirmed. |
| Canceled panel com números antigos | Estado lido do banco a cada request; F05 transiciona. |
| F04 depender de F05 | Apenas leitura de campos; fixture no contrato. |

## 11. Critérios de saída da spec

- As cinco mensagens e a ordem de R10 estão implementáveis e testáveis.
- O painel implementa as seis definições de R12, incluindo receita por preço pago.
- Check-in é atômico e serializa com cancelamento.
- A página e o acesso vêm da F01; tickets vêm da F02.
- Nenhuma tabela/coluna/migration nova.
- O contrato cobre AC-F04-01..13, XF-04, XF-05 e o lado F04 de XF-08.
