# Errors

A mistake in a template throws a TemplateError (exported by src/index.js, a subclass of Error) with the fields line and column. Both count from 1 and point at the first character of the tag in which the mistake is, for example the `{` of `{% if %}`. The message ends with "(line L, column C)".

Mistakes are:

- an expression, tag or path that does not follow docs/language.md, also text left over in a tag
- an unknown tag or filter, an unknown partial
- a tag that is never closed ("{{" without "}}"): the position is that of its opening
- if or for without end: the position is that of the if or for
- end, else, elsif or empty in the wrong place
- a partial that includes itself, directly or through others: the position is that of the include tag that would start the repetition

Mistakes in the text of the template are found before anything is evaluated, also in parts that would not be shown. Unknown partials, unknown filters and repetition are found only when that place is reached. A mistake inside a partial has the position in the partial, and the field partial with its name; otherwise partial is null.

An error thrown by a filter function is passed on unchanged.
