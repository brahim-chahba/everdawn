# The sheet

`createSheet()` in src/sheet.js returns `{ set, text, value, insertRows, deleteRows, copy }`. A cell is named by its column, `A` to `Z`, and its row, 1 to 9999. Names may be written in lower case, `b2` is `B2`. Another name is an `Error` with the `code` `BAD_CELL`.

- `set(cell, text)` stores a text. The empty text clears the cell.
- `text(cell)` returns the stored text, or `""`.
- `value(cell)` returns what the cell shows: a number, a string, `true` or `false`, `null` for an empty cell, or `{ error: "#…" }`. It always fits the texts as they are now.

A text that starts with `=` is a formula. A text such as `12`, `-3` or `0.5` (a minus if needed, digits, and possibly a point and more digits) is a number. Every other text is itself.

## Formulas

Spaces between the parts do not matter. Names of cells and functions and `TRUE` and `FALSE` may be in lower case. The parts are

- numbers such as `12` or `0.5`, strings such as `"a ""b"" c"` (two quotes mean one), `TRUE`, `FALSE`, round brackets;
- cells: `B2`. A `$` before the column or the row, as in `$B$2`, changes only what `copy` does;
- the operators, from the strongest: `^`, then the minus sign before a value, then `*` and `/`, then `+` and `-`, then `&`, which joins two texts, then `=`, `<>`, `<`, `<=`, `>` and `>=`. Operators of the same strength go from left to right, but `^` goes from right to left. So `-2^2` is -4, `2^-1` is 0.5 and `2^3^2` is 512;
- the functions `SUM`, `COUNT`, `MIN`, `MAX`, `IF` and `IFERROR`, with their arguments separated by commas. An argument of the first four can be a range such as `B2:C9`; its corners can be given in any order. A range is allowed nowhere else.

What the operators do:

- `+ - * / ^` and the minus sign need numbers. `TRUE` counts as 1, `FALSE` and an empty cell as 0. A string gives `#VALUE!`, even `"12"`, as if it were this error. A division by 0 is `#DIV/0!`. A result that is not a finite number is `#NUM!`.
- `&` takes numbers as JavaScript writes them, `TRUE` and `FALSE` as these words, and an empty cell as `""`.
- Comparisons: two numbers by size, two strings by their code units, `FALSE` before `TRUE`. Of different kinds, every number is less than every string, and every string less than `FALSE`. An empty cell is `0`, `""` or `FALSE`, whatever the other side is; two empty cells are equal.

What the functions do:

- `SUM`, `COUNT`, `MIN` and `MAX` take one argument or more. In a range only the numbers count, and everything else but errors is ignored. A single argument, a lone cell included, is treated like a value for `+`. `COUNT` is the number of numbers that counted. `MIN` and `MAX` of nothing are 0.
- `IF(condition, then, else)`: the condition is treated like a value for `+`, and everything but 0 is true. Without `else` it gives `FALSE`. Only the chosen part is calculated.
- `IFERROR(value, other)` gives `other` if the value is an error, else the value.

A formula that is just an empty cell, such as `=A1`, or whose chosen part or value is one, gives 0.

## Errors

- A formula that cannot be read is `#SYNTAX!`, and so is a wrong number of arguments or a cell that does not exist, such as `A0`. An unknown function is `#NAME?` when it is calculated.
- An operator or function that gets an error gives this error. If there are several, it is the one of the first operand or argument, and in a range of the first cell, row by row from the top and from left to right.
- Cells whose formulas need each other in a circle are all `#CYCLE!`, whatever else their formulas say. A formula needs every cell that is named in it, also in a part that is not calculated, and every cell of its ranges. A cell that only needs a cell in a circle, without being in it, is calculated normally: it gets `#CYCLE!` from there as an error, which `IFERROR` can catch.

## Rows

`insertRows(row, count)` puts empty rows before a row, `deleteRows(row, count)` removes the rows from `row` on. The cells below move. All formulas are rewritten so that they still mean the same cells:

- A name of a cell that moved gets its new row, with or without `$`. A name of a deleted cell becomes `#REF!`.
- A range is rewritten by its corners. If a corner is deleted, the range shrinks to what is left of it. If nothing is left, the whole range becomes `#REF!`.
- A cell that would move beyond row 9999 is lost, and names of it become `#REF!`. A range then ends at row 9999.

`copy(from, to)` sets the cell `to` to the text of `from`. In a formula every name without `$` moves by as many columns and rows as the copy, also in a range. The parts with a `$` stay. If a name would leave the sheet, it becomes `#REF!`; a range does if one of its corners would.

`#REF!` in a formula is a value that is the error `#REF!`. It can stand where a cell or a range can.

Names that change are written in upper case. Everything else in the formula stays exactly as it was: names that do not change, spaces, strings and the rest. A formula that cannot be read is moved, but never rewritten.

## Speed

A column of 9,000 formulas that each need the one above works, and so do formulas that share many of their cells. Each takes well under a second.
