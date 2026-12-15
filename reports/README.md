# Relatórios de avaliação

Os relatórios de avaliação independente seguem a numeração global `eval-NNN.md` e são produzidos por um agente separado do implementador, contra o `contract.md` da feature. Relatórios commitados são imutáveis: correções geram um novo `reports/eval-NNN.md`.

| Relatório | Feature | Contrato | Veredito |
|---|---|---|---|
| `reports/eval-001.md` | F01 — foundation-events | C01–C30 | Aprovado (30/30) |
| `reports/eval-002.md` | F02 — purchase-gateway | C01–C25 | Aprovado (25/25) |
| `reports/eval-003.md` | F03 — partner-api | C01–C21 | Aprovado (21/21) |
| `reports/eval-004.md` | F04 — checkin-dashboard | C01–C17 | Aprovado (17/17) |
| `reports/eval-005.md` | F05 — event-cancellation | C01–C14 | Aprovado (14/14) |

Todas as features F01–F05 estão `done` em `project-state.json`, com `latestReport` apontando para o relatório mais recente.
