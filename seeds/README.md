# Seed

A seed canônica é implementada em `src/seed.ts` e executada automaticamente pelo entrypoint do app (`npm run seed` no container) depois das migrations.

Ela é idempotente e cria:

- Organizador A — `organizador.a@catraca.local` / `catraca123`
- Organizador B — `organizador.b@catraca.local` / `catraca123`
- Participante — `participante@catraca.local` / `catraca123`
- Chave de parceiro — `catraca-partner-key`, label `seed`

A senha é armazenada com `scrypt`; a chave é armazenada como SHA-256. Nenhum segredo é gravado em texto puro.
