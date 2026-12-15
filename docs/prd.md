# PRD — Catraca

| Campo | Valor |
|---|---|
| Versão | 1.0 |
| Data | 2026-12-13 |
| Status | Entregue — implementado, avaliado e integrado |
| Fonte normativa de comportamento | [`docs/brief.md`](./brief.md) |
| Público | Agentes implementadores, avaliadores independentes e revisores |

> **Relação com o brief.** O `docs/brief.md` é a fonte normativa do comportamento externo e contém as regras R01–R13. Este PRD fixa a divisão em features, os contratos de handoff, as waves, os critérios de aceite e a rastreabilidade. Em caso de conflito sobre comportamento observável, o brief vence; em caso de conflito sobre fronteiras entre features e ordem de entrega, este PRD vence.

## 1. Contexto e objetivo

A Catraca vende ingressos para eventos pequenos: shows em bar, workshops e meetups. O MVP é local, sobe com um único comando e opera com um gateway de pagamento simulado. O produto tem dois canais de venda — a vitrine, usada por participantes autenticados, e a API de parceiros, usada por sistemas externos autenticados por chave — mas um único estado de estoque, um único motor de compra e um único ciclo de vida de ingresso.

A primeira tentativa do produto falhou na integração, não nas features isoladas: evento cancelado continuava permitindo entrada, estorno era somado como receita e compras simultâneas ultrapassaram a lotação. Este PRD existe para tornar essas junções explícitas. Cada capacidade provida por uma feature tem um consumidor declarado e, para cada aresta do grafo, há um critério cross-feature verificável.

### 1.1 Objetivos do MVP

1. Entregar as cinco features F01–F05 em três waves, com a Wave 3 executada em paralelo.
2. Fazer o produto passar no Fluxo do avaliador do brief, de ponta a ponta, a partir de um clone limpo.
3. Garantir que R01–R13 valham tanto isoladamente quanto quando as features se encontram.
4. Deixar um harness reproduzível: subir, derrubar, rodar gates, migrations e seed idempotente.
5. Produzir avaliação independente por feature, com relatórios imutáveis e estado do projeto rastreável.

### 1.2 Definição de sucesso

- `./scripts/up.sh` sobe o produto e a seed a partir de um clone limpo, sem outro passo.
- `./scripts/down.sh` encerra tudo que a subida iniciou; nenhuma porta do produto responde.
- `./scripts/gates.sh` passa na `main` e inclui testes automatizados, inclusive o teste de concorrência de R07.
- O Fluxo do avaliador (passos 1–18) passa contra a `main`, com o gateway no modo padrão (`GATEWAY_DELAY_SCALE=1`).
- Todas as features têm spec, plano e contrato; cada critério do PRD é coberto por ao menos um item de contrato; cada critério cross-feature aparece em ao menos um contrato envolvido.
- O relatório mais recente de cada feature aprova todos os itens do contrato, e nenhum relatório foi alterado após o commit que o criou.

### 1.3 Princípios de integração

1. **Uma fonte de verdade.** PostgreSQL guarda eventos, ingressos, contas e sessões. Nenhum canal mantém estoque ou status paralelo em memória.
2. **Um motor de compra.** Vitrine e API de parceiros chamam o mesmo serviço atômico; F03 é um adaptador HTTP, não uma segunda implementação.
3. **Contratos antes do paralelismo.** As features da Wave 3 só começam depois que os contratos de F01 e F02 estão congelados. Features da mesma wave não importam código umas das outras; comunicam-se por dados e contratos já definidos.
4. **Invariantes centralizados.** Disponibilidade (R05), compra (R06–R08), transição de gateway (R08/R11), check-in (R10) e painel (R12) têm um único dono de implementação.
5. **Entrega verificável.** Critério sem comando ou efeito observável não é critério; toda afirmação de conclusão precisa de evidência no relatório de avaliação.

## 2. Pessoas e permissões

| Papel | Como entra | O que faz |
|---|---|---|
| Visitante | Sem login | Vê a vitrine de eventos publicados e não cancelados; não compra e não acessa a área de organizador. |
| Participante | Cria a própria conta com nome, e-mail e senha; entra e sai | Compra um ingresso por vez na vitrine e vê os próprios ingressos em “Meus ingressos”. |
| Organizador A | Conta criada pela seed | Cria, edita, publica, cancela, faz check-in e vê o painel dos próprios eventos. |
| Organizador B | Conta criada pela seed | Mesmas capacidades de A, mas isolado dos eventos de A. |
| Parceiro | Sistema externo com `X-Api-Key` | Lista eventos à venda, compra ingressos e consulta ingressos pela API de parceiros. |
| Avaliador | Sessão/agente separado do implementador | Executa contratos, o Fluxo do avaliador e registra evidências em relatório imutável. |

Regras de acesso:

- A área de organizador é exclusiva de organizadores autenticados.
- Cada organizador só vê e opera os próprios eventos, inclusive por acesso direto à URL (R13).
- Participante e visitante não acessam a área de organizador.
- A API de parceiros não usa sessão de usuário; usa a chave de parceiro.
- Compras de parceiro não são vinculadas a conta de participante, mas contam em lotação, painel, check-in e cancelamento.

## 3. Modelo de domínio e invariantes

### 3.1 Evento

Um evento possui, no mínimo: identificador string, organizador, nome, data e hora de início, local, lotação inteira mínima 1, preço em centavos maior que zero, status e timestamps. O preço é exibido em reais na interface e exposto em centavos (`priceCents`) na API.

| Status | Significado | Visibilidade e operação |
|---|---|---|
| `draft` | Rascunho | Visível apenas na área do organizador dono; não aparece na vitrine nem na API e não aceita compras. |
| `published` | Publicado | Aparece na vitrine e na listagem de parceiros e aceita compras, enquanto houver vaga. |
| `cancelled` | Cancelado | Estado terminal; some da vitrine e da API, não aceita compras, não pode ser editado nem republicado. |

Todo evento nasce `draft` (R02). Não há transição de `published` de volta para `draft` neste MVP.

### 3.2 Ingresso

Cada compra gera exatamente um ingresso. O ingresso guarda o evento, o comprador (conta de participante ou e-mail de parceiro), o preço efetivamente pago em centavos, um código único e o instante de check-in, se houver. O código é usado no check-in e é único em toda a base (R09).

| Rótulo na interface | Valor na API | Quando se aplica |
|---|---|---|
| `pendente` | `pending` | Compra criada, aguardando a resposta do gateway. Ocupa vaga. |
| `confirmado` | `confirmed` | O gateway aprovou. Ocupa vaga. |
| `recusado` | `declined` | O gateway recusou. Não ocupa vaga. |
| `cancelado` | `cancelled` | Estava pendente quando o evento foi cancelado. |
| `estornado` | `refunded` | Estava confirmado quando o evento foi cancelado. |

Ter passado pelo check-in **não é status**. É o campo separado `checkedIn` (booleano na API, instante interno no banco). Check-in só se aplica a ingresso `confirmed` e não altera o status do ingresso (R10).

### 3.3 Invariantes

