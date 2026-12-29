# Research: account permission model

| Question | Finding | Choice |
|---|---|---|
| Where are permissions read today? | `IdentityRepository.hasPermission` (used by `RequirePermission`, `RequireAdminAccess`, hub, AI, registration, discovery, manager routes), `SessionRepository.getContext`, `routes/SessionRoute.ts` (`/api/auth/me`), `AdminUserRepository` (the shown list), `AdminRoleRepository` (the editor). | change these five (D-021) |
| Are permissions taken from the token anywhere? | No. `LoadIdentity` may take roles from the token, never permissions. | no change |
| How are accounts created? | `AdminUserRepository.createIn` and `changeRoleIn` (screen and import), the legacy `AuthRepository.insertUser` (`/api/auth` registration), the seed. | a trigger on `"UserRole"` covers every path (D-022); the admin repository replaces the set with the reviewed one |
| How to keep invariants under concurrency? | 006 already locks all administrator rows in id order. | same lock first, then read the actor's right and verify the resulting state before commit; a broken invariant throws and rolls back |
| Compare with the state before? | A database that is already broken must still be repairable. | refuse only what a change breaks |
| Role editor on screen | role-wide today | becomes the default editor with a read-only ceiling |
