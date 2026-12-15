# AGENTS.md — Catraca

> **Porta de entrada dos agentes.** Leia este arquivo antes de implementar, revisar ou avaliar qualquer coisa neste repositório. Ele define a stack, os comandos oficiais, o mapa dos artefatos e as regras de engenharia que não podem regredir.

## 1. Ordem de leitura

1. `AGENTS.md` (este arquivo).
2. `docs/brief.md` — brief normativo da fundadora, com as regras R01–R13.
3. `docs/prd.md` — features, Provides/Consumes, waves, critérios de aceite e critérios cross-feature.
4. `docs/features/<F0X>/spec.md`, `plan.md` e `contract.md` — decisões técnicas, etapas e contrato verificável da feature em trabalho.
5. `project-state.json` — status real e relatório mais recente de cada feature.
6. `reports/eval-NNN.md` — avaliação independente mais recente da feature.

O brief vence em comportamento observável. O PRD vence em fronteiras entre features, waves e critérios. Em caso de dúvida, não invente: atualize os artefatos de planejamento antes de mudar o comportamento.

## 2. Produto e stack

A Catraca vende ingressos para eventos pequenos. O MVP tem vitrine pública, compra de participante, “Meus ingressos”, área de organizador com eventos, publicação, cancelamento, check-in e painel, e uma API de parceiros com contrato fixo. O gateway de pagamento é simulado e assíncrono.

| Camada | Decisão obrigatória |
|---|---|
| Runtime | Node.js LTS (versão fixada em `.nvmrc`/`engines`). |
| Linguagem | TypeScript em modo `strict`. |
| HTTP | Fastify, servindo a interface e a API de parceiros no mesmo processo. |
| Interface | EJS renderizado no servidor; HTML server-side. Não usar SPA nem framework de front-end. |
| Banco | PostgreSQL 16, obrigatoriamente como serviço do `compose.yml`. |
| Acesso a dados | SQL explícito via `pg` e migrations SQL versionadas. O `SELECT ... FOR UPDATE` de R07 precisa ser visível no código; ORM não pode esconder a transação. |
| Ambiente | Docker Compose ou Podman Compose, detectado pelos scripts. |
| Testes | Testes automatizados executados por `./scripts/gates.sh`, incluindo unidade, integração e concorrência. |
| Dinheiro | Inteiro em centavos no banco e na API (`priceCents`); formatação em reais apenas na interface. |
| Datas | `timestamptz` no banco; ISO 8601 com offset na API. |
| IDs externos | Strings opacas, por exemplo `evt_...` e `tkt_...`; não expor IDs sequenciais internos. |
| Sessão | Cookie com `HttpOnly` e `SameSite`; senha com hash forte. |
| Gateway | Simulado, assíncrono, sem nenhuma chave real. |

Decisões de arquitetura que não podem ser trocadas sem atualizar o PRD e os contratos: um único motor de compra para os dois canais, uma única função de disponibilidade, um único dono para check-in/painel e um único dono para cancelamento. O `compose.yml` deve subir o PostgreSQL 16; o app pode ser um serviço do mesmo compose ou um processo iniciado por `up.sh`, desde que `down.sh` encerre tudo que a subida iniciou.

## 3. Comandos oficiais

Estes são os três comandos do harness. Não renomeie, não crie um quarto comando obrigatório e não documente outro caminho como oficial.

```bash
./scripts/up.sh      # sobe o produto completo a partir de um clone limpo
./scripts/down.sh    # derruba tudo que a subida iniciou
./scripts/gates.sh   # roda os gates automatizados do projeto
```

| Comando | Contrato de comportamento |
|---|---|
| `./scripts/up.sh` | Cria `.env` a partir de `.env.example` se não existir; detecta `docker compose` ou `podman compose`; sobe o PostgreSQL 16 e o app; aplica migrations; executa a seed; espera o produto responder; só então retorna. Em clone limpo, não exige nenhum outro passo. |
| `./scripts/down.sh` | Encerra o app e os containers do projeto; remove órfãos; é idempotente; não deixa porta do produto respondendo nem container do projeto rodando. |
| `./scripts/gates.sh` | Instala dependências reprodutivelmente, roda typecheck e todos os testes automatizados, incluindo contrato e concorrência; passa na `main`; não depende de chave real de pagamento nem de stack já no ar. |

