# Overview UI and Service Contract

No new HTTP endpoint is planned. Existing service contracts remain authoritative.

| Role | Source call | Dashboard values | Destination |
|---|---|---|---|
| Student | `registrationService.listMyRegistrations()` → `GET /registrations/me` | Own upcoming confirmed activities; registration states by registration date | Available student calendar and registrations routes |
| Manager | `registrationService.listManagedActivities()` → `GET /manager/registrations/activities` | Scoped activity count, confirmed registrations, upcoming activities; no inferred verification count | Available manager activities and registrations routes |
| Administrator | `adminReportsService.getReport("activities" | "registrations" | "training-scores", filters)` | System activity, registration states, verified participation, training-score summary | Available admin reports route |

**Period**: Current local calendar year or all available records. Year report filter is inclusive `YYYY-01-01` through `YYYY-12-31`; all records omits bounds. Each card explains its date basis when different.

**Presentation**: Each independent source has loading, success/zero, failure/retry and forbidden states. Failed or unsupported sections show no numeric substitute. Render a link only when its destination is `available` in role navigation and allowed by the route guard. The destination handles removed records.

**Authorization**: Never request broader data for a card. Backend permissions and route guards remain required; hiding a card is not an access-control boundary.
