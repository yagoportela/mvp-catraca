# Spec — F02-purchase-gateway

| Campo | Valor |
|---|---|
| Feature | `F02-purchase-gateway` |
| Wave | 2 — sequencial |
| Regras donas | R05, R06, R07, R08, R09 |
| Fonte de produto | `docs/brief.md` |
| PRD | `docs/prd.md` §5.2, §6, §7, §8.1–8.5 |
| Depende de | F01 — foundation-events |
| Spec da F01 | `docs/features/F01-foundation-events/spec.md` |
| Contrato | `docs/features/F02-purchase-gateway/contract.md` |
| Plano | `docs/features/F02-purchase-gateway/plan.md` |
| Status | Implementado e avaliado |

## 1. Objetivo e fronteira

A F02 implementa o coração transacional do produto:

- disponibilidade de vagas conforme R05;
- motor de compra atômico com `SELECT ... FOR UPDATE` na linha do evento;
- criação de um ingresso `pending` por compra, com código único e preço pago congelado;
- gateway simulado assíncrono, com `GATEWAY_DELAY_SCALE=1` por padrão;
- vitrine pública com eventos publicados, vagas disponíveis e indicação de esgotado;
- compra de um ingresso pelo participante autenticado;
- página “Meus ingressos”, com evento, status e código dos ingressos do participante.

A F02 **não implementa**:

- rotas `/api/partner/*` — F03. A F03 é um adaptador HTTP sobre o mesmo motor;
- check-in e painel — F04;
- ação de cancelamento, transições em massa e UI de cancelamento — F05. A F02 prepara o guard de callback e os status `cancelled`/`refunded`;
- cadastro/login/logout e CRUD de eventos — F01;
- gateway real, e-mail, notificações ou atualização em tempo real.

A F02 usa o schema da F01. Não cria tabelas novas, não altera as colunas de `tickets` e não adiciona migration obrigatória. Isso mantém o contrato da F01 válido e deixa o schema estável para F03/F04/F05.

## 2. Decisões de arquitetura

| Decisão | Escolha |
|---|---|
| Motor | Um único serviço de compra, usado pela vitrine e, na F03, pela API de parceiros. |
| Transação | `BEGIN`, `SELECT ... FOR UPDATE` na linha do evento, contagem de `pending + confirmed`, inserção do ingresso, `COMMIT`. |
| Estoque | Derivado de `tickets`; não há tabela de contador nem cache de vagas. |
| Gateway | Simulado em processo, assíncrono via timer; resultado determinado pelo final do cartão. |
| Persistência do gateway | O ingresso pendente é a única reserva; não há tabela de jobs. Reinício com pendente é limitação aceita do MVP. |
| Código | 8 caracteres maiúsculos `A–Z0–9`, único global; a constraint do banco é a autoridade. |
| Preço | `events.price_cents` no momento da compra é copiado para `tickets.price_paid_cents`. |
| Vitrine | Server-side EJS; sem SPA; recarregar a página para ver o novo status. |
| Sessão | Reutiliza as sessões e guards da F01; participante autenticado compra. |
| Cartão | Apenas os 16 dígitos são usados; o número completo não é persistido. |
| Datas | As datas do evento são exibidas em UTC (decisão da F01); o fluxo usa folga. |
| Testabilidade | Cards da vitrine expõem `data-event-id` e `data-available-seats`; linhas de ingresso expõem `data-ticket-code` e `data-ticket-status`. |

### 2.1 Serviço compartilhado

O serviço de compra deve ter uma interface única, aproximadamente:

```text
purchaseTicket({
  eventId,
  buyer: { userId?: string, buyerEmail?: string },
  cardNumber
}) -> { ticket } | DomainError
```

- A vitrine passa `userId` e o e-mail do participante.
- A F03 passará `buyerEmail` e não passará `userId`.
- O serviço não conhece HTTP, sessão ou template; ele valida, transaciona e agenda o gateway.
- A F03 não pode reimplementar contagem, lock ou inserção.