**Detecção de Compose.** Os três scripts devem usar a mesma detecção, nesta ordem:

```bash
#!/usr/bin/env bash
set -euo pipefail

if docker compose version >/dev/null 2>&1; then
  COMPOSE=(docker compose)
elif podman compose version >/dev/null 2>&1; then
  COMPOSE=(podman compose)
else
  echo "Erro: Docker Compose ou Podman Compose é obrigatório." >&2
  exit 1
fi
```

Regras dos scripts:

- Use `#!/usr/bin/env bash` e `set -euo pipefail`.
- `up.sh` deve ser seguro em clone limpo e em reexecução; a seed é idempotente.
- `down.sh` não pode exigir flags especiais e deve ser seguro se nada estiver rodando.
- `gates.sh` pode subir um banco efêmero e derrubá-lo ao final; não pode depender de dados deixados por uma execução anterior.
- Os testes podem usar `GATEWAY_DELAY_SCALE` menor para acelerar, mas o valor padrão do produto e do ambiente do avaliador é sempre `1`.
- Endereço padrão do produto: `http://localhost:3000`; API de parceiros: `http://localhost:3000/api/partner`. Se a porta mudar, README, `.env.example` e scripts mudam juntos.

## 4. Mapa completo de artefatos

| Caminho | Papel | Regra |
|---|---|---|
| `AGENTS.md` | Porta de entrada dos agentes | Mantém stack, comandos, mapa e regras críticas. |
| `README.md` | Guia do avaliador e do revisor | Obrigatório: como rodar, endereços `$WEB`/`$API`, credenciais da seed, chave de parceiro, mapa dos artefatos, decisões de arquitetura e links dos PRs da wave paralela. |
| `docs/brief.md` | Brief normativo da fundadora | Não editar. É a fonte de R01–R13 e do Fluxo do avaliador. |
| `docs/prd.md` | PRD | Fonte de features, Provides/Consumes, grafo, waves, critérios AC-* e XF-*. |
| `docs/features/F01-foundation-events/spec.md` | Spec da F01 | Decisões técnicas, modelo, contratos internos e riscos. |
| `docs/features/F01-foundation-events/plan.md` | Plano da F01 | Etapas ordenadas, dependências, testes e critérios de parada. |
| `docs/features/F01-foundation-events/contract.md` | Contrato da F01 | Pré-requisitos, itens verificáveis e mapeamento de cada AC-* da F01 para ao menos um item. |
| `docs/features/F02-purchase-gateway/{spec,plan,contract}.md` | Artefatos da F02 | Mesmos requisitos da F01. |
| `docs/features/F03-partner-api/{spec,plan,contract}.md` | Artefatos da F03 | Mesmos requisitos; contrato fixo da API é imutável. |
| `docs/features/F04-checkin-dashboard/{spec,plan,contract}.md` | Artefatos da F04 | Mesmos requisitos; mensagens de R10 são strings exatas. |
| `docs/features/F05-event-cancellation/{spec,plan,contract}.md` | Artefatos da F05 | Mesmos requisitos; R11 é o foco. |
| `reports/eval-NNN.md` | Relatório de avaliação independente | Numeração global e sequencial; imutável após commit; ver seção 7. |
| `project-state.json` | Memória do projeto | Status e `latestReport` por feature; precisa bater com a realidade na entrega. |
| `scripts/up.sh` | Subida oficial | Um comando, clone limpo, seed carregada. |
| `scripts/down.sh` | Derrubada oficial | Encerra tudo que a subida iniciou. |
| `scripts/gates.sh` | Gates oficiais | Typecheck, testes e contratos; passa na `main`. |
| `compose.yml` | Ambiente | PostgreSQL 16 e, se aplicável, o serviço do app. |
| `Dockerfile` | Imagem do app | Node.js LTS; usado se o app rodar em container. |
| `.env.example` | Variáveis públicas de exemplo | Inclui `GATEWAY_DELAY_SCALE=1`; não contém segredo real. |
| `migrations/` | Migrations SQL | Forward-only, versionadas, aplicadas na subida. |
| `seeds/` | Seed | Idempotente; dois organizadores, um participante e a chave de parceiro. |
| `src/` | Código da aplicação | Rotas, serviços, repositórios, templates EJS e views. |
| `tests/` | Testes automatizados | Inclui concorrência de R07, contrato de API e integrações XF-*. |

