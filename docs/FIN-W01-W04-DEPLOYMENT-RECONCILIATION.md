# FIN-W01–W04 — Deployment reconciliation

- Production migration history: `20261211155806_finance_whatsapp_verified_access_gold_w01_w04`.
- Read-only reconciliation on 2026-12-11: the sole history statement was compared byte-for-byte with the candidate plus `SET LOCAL lock_timeout = '5s'` and `SET LOCAL statement_timeout = '60s'` (exact case preserved in the file). No migration replay or production data mutation performed.
- Canonical migration: `supabase/migrations/20261211155806_finance_whatsapp_verified_access_gold_w01_w04.sql`. The source-policy lab asserts exact parity; the disposable PostgreSQL lab applies this canonical migration and the existing assertions.
- Revision certified prior to reconciliation: `3f5c062ac037176634b90421d93d03efa30bfb90`; all three PR laboratories succeeded. The approved assistant settings are separated into WhatsApp, Chat IA and Inteligência.
- The dedicated HTTPS endpoint and credential resolved the prior authorization blockade; the owner requested a real self-delivery challenge. Provider acceptance is not delivery or ownership verification. The last read showed one accepted, pending challenge, no consumed challenge, no verified enrollment and no roundtrip evidence.
- Release remains blocked pending actual ownership proof, real roundtrip, signed exact-revision Android evidence, applicable regression gates and physical visual homologation. No test may fabricate these acknowledgements.