| ID | Invariante |
|---|---|
| I-01 | `vagas ocupadas = ingressos pending + confirmed`; `vagas disponíveis = lotação − ocupadas`, nunca negativo; em evento cancelado, disponíveis = 0 (R05). |
| I-02 | Toda compra é de exatamente um ingresso e nasce `pending`, ocupando vaga imediatamente, sem esperar o gateway (R06). |
| I-03 | O código do ingresso é único e imutável (R09). |
| I-04 | O preço pago é registrado no ingresso no momento da compra; mudanças posteriores de preço não o alteram (R03). |
| I-05 | `cancelled` e `refunded` são terminais para o fluxo de cancelamento; resposta tardia de gateway não os altera (R11). |
| I-06 | `cancelled` de evento é terminal; não há edição, republicação ou reabertura (R11). |
| I-07 | Vitrine e API de parceiros usam a mesma disponibilidade e o mesmo motor de compra (R05–R08). |
| I-08 | O painel conta apenas os ingressos do evento, de ambos os canais, com as definições de R12; estornado não é receita. |
| I-09 | Toda consulta ou mutação de organizador é limitada ao organizador da sessão (R13). |
| I-10 | Dinheiro é inteiro em centavos; datas são `timestamptz` e a API expõe ISO 8601 com offset. |

## 4. Regras de negócio R01–R13

| Regra | Resumo operacional | Feature dona |
|---|---|---|
| R01 | Evento tem nome, início futuro, local, lotação inteira ≥ 1 e preço > 0; validar início futuro ao criar e ao editar. | F01 |
| R02 | Todo evento nasce rascunho; só publicado e não cancelado aparece na vitrine/API e aceita compra. | F01 |
| R03 | Lotação nunca abaixo das vagas ocupadas; mudança de preço vale só para compras posteriores. | F01 |
| R04 | Cada evento tem URL própria de gestão, com edição, publicação, cancelamento, check-in e painel. | F01 |
| R05 | Ocupadas = pendentes + confirmados; disponíveis = lotação − ocupadas; cancelado tem 0 disponíveis. | F02 |
| R06 | Uma compra = um ingresso; nasce pendente, ocupa vaga e é respondida sem esperar o gateway. | F02 |
| R07 | Sem vaga, recusar: vitrine mostra `Ingressos esgotados`; API responde `sold_out`; nunca ultrapassar a lotação, mesmo em concorrência. | F02 |
| R08 | Aprovação do gateway confirma; recusa marca `declined` e libera a vaga. | F02 |
| R09 | Código único por ingresso; “Meus ingressos” mostra evento, status e código dos ingressos do participante. | F02 |
| R10 | Check-in segue a ordem 1–5 e as mensagens exatas definidas abaixo. | F04 |
| R11 | Cancelamento de evento publicado é irreversível; confirmados viram estornados e pendentes viram cancelados em até 10 s; callbacks tardios não mudam status. | F05 |
| R12 | Painel conta confirmados, pendentes, check-ins, vagas disponíveis, receita e estornados conforme definições fixas. | F04 |
| R13 | Organizador só vê e opera os próprios eventos; participante e visitante não acessam a área de organizador. | F01 |

### 4.1 Check-in: ordem e mensagens exatas (R10)

Na página de gestão do evento, o organizador informa o código de um ingresso. A **primeira** situação verdadeira, nesta ordem, define a mensagem exibida:

1. O código não existe ou é de outro evento: `Ingresso inválido para este evento`
2. O evento está cancelado: `Evento cancelado`
3. O ingresso não está confirmado: `Ingresso não confirmado`
4. O ingresso já passou pelo check-in: `Ingresso já utilizado`
5. Nenhuma das anteriores: `Entrada liberada`

Em evento cancelado, a interface pode esconder o campo e exibir `Evento cancelado` no lugar. Se o campo continuar disponível, a lista acima vale integralmente. As mensagens são strings exatas, com acentuação e caixa; não podem ser parafraseadas.

### 4.2 Gateway simulado

O número do cartão precisa ter exatamente 16 dígitos. Fora disso, a compra é rejeitada antes de criar ingresso. O resultado é determinado pelo final do número:

| Final do cartão | Resultado | Faixa de resposta padrão |
|---|---|---|
| `0001` | Aprovado | 2 a 5 segundos |
| `0002` | Recusado | 2 a 5 segundos |
| `0003` | Aprovado | 30 a 40 segundos |
| `0004` | Recusado | 30 a 40 segundos |
| Qualquer outro | Recusado | 2 a 5 segundos |

O modo padrão, usado pelo avaliador, é o gateway simulado, sem nenhuma chave real. `GATEWAY_DELAY_SCALE=1` é o padrão obrigatório. A variável multiplica os dois limites das faixas; serve apenas para acelerar testes locais e não pode encurtar o modo padrão.

### 4.3 Contrato fixo da API de parceiros

Todas as rotas exigem `X-Api-Key`; sem o cabeçalho ou com chave inválida, respondem `401` com `{"error":"unauthorized"}`. IDs são strings opacas.

| Rota | Sucesso | Erros específicos |
|---|---|---|
| `GET /api/partner/events` | `200` com lista de eventos publicados e não cancelados: `id`, `name`, `startsAt`, `priceCents`, `availableSeats` (R05). | `401 unauthorized` |
| `POST /api/partner/events/{eventId}/purchases` | `202` com `{ "ticketId", "code", "status": "pending" }`. | `422 invalid_request`; `404 event_not_available`; `409 sold_out`; `401 unauthorized` |
| `GET /api/partner/tickets/{ticketId}` | `200` com `{ "ticketId", "code", "eventId", "status", "checkedIn" }`, de qualquer canal. | `404 ticket_not_found`; `401 unauthorized` |

Na compra, depois da autenticação, a ordem de verificação é: corpo inválido (`422 invalid_request`) → evento inexistente, rascunho ou cancelado (`404 event_not_available`) → falta de vaga (`409 sold_out`). Compras de parceiro não ficam vinculadas a conta de participante, mas valem para lotação, painel, check-in e cancelamento como as da vitrine.

## 5. Features

A divisão abaixo é a unidade de implementação, avaliação e estado. Cada feature tem um contrato próprio; os critérios cross-feature ficam na seção 7 e devem aparecer no contrato de pelo menos uma das features envolvidas.

| Feature | Wave | Provides (resumo) | Consumes (resumo) |
|---|---|---|---|
| F01 — foundation-events | 1 | Harness, DB/migrations, auth, eventos, publicação, acesso por dono, seed | — |
| F02 — purchase-gateway | 2 | Disponibilidade, compra atômica, gateway, ingressos, vitrine e “Meus ingressos” | F01 |
| F03 — partner-api | 3 | Contrato fixo `/api/partner/*` e autenticação por chave | F01, F02 |
| F04 — checkin-dashboard | 3 | Check-in R10 e painel R12 na gestão | F01, F02 |
| F05 — event-cancellation | 3 | Cancelamento irreversível R11, transições e bloqueio tardio | F01, F02 |

### 5.1 F01 — foundation-events

**Wave:** 1 (sequencial)  
**Regras donas:** R01, R02, R03, R04, R13  
**Pasta prevista:** `docs/features/F01-foundation-events/`

**Objetivo.** Estabelecer a fundação executável do produto: ambiente reproduzível, banco PostgreSQL 16 com migrations, seed idempotente, autenticação de participante, contas de organizador vindas da seed, CRUD de eventos (criação, leitura e edição; exclusão fora do MVP), rascunho/publicação, página de gestão com URL própria e controle de acesso por organizador. É a base sobre a qual todas as demais features constroem.

**Provides.**

