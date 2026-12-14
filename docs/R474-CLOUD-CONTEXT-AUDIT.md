# R474 — Cloud and context audit, 10 December 2026

Owner authorization: audit app and Finance cloud, migrations when justified. Baseline main 4372cc32f70ab108426a222f8e63f0ab0c8576eb; PR #8 reconciled at 239d1f4bba85bba61c86c5a94edee2b062a9081b. Shared database infrastructure is not permission to rewrite unrelated services.

## Production readback

- 51 public ordinary/partitioned tables, 10 storage tables: RLS enabled on all 61. This is not a policy correctness certification.
- 79 public routines, 23 SECURITY DEFINER, 0 executable by anon, 5 by authenticated (atomic gate plus four commercial RPCs). Four commercial RPC source scans contain auth.uid and owner_id; authorization paths require deeper testing.
- Both public views security_invoker=true. Receipts bucket private, avatars public by design subject to separate review.
- 22 aggregate integrity checks, 21 zero findings. No missing/cross-owner account or category references tested; no duplicate transaction idempotency or WhatsApp provider ID groups; no inconsistent store/platform owner links tested.
- One settled manual income has dfl context while its account is personal, affects_balance=true, and none of transfer group, destination account, loan, linked transaction, devolution or transfer direction indicators. Preserve the row and cash history; reconcile provenance and determine correct authority before a data correction. Do not infer which side is correct or synthesize a balancing transaction.
- Advisors: four security categories (RLS with no policy, extension in public, authenticated security definer executable, leaked-password protection disabled) and two performance categories (unindexed FK, unused index). No automatic index removal or broad RPC revocation. Evaluate intended roles and runtime evidence.

## Applied migration

20261210191525_finance_whatsapp_client_readonly_integrity_r474, confirmed in hosted migration history. Restricts six table write-related privileges for anon/authenticated on user_phones and whatsapp_messages. Existing SELECT/RLS and service_role authority preserved. Post-apply readback: all six privileges false for both client roles, all four CRUD privileges true for service_role on both tables; RLS still true. One enrollment and 322 audit rows at readback, no row mutation by migration. Repo source search found no app write path to these tables; deployed webhook uses service role. Audit history and provider-id idempotency must remain server-owned.

## Remaining scope

Audit actual policy behavior with synthetic roles, full PF/PJ CRUD and sync, transfer pairs and balances against canonical cash authority, relation enforcement for future writes, storage ownership, remaining RPCs, actual physical Android routes. Correct confirmed defects only. Existing user-reported recent logical backup has not been restored/verified in this session. No financial data correction made. No disclosure of private row IDs, amounts, numbers or descriptions.
