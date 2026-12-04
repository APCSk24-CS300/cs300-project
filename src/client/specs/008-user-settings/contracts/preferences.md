# Contract: browser storage and document attributes

No HTTP operation is added or used.

## Storage

Key `myhcmus.settings`, value a JSON object with the fields of [data-model.md](../data-model.md).

## Attributes on `<html>`

| Attribute | Value | When |
|-----------|-------|------|
| `data-theme` | `light`, `dark`, `blossom` or `mint` (resolved) | always |
| `data-text-size` | `small`, `large` | only when not default |
| `data-motion` | `reduce` | only while "Reduce motion" is on |
| `data-density` | `compact` | only for compact |

## Route

`/settings`: signed-in, any role; same guard rules as `/profile`.