| ID | Capacidade | Contrato observável |
|---|---|---|
| P01-HARNESS | Harness reproduzível | `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh`; `compose.yml` com PostgreSQL 16; migrations e seed executados na subida. |
| P01-DB | Schema e migrations | PostgreSQL 16; migrations forward-only; schema base com usuários, sessões, eventos e ingressos, incluindo `tickets.status`, `tickets.code` único, `tickets.price_paid_cents`, `tickets.checked_in_at` e constraints de domínio. |
| P01-AUTH | Contas e sessões | Cadastro/login/logout de participante; login de organizador da seed; sessão em cookie; guards de papel. |
| P01-EVENTS | Eventos e publicação | CRUD de evento (criação, leitura e edição), validações de R01, nascimento em rascunho, publicação, edição de lotação/preço com R03, status `draft`/`published`/`cancelled` e URL de gestão. |
| P01-ACCESS | Autorização por dono | Listagem filtrada por organizador; verificação de dono em toda rota de gestão; bloqueio de participante e visitante. |
| P01-SEED | Seed idempotente | Dois organizadores distintos, um participante e uma chave de parceiro; reexecutável sem duplicar dados; credenciais no README. |

**Consumes.** Nenhum código de outra feature. Para R03, a F01 usa o schema de ingressos de P01-DB e a definição de ocupação de R05; não importa código da F02, e a prova de integração é XF-01. A F01 é a raiz do grafo.

**Fora desta feature.** Motor de compra, gateway, vitrine, “Meus ingressos” (F02); rotas `/api/partner/*` (F03); check-in e painel (F04); ação de cancelamento e transições de ingressos (F05). A página de gestão da F01 é o ponto de composição onde F04 e F05 inserem suas seções.

**Critérios de aceite.**

- **AC-F01-01 — Subida em clone limpo.** Em um clone limpo, `./scripts/up.sh` detecta Docker Compose ou Podman Compose, sobe o PostgreSQL 16 e o app, aplica migrations, executa a seed e deixa o produto acessível sem nenhum outro passo. `./scripts/down.sh` encerra tudo que a subida iniciou, e `./scripts/gates.sh` passa. Nenhuma chave real de pagamento é necessária. *(sem regra de produto)*
- **AC-F01-02 — Contas e sessões.** Um participante consegue se cadastrar com nome, e-mail e senha, entrar e sair; os organizadores A e B da seed conseguem entrar; senhas são armazenadas com hash e sessão usa cookie. *(R13)*
- **AC-F01-03 — Criação válida de evento.** A criação aceita nome, início no futuro, local, lotação inteira maior ou igual a 1 e preço maior que zero, e grava o evento como rascunho com ID string. Criação com campo obrigatório ausente, data passada, lotação 0/fracionária ou preço ≤ 0 é rejeitada sem gravar. *(R01, R02)*
- **AC-F01-04 — Edição e data futura.** A edição valida os mesmos campos e exige início no futuro; data passada é rejeitada sem alterar o evento. Evento cancelado não pode ser editado nem republicado. *(R01, R11)*
- **AC-F01-05 — Rascunho e publicação.** Todo evento nasce `draft`; rascunho não satisfaz o predicado de evento disponível e não aparece na vitrine nem na listagem de parceiros. Após publicar, o evento passa a `published` e satisfaz esse predicado. *(R02)*
- **AC-F01-06 — Página de gestão com URL própria.** Cada evento tem uma URL de gestão estável, acessível somente ao organizador dono, que exibe os dados do evento e é o ponto de composição de edição, publicação, cancelamento, check-in e painel. Na entrega final, todas essas operações estão presentes na página. *(R04)*
- **AC-F01-07 — Piso de lotação.** Com duas vagas ocupadas por ingressos pendentes ou confirmados, reduzir a lotação para 1 é rejeitado e aumentar para 3 é aceito. A atualização de lotação ocorre em transação e nunca deixa a lotação abaixo do ocupado. *(R03, R05)*
- **AC-F01-08 — Preço histórico.** Alterar o preço do evento de R$ 100,00 para R$ 150,00 não altera o preço já registrado em ingressos anteriores; compras posteriores usam R$ 150,00. *(R03)*
- **AC-F01-09 — Isolamento entre organizadores.** A lista de eventos de A contém apenas eventos de A. Acessar diretamente a URL de um evento de B, autenticado como A, retorna 404 ou uma resposta sem qualquer dado do evento (nome, números ou ingressos). *(R13)*
- **AC-F01-10 — Bloqueio de papéis.** Participante autenticado e visitante não acessam a área de organizador nem a página de gestão, por navegação ou URL direta. *(R13)*
- **AC-F01-11 — Seed idempotente.** A seed cria exatamente dois organizadores distintos, um participante e uma chave de parceiro; rodar a seed novamente não gera erro nem duplica contas. As credenciais e a chave ficam no README. *(sem regra de produto)*
- **AC-F01-12 — Banco e migrations.** O schema sobe em PostgreSQL 16 por migrations versionadas e inclui constraints para status válidos, código único de ingresso, lotação ≥ 1, preço > 0 e vínculos com evento; migrations não apagam dados existentes. *(sem regra de produto)*

### 5.2 F02 — purchase-gateway

**Wave:** 2 (sequencial)  
**Regras donas:** R05, R06, R07, R08, R09  
**Pasta prevista:** `docs/features/F02-purchase-gateway/`

**Objetivo.** Implementar o coração transacional do produto: disponibilidade de vagas, compra atômica com lock de linha no PostgreSQL, gateway simulado assíncrono, vitrine pública, compra pelo participante e “Meus ingressos”. A F02 é a única dona da criação e da transição de ingressos; todos os canais usam o mesmo serviço.

**Provides.**

| ID | Capacidade | Contrato observável |
|---|---|---|
| P02-AVAILABILITY | Disponibilidade R05 | Função/consulta única que retorna vagas ocupadas e disponíveis; pendentes + confirmados ocupam; evento cancelado tem 0 disponíveis. |
| P02-PURCHASE | Motor de compra atômico | Serviço único que valida evento, trava a linha do evento com `SELECT ... FOR UPDATE`, conta vagas, insere um ingresso `pending` e responde sem esperar o gateway; retorna sold out quando não há vaga. |
| P02-GATEWAY | Gateway simulado assíncrono | Simulação por final do cartão, faixas de 2–5 s e 30–40 s, `GATEWAY_DELAY_SCALE`, callback que só transiciona ingresso `pending` para `confirmed` ou `declined`. |
| P02-TICKETS | Ciclo e leitura de ingressos | Status `pending`/`confirmed`/`declined`/`cancelled`/`refunded`, `checkedIn` separado, código único, preço pago congelado e leitura por ID, por código e por participante. |
| P02-STORE | Vitrine e participante | Listagem pública de eventos publicados e não cancelados, indicação de esgotado, compra autenticada de um ingresso e página “Meus ingressos” com evento, status e código. |

**Consumes.**

- **F01:** P01-DB, P01-AUTH, P01-EVENTS, P01-SEED. A F02 lê o evento, o status e o preço da F01, usa a sessão do participante e as contas da seed.

**Nota de integração R03.** A F01 mantém o piso de lotação usando o mesmo schema e a definição de R05; a F02 cria os ingressos que tornam a regra observável. A integração é XF-01.

**Fora desta feature.** Rotas HTTP de parceiro (F03); check-in e painel (F04); ação de cancelamento e transições em massa (F05). A F02 define os status `cancelled` e `refunded`, mas não os aplica por cancelamento de evento.

**Critérios de aceite.**

