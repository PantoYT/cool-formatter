<p align="center">
  <img src="art/icon-256.png" width="128" alt="Cool Formatter icon: three interlinked Möbius strips in pixel art">
</p>

<h1 align="center">Cool Formatter™</h1>

<p align="center"><b>Operator spacing that follows precedence, so code reads the way it binds.</b></p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=panto.cool-formatter"><img src="https://img.shields.io/visual-studio-marketplace/v/panto.cool-formatter?label=VS%20Code%20Marketplace&color=ff7a62" alt="VS Code Marketplace"></a>
  <a href="https://open-vsx.org/extension/panto/cool-formatter"><img src="https://img.shields.io/open-vsx/v/panto/cool-formatter?label=Open%20VSX&color=7cc935" alt="Open VSX"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-2c95e6" alt="GPL-3.0"></a>
</p>

<p align="center">
  <img src="art/readme/demo.gif" width="680" alt="A PHP file in VS Code before and after saving with Cool Formatter">
</p>

`2 * $a + 2 * $b` says nothing about what binds first. `2*$a + 2*$b` does.
Cool Formatter puts spaces around the operator that binds loosest and takes
them away where operands belong together, reading the precedence straight from
the syntax tree.

<p align="center">
  <img src="art/readme/diff.png" alt="VS Code diff: the file as Prettier and PSR-12 leave it, and after Cool Formatter">
</p>

## In one minute

1. Install **Cool Formatter** from the Extensions view (or
   `code --install-extension panto.cool-formatter`).
2. Click **Every language** when it asks, or run
   **Cool Formatter: Use for all languages** from the Command Palette.

That is all. Save a file and it is formatted.

- **PHP** (also inside HTML), **C**, **C++**, **JavaScript** and **TypeScript**
  (JSX/TSX), **C#**, **Java**, **Python**, **Rust**, **Lua** and **Luau**
  (Roblox) get its spacing,
  **SQL** (MySQL/MariaDB and PostgreSQL) its spacing and layout; every other
  language is passed on to its usual formatter.
- `for ($i=0; $i<$n; $i++)`, `$x>0 && $y<10`, `($a+$b)*($a-$b)`,
  `"Total: ".$sum`, `$n+=1`.
- K&R braces, `} else {`, one blank line between functions and `=>` lined up
  in multi-line PHP arrays, whatever the other formatter did.
- Quotes and comments are never touched, and a result that would
  read differently to the compiler is thrown away (see Safety).

## Why another tool

Formatters that let you configure operator spacing (PHP-CS-Fixer, Uncrustify)
do it per operator, so the best they can produce is `($a + $b)*($a - $b)`.
yapf has a precedence mode for Python, and gofmt does this for Go, but nothing
did it for the C family. Cool Formatter decides from the syntax tree, where
precedence is already encoded, so it knows the difference between a lone
`$a + $b` and the same sum under a comparison, inside parentheses or inside a
for-loop header.

## Rules of the default preset (`panto`)

| Operators | Spacing |
|---|---|
| `*` `/` `%` `**`, PHP `.`, Lua `..` `^`, Python `@`, `//` | always tight: `$sum/$n`, `"a".$b`, `"x: "..x` |
| `==` `!=` `~=` `===` `!==` `<=>` `&&` `\|\|` `??` `and` `or` | always spaced, except `==`-like inside a for header |
| `+` `-` and `<` `>` `<=` `>=` | spaced only when they are the loosest operator of a statement-level expression; tight under a looser operator, in grouping parentheses, call arguments, subscripts, array literals, a ternary (or a Luau if-expression) or a for header |
| `=` | spaced, tight inside a for header |
| `+=` `-=` `.=` ... | tight: `$n+=1` |
| `? :` | spaced, `?:` stays whole |
| `=>` | tight in a one-line array; in a multi-line one, lined up in a column one space past the longest key |
| functions | exactly one blank line between neighbouring definitions (not when a comment sits between them) |
| braces | `{` on the line of its header, `} else {`, `} catch`, `} while` of a do-while; never after a comment, onto a `#` directive line or for a free-standing block |

The `classic` preset puts a space around every operator, as Prettier does, and
leaves arrays and blank lines alone. Bit operators, shifts, `instanceof`, `in`,
`is` and Rust ranges are always left as written, and so are Rust macro
arguments such as `println!(...)`, which the grammar sees as raw tokens.

## HTML in PHP files

The layout of the HTML comes from Intelephense. Cool Formatter then does two
things to it, also in `.html` files that VS Code opens as PHP:

- Tags that open on one line and close on one line indent their content once.
  Intelephense adds a level for each of them:

  ```html
  <td><select name="a">
  	<option>1</option>
  </select></td>
  ```

- JavaScript in `<script>` gets the operator spacing of a `.js` file, unless
  there is PHP inside it. Semicolons are not added there.

`<pre>`, `<textarea>`, attribute values and PHP strings keep their line starts.
`"markupIndent": "keep"` and `"scripts": "keep"` turn the two off.

## Lua and Luau

