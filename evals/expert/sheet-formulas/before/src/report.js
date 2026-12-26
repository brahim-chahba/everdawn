// The column of a sheet as text, one line for each row.
exports.report = (sheet, column, rows) => Array.from({ length: rows }, (_, index) => {
  const value = sheet.value(`${column}${index + 1}`);
  if (value === null) return "";
  return value.error ?? String(value);
}).join("\n");