- **AC-F02-01 — Status e rótulos.** A API expõe exatamente `pending`, `confirmed`, `declined`, `cancelled` e `refunded`; a interface exibe `pendente`, `confirmado`, `recusado`, `cancelado` e `estornado`. Check-in é o campo `checkedIn`, não um status. *(R08, R11)*
- **AC-F02-02 — Compra unitária imediata.** Cada compra cria exatamente um ingresso, nasce `pending`, ocupa uma vaga imediatamente e é respondida sem aguardar o gateway. *(R06)*
- **AC-F02-03 — Disponibilidade.** As vagas disponíveis são a lotação menos os ingressos pendentes e confirmados; ingressos recusados, cancelados e estornados não ocupam; evento cancelado tem 0 disponíveis. *(R05)*
- **AC-F02-04 — Vitrine e esgotado.** A vitrine lista apenas eventos publicados e não cancelados e exibe `Ingressos esgotados` quando não há vaga, no lugar da compra ou como resposta à tentativa. *(R02, R05, R07)*
- **AC-F02-05 — Recusa por falta de vaga.** O serviço de compra não cria ingresso quando não há vaga e retorna um erro de domínio `sold_out`; a F03 o traduz para `409` e a vitrine para `Ingressos esgotados`. *(R07)*
- **AC-F02-06 — Invariante sob concorrência.** Em um evento com lotação 5, 30 compras simultâneas resultam em exatamente 5 compras aceitas e 25 recusas por esgotado; repetir em outro evento produz o mesmo resultado; as vagas ocupadas nunca ultrapassam a lotação. *(R07)*
- **AC-F02-07 — Gateway rápido.** Cartão final `0001` leva o ingresso a `confirmed` entre 2 e 5 segundos; finais `0002` e qualquer outro levam a `declined` entre 2 e 5 segundos, liberando a vaga. *(R08)*
- **AC-F02-08 — Gateway lento.** Cartão final `0003` leva a `confirmed` entre 30 e 40 segundos; final `0004` leva a `declined` entre 30 e 40 segundos; enquanto pendente, o ingresso continua ocupando vaga. *(R06, R08)*
- **AC-F02-09 — Escala de atraso.** `GATEWAY_DELAY_SCALE` tem valor padrão 1 e multiplica os dois limites das faixas de 2–5 s e 30–40 s. Testes automatizados podem usar escala menor; o modo padrão e o ambiente do avaliador permanecem em 1. *(sem regra de produto)*
- **AC-F02-10 — Cartão inválido antes do ingresso.** Número de cartão sem exatamente 16 dígitos é rejeitado antes de criar ingresso e não ocupa vaga; nenhum número completo de cartão é persistido. *(R06)*
- **AC-F02-11 — Código único e “Meus ingressos”.** Cada ingresso recebe um código único; o participante autenticado vê, em “Meus ingressos”, o evento, o status e o código de cada ingresso que comprou, e não vê ingressos de terceiros. *(R09)*
- **AC-F02-12 — Recusa libera vaga.** Um ingresso pendente ocupa vaga até a resposta do gateway; quando fica `declined`, a vaga é liberada e uma compra seguinte pode ocupá-la. *(R05, R08)*
- **AC-F02-13 — Preço pago congelado.** O ingresso registra o preço vigente no momento da compra; alterações posteriores no preço do evento não alteram o ingresso nem a receita futura dele. *(R03, R12)*
- **AC-F02-14 — Evento indisponível.** O serviço de compra recusa evento rascunho, cancelado ou inexistente, sem criar ingresso. *(R02, R11)*
- **AC-F02-15 — Callback condicional.** O callback do gateway só altera um ingresso que ainda esteja `pending`; se o ingresso já estiver `cancelled` ou `refunded`, o callback não altera nada. *(R11)*
- **AC-F02-16 — Vínculo por canal.** Compras da vitrine ficam vinculadas ao participante; compras de parceiro usam e-mail do comprador e não criam vínculo com conta; ambas contam igualmente em lotação, painel, check-in e cancelamento. *(R06, R09)*

### 5.3 F03 — partner-api

**Wave:** 3 (paralela)  
**Regras donas:** observa R02, R05–R09; expõe o contrato fixo  
**Pasta prevista:** `docs/features/F03-partner-api/`

**Objetivo.** Expor o contrato fixo `/api/partner/*` para o parceiro externo, autenticado por `X-Api-Key`, sem duplicar regra de negócio. A F03 é um adaptador HTTP fino sobre eventos da F01 e compra/ingressos da F02.

**Provides.**

| ID | Capacidade | Contrato observável |
|---|---|---|
| P03-AUTH | Autenticação de parceiro | Guarda `X-Api-Key` em todas as rotas; ausência ou chave inválida retorna `401` com `{"error":"unauthorized"}`. |
| P03-LIST | Listagem de eventos à venda | `GET /api/partner/events` retorna apenas publicados e não cancelados, com `id`, `name`, `startsAt`, `priceCents` e `availableSeats` (R05). |
| P03-BUY | Compra de um ingresso | `POST /api/partner/events/{eventId}/purchases` valida corpo, evento e vaga, chama o motor da F02 e retorna `202` com `ticketId`, `code` e `status: pending`. |
| P03-TICKET | Consulta de ingresso | `GET /api/partner/tickets/{ticketId}` retorna `ticketId`, `code`, `eventId`, `status` e `checkedIn` de qualquer canal, ou `404 ticket_not_found`. |

**Consumes.**

- **F01:** P01-EVENTS e P01-SEED (eventos, campos, visibilidade e chave de parceiro).
- **F02:** P02-AVAILABILITY, P02-PURCHASE e P02-TICKETS (disponibilidade, motor atômico e leitura de ingressos).

**Fora desta feature.** Novas regras de preço, estoque ou status; UI; criação de eventos; cancelamento; check-in. A F03 não mantém estoque próprio nem tabela própria de ingressos.

**Critérios de aceite.**

- **AC-F03-01 — Autenticação obrigatória.** As três rotas respondem `401` com `{"error":"unauthorized"}` quando `X-Api-Key` está ausente ou inválido; a checagem de chave ocorre antes de qualquer validação de corpo, evento ou vaga. *(sem regra de produto)*
- **AC-F03-02 — Listagem exata.** `GET /api/partner/events` retorna `200` com array de eventos publicados e não cancelados, cada um com `id`, `name`, `startsAt` ISO 8601 com offset, `priceCents` inteiro e `availableSeats` calculado por R05. Rascunhos e cancelados não aparecem. *(R02, R05)*
- **AC-F03-03 — Compra bem-sucedida.** `POST` com `buyerEmail` válido e `cardNumber` de 16 dígitos cria um ingresso pendente pelo motor da F02 e responde `202` com `ticketId`, `code` e `status: pending`; a compra não cria conta de participante e ocupa vaga. *(R06, R09)*
- **AC-F03-04 — Ordem de erros da compra.** Depois da chave, a ordem é: corpo inválido (campo faltando, e-mail mal formado ou cartão sem 16 dígitos) → `422` `invalid_request`; evento inexistente, rascunho ou cancelado → `404` `event_not_available`; falta de vaga → `409` `sold_out`. Uma condição de prioridade maior impede que a de prioridade menor seja retornada. *(R02, R07)*
- **AC-F03-05 — Consulta de ingresso.** `GET /api/partner/tickets/{ticketId}` retorna `200` com `ticketId`, `code`, `eventId`, `status` e `checkedIn` para ingresso de qualquer canal; ingresso inexistente retorna `404` `ticket_not_found`. O status reflete a transição do gateway e o `checkedIn` reflete o check-in. *(R08, R09)*
- **AC-F03-06 — Resposta assíncrona.** A compra responde `202` com `pending` imediatamente, sem esperar o gateway; consultas posteriores mostram `confirmed` ou `declined` conforme o cartão. *(R06, R08)*
- **AC-F03-07 — Vagas entre canais.** A listagem desconta ingressos pendentes e confirmados de ambos os canais; uma recusa libera a vaga na próxima consulta; evento cancelado não aparece e não aceita compra. *(R05, R07, R08)*
- **AC-F03-08 — Concorrência pela API.** Em um evento novo com lotação 5, 30 `POST`s simultâneos resultam em exatamente 5 respostas `202` e 25 respostas `409`; repetir em outro evento novo produz o mesmo resultado. *(R07)*
- **AC-F03-09 — Evento cancelado.** Após o cancelamento, o evento desaparece da listagem, a compra responde `404` `event_not_available`, e ingressos existentes continuam consultáveis com `refunded` ou `cancelled`; callback tardio não os altera. *(R02, R11)*
- **AC-F03-10 — Validação de corpo.** E-mail mal formado, campo faltando, JSON inválido e cartão sem exatamente 16 dígitos retornam `422` `invalid_request` e não criam ingresso. *(R06)*
- **AC-F03-11 — Chave da seed e README.** A chave de parceiro usada pela API é a criada pela seed e documentada no README; não há chave real de pagamento nem onboarding de parceiro. *(sem regra de produto)*
- **AC-F03-12 — Formato fixo.** IDs são strings; respostas são JSON UTF-8 com os nomes de campo e códigos de erro exatos do contrato; nenhuma rota altera o contrato por conveniência de implementação. *(sem regra de produto)*