`.lua` files are read as Lua, `.luau` files as Luau, the Roblox dialect. A
`.lua` file written in Luau (types, `+=`, `continue`) is only partly formatted,
so give it the `.luau` extension.

- Unary `-`, `not` and `#`, the `=` of a table field, type annotations and `::`
  casts are left as written. Long strings and comments are never touched.
- `..` stays spaced where closing it up would change the code: `1 ..x` (not
  the malformed number `1..x`), `a.. .5`.
- The Luau grammar does not know generic function types (`<T>(T) -> T`), type
  packs (`T...`), attributes such as `@native`, `export type function`,
  `typeof(x)` inside a type, `read`/`write` properties or `f<<T>>()`. Those
  places are left as written and the rest of the file is formatted.
- Indentation comes from the formatter extension, such as StyLua. Without one,
  and from the command line, it stays as written.

## SQL

```sql
-- before
select kto,
	COUNT(id) as "ile"
from spacery s
	inner join zwierzeta z on s.zwierze_id=z.id
where z.wiek > 2 and z.wiek < 10
group by kto
order by ile desc,
	kto;

-- after
SELECT kto, COUNT(id) AS "ile"
FROM spacery s
INNER JOIN zwierzeta z ON s.zwierze_id = z.id
WHERE z.wiek>2 AND z.wiek<10
GROUP BY kto
ORDER BY ile DESC, kto;
```

- Each clause and each `JOIN` with its `ON` starts a line at the margin. Lists
  stay on one line and wrap, indented, only past 80 columns; a longer
  condition breaks before `AND` and `OR`.
- A query written on one line stays there if it fits.
- Subqueries are indented inside their parentheses. `CREATE TABLE` has a column
  per line (columns you lined up by hand stay lined up), `INSERT` a row per
  line, or as many as you grouped on it.
- Keywords and column types are upper-cased; names and functions keep their
  case.
- Operators follow the table above, with `AND`/`OR` as the loosest.
- `DELIMITER` blocks, trigger bodies, `$$` bodies, `COPY` rows and psql
  commands are left as written, and so is a statement that does not add up,
  such as two queries with the semicolon between them missing.

Experimental and off by default: in `.txt` files, such as an exercise sheet with the queries under their
descriptions, only the SQL is formatted: statements that start a line (also
after `1.` or `a:`), end it with a semicolon and have the shape of SQL. The
text around them stays as it is. Turn it on with the VS Code setting
`coolFormatter.sqlInText`, or with `"sqlInText": "format"` in
`.cool-formatter.json`, which the command line reads too.

MySQL/MariaDB and PostgreSQL are supported, and SQLite for what it shares with
them. SQL Server and Oracle scripts are left alone when they have `GO` or `/`
lines. The `classic` preset only spaces the operators.

## VS Code

Install it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=panto.cool-formatter)
(search for Cool Formatter in the Extensions view, or
`code --install-extension panto.cool-formatter`). VSCodium, Cursor and other
editors that use Open VSX can install it from there, and every
[GitHub release](https://github.com/PantoYT/cool-formatter/releases) has the
`.vsix` attached.

After installing it offers to become the formatter of every language. The
same is the command **Cool Formatter: Use for all languages (and format on
save)**, or one line in your settings:

```json
"editor.defaultFormatter": "panto.cool-formatter"
```

Languages it has rules for (`php`, `c`, `cpp`, `javascript`,
`javascriptreact`, `typescript`, `typescriptreact`, `csharp`, `java`,
`python`, `rust`, `lua`, `luau`, `sql`) get its spacing and braces; every other language (HTML,
CSS, JSON, Markdown, ...) is passed on to the formatter VS Code has for it. The
style travels with the extension: K&R braces, semicolons and `case` placement
come from the preset, so a fresh machine formats the same way without any
other settings.

When it formats a document, it lays the document out first and then fixes the
operators, so one Format Document or format-on-save does both:

- JavaScript and TypeScript go through VS Code's own formatting engine (the
  TypeScript language service, bundled), configured by your
  `javascript.format.*` / `typescript.format.*` settings. It never rewrites
  quotes, and it does not depend on which other formatter is installed;
  Prettier would turn `'a'` into `"a"`. The preset fills in semicolons and
  `case` placement unless you set them yourself.
- SQL is laid out by Cool Formatter itself, so SQLTools or another SQL
  formatter does not run. It indents with the tabs or spaces of the editor.
- Every other language goes through the formatter extension VS Code offers for
  it: Intelephense, C/C++, C#, Ruff, rust-analyzer, StyLua and so on.

| Setting | Default | |
|---|---|---|
| `coolFormatter.preset` | `panto` | `panto` or `classic` |
| `coolFormatter.baseFormatter` | `auto` | `auto` as above, `extension` always asks the other extension (Prettier for JS too), `none` only fixes spacing |

Skipped files (see Safety) are reported in the Cool Formatter output channel.

<details>
<summary><b>Command line</b></summary>


Requires Node.js 22.18 or newer (it runs the TypeScript sources directly).

