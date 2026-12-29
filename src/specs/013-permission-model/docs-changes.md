# Documentation changes needed: account permission model (spec 008)

`docs/requirements/` and `docs/analysis-and-design/` are read-only for this work. Open these as an issue.

| ID | Document | Today | Needed |
|---|---|---|---|
| P-01 | `analysis-and-design/db/business-requirement.md` and `business-requirements.md`, schema description | `RolePermission` grants actions | `RolePermission` is the default of a role; add `RoleAllowedPermission` (fixed allowed set, by code), `UserPermission` (the set of one account) and `User.permissions_initialized`; authorization reads the account set inside the allowed set |
| P-02 | same files, rules | "Only an authorized administrator may change UserRole or RolePermission" | include `UserPermission`; `administrators.manage` governs administrator accounts; at least one active administrator holds it and each protected permission; the allowed set changes only by migration |
| P-03 | same files, role description | users may hold multiple independent roles | one role per account (constitution, UC-29); this difference existed before 008 |
| P-04 | `analysis-and-design/business-rules.md`, BR-ACC and BR-ADM | no rule for account sets | add the rules of P-02, "nobody changes their own role or permissions", and "a default change reaches only new accounts unless applied" |
| P-05 | `requirements/use-case-specifications.md`, UC-29 | manage roles and permissions | add the alternatives: edit one account, edit a role default, apply a default after review, refusals |
| P-06 | `requirements/vision-document.md`, NFR-USA-13 | satisfied | no change; the account page shows role and permissions before a change |