### 5.4 F04 — checkin-dashboard

**Wave:** 3 (paralela)  
**Regras donas:** R10, R12  
**Pasta prevista:** `docs/features/F04-checkin-dashboard/`

**Objetivo.** Entregar as duas operações do organizador na página de gestão: check-in com a ordem e as mensagens exatas de R10 e painel com as definições exatas de R12. A F04 lê eventos da F01 e ingressos da F02; não cria compras, não altera status de ingresso e não implementa cancelamento.

**Provides.**

| ID | Capacidade | Contrato observável |
|---|---|---|
| P04-CHECKIN | Check-in por código | Campo na página de gestão, consulta escopada ao evento, ordem 1–5 e mensagens exatas de R10; marca `checkedIn` de forma atômica. |
| P04-DASHBOARD | Painel R12 | Confirmados, pendentes, check-ins, vagas disponíveis, receita e estornados, com as definições de R12, para os dois canais. |
| P04-UI | Seções na gestão | Seções de check-in e painel inseridas na página da F01, acessíveis apenas ao organizador dono. |

**Consumes.**

- **F01:** P01-EVENTS e P01-ACCESS (página de gestão, evento, status cancelado e autorização por dono).
- **F02:** P02-TICKETS e P02-AVAILABILITY (status, `checkedIn`, preço pago e vagas).

**Nota de integração.** A F04 lê o status do evento (F01) e dos ingressos (F02); a F05 é quem escreve as transições de cancelamento. Não há aresta de código entre F04 e F05; o encontro é verificado por XF-08.

**Fora desta feature.** Compra, gateway, criação de ingresso, cancelamento e API de parceiros.

**Critérios de aceite.**

- **AC-F04-01 — Check-in na gestão.** A página de gestão do evento exibe o campo de check-in apenas para o organizador dono; o campo aceita um código e exibe a mensagem resultante. *(R04, R10, R13)*
- **AC-F04-02 — Código inválido ou de outro evento.** Código inexistente ou pertencente a outro evento exibe `Ingresso inválido para este evento`; essa verificação vem antes de qualquer outra. *(R10)*
- **AC-F04-03 — Evento cancelado.** Em evento cancelado, a página exibe `Evento cancelado` no lugar do campo ou, se o campo continuar disponível, o check-in de qualquer código válido desse evento exibe `Evento cancelado` após a verificação de código. *(R10, R11)*
- **AC-F04-04 — Ingresso não confirmado.** Código válido de ingresso `pending`, `declined`, `cancelled` ou `refunded` exibe `Ingresso não confirmado`. *(R10)*
- **AC-F04-05 — Ingresso já utilizado.** Código de ingresso `confirmed` que já passou pelo check-in exibe `Ingresso já utilizado`. *(R10)*
- **AC-F04-06 — Entrada liberada.** Código de ingresso `confirmed`, ainda não utilizado, exibe `Entrada liberada` e marca o ingresso como utilizado; uma segunda tentativa exibe `Ingresso já utilizado`. *(R10)*
- **AC-F04-07 — Ordem completa.** As cinco situações são avaliadas na ordem exata de R10: código inválido/outro evento, evento cancelado, ingresso não confirmado, já utilizado, entrada liberada. Nenhuma mensagem posterior pode aparecer quando uma anterior for verdadeira. *(R10)*
- **AC-F04-08 — Check-in atômico.** Duas tentativas simultâneas com o mesmo código produzem no máximo uma `Entrada liberada`; as demais exibem `Ingresso já utilizado`, e `checkedIn` fica verdadeiro uma única vez. *(R10)*
- **AC-F04-09 — Definições do painel.** O painel mostra: Confirmados = ingressos `confirmed`, incluindo os que já passaram pelo check-in; Pendentes = `pending`; Check-ins = `confirmed` com check-in; Vagas disponíveis = R05; Receita = soma do preço pago dos `confirmed`; Estornados = `refunded`. *(R12, R05)*
- **AC-F04-10 — Receita pelo preço pago.** A receita usa o preço registrado no ingresso no momento da compra, não o preço atual do evento; check-in não remove o ingresso dos confirmados nem da receita. *(R03, R12)*
- **AC-F04-11 — Ambos os canais.** Ingressos comprados na vitrine e pela API contam igualmente nos seis números do painel, sem filtro por comprador ou canal. *(R12)*
- **AC-F04-12 — Painel de evento cancelado.** Após o cancelamento, o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados igual ao número de ingressos `refunded`. *(R11, R12)*
- **AC-F04-13 — Isolamento do painel e do check-in.** Organizador B não vê o painel nem usa o check-in de evento de A, inclusive por URL direta; participante e visitante não acessam as seções. *(R13)*

### 5.5 F05 — event-cancellation

**Wave:** 3 (paralela)  
**Regras donas:** R11  
**Pasta prevista:** `docs/features/F05-event-cancellation/`

**Objetivo.** Implementar o cancelamento irreversível de evento publicado e a transição em massa de ingressos, bloqueando qualquer efeito de resposta tardia do gateway. A F05 altera o status do evento e dos ingressos usando os contratos da F01 e da F02; não duplica compra, check-in nem painel.

**Provides.**

| ID | Capacidade | Contrato observável |
|---|---|---|
| P05-CANCEL | Cancelamento irreversível | Ação na página de gestão, exclusiva do organizador dono, apenas para evento `published`; grava `cancelled` e impede edição, republicação e novas vendas. |
| P05-TRANSITIONS | Transições em massa | Em transação, confirmados viram `refunded` e pendentes viram `cancelled` em até 10 s; todos os canais e ingressos já utilizados são incluídos. |
| P05-GUARD | Bloqueio de callback tardio | Respostas do gateway posteriores ao cancelamento não alteram ingressos `cancelled` ou `refunded`; o callback só atualiza `pending`. |
| P05-UI | Operação na gestão | Controle de cancelamento com confirmação, estado read-only após o cancelamento e remoção das ações de edição/publicação. |

**Consumes.**

- **F01:** P01-EVENTS, P01-ACCESS e P01-DB (evento, status, página de gestão e autorização por dono).
- **F02:** P02-TICKETS, P02-GATEWAY e P02-AVAILABILITY (ingressos, callback condicional e disponibilidade).

**Fora desta feature.** Compra, gateway próprio, check-in e painel. A F05 apenas grava os estados que a F04 lê e que a F03 expõe.

