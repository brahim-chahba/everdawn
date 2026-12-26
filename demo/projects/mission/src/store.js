// Example data. Amounts are in cents.
export function createStore() {
  return {
    companies: [{ id: 1, name: "Atlas Studio" }, { id: 2, name: "Borealis Labs" }],
    users: [
      { id: 1, companyId: 1, name: "Anna", email: "anna@atlas.example", password: "tide-4417" },
      { id: 2, companyId: 1, name: "Milan", email: "milan@atlas.example", password: "reef-2093" },
      { id: 3, companyId: 1, name: "Vera", email: "vera@atlas.example", password: "cove-7756" },
      { id: 4, companyId: 2, name: "Bo", email: "bo@borealis.example", password: "pier-1180" },
    ],
    projects: [
      { id: 1, companyId: 1, name: "Website relaunch", status: "active" },
      { id: 2, companyId: 1, name: "Annual report", status: "done" },
      { id: 3, companyId: 1, name: "Shop <b>beta</b>", status: "active" },
      { id: 4, companyId: 2, name: "Secret prototype", status: "active" },
    ],
    invoices: [
      { id: 1, companyId: 1, customer: "Fern Cafe", issued: "2026-10-05", due: "2026-11-04", paid: "2026-10-20", discount: 0, lines: [{ text: "Design", quantity: 3, price: 12_500 }] },
      { id: 2, companyId: 1, customer: "Olive Books", issued: "2026-11-12", due: "2026-12-12", paid: null, discount: 10, lines: [{ text: "Hosting", quantity: 7, price: 333 }, { text: "Support", quantity: 2, price: 4_999 }] },
      { id: 3, companyId: 1, customer: "Fern Cafe", issued: "2026-12-01", due: "2026-12-31", paid: null, discount: 0, lines: [{ text: "Photos", quantity: 1, price: 40_000 }] },
      { id: 4, companyId: 1, customer: "Lux Dental", issued: "2026-11-20", due: "2026-12-20", paid: "2026-12-02", discount: 5, lines: [{ text: "Logo", quantity: 1, price: 90_001 }] },
      { id: 5, companyId: 2, customer: "Hidden Corp", issued: "2026-12-03", due: "2027-01-02", paid: "2026-12-05", discount: 0, lines: [{ text: "Research", quantity: 1, price: 500_000 }] },
    ],
    sessions: new Map(),
  };
}
