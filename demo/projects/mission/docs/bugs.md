# Reported bugs

1. **Wrong invoice totals.** The discount (`discount`, in percent) is ignored and every line is rounded on its own. Right: add up quantity × price of all lines, take off the discount, add 20% tax, and round once at the end to whole cents.
2. **Overdue too early.** An invoice is overdue only after its due date: on the due date itself it is not. A paid invoice is never overdue.
3. **Search.** `GET /api/projects` without `q` crashes; it must return all projects of the company. Searching must ignore upper and lower case.
4. **Empty projects.** `POST /api/projects` accepts a missing or blank name. It must answer 400 and create nothing. Spaces around a name are removed.