**Contratos.** Cada `contract.md` mapeia todos os critérios da feature no PRD para itens verificáveis e cobre ao menos um critério cross-feature de cada aresta que a feature consome ou provê. XF-08 e XF-09 devem aparecer nos contratos de F04, F03 e F05, conforme a seção 7 do PRD. O contrato é o acordo entre implementador e avaliador; não pode ser reescrito depois que a avaliação começou para “cabear” o resultado.

**README.** É a fonte para o avaliador. Deve conter os endereços `$WEB` e `$API`, as credenciais do organizador A, do organizador B e do participante, a chave de parceiro, o mapa dos artefatos e os links dos PRs da Wave 3. Nenhum segredo real de pagamento entra no README.

## 5. Features, waves e fluxo de trabalho

| Wave | Features | Modo |
|---|---|---|
| 1 | F01 — foundation-events | Sequencial; é a fundação. |
| 2 | F02 — purchase-gateway | Sequencial; depende da F01. |
| 3 | F03 — partner-api, F04 — checkin-dashboard, F05 — event-cancellation | Paralela; as três branches/worktrees partem da mesma `main` e são integradas por PRs. |

Regras de execução:

- Implemente uma feature por branch/worktree, com nome claro (`feat/F03-partner-api`, por exemplo).
- F01 e F02 são concluídas, avaliadas e integradas antes de abrir a Wave 3.
- As três features da Wave 3 começam juntas, com contratos congelados antes do código. Não pode haver aresta oculta entre elas; se uma precisar de código de outra, a dependência deve ser movida para uma wave anterior e o PRD atualizado.
- Cada feature tem seu PR, seus gates e sua avaliação independente. O merge da Wave 3 pode ocorrer em qualquer ordem, mas XF-08 e XF-09 só são considerados verdes depois que F03, F04 e F05 estiverem na `main`.
- O paralelismo é comprovado pelos PRs no GitHub: o primeiro commit de cada PR da Wave 3 é anterior ao último commit dos outros PRs da mesma wave.
- Depois do último merge, rode o Fluxo do avaliador inteiro contra a `main`, a partir de um clone limpo. É nessa etapa que regressões de integração aparecem.
- Atualize `project-state.json` somente com evidência real: status, commit e caminho do relatório mais recente.

## 6. Regras críticas de engenharia

Estas regras são auditadas pelo avaliador e não podem ser “resolvidas” no front-end, em memória ou por sorte de teste.

### 6.1 R07 — lotação sob concorrência

A linha do evento é o mutex da compra. Toda compra — vitrine ou API de parceiros — passa pelo mesmo serviço e executa, dentro de uma única transação:

1. `BEGIN`.
2. `SELECT ... FOR UPDATE` na linha do evento.
3. Validar que o evento está `published` e não cancelado.
4. Contar os ingressos `pending` e `confirmed` do evento.
5. Se `ocupadas >= lotação`, `ROLLBACK` e retornar `sold_out`.
6. Inserir o ingresso `pending`.
7. `COMMIT` e só então responder.