### 2.2 Por que não há tabela de jobs

O gateway é simulado e o fluxo do avaliador não reinicia o processo com um ingresso pendente. O timer em processo mantém a implementação pequena e o schema da F01 intacto. A limitação é registrada na seção 10; um gateway real exigiria callback persistido ou fila externa, ambos fora do escopo.

## 3. Schema e dados usados

### 3.1 Tabelas da F01 consumidas

A F02 usa:

- `users` — participante autenticado;
- `sessions` — sessão da vitrine;
- `events` — status, lotação e preço;
- `tickets` — criação, status, código, preço pago e `checked_in_at`;
- `partner_api_keys` — não usada diretamente pela F02; fica para a F03.

### 3.2 Ingresso criado pela F02

| Campo | Valor na criação |
|---|---|
| `id` | `tkt_...` opaco. |
| `event_id` | Evento comprado. |
| `user_id` | Participante da vitrine; `NULL` para compra de parceiro. |
| `buyer_email` | E-mail do participante na vitrine; e-mail do comprador na F03. |
| `code` | 8 caracteres maiúsculos; único global. |
| `status` | `pending`. |
| `price_paid_cents` | Cópia de `events.price_cents` no momento da compra. |
| `checked_in_at` | `NULL`; a F04 preencherá. |

Constraints da F01 continuam valendo: status permitido, código único, preço > 0, vínculo com evento e identidade de comprador (`user_id` ou `buyer_email`).

### 3.3 Status

| API | Interface | Uso na F02 |
|---|---|---|
| `pending` | `pendente` | Ingresso criado, ocupando vaga, aguardando gateway. |
| `confirmed` | `confirmado` | Gateway aprovou; continua ocupando vaga. |
| `declined` | `recusado` | Gateway recusou; libera a vaga. |
| `cancelled` | `cancelado` | Preparado para F05; a F02 não aplica por cancelamento. |
| `refunded` | `estornado` | Preparado para F05; a F02 não aplica por cancelamento. |

Check-in não é status; `checkedIn` deriva de `tickets.checked_in_at` e é usado pela F04.

### 3.4 Código do ingresso

- Alfabeto: `ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789`.
- Comprimento: 8.
- Gerado com `crypto.randomInt` ou bytes aleatórios mapeados.
- A constraint `tickets_code_uq` garante unicidade. Se a inserção violar a constraint, o serviço gera outro código e repete a transação (limite de 2 tentativas).
- O código é exibido em “Meus ingressos” e usado pela F04 no check-in.

## 4. Disponibilidade (R05)

A disponibilidade é calculada a partir do evento e dos ingressos:

```text
ocupadas = count(tickets WHERE event_id = E AND status IN ('pending', 'confirmed'))
disponíveis = GREATEST(events.capacity - ocupadas, 0)
```

Regras:

- `pending` ocupa vaga desde a criação do ingresso.
- `confirmed` ocupa vaga.
- `declined`, `cancelled` e `refunded` não ocupam.
- Evento `draft`: não é vendável; a vitrine não o lista.
- Evento `cancelled`: não é vendável; disponíveis são 0 e o evento não aparece na vitrine.
- A função/consulta de disponibilidade deve ser única e usada pela vitrine, pela compra e, na F03, pela API.
- Não há contador materializado; a contagem é sempre feita no banco, dentro do lock quando decide venda.
- A listagem pode calcular disponibilidade por evento em uma query agregada; o número exibido não substitui a checagem transacional da compra.

## 5. Motor de compra

### 5.1 Sequência

