# Template language

render(template, data, { partials, filters }) returns text. partials maps names to templates; filters maps names to functions. data, partials and filters are never modified.

## Output

- `{{ expression }}` inserts a value, with & < > " ' replaced by &amp; &lt; &gt; &quot; &#39;.
- `{{{ expression }}}` inserts it unchanged.
- null and undefined insert nothing. A list inserts its items joined with ", ", each shown by these same rules. Any other object inserts its JSON.
- `{# comment #}` inserts nothing. A comment may span lines and contain other tags.
- A "-" directly after an opening `{{`, `{{{`, `{%` or `{#`, or directly before the matching closing part, removes all white space, line ends included, on that side of the tag. So `{{-1}}` inserts 1.
- A closing part inside quoted text does not close the tag.

## Expressions

- Literals: numbers such as 3, 2.5 or -1, text in single or double quotes without escapes, true, false, null.
- A path is a name, followed by any number of `.name` or `.0` (list index). A name has letters, digits, _ or $, and does not start with a digit. A missing step gives null, never an error.
- Only a value's own properties can be reached, so `items.constructor` is null. `length` of a list or text can be reached.
- Comparisons: == != < <= > >=. == and != compare without converting: 1 == "1" is false; null equals only null (and undefined). The other four are true only if both sides are numbers or both are text. A comparison has exactly two sides: `a == b == c` is a mistake.
- `not`, `and`, `or`. `not` applies to the whole comparison after it: `not a == b` means not (a == b). `and` and `or` have the same precedence and are applied from left to right: `a or b and c` means (a or b) and c. All three give true or false, and the right side is not evaluated if the left side decides.
- Parentheses group.
- False are: false, null, undefined, "" and an empty list. Everything else is true, also 0.
- Filters come last and apply to the whole expression before them: `{{ a or b | yesno: "y", "n" }}`. Each filter takes the value and any number of arguments, which are literals or paths. Several filters are applied from left to right.
- Built-in filters: `upper` and `lower` change the text that `{{{ }}}` would insert. `join: separator` joins the items of a list, each as `{{{ }}}` would insert it, and leaves any other value alone. `default: other` gives other if the value is false in the sense above. `count` is the length of a list or text, otherwise 0. A filter in options replaces a built-in one of the same name.

## Tags

- `{% if expression %} … {% elsif expression %} … {% else %} … {% end %}`, with any number of elsif and at most one else, at the end.
- `{% for name in expression %} … {% empty %} … {% end %}` repeats for each item of a list. For an object it repeats for each own key in order, with name set to { key, value }. Anything else counts as empty. The part after empty, if there is one, is used when there is nothing to repeat.
- Inside a loop, `loop` has index (from 1), first, last and parent (the loop value of the loop around it, or null). name and loop hide outer names of the same spelling and are gone after the loop.
- `{% set name = expression %}` sets a name from there on. It belongs to the innermost for or include around it, and is gone after it; an if has no scope of its own. In a loop each repetition starts afresh.
- `{% include "name" %}` or `{% include "name" with expression %}` inserts a partial. Without with, the partial sees the names visible at that place; with with, it sees only the own properties of that value. What the partial sets stays inside it.
- Expressions in if, elsif, for, set and include may use filters.