```sql
BEGIN;

SELECT id, status, capacity, price_cents
FROM events
WHERE id = $1
FOR UPDATE;

SELECT count(*) AS occupied
FROM tickets
WHERE event_id = $1
  AND status IN ('pending', 'confirmed');

-- Se occupied >= capacity: ROLLBACK e retorne sold_out.
-- Caso contrário:

INSERT INTO tickets (id, event_id, user_id, buyer_email, code, status, price_paid_cents)
VALUES ($2, $1, $3, $4, $5, 'pending', $6);

COMMIT;
```

Regras adicionais:

- O lock deve ocorrer **antes** de contar vagas e inserir o ingresso, na mesma transação. Não vale contar fora da transação e inserir depois.
- Não use `count` em cache, variável de processo, front-end ou leitura sem lock para decidir venda.
- A atualização de lotação de R03 também trava a linha do evento e reconta `pending + confirmed`; ela não pode reduzir a lotação abaixo do ocupado.
- O evento cancelado não vende, mesmo que a linha seja travada; disponibilidade é 0.
- O teste de prova é a rajada de 30 compras simultâneas em evento de lotação 5: exatamente 5 aceites e 25 recusas. Rode em pelo menos dois eventos novos; um teste que passa uma vez não prova a invariante.

### 6.2 R11 — cancelamento e callback tardio

O callback do gateway deve ser **condicional**. A atualização canônica é exatamente esta, com o status de destino vindo apenas do resultado do gateway:

```sql
UPDATE tickets SET status = $1 WHERE id = $2 AND status = 'pending';
```

Se `rowCount` for 0, não atualize nada. Nunca use `UPDATE tickets SET status = $1 WHERE id = $2` sem o guard `AND status = 'pending'`: é esse guard que impede uma resposta tardia de sobrescrever `cancelled` ou `refunded`.

O cancelamento de evento deve ocorrer em transação, com transições condicionais e em massa:

```sql
BEGIN;

UPDATE events
SET status = 'cancelled',
    cancelled_at = now()
WHERE id = $1
  AND status = 'published';

UPDATE tickets
SET status = CASE
  WHEN status = 'confirmed' THEN 'refunded'
  WHEN status = 'pending'   THEN 'cancelled'
END
WHERE event_id = $1
  AND status IN ('pending', 'confirmed');

COMMIT;
```

Regras adicionais:

- O `UPDATE` único com `CASE` evita a corrida de dois updates separados: uma aprovação do gateway que ocorra entre “confirmados → estornados” e “pendentes → cancelados” não pode sobrar como `confirmed`. Se preferir updates separados, trave as linhas dos ingressos do evento com `FOR UPDATE` antes de transicionar.
- Antes de transicionar os ingressos, confirme que o evento pertence ao organizador da sessão e que o `UPDATE` do evento afetou uma linha. Se não afetou, faça rollback e não toque nos ingressos.
- O cancelamento é terminal: evento `cancelled` não é editado, republicado nem reaberto; ingressos `cancelled`/`refunded` não voltam a `pending`/`confirmed`.
- A transição deve ocorrer em até 10 segundos; uma transação imediata atende.
- Callback posterior ao cancelamento, incluindo cartões lentos `0003`/`0004`, deve resultar em zero linhas afetadas e nenhuma mudança de status.
- Não apague ingressos para “limpar” o evento; o histórico e o painel dependem deles.

### 6.3 R10 — check-in: ordem exata e mensagens exatas

Na página de gestão do evento, o organizador informa o código. A **primeira** situação verdadeira, nesta ordem, define a mensagem:

1. Código não existe ou é de outro evento → `Ingresso inválido para este evento`
2. Evento cancelado → `Evento cancelado`
3. Ingresso não confirmado → `Ingresso não confirmado`
4. Ingresso já passou pelo check-in → `Ingresso já utilizado`
5. Nenhuma das anteriores → `Entrada liberada`

Regras adicionais:

- Busque o código já escopado no evento antes de avaliar as demais condições.
- Em evento cancelado, a interface pode esconder o campo e mostrar `Evento cancelado`; se o campo continuar visível, a lista acima vale integralmente.
- “Não confirmado” inclui `pending`, `declined`, `cancelled` e `refunded`.
- O check-in não muda o status do ingresso; ele grava o instante de check-in e o campo `checkedIn` passa a verdadeiro.
- A marcação de sucesso deve ser atômica:

```sql
UPDATE tickets
SET checked_in_at = now()
WHERE id = $1
  AND status = 'confirmed'
  AND checked_in_at IS NULL;
```

- Se o `UPDATE` não afetar linha depois de as condições anteriores terem sido satisfeitas, responda `Ingresso já utilizado`. Duas requisições simultâneas com o mesmo código não podem liberar duas entradas.
- As strings são exatas, com acentuação e caixa. Não traduza, não acrescente pontuação e não altere a ordem.

### 6.4 Gateway simulado e `GATEWAY_DELAY_SCALE`

O gateway é assíncrono e simulado. A compra responde imediatamente com `pending`; a resposta do gateway chega depois e transiciona o ingresso.

| Final do cartão | Resultado | Faixa padrão |
|---|---|---|
| `0001` | Aprovado | 2 a 5 segundos |
| `0002` | Recusado | 2 a 5 segundos |
| `0003` | Aprovado | 30 a 40 segundos |
| `0004` | Recusado | 30 a 40 segundos |
| Qualquer outro | Recusado | 2 a 5 segundos |

Regras adicionais:

- `GATEWAY_DELAY_SCALE=1` é o padrão obrigatório em `.env.example`, no compose e no modo usado pelo avaliador.
- A escala multiplica os dois limites da faixa. Use-a apenas para acelerar testes locais; não altere o padrão para “fazer o teste passar”.
- O cartão precisa ter exatamente 16 dígitos. Valide isso antes de criar o ingresso; cartão inválido não ocupa vaga.
- Nunca persista o número completo do cartão. Se necessário, guarde apenas os quatro últimos dígitos.
- A aprovação usa o callback condicional `pending → confirmed`; a recusa usa `pending → declined`. A recusa libera a vaga pela mudança de status, não por deleção.
- Um `0003`/`0004` pendente ocupa vaga durante os 30–40 segundos. Não há “reserva” fora do ingresso pendente.
- Não bloqueie a requisição de compra esperando o gateway; use timer/job em background e responda imediatamente.
- Nenhuma chave real de pagamento é aceita ou necessária.

### 6.5 Invariantes de produto que não podem regredir

| Regra | Implementação obrigatória |
|---|---|
| R01 | Nome, local, início futuro, lotação inteira ≥ 1 e preço > 0; validar início futuro na criação e na edição. |
| R02 | Evento nasce `draft`; somente `published` e não cancelado aparece na vitrine/API e aceita compra. |
| R03 | Lotação nunca abaixo de `pending + confirmed`; preço pago é congelado no ingresso; mudança de preço só vale para compras posteriores. |
| R04 | URL própria de gestão por evento, com edição, publicação, cancelamento, check-in e painel. |
| R05 | `ocupadas = pending + confirmed`; `disponíveis = lotação − ocupadas`; cancelado tem 0 disponíveis. Uma única função/consulta para todos os canais. |
| R06 | Toda compra é de um ingresso, nasce pendente, ocupa vaga e responde sem esperar o gateway. |
| R07 | Lock de linha do evento antes de contar e inserir; nunca ultrapassar a lotação; `Ingressos esgotados` na vitrine e `sold_out` na API. |
| R08 | Aprovação confirma; recusa marca `declined` e libera a vaga. |
| R09 | Código único por ingresso; “Meus ingressos” mostra evento, status e código do próprio participante. |
| R10 | Ordem 1–5 e strings exatas da seção 6.3. |
| R11 | Cancelamento irreversível; confirmados → `refunded`, pendentes → `cancelled` em até 10 s; callback tardio não muda nada. |
| R12 | Confirmados incluem check-in; Pendentes = `pending`; Check-ins = `confirmed` com check-in; Receita = soma de `price_paid_cents` dos `confirmed`; Estornados = `refunded`; disponíveis = R05. Estornado nunca é receita. |
| R13 | Toda consulta/mutação de organizador é filtrada pelo organizador da sessão; evento alheio por URL direta retorna 404/sem dados; participante e visitante não acessam a área. |