**Critérios de aceite.**

- **AC-F05-01 — Elegibilidade do cancelamento.** Somente o organizador dono cancela um evento `published`; organizador B não cancela evento de A, e evento `draft` não é cancelável pela ação de R11. *(R11, R13)*
- **AC-F05-02 — Irreversibilidade.** Após cancelar, o evento fica `cancelled` de forma terminal; não pode ser editado, republicado nem reaberto, e a página não oferece essas ações. *(R04, R11)*
- **AC-F05-03 — Fora de venda.** O evento cancelado sai imediatamente da vitrine e da listagem de parceiros, não aceita compra e tem vagas disponíveis 0. *(R02, R05, R11)*
- **AC-F05-04 — Transições em até 10 segundos.** Em até 10 segundos do cancelamento, todos os ingressos `confirmed` do evento ficam `refunded` e todos os `pending` ficam `cancelled`; ingressos já utilizados também são estornados. *(R11)*
- **AC-F05-05 — Gateway tardio.** Respostas de aprovação ou recusa que cheguem depois do cancelamento não alteram os ingressos; um cartão lento `0003` ou `0004` respondido após 30–40 segundos continua `cancelled` ou `refunded`. *(R11)*
- **AC-F05-06 — Corrida entre aprovação e cancelamento.** Se a aprovação do gateway e o cancelamento concorrerem, o resultado final é sempre `refunded` ou `cancelled`, nunca um ingresso `confirmed` em evento cancelado. *(R11)*
- **AC-F05-07 — Painel após cancelamento.** O painel do evento cancelado mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados igual ao total de confirmados convertidos. *(R11, R12)*
- **AC-F05-08 — Check-in após cancelamento.** O check-in de um ingresso do evento cancelado exibe `Evento cancelado` (ou a mensagem aparece no lugar do campo), nunca `Entrada liberada`. *(R10, R11)*
- **AC-F05-09 — API após cancelamento.** A listagem de parceiros exclui o evento, a compra responde `404` `event_not_available` e a consulta de ingressos existentes reflete `refunded` ou `cancelled`. *(R02, R11)*
- **AC-F05-10 — Cancelamento idempotente.** Repetir a ação de cancelar não altera novamente status, receita ou ingressos e não produz efeito duplicado. *(R11)*
- **AC-F05-11 — Todos os canais.** Ingressos comprados na vitrine e pela API são transicionados igualmente; não há canal que escape do cancelamento. *(R11, R12)*
- **AC-F05-12 — Interface read-only.** A página do evento cancelado permanece acessível ao organizador dono para consulta e painel, mas sem ações de edição, publicação ou novo cancelamento, e com a operação de cancelamento indisponível. *(R04, R11)*

## 6. Grafo de dependências e waves

### 6.1 Grafo

Cada seta representa uma dependência de consumo: a feature na ponta da seta consome uma capacidade da feature na origem. Só existem arestas para capacidades declaradas em “Provides”/“Consumes”. As features da Wave 3 não têm arestas entre si; a integração delas é verificada por critérios cross-feature de integração (XF-08 e XF-09).

```mermaid
flowchart LR
  subgraph W1["Wave 1 — sequencial"]
    F01["F01 — foundation-events<br/>harness · DB · auth · eventos · R01–R04, R13"]
  end
  subgraph W2["Wave 2 — sequencial"]
    F02["F02 — purchase-gateway<br/>compra atômica · gateway · R05–R09"]
  end
  subgraph W3["Wave 3 — paralela"]
    F03["F03 — partner-api<br/>contrato fixo /api/partner/*"]
    F04["F04 — checkin-dashboard<br/>R10 · R12"]
    F05["F05 — event-cancellation<br/>R11"]
  end

  F01 -->|"eventos, auth, seed"| F02
  F01 -->|"eventos, seed, visibilidade"| F03
  F02 -->|"motor de compra, vagas, ingressos"| F03
  F01 -->|"página de gestão, auth/R13"| F04
  F02 -->|"ingressos, status, preço pago, vagas"| F04
  F01 -->|"evento, status, auth/R13"| F05
  F02 -->|"ingressos, callback, vagas"| F05
```

### 6.2 Arestas e handoffs

| Aresta | ID | Capacidade provida pela origem | Uso no destino | Critério cross-feature |
|---|---|---|---|---|
| F01 → F02 | E-01 | Eventos, ciclo de vida, preço, lotação, auth e seed | Lê evento, status, preço e sessão para criar o ingresso e publicar a vitrine | XF-01 |
| F01 → F03 | E-02 | Eventos visíveis, campos e chave de parceiro | Lê eventos e chave para listar e iniciar compras | XF-02 |
| F02 → F03 | E-03 | Motor atômico, disponibilidade e leitura de ingressos | Delega compra, disponibilidade e consulta ao motor | XF-03 |
| F01 → F04 | E-04 | Página de gestão, evento e autorização por dono | Renderiza check-in e painel na página do dono | XF-04 |
| F02 → F04 | E-05 | Ingressos, status, `checkedIn`, preço pago e vagas | Lê esses dados para check-in e números do painel | XF-05 |
| F01 → F05 | E-06 | Evento, status e autorização por dono | Usa evento/status/auth para executar o cancelamento | XF-06 |
| F02 → F05 | E-07 | Ingressos, transições e callback do gateway | Lê ingressos/callback e transiciona em massa, bloqueando respostas tardias | XF-07 |

> **Sem arestas na Wave 3.** F03, F04 e F05 compartilham o schema e os contratos já entregues por F01/F02, mas não importam código umas das outras. F05 escreve os estados `events.status='cancelled'`, `tickets.status='refunded'` e `tickets.status='cancelled'`; F03 e F04 apenas os leem. Esse encontro é coberto por XF-08 e XF-09, que são critérios de integração, não arestas de código. Se uma feature da Wave 3 precisar de código de outra, a aresta deve ser movida para uma wave anterior e o PRD atualizado.

### 6.3 Waves

| Wave | Modo | Features | Depende de | Regras | Saída |
|---|---|---|---|---|---|
| 1 | Sequencial | F01 — foundation-events | — | R01, R02, R03, R04, R13 | Harness, DB, seed, auth, eventos, publicação e R13 verdes no contrato de F01. |
| 2 | Sequencial | F02 — purchase-gateway | F01 | R05, R06, R07, R08, R09 | Compra atômica, gateway, vitrine, “Meus ingressos” e concorrência verdes no contrato de F02. |
| 3 | Paralela | F03 — partner-api<br/>F04 — checkin-dashboard<br/>F05 — event-cancellation | F01, F02 | F03: R02, R05–R09<br/>F04: R10, R12<br/>F05: R11 | Três branches e três PRs, abertos a partir da mesma `main`; contratos verdes; XF-08 e XF-09 verdes após a integração. |

**Regras de execução da Wave 3.**

- As três features começam somente depois que F01 e F02 estão na `main` e seus contratos estão congelados.
- Cada feature é implementada em sua própria branch/worktree, ao mesmo tempo; a integração é feita por PRs separados.
- A primeira submissão de cada PR da Wave 3 é anterior ao último commit dos outros PRs da mesma wave, comprovando o paralelismo no GitHub.
- F05 pode ser integrada antes ou depois de F03/F04; os critérios XF-08/XF-09 são executados depois que as três estiverem na `main`.
- A Wave 3 é a wave paralela exigida pelo brief. F01 e F02 são sequenciais por serem fundação e motor transacional.

## 7. Critérios cross-feature

