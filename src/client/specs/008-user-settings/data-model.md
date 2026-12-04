# Data Model: Personal Settings

No database entity. One record per browser.

| Field | Values | Default |
|-------|--------|---------|
| `theme` | `light`, `dark`, `blossom`, `mint`, `system` | `system` |
| `textSize` | `small`, `default`, `large` | `default` |
| `motion` | `system`, `reduce` | `system` |
| `density` | `comfortable`, `compact` | `comfortable` |
| `weekStart` | `monday`, `sunday` | `monday` |

Date format and time format are not stored while they are "Coming soon" (D-013).

**Validation**: the record is read field by field; a missing or unknown value becomes that field's default; text that is not a JSON object yields all defaults; unknown extra fields are ignored.

**Lifecycle**: created on the first change; removed by "Restore defaults"; never removed by sign-out.
