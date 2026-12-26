# Analytics dashboard

Admins see how their company is doing. All numbers cover their own company only, and use `invoiceTotal` and `isOverdue` from `src/invoices.js`.

`src/analytics.js` exports `companyAnalytics(store, companyId, today)`, where `today` is a date such as `"2026-12-25"`. It returns:

- `revenue`: the sum of the totals of all paid invoices, in cents.
- `open`: the sum of the totals of all unpaid invoices, in cents.
- `overdueCount`: how many invoices are overdue.
- `activeProjects`: how many projects have the status `active`.
- `months`: the last six months, oldest first, the month of `today` included, as `{ month: "2026-12", revenue }`. An invoice counts in the month in which it was paid. Months without revenue are 0.

`GET /api/analytics` returns this as JSON. `GET /analytics` is a page with the same numbers: amounts are shown in euros with two decimals, such as `€1,234.50`, and the six months as a bar chart made with HTML and CSS or SVG, without a library. Both need `analytics:read`. The navigation links to `/analytics` for users who may see it, and for nobody else.