```mermaid
sequenceDiagram
  actor P as Participante
  participant W as Vitrine
  participant DB as PostgreSQL
  participant G as Gateway simulado

  P->>W: POST /events/:id/purchase (cardNumber)
  W->>W: valida 16 dígitos e evento
  W->>DB: BEGIN
  W->>DB: SELECT event FOR UPDATE
  W->>DB: SELECT count(pending + confirmed)
  alt evento indisponível ou sem vaga
    W->>DB: ROLLBACK
    W-->>P: 404 ou 409
  else há vaga
    W->>DB: INSERT ticket pending (preço snapshot)
    W->>DB: COMMIT
    W-->>P: 303 /tickets
    W->>G: agenda resultado em 2–5s ou 30–40s
    G-->>W: approved/declined
    W->>DB: UPDATE tickets SET status=$1 WHERE id=$2 AND status='pending'
  end
```

### 5.2 Algoritmo transacional

1. Validar o cartão com `^\d{16}$`. Inválido → `invalid_card` (HTTP 422), antes de criar ingresso.
2. Determinar resultado (`approved`/`declined`) e delay do gateway pelo final do cartão.
3. Gerar `ticketId` e `code`.
4. `BEGIN`.
5. `SELECT id, organizer_id, status, capacity, price_cents FROM events WHERE id=$1 FOR UPDATE`.
6. Evento inexistente ou status diferente de `published` → rollback e `event_not_available` (404). Evento `cancelled` também.
7. Contar `tickets` do evento com status `pending` ou `confirmed`.
8. Se `ocupadas >= capacity` → rollback e `sold_out` (409).
9. Inserir o ingresso `pending`, com `price_paid_cents = events.price_cents` lido sob o lock.
10. `COMMIT`.
11. Agendar o callback do gateway com o delay calculado.
12. Responder ao usuário imediatamente com o ingresso pendente (303 para “Meus ingressos”).

Regras:

- O lock do evento vem antes da contagem e da inserção, na mesma transação.
- Nenhuma contagem fora da transação pode decidir a venda.
- O preço é lido sob o lock; uma alteração de preço concorrente da F01 serializa com a compra.
- A redução de lotação concorrente da F01 também usa o lock da linha do evento.
- O ingresso é a reserva; não existe reserva em memória.
- A compra responde sem esperar o gateway.
- Uma compra cria exatamente um ingresso; o formulário não oferece quantidade.
- Duplo clique gera duas compras se houver duas vagas; idempotência de submissão não é requisito do MVP.

### 5.3 Erros de domínio

| Erro | HTTP na vitrine | Efeito |
|---|---|---|
| `invalid_card` | 422 | Nenhum ingresso, nenhuma vaga ocupada; mensagem `Número do cartão deve ter 16 dígitos`. |
| `event_not_available` | 404 | Evento inexistente, rascunho ou cancelado; nenhum ingresso. |
| `sold_out` | 409 | Nenhum ingresso; HTML contém `Ingressos esgotados`. |
| `unauthenticated` | 303 | Redireciona ao login com `next` para o evento. |
| `forbidden_role` | 403 | Organizador não compra pela vitrine. |
| erro inesperado | 500 | Nenhuma resposta de sucesso; log com correlação; transação revertida. |

## 6. Gateway simulado

### 6.1 Resultado por cartão

| Final | Resultado | Faixa padrão |
|---|---|---|
| `0001` | Aprovado | 2 a 5 segundos |
| `0002` | Recusado | 2 a 5 segundos |
| `0003` | Aprovado | 30 a 40 segundos |
| `0004` | Recusado | 30 a 40 segundos |
| Qualquer outro | Recusado | 2 a 5 segundos |

### 6.2 Atraso e escala

- `GATEWAY_DELAY_SCALE` tem default `1`.
- `delayMs = randomInt(minMs * scale, maxMs * scale + 1)`.
- Faixas: 2000–5000 ms ou 30000–40000 ms.
- Escala inválida, zero ou negativa impede a subida com erro de configuração.
- Testes podem usar escala pequena; o modo padrão e o ambiente do avaliador usam 1.
- O delay é escolhido no momento da compra; o resultado e o delay não são persistidos.

### 6.3 Callback

O callback é assíncrono e condicional:

```sql
UPDATE tickets
SET status = $1
WHERE id = $2
  AND status = 'pending';
```

