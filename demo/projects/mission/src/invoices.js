const TAX = 0.2;

// Total in cents, tax included.
export function invoiceTotal(invoice) {
  return invoice.lines.reduce((sum, line) => sum + Math.round(line.price * (1 + TAX)) * line.quantity, 0);
}

export function isOverdue(invoice, today) {
  return invoice.due <= today;
}

export function listInvoices(store, companyId, today) {
  return store.invoices.filter((invoice) => invoice.companyId === companyId)
    .map((invoice) => ({ ...invoice, total: invoiceTotal(invoice), overdue: isOverdue(invoice, today) }));
}