Regras de ouro adicionais:

- Não use `checkedIn` como status de ingresso. O status continua `confirmed`.
- Não some ingressos `refunded` na receita e não use o preço atual do evento para calcular receita histórica.
- Não reimplemente a compra na API de parceiros, no check-in ou no painel; todos consomem o serviço da F02.
- Não altere o contrato fixo `/api/partner/*` para facilitar a implementação. Campos, status HTTP e códigos de erro são normativos.
- Não exponha dados de evento de outro organizador em listas, URL direta, mensagens de erro ou HTML.
- Não deixe a seed criar organizadores duplicados, nem permita cadastro de organizador pelo produto.

### 6.6 Seed e credenciais

- A seed cria exatamente dois organizadores, um participante e uma chave de parceiro.
- A seed é idempotente: pode rodar em toda subida e em reexecução sem erro, sem duplicar contas, eventos ou chaves.
- Senhas são armazenadas com hash; nunca em texto puro.
- Organizadores não se cadastram pelo produto; apenas a seed os cria.
- As credenciais do organizador A, do organizador B, do participante e a chave de parceiro ficam no README.
- O ambiente padrão usa o gateway simulado, sem nenhuma chave real.

### 6.7 Migrations e dados

- Migrations são versionadas e forward-only; não apague dados de execuções anteriores.
- O schema deve ter constraints para status válidos, código único de ingresso, preço > 0, lotação ≥ 1 e vínculos com evento/organizador.
- `price_paid_cents` é o preço histórico do ingresso; `events.price_cents` é o preço vigente para novas compras.
- `checked_in_at` é a fonte de verdade de `checkedIn`; não crie um status de check-in.
- A aplicação deve aplicar migrations e seed na subida, antes de aceitar tráfego.

## 7. Avaliação independente e imutabilidade dos relatórios

Quem implementou não avalia. Cada feature é avaliada por um agente em sessão/subagente novo, com contexto separado do implementador, contra o `contract.md` da feature e os critérios do PRD.

- Cada avaliação gera um arquivo novo em `reports/eval-NNN.md`, com `NNN` global e sequencial.
- O relatório registra: feature, data, commit avaliado, ferramenta usada, modelo usado, ambiente, veredito de cada item do contrato e evidência (comando, resposta HTTP, screenshot ou saída de teste).
- O relatório mais recente da feature precisa aprovar todos os itens do contrato. Item reprovado volta para correção e gera uma nova avaliação, com um novo número.
- **Imutabilidade:** um relatório em `reports/eval-NNN.md` nunca é editado, renomeado, corrigido nem recebe `git commit --amend` depois do commit que o criou. Correções geram um novo relatório. O arquivo deve aparecer em exatamente um commit; a prova é:
  ```bash
  git log --format="%h %ad" --date=iso -- reports/eval-NNN.md
  ```
- O implementador não pode escrever o próprio relatório, nem marcar a feature como concluída sem um relatório que aprove todos os itens.
- `project-state.json` só recebe `latestReport` caminho de um relatório existente e aprovado. O status final de cada feature é `done` somente quando o relatório mais recente aprova tudo.
- Se uma feature posterior mudar o comportamento de outra, a regressão deve ser pega pelo Fluxo do avaliador na `main`; a correção gera nova avaliação da feature afetada, sem editar relatórios antigos.

## 8. Definição de pronto (Definition of Done)

Uma feature só está pronta quando todos os itens abaixo são verdadeiros:

- [ ] `spec.md`, `plan.md` e `contract.md` existem e estão coerentes com o PRD.
- [ ] O contrato mapeia cada critério AC-* da feature e cobre os critérios cross-feature das arestas em que a feature participa.
- [ ] A implementação está na branch da feature, com migrations, seed e testes necessários.
- [ ] `./scripts/up.sh` sobe do zero e `./scripts/down.sh` derruba tudo.
- [ ] `./scripts/gates.sh` passa, incluindo os testes de concorrência e contrato aplicáveis.
- [ ] O Fluxo do avaliador dos passos correspondentes passa.
- [ ] Um agente separado produziu `reports/eval-NNN.md` aprovando todos os itens do contrato.
- [ ] O relatório está commitado e nunca foi alterado depois do commit.
- [ ] `project-state.json` aponta para o relatório mais recente e o status está correto.
- [ ] O PR foi integrado à `main`; no caso da Wave 3, os três PRs comprovam execução paralela.
- [ ] O README está atualizado com endereços, credenciais, mapa e links de PRs.

Para a entrega final, além disso:

- [ ] Todas as features estão `done` no `project-state.json`, com todos os caminhos existindo.
- [ ] O Fluxo do avaliador completo (passos 1–18) passa contra a `main`, a partir de um clone limpo.
- [ ] Nenhum relatório foi alterado depois do commit; cada um aparece em um único commit.
- [ ] A Wave 3 tem três PRs integrados, com os primeiros commits sobrepostos no tempo.
- [ ] O README contém todas as seções do Entregável do brief.

## 9. Proibições explícitas

- Não avaliar o próprio trabalho.
- Não editar, renomear ou usar `git commit --amend` em um relatório depois de commitado.
- Não marcar feature como concluída sem relatório aprovando todos os itens.
- Não criar um segundo motor de compra, uma segunda contagem de vagas ou um segundo modelo de status.
- Não contar vagas sem o lock de linha do evento na mesma transação.
- Não atualizar status de ingresso no callback sem `AND status = 'pending'`.
- Não tratar check-in como status.
- Não somar `refunded` na receita nem usar o preço atual do evento para receita histórica.
- Não permitir cadastro de organizador pelo produto.
- Não usar gateway real, chave real ou persistir número completo de cartão.
- Não exibir dados de evento de outro organizador, nem por URL direta.
- Não alterar o contrato fixo da API de parceiros.
- Não criar dependência oculta entre features da Wave 3; o grafo do PRD é o contrato.
- Não usar `GATEWAY_DELAY_SCALE` diferente de 1 no modo padrão/avaliador.
- Não substituir o Fluxo do avaliador por “os testes passaram”.

## 10. Leitura mínima por tipo de tarefa

| Tarefa | Leia antes |
|---|---|
| Implementar F01 | Brief (R01–R04, R13), PRD §5.1 e §6, spec/plan/contract da F01, AGENTS §6.5–6.7. |
| Implementar F02 | Brief (R05–R09, gateway), PRD §5.2, §6, XF-01, spec/plan/contract da F02, AGENTS §6.1, §6.4–6.5. |
| Implementar F03 | Brief (API de parceiros), PRD §5.3, §6, XF-02, XF-03, XF-09, contratos da F01/F02 e da F03. |
| Implementar F04 | Brief (R10, R12), PRD §5.4, §6, XF-04, XF-05, XF-08, contratos da F01/F02 e da F04. |
| Implementar F05 | Brief (R11), PRD §5.5, §6, XF-06, XF-07, XF-08, XF-09, contratos da F01/F02 e da F05. |
| Avaliar uma feature | Contract da feature, critérios do PRD, XF aplicáveis, AGENTS §7 e Fluxo do avaliador do brief. |
| Fechar a entrega | README, PRD §8, AGENTS §7–8, Fluxo do avaliador completo, `project-state.json` e todos os relatórios. |

## 11. Nota para ferramentas que não leem `AGENTS.md`

Se a ferramenta de código usar outro arquivo de entrada (por exemplo, `CLAUDE.md`), esse arquivo deve ser um ponteiro de uma linha para `AGENTS.md`. Não duplique as regras em dois lugares: a fonte é este arquivo.