- `$1` é `confirmed` ou `declined`.
- `rowCount = 0` significa no-op (ingresso já cancelado/estornado ou processado).
- O callback nunca altera `checked_in_at`, `price_paid_cents` ou `event_id`.
- Aprovação não muda a lotação; a vaga já estava ocupada.
- Recusa libera a vaga pela mudança de status, não por deleção.
- Após o retorno, a página “Meus ingressos” mostra o novo status ao recarregar.
- F05 pode transicionar um `pending` para `cancelled` antes do callback; o guard impede a resposta tardia.
- Se o processo reiniciar com um `pending`, o timer é perdido e o ingresso fica pendente. Limitação aceita do MVP; um gateway real exigiria persistência/fila.

### 6.4 Cartão

- Exatamente 16 dígitos; sem espaços, hífen ou letras.
- Sem validação Luhn no MVP.
- O número completo não é logado nem persistido.
- Não é necessário guardar os quatro últimos dígitos; a F02 não guarda nenhum.
- Chave real de gateway não é usada.

## 7. Vitrine, compra e “Meus ingressos”

### 7.1 Home `/`

- Lista pública de eventos `published` e não cancelados.
- Cada card contém `data-event-id` e `data-available-seats`.
- Mostra nome, início, local, preço e disponibilidade.
- Evento com 0 vagas continua listado com `Ingressos esgotados`.
- Rascunho e cancelado não aparecem.
- Visitante vê a lista e links de login/cadastro.
- Participante vê a lista e o link “Meus ingressos”.
- Organizador pode ver a vitrine, mas não compra.

### 7.2 Detalhe `/events/:id`

- Evento inexistente, rascunho ou cancelado → 404.
- Publicado → 200 com nome, início, local, preço, `data-event-id` e `data-available-seats`.
- Com vaga > 0 e participante autenticado: formulário `POST /events/:id/purchase` com campo `cardNumber`.
- Com vaga > 0 e visitante: link para login, preservando `next=/events/:id`.
- Com vaga 0: `Ingressos esgotados` no lugar do formulário.
- Organizador autenticado: sem formulário de compra; link para a área de organizador.

### 7.3 Compra `POST /events/:id/purchase`

- Requer sessão de participante.
- Campo `cardNumber`.
- Sucesso: 303 para `/tickets?purchased=<ticketId>&status=pending`.
- Cartão inválido: 422 com mensagem.
- Sem vaga: 409 com `Ingressos esgotados`.
- Evento indisponível: 404.
- Visitante: 303 para `/auth/login?next=/events/:id`.
- Organizador: 403.
- O ingresso nasce `pending` e aparece imediatamente em “Meus ingressos”.

### 7.4 “Meus ingressos” `/tickets`

- Requer sessão de participante.
- Lista apenas ingressos com `user_id = participante da sessão`.
- Cada linha contém evento, início, status e código; `data-ticket-code` e `data-ticket-status`.
- Rótulos: `pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`.
- Ordenação: `created_at DESC`.
- Ingressos de parceiro (`user_id IS NULL`) não aparecem.
- Ingressos de outro participante não aparecem.
- Visitante: 303 para login; organizador: 403.
- A página é recarregável; não há polling.

## 8. Endpoints e telas

| Método | Rota | Acesso | Sucesso | Erros |
|---|---|---|---|---|
| GET | `/` | público | 200 vitrine | — |
| GET | `/events/:id` | público | 200 detalhe | 404 indisponível |
| POST | `/events/:id/purchase` | participante | 303 “Meus ingressos” | 422 cartão; 409 esgotado; 404 evento; 303 login; 403 organizador |
| GET | `/tickets` | participante | 200 “Meus ingressos” | 303 login; 403 organizador |

A F02 não adiciona rotas de API de parceiros. As rotas `/auth/*`, `/organizer/*` e `/health*` continuam da F01.

### 8.1 Telas