Os critérios XF-01 a XF-07 correspondem, um para um, às sete arestas do grafo. XF-08 e XF-09 cobrem o encontro das três features da Wave 3, que não têm aresta de código entre si. Cada XF deve aparecer no contrato de pelo menos uma das features envolvidas.

### 7.1 Critérios por aresta

- **XF-01 — E-01 (F01 → F02): o evento da F01 governa a compra da F02.** Crie o evento E1 como rascunho do organizador A, com lotação 2 e preço R$ 100,00. A vitrine não oferece E1 e o serviço de compra o considera indisponível. Publique E1; o participante da seed compra com cartão `4000000000000001`, e o ingresso nasce `pending`, ocupando 1 vaga. Altere o preço para R$ 150,00 e faça a segunda compra: o primeiro ingresso mantém o preço pago de R$ 100,00 e o segundo registra R$ 150,00. Com 2 vagas ocupadas, reduzir a lotação para 1 é rejeitado; aumentar para 3 é aceito. *(R02, R03, R05, R06)*

- **XF-02 — E-02 (F01 → F03): o evento e a chave da F01 chegam à API de parceiros.** Com a chave criada pela seed, crie E1 como rascunho pela F01; `GET /api/partner/events` não inclui E1. Publique E1; a listagem passa a retornar exatamente o mesmo `id`, `name`, `startsAt`, `priceCents` e `availableSeats` calculado por R05. Edite nome e preço pela F01; a próxima consulta da API reflete os novos valores. *(R02, R05)*

- **XF-03 — E-03 (F02 → F03): a API de parceiros usa o mesmo motor atômico da F02.** Crie um evento E4 com lotação 5 e dispare 30 compras simultâneas pela API; o resultado é exatamente 5 respostas `202` e 25 respostas `409`, repetível em um evento novo E5. Cada `202` retorna um ingresso `pending` consultável pela F02/F03, que depois transiciona conforme o gateway; uma recusa libera a vaga para a próxima compra. Não existe estoque paralelo na F03. *(R05, R06, R07, R08, R09)*

- **XF-04 — E-04 (F01 → F04): a página e a autorização da F01 entregam o check-in e o painel da F04.** Autenticado como A, abra a URL de gestão de E1 fornecida pela F01 e use o check-in e o painel da F04. Copie a URL; autenticado como B, abra a mesma URL e confirme que nenhum dado de E1 aparece. Repita como participante da seed e deslogado e confirme que a área de organizador não é acessível. O check-in e o painel só funcionam para o dono. *(R04, R13)*

- **XF-05 — E-05 (F02 → F04): ingressos e estados da F02 alimentam o check-in e o painel da F04.** Com E1 de lotação 4, compre T1 pela vitrine com `0001` (confirmado) e T2 pela API com `0004` (pendente). No check-in de E1: o código de T1 produz `Entrada liberada`; repetir produz `Ingresso já utilizado`; o código de T2 produz `Ingresso não confirmado`. Nesse momento o painel mostra Confirmados 1, Pendentes 1, Check-ins 1, Vagas disponíveis 2, Receita igual ao preço pago por T1 e Estornados 0. Passados os 30–40 s, T2 fica `declined`; o painel passa a Pendentes 0, Vagas disponíveis 3 e Receita inalterada. *(R03, R05, R06, R08, R09, R10, R12)*

- **XF-06 — E-06 (F01 → F05): o ciclo de vida e a autorização da F01 sustentam o cancelamento da F05.** A cria e publica E3 pela F01; a página de gestão oferece a ação de cancelamento implementada pela F05. B não consegue cancelar E3; um evento em rascunho não é cancelável. Após A cancelar, o evento fica `cancelled`, a página vira read-only e as ações de edição e publicação desaparecem. *(R02, R04, R11, R13)*

- **XF-07 — E-07 (F02 → F05): ingressos e gateway da F02 são transicionados pela F05.** Crie E3 com lotação 5. Compre T5 pela API com `0003` (aprovação lenta, 30–40 s) e T6 com `0001` (confirmação rápida); espere T6 confirmar e cancele E3 antes de T5 responder. Em até 10 s, T6 fica `refunded` e T5 fica `cancelled`; após 45 s, ambos continuam nesses estados. O painel mostra Confirmados 0, Pendentes 0, Receita R$ 0,00 e Estornados 1. *(R05, R06, R08, R11, R12)*

### 7.2 Critérios de integração da Wave 3

- **XF-08 — Integração F05 + F04: evento cancelado não deixa ninguém entrar.** Após XF-07, use o código de T6 no check-in de E3. A resposta é `Evento cancelado`, ou a página exibe essa mensagem no lugar do campo. Nenhuma tentativa produz `Entrada liberada`; o painel de E3 mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados 1. *(R10, R11, R12)*

- **XF-09 — Integração F05 + F03: o cancelamento fecha a API de parceiros.** Após XF-07, `GET /api/partner/events` não lista E3; `POST /api/partner/events/{E3}/purchases` responde `404` `event_not_available`; `GET /api/partner/tickets/{T6}` retorna `refunded` e `GET .../{T5}` retorna `cancelled` depois de 45 s, sem mudança posterior. *(R02, R05, R07, R11)*

### 7.3 Regra de cobertura

- Cada aresta E-01 a E-07 tem exatamente um critério cross-feature dedicado (XF-01 a XF-07).
- XF-08 e XF-09 são obrigatórios nos contratos de F04 e F03, respectivamente, e também devem ser citados nos contratos de F05.
- Um contrato de feature não pode alterar um critério cross-feature; se a implementação exigir mudança, o PRD e os contratos envolvidos são atualizados antes da avaliação.
- A avaliação de uma feature não substitui a avaliação de integração da Wave 3. O Fluxo do avaliador na `main` é a verificação final.

## 8. Requisitos de harness e não funcionais

### 8.1 Ambiente e comandos

- Stack: Node.js LTS, TypeScript, Fastify, EJS renderizado no servidor e PostgreSQL 16 em `compose.yml`. Não há SPA nem framework de front-end.
- `./scripts/up.sh` sobe tudo a partir de um clone limpo, com `.env` criado a partir de `.env.example` se necessário, migrations aplicadas, seed carregada e produto acessível.
- `./scripts/down.sh` derruba tudo que a subida iniciou; nenhuma porta do produto responde e nenhum container do projeto continua rodando.
- `./scripts/gates.sh` roda os gates automatizados e passa na `main`; inclui typecheck e testes de unidade, integração e concorrência.
- Fluxo do avaliador: `$WEB` e `$API` são informados no README; a API de parceiros fica sob `/api/partner`.
- O modo padrão não usa chave real de pagamento; o gateway é simulado.

### 8.2 Segurança e dados

- Senhas de participante e organizador são armazenadas com hash; nunca em texto puro.
- Sessões usam cookie com `HttpOnly` e `SameSite`; a área de organizador exige papel de organizador.
- A chave de parceiro é comparada no servidor; sem chave ou com chave inválida, as três rotas respondem `401`.
- Número completo de cartão não é persistido; no máximo os quatro últimos dígitos podem ser guardados para diagnóstico.
- Toda consulta de organizador inclui o `organizer_id` da sessão; acesso a evento alheio retorna 404/sem dados, não 403 com dados.
- IDs externos são strings opacas; não expor sequenciais internos.

### 8.3 Dinheiro e tempo

- Valores monetários são inteiros em centavos; a API expõe `priceCents`; a interface formata em reais.
- Datas são armazenadas como `timestamptz`; a API expõe ISO 8601 com offset. O fluxo do avaliador usa datas com pelo menos um dia de folga, então detalhes de fuso não são critério de produto.
- `startsAt` é validado no servidor como futuro na criação e na edição.

