# Import samples

Sample files for the import flows (spec `006-system-admin`, UC-29 and UC-30). Faculty ids and criterion codes come from the seed (`SEED-FAC-IT`, `SEED-FAC-MCS`, `SEED-COMMUNITY`, `SEED-ACADEMIC`, semester `20261`). Run each against a database that has the seed and no earlier import of the same emails.

| File | Resource | Expected result |
|---|---|---|
| `users-valid.csv` | `users` | 3 rows valid, action `create` (2 students, 1 manager). |
| `users-mixed.csv` | `users` | 2 valid (`mixed.ok1`, `mixed.ok2`); invalid: row 3 `DUPLICATE_VALUE` (email repeated in the file), row 4 `UNKNOWN_FACULTY`, row 5 `INVALID_ROLE`, row 6 `REQUIRED` (student without student number). |
| `user-role.xlsx` | `user-role` | `student1@example.com` to student is `none` (no change) or `update` depending on the seed role; `student2@example.com` to manager `update`; `nobody@example.com` `UNKNOWN_USER`; `student3@example.com` with `organizer` `INVALID_ROLE`. |
| `categories.csv` | `activity-categories` | Rows 1 and 2 valid (`create`, or `update` when a category with that name exists); row 3 `DUPLICATE_VALUE` (same name as row 1 ignoring case and spaces); row 4 `REQUIRED` (name missing). |
| `criteria-conflict.csv` | `score-criteria` | Row 1 valid; row 2 `DUPLICATE_VALUE` (same criterion, semester and activation time as row 1); row 3 `RANGE_CONFLICT` (minimum 12 above maximum 8); row 4 `RANGE_CONFLICT` (cap below zero). |
| `not-a-table.pdf` | any | Rejected with `UNSUPPORTED_FILE`. |