```sh
node src/cli.ts file.php              # print the formatted file
node src/cli.ts --write src/*.cpp     # rewrite in place
node src/cli.ts --check src/*.php     # list files that would change, exit 1 if any
node src/cli.ts --stdin --path x.php  # stdin to stdout, for editor integration
node src/cli.ts tree file.cpp         # print the syntax tree
node src/cli.ts selftest              # run the built-in cases
```

</details>

<details>
<summary><b>Configuration file</b></summary>


A `.cool-formatter.json` in the file's folder or any parent picks the preset
and overrides single options, for the extension and the command line alike:

```json
{ "preset": "panto", "ternary": "keep", "arrowSingleLine": "spaced" }
```

Every option of `src/style.ts` can be set; spacing values are `tight`,
`spaced` or `keep`, plus `align` for `arrowMultiLine`, and `functionGap` is
`one` or `keep`. For HTML in PHP files there are `markupIndent` (`once` or
`keep`) and `scripts` (`format` or `keep`), for SQL `sqlLayout` (`compact` or `keep`),
`sqlKeywords` (`upper` or `keep`), `sqlWidth` (80) and `sqlInText` (`keep`
or `format`).

</details>

<details>
<summary><b>Safety</b></summary>


- Only whitespace is rewritten: around an operator never across a line break
  or next to a comment, between functions only when nothing but whitespace
  separates them, keeping the file's line endings.
- A space is never removed where two characters would fuse into a longer
  token, the way real compilers read them: `a - -b` does not become `a--b`,
  `$x . 5` does not become `$x .5`, `a / *p` does not become a comment.
- The result is parsed again and must give exactly the same tokens, otherwise
  the file is returned unchanged.
- SQL also gets new line breaks and keyword case, so its check is stricter: the
  tokens must match in order, strings and comments byte for byte, and only a
  keyword may change case. MySQL and PostgreSQL read `#`, `--`, backslashes and
  `$$` differently; a file that could be either must pass under the rules of
  both. One thing does depend on the text of a query: MySQL names a column
  without an alias after the expression as written, so `count(a + b)` becomes
  a column called `count(a+b)`.

It was run over about 500 real files from school, olympiad and personal
projects, and each changed file was checked with the language's own tools:
PHP's `token_get_all` (82 files), identical `g++ -S` assembly (65), the
TypeScript parser's tokens for JS (32), Python's `tokenize` (100) and
identical `javac` bytecode for the Java files that compile on their own (7).
None differed. Rust and C# rely on the checks above.

The HTML pass was run over 642 PHP and HTML files (some of them several versions
of one file): PHP's tokens, the parsed HTML and the tokens of the scripts were
the same before and after.

About 1800 Lua and Luau files (game and tool scripts, Lua's own tests, a Roblox
game) were formatted with both presets and with everything tight, and compared
by a separate small lexer: no token differed and a second run changed nothing.

For SQL, 77 files (2 MB of school tasks, schemas and dumps) were loaded before
and after formatting into MariaDB 10.4, and the PostgreSQL ones into
PostgreSQL: query results and database dumps were the same, apart from the
order of rows that tie in an `ORDER BY`, which also varies between two runs of
the same file.

</details>

<details>
<summary><b>Development</b></summary>


```sh
npm test               # selftest, 116 cases
npm run typecheck
npm run test:vscode    # extension tests in a throwaway VS Code instance
```

`test:vscode` starts VS Code with its own profile under `.vscode-test/`, so
your settings are untouched. If Intelephense and the C/C++ extension are
installed, they are loaded from your extensions folder to test the
base-formatter chain. `VSCODE_BIN` and `VSCODE_EXTENSIONS` override where VS
Code and the extensions are looked up.

To release, set the version in `package.json`, commit, and push a tag with
the same number:

```sh
git tag v0.3.1
git push origin v0.3.1
```

`.github/workflows/publish.yml` then tests and packages it and publishes it
to the VS Code Marketplace (trusted publishing, no stored token), Open VSX
(the `OVSX_PAT` secret) and GitHub Releases. Started by hand from the Actions
tab, it only builds the package.

The icon started as a render and was finished by hand. `scripts/icon.js`
traces three Möbius strips in 3D into a small z-buffer and quantizes them to a
fixed palette; the 32x32 result was then edited pixel by pixel.
`art/icon-32.png` is that original, `art/icon.png` the same scaled 4x with
nearest-neighbour, so every pixel stays a sharp 4x4 square.

Parsing is done by [tree-sitter](https://tree-sitter.github.io/) grammars
compiled to WebAssembly, so nothing native is installed. A new language needs
an adapter in `src/languages.ts` that names its node types (`tree` shows
them) and selftest cases. SQL has no grammar that covers both MySQL and
PostgreSQL, so it has its own lexer (`src/sqllexer.ts`) and layout
(`src/sql.ts`). Go is left out on purpose: gofmt already spaces
by precedence and Go code is expected to be gofmt'ed.

</details>

## License

Copyright (C) 2026 Panto (PantoYT)

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See [LICENSE](LICENSE).