### 8.4 Prazos e concorrência

- Compra responde imediatamente com `pending`; o gateway responde em 2–5 s ou 30–40 s conforme o cartão.
- Cancelamento transiciona os ingressos em até 10 s.
- A garantia de R07 é provada por rajada de 30 compras simultâneas em evento de lotação 5, repetida em pelo menos dois eventos novos, com exatamente 5 aceites e 25 recusas.
- A receita e o painel são lidos do banco a cada carregamento; não há atualização em tempo real.

### 8.5 Seed e credenciais

- A seed cria dois organizadores, um participante e uma chave de parceiro; pode rodar novamente sem erro e sem duplicar.
- As credenciais dos organizadores A e B, do participante e a chave de parceiro ficam no README.
- Organizador não se cadastra pelo produto; contas de organizador vêm exclusivamente da seed.

### 8.6 Avaliação e estado

- Cada feature é avaliada contra seu contrato por um agente separado do implementador, com contexto separado.
- Cada avaliação gera um novo relatório em `reports/eval-NNN.md`, numerado globalmente, com data, commit avaliado, ferramenta, modelo, veredito por item e evidência.
- Relatório commitado é imutável: não é editado, renomeado nem amendado; correções geram uma nova avaliação e um novo relatório.
- `project-state.json` registra, por feature, o status e o caminho do relatório mais recente; na entrega final, todas as features estão concluídas e todos os caminhos existem.
- Se uma feature posterior mudar o comportamento de outra, a regressão é pega pelo Fluxo do avaliador executado na `main` ao final.

## 9. Rastreabilidade

### 9.1 Regras R01–R13

| Regra | Critérios que a citam explicitamente |
|---|---|
| R01 | AC-F01-03, AC-F01-04 |
| R02 | AC-F01-03, AC-F01-05, AC-F02-04, AC-F02-14, AC-F03-02, AC-F03-04, AC-F03-09, AC-F05-03, AC-F05-09, XF-01, XF-02, XF-06, XF-09 |
| R03 | AC-F01-07, AC-F01-08, AC-F02-13, AC-F04-10, XF-01, XF-05 |
| R04 | AC-F01-06, AC-F04-01, AC-F05-02, AC-F05-12, XF-04, XF-06 |
| R05 | AC-F01-07, AC-F02-03, AC-F02-04, AC-F02-12, AC-F03-02, AC-F03-07, AC-F04-09, AC-F05-03, XF-01, XF-02, XF-03, XF-05, XF-07, XF-09 |
| R06 | AC-F02-02, AC-F02-08, AC-F02-10, AC-F02-16, AC-F03-03, AC-F03-06, AC-F03-10, XF-01, XF-03, XF-05, XF-07 |
| R07 | AC-F02-04, AC-F02-05, AC-F02-06, AC-F03-04, AC-F03-07, AC-F03-08, XF-03, XF-09 |
| R08 | AC-F02-01, AC-F02-07, AC-F02-08, AC-F02-12, AC-F03-05, AC-F03-06, AC-F03-07, XF-03, XF-05, XF-07 |
| R09 | AC-F02-11, AC-F02-16, AC-F03-03, AC-F03-05, XF-03, XF-05 |
| R10 | AC-F04-01, AC-F04-02, AC-F04-03, AC-F04-04, AC-F04-05, AC-F04-06, AC-F04-07, AC-F04-08, AC-F05-08, XF-05, XF-08 |
| R11 | AC-F01-04, AC-F02-01, AC-F02-14, AC-F02-15, AC-F03-09, AC-F04-03, AC-F04-12, AC-F05-01, AC-F05-02, AC-F05-03, AC-F05-04, AC-F05-05, AC-F05-06, AC-F05-07, AC-F05-08, AC-F05-09, AC-F05-10, AC-F05-11, AC-F05-12, XF-06, XF-07, XF-08, XF-09 |
| R12 | AC-F02-13, AC-F04-09, AC-F04-10, AC-F04-11, AC-F04-12, AC-F05-07, AC-F05-11, XF-05, XF-07, XF-08 |
| R13 | AC-F01-02, AC-F01-09, AC-F01-10, AC-F04-01, AC-F04-13, AC-F05-01, XF-04, XF-06 |

### 9.2 Arestas e critérios cross-feature

| Aresta | Critério dedicado |
|---|---|
| E-01 F01 → F02 | XF-01 |
| E-02 F01 → F03 | XF-02 |
| E-03 F02 → F03 | XF-03 |
| E-04 F01 → F04 | XF-04 |
| E-05 F02 → F04 | XF-05 |
| E-06 F01 → F05 | XF-06 |
| E-07 F02 → F05 | XF-07 |
| Integração F05 + F04 (sem aresta) | XF-08 |
| Integração F05 + F03 (sem aresta) | XF-09 |

## 10. Fora de escopo

Os itens abaixo não são entregues nem avaliados neste MVP:

- Deploy, hospedagem, ambientes além do local e pipeline de produção. O produto roda localmente por `compose.yml`.
- Gateway de pagamento real, adquirente, captura, estorno financeiro real, conciliação, webhooks de terceiros ou qualquer chave de pagamento real. O gateway é simulado.
- E-mail, SMS, push, notificações, lembretes e comunicação com compradores.
- App mobile, SPA, design visual, auditoria de acessibilidade, internacionalização e identidade visual. Nenhum critério avalia design.
- Cadastro de organizador pelo produto, recuperação de senha, login social/OAuth, MFA, convite ou troca de organizador.
- Mais de um ingresso por compra, mapa de assentos, fila de espera, lista de interessados, cancelamento ou transferência de ingresso pelo participante, reembolso solicitado pelo participante, parcelamento, cupom, imposto ou taxa de serviço.
- Atualização em tempo real (WebSocket, SSE, polling automático). Recarregar a página para ver o novo status basta.
- Fuso horário sofisticado, calendário, recorrência de eventos ou regras de horário de verão.
- Onboarding de parceiro, gestão/rotação de chaves, rate limiting, versionamento da API de parceiros ou webhooks para parceiros. A API tem apenas as três rotas do contrato fixo e uma chave estática da seed.
- Administração global, multi-tenant, painel de super-admin, analytics, relatórios além do painel do evento, logs de auditoria e observabilidade de produção.
- Exclusão de evento, volta de publicado para rascunho, edição de evento cancelado ou reabertura.
- Busca, filtros, paginação, upload de imagens/capas e conteúdo rico de evento.
- Check-in por QR code, leitor de código de barras ou hardware; o check-in é por código digitado.
- Alta disponibilidade, escalabilidade horizontal, backup/restore, balanceamento de carga, múltiplas instâncias do app ou processamento distribuído do gateway.
- Segurança de produção além da linha de base descrita na seção 8.2 (por exemplo, WAF, gestão de segredos em nuvem, pentest).

## 11. Checklist de conformidade do PRD

- [x] Pelo menos 5 features com ID: F01, F02, F03, F04, F05.
- [x] Cada feature declara Provides e Consumes.
- [x] Grafo de dependências em Mermaid com 7 arestas.
- [x] Três waves, com a Wave 3 contendo três features em paralelo.
- [x] Pelo menos um critério cross-feature para cada uma das 7 arestas: XF-01 a XF-07.
- [x] Critérios de aceite por feature: AC-F01 a AC-F05.
- [x] Todas as regras R01–R13 citadas explicitamente em critérios e mapeadas na seção 9.
- [x] Seção “Fora de escopo”.
- [x] Critérios de integração adicionais para o encontro da Wave 3: XF-08 e XF-09.