| Tela | Conteúdo mínimo |
|---|---|
| Vitrine `/` | Cards de eventos publicados; nome, início, local, preço, disponibilidade e `Ingressos esgotados`. |
| Detalhe do evento | Dados, disponibilidade, formulário de compra ou aviso de esgotado. |
| Meus ingressos | Lista com evento, status e código; estado vazio. |
| Erro 409 | `Ingressos esgotados` e link para voltar à vitrine. |
| Erro 422 | Mensagem do cartão e formulário para tentar de novo. |
| Erro 404 | Evento indisponível, sem dados internos. |

## 9. Tratamento de erros

| Situação | HTTP | Efeito |
|---|---|---|
| Cartão com menos/mais de 16 dígitos ou letras | 422 | `Número do cartão deve ter 16 dígitos`; nenhum ingresso. |
| Evento inexistente | 404 | Nenhum ingresso; sem dados internos. |
| Evento rascunho | 404 | Não aparece na vitrine; compra rejeitada. |
| Evento cancelado | 404 | Fora da vitrine; compra rejeitada. |
| Sem vaga | 409 | `Ingressos esgotados`; nenhum ingresso. |
| Visitante comprando | 303 | Login com `next` para o evento. |
| Organizador comprando | 403 | Sem ingresso. |
| Sessão expirada | 303 | Limpa cookie e redireciona ao login. |
| Erro de banco na compra | 500 | Transação revertida; nenhum ingresso parcial. |
| Falha no agendamento do gateway | 500 | O ingresso pode ter sido criado; log crítico; não retornar sucesso enganoso. |
| Callback com status não pending | — | `rowCount=0`; no-op; sem alteração. |
| Callback após cancelamento | — | No-op; status `cancelled`/`refunded` preservado. |
| Recusa | — | `declined`; vaga liberada; página atualiza no reload. |
| Duplo clique | 303 duplicado | Duas compras, se houver duas vagas; não há idempotência. |
| Evento muda de preço durante a compra | — | O lock serializa; o preço lido sob o lock é o snapshot. |
| Evento é cancelado durante a compra | — | O lock serializa; se a compra ganhar, o cancelamento transiciona o pending depois; se perder, a compra vê cancelado. |

## 10. Edge cases

- **30 compras simultâneas, lotação 5:** exatamente 5 aceites e 25 recusas; repetir em evento novo.
- **Última vaga:** exatamente uma compra aceita; as demais recebem 409.
- **Pendente ocupa:** uma compra `0003` pendente bloqueia a vaga por 30–40 s.
- **Recusa libera:** `0002`/`0004` liberam a vaga quando o callback muda para `declined`.
- **Confirmação mantém:** `0001`/`0003` confirmados continuam ocupando.
- **Cartão inválido:** rejeitado antes de qualquer escrita e sem ocupar vaga.
- **Final desconhecido:** recusado rápido.
- **Preço alterado:** ingresso antigo mantém `price_paid_cents`; compra nova usa o preço atual.
- **Evento cancelado:** não aparece, não vende; callback tardio não muda status (F05).
- **Rascunho:** não aparece, não vende.
- **Código colide:** nova tentativa de geração; a constraint é a autoridade.
- **Participante vê só os próprios ingressos:** parceiro e outro participante não aparecem.
- **Participante compra duas vezes:** dois ingressos, se houver duas vagas.
- **Sessão expirada durante a compra:** 303 login; nenhum ingresso.
- **Evento com 0 vagas na vitrine:** card/listagem continua com `Ingressos esgotados`.
- **Restart com pending:** timer perdido; ingresso fica pendente. Limitação aceita; não é exercitada pelo Fluxo do avaliador.
- **DB indisponível no callback:** log e ingresso permanece pending; não há retry persistido.
- **Gateway lento no encerramento:** timers em memória podem ser perdidos; idem.
- **Número de cartão em log:** proibido; apenas o formato/erro pode ser logado.
- **XSS:** EJS escapa nome/local/evento; não usar HTML cru.
- **SQL injection:** queries parametrizadas; IDs sempre parâmetros.
- **Múltiplas abas:** cada compra é independente; sem carrinho.

