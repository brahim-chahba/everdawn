class TemplateError extends Error {
  constructor(message, { line, column, partial }) {
    super(message + " (line " + line + ", column " + column + ")");
    Object.assign(this, { name: "TemplateError", line, column, partial: partial ?? null });
  }
}
exports.TemplateError = TemplateError;
