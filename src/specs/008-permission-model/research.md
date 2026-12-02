# Research: account permission model

| Question | Finding | Choice |
|---|---|---|
| Where are permissions read today? | `IdentityRepository.hasPermission` (used by `RequirePermission`, `RequireAdminAccess`, hub, AI, registration, discovery, manager routes), `SessionRepository.getContext`, `AdminUserRepository` (the shown list), `AdminRoleRepository` (the editor). | change these four; nothing else reads `"RolePermission"` |
| Are permissions taken from the token anywhere? | No. `LoadIdentity` may take roles from the token, never permissions. | no change |
| How are accounts created? | `AdminUserRepository.createIn` (screen and import) and `changeRoleIn` (screen and import); the seed. | the set is written there; the seed is covered by the migration backfill |
| How to keep invariants under concurrency? | 006 already locks all administrator rows in id order. | same lock first, then read the actor's right and verify the resulting state before commit; a broken invariant throws and rolls back |
| Compare with the state before? | A database that is already broken must still be repairable. | refuse only what a change breaks |
| Role editor on screen | role-wide today | becomes the default editor with a read-only ceiling |