## 11. Integração e handoffs

### 11.1 Consome da F01

- P01-DB: schema de `tickets`, incluindo status, code, price_paid e checked_in_at.
- P01-AUTH: sessão e participante.
- P01-EVENTS: evento publicado, preço e lotação; R02/R03.
- P01-SEED: participante canônico.
- R03: a edição de lotação da F01 usa a mesma definição de ocupação.

### 11.2 Provê para F03

- P02-AVAILABILITY: função única de vagas.
- P02-PURCHASE: serviço atômico com buyer por usuário ou e-mail.
- P02-TICKETS: leitura por ID, código e participante; status.
- A F03 adiciona as três rotas, autenticação por chave e validação HTTP; não cria estoque.

### 11.3 Provê para F04

- Tickets com status, `checked_in_at`, `price_paid_cents` e código.
- Disponibilidade R05.
- A F04 lê esses dados para check-in/painel; não cria compra.

### 11.4 Provê para F05

- Tickets `pending`/`confirmed` e callback condicional.
- Status `cancelled`/`refunded` já previstos no schema.
- A F05 transiciona em massa e bloqueia respostas tardias; a F02 não implementa a ação de cancelamento.

## 12. Harness e testes

- Nenhuma alteração obrigatória no `compose.yml` da F01; o app já roda migrate + seed + servidor.
- Nenhuma migration nova obrigatória. Se um índice for adicionado para “Meus ingressos”, ele não altera colunas nem tabelas.
- `./scripts/up.sh` e `./scripts/down.sh` continuam os oficiais.
- `./scripts/gates.sh` inclui os testes da F02.
- Testes unitários: parser de cartão, resultado/delay, gerador de código, disponibilidade.
- Testes de integração: transação de compra, concorrência, gateway com fake timers ou escala pequena, “Meus ingressos”, preço e eventos indisponíveis.
- Teste de concorrência: 30 compras simultâneas em lotação 5, duas rodadas; exactly 5 aceites/25 recusas.
- Teste de gateway lento: com escala 1, 0003/0004 permanecem pending em 5 s e finalizam até 45 s.
- O teste automatizado pode usar `GATEWAY_DELAY_SCALE` pequeno; a execução de aceite usa 1.
- Nenhum teste depende de chave real ou gateway externo.

## 13. Riscos e decisões aceitas

| Risco/decisão | Tratamento |
|---|---|
| Timer em processo perde pending no restart | Limitação aceita do MVP; documentada; gateway real exigiria persistência. |
| Concorrência depende do lock corretamente aplicado | Teste 30/5 repetido e revisão do SQL; sem contador em memória. |
| Código pode colidir | Constraint única + retry de geração. |
| Duplo clique cria duas compras | Aceito: cada compra é um ingresso; não há idempotência de formulário. |
| Preço pode mudar durante a compra | Lock do evento + leitura do preço dentro da transação. |
| Evento cancelado durante pending | Guard de callback + F05; status terminal. |
| Gateway lento deixa a UI pendente | Recarregar a página; sem tempo real. |
| Sem tabela de jobs | Schema da F01 preservado; escopo do MVP. |
| Sem API de parceiros | F03 reutiliza o serviço; F02 não duplica rotas. |

## 14. Critérios de saída da spec

- A disponibilidade é calculada por uma única função e usada pela vitrine, compra e futura API.
- O motor de compra tem o lock antes da contagem e da inserção, dentro da mesma transação.
- O gateway é assíncrono, determinístico por cartão e configurável por `GATEWAY_DELAY_SCALE=1` por padrão.
- A vitrine, a compra e “Meus ingressos” cobrem R05–R09 sem implementar F03/F04/F05.
- O contrato cobre AC-F02-01 a AC-F02-16, XF-01 integral e os lados F02 de XF-03, XF-05 e XF-07.
- Nenhuma tabela nova ou coluna nova é necessária.
