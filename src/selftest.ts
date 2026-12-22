// Built-in cases: each input must format to the expected text, and the
// expected text must already be stable (formatting it again changes nothing).

import { format, tokenizesSame } from "./core.ts";
import { jsLayout, type LayoutSettings } from "./jslayout.ts";
import { languages } from "./languages.ts";
import { presets, type Style } from "./style.ts";

interface Case {
	name: string;
	lang: string;
	input: string;
	expected: string;
	preset?: string;
	sqlInText?: "format" | "keep";
	// Run the JS/TS layout engine first, as the extension does.
	layout?: { file: string; settings: LayoutSettings };
}

// The JS layout settings matching his quiz: tabs, semicolons, case at switch level.
const pantoJs = { file: "file.jsx", settings: { tabSize: 4, indentSize: 4, convertTabsToSpaces: false, newLineCharacter: "\n", semicolons: "insert", indentSwitchCase: false } as LayoutSettings };

const php = (body: string) => "<?php\n" + body + "\n";

const cases: Case[] = [
	{
		name: "the example that started it",
		lang: "php",
		input: php(`function obw_prostokata(int $a, int $b)
{
	$obw = 2 * $a + 2 * $b;
	return $obw;
}
function srednia(array $zmienne)
{
	$n = 0;
	$suma = 0;
	foreach ($zmienne as $zmienna) {
		$n += 1;
		$suma += $zmienna;
	}
	$avg = $suma / $n;
	return $avg;
}`),
		expected: php(`function obw_prostokata(int $a, int $b) {
	$obw = 2*$a + 2*$b;
	return $obw;
}

function srednia(array $zmienne) {
	$n = 0;
	$suma = 0;
	foreach ($zmienne as $zmienna) {
		$n+=1;
		$suma+=$zmienna;
	}
	$avg = $suma/$n;
	return $avg;
}`),
	},
	{ name: "quiz 3: arithmetic", lang: "php", input: php("$delta = $b * $b - 4 * $a * $c;"), expected: php("$delta = $b*$b - 4*$a*$c;") },
	{ name: "quiz 4: parentheses", lang: "php", input: php("$p = ($a + $b) * ($a - $b);"), expected: php("$p = ($a+$b)*($a-$b);") },
	{ name: "quiz 5: assignments", lang: "php", input: php("$n = 0;\n$n += 1;\n$s .= \"x\";"), expected: php("$n = 0;\n$n+=1;\n$s.=\"x\";") },
	{ name: "quiz 6: comparisons under &&", lang: "php", input: php("if ($x > 0 && $y < 10) {}"), expected: php("if ($x>0 && $y<10) {}") },
	{ name: "quiz 7: concatenation", lang: "php", input: php("echo \"Pole: \" . $pole . \" cm2<br>\";"), expected: php("echo \"Pole: \".$pole.\" cm2<br>\";") },
	{ name: "quiz 8: for header", lang: "php", input: php("for ($i = 0; $i < $n; $i++) {}"), expected: php("for ($i=0; $i<$n; $i++) {}") },
	{ name: "extra 1: lone plus", lang: "php", input: php("$suma = $a+$b;"), expected: php("$suma = $a + $b;") },
	{ name: "extra 2: plus under a comparison", lang: "php", input: php("if ($a + $b > 10) {}"), expected: php("if ($a+$b > 10) {}") },
	{ name: "extra 3: equality is spaced", lang: "php", input: php("if ($n==0||$s!==\"\") {}"), expected: php("if ($n == 0 || $s !== \"\") {}") },
	{ name: "extra 4: call arguments", lang: "php", input: php("pole($a + 1, $b - 1);"), expected: php("pole($a+1, $b-1);") },
	{ name: "extra 5: ternary", lang: "php", input: php("$m = ($a > $b)?$a:$b;"), expected: php("$m = ($a>$b) ? $a : $b;") },
	{ name: "extra 6: one-line array", lang: "php", input: php("$u = ['nr' => 7, 'klasa' => '2T'];"), expected: php("$u = ['nr'=>7, 'klasa'=>'2T'];") },
	{
		name: "multi-line array keeps its alignment",
		lang: "php",
		input: php("$u = [\n\t'nr'    => 7,\n\t'klasa' => '2T',\n];"),
		expected: php("$u = [\n\t'nr'    => 7,\n\t'klasa' => '2T',\n];"),
	},
	{
		name: "quiz 15: multi-line array => lined up",
		lang: "php",
		input: php("$u = [\n\t'nr' => 7,\n\t'klasa'=>'2T',\n\t'imie'   =>   'Jan',\n\t'lista' => [\n\t\t'a' => 1,\n\t\t'bbb' => 2,\n\t],\n];"),
		expected: php("$u = [\n\t'nr'    => 7,\n\t'klasa' => '2T',\n\t'imie'  => 'Jan',\n\t'lista' => [\n\t\t'a'   => 1,\n\t\t'bbb' => 2,\n\t],\n];"),
	},
	{
		name: "only keys that start a line are lined up",
		lang: "php",
		input: php("$u = [\n\t'a' => 1, 'bb' => 2,\n\t'ccc'=>3,\n];"),
		expected: php("$u = [\n\t'a'   => 1, 'bb' => 2,\n\t'ccc' => 3,\n];"),
	},
	{ name: "quiz 12: one blank line between functions", lang: "php", input: php("function a() {}\nfunction b() {}\n\n\n\nfunction c() {}"), expected: php("function a() {}\n\nfunction b() {}\n\nfunction c() {}") },
	{ name: "a docblock between functions is left alone", lang: "php", input: php("class K {\n\tfunction m() {}\n\t/** doc */\n\tfunction n() {}\n}"), expected: php("class K {\n\tfunction m() {}\n\t/** doc */\n\tfunction n() {}\n}") },
	{ name: "blank line keeps Windows line endings", lang: "php", input: "<?php\r\nfunction a() {}\r\nfunction b() {}\r\n", expected: "<?php\r\nfunction a() {}\r\n\r\nfunction b() {}\r\n" },
	{ name: "Python functions get one blank line", lang: "py", input: "def a():\n    pass\ndef b():\n    pass\n", expected: "def a():\n    pass\n\ndef b():\n    pass\n" },
	{ name: "a comment that swallows the CR keeps the file CRLF", lang: "py", input: "def a():\r\n    pass  # c\r\ndef b():\r\n    pass\r\n", expected: "def a():\r\n    pass  # c\r\n\r\ndef b():\r\n    pass\r\n" },
	{ name: "Allman braces in PHP move up, } else { joins", lang: "php", input: php("class K\n{\n\tfunction f()\n\t{\n\t\tif ($a)\n\t\t{\n\t\t\tx();\n\t\t}\n\t\telse\n\t\t{\n\t\t\ty();\n\t\t}\n\t\ttry\n\t\t{\n\t\t}\n\t\tcatch (E $e)\n\t\t{\n\t\t}\n\t}\n}"), expected: php("class K {\n\tfunction f() {\n\t\tif ($a) {\n\t\t\tx();\n\t\t} else {\n\t\t\ty();\n\t\t}\n\t\ttry {\n\t\t} catch (E $e) {\n\t\t}\n\t}\n}") },
	{ name: "a comment before { keeps the brace on its line", lang: "php", input: php("function f() // note\n{\n}"), expected: php("function f() // note\n{\n}") },
	{ name: "a free-standing block stays", lang: "php", input: php("x();\n{\n\ty();\n}"), expected: php("x();\n{\n\ty();\n}") },
	{ name: "C# Allman to K&R", lang: "cs", input: "class K\n{\n\tvoid F()\n\t{\n\t\tif (a)\n\t\t{\n\t\t}\n\t\telse\n\t\t{\n\t\t}\n\t}\n}\n", expected: "class K {\n\tvoid F() {\n\t\tif (a) {\n\t\t} else {\n\t\t}\n\t}\n}\n" },
	{ name: "C do-while closes on one line", lang: "c", input: "void f() {\n\tdo\n\t{\n\t\ti++;\n\t}\n\twhile (i < n);\n}\n", expected: "void f() {\n\tdo {\n\t\ti++;\n\t} while (i < n);\n}\n" },
	{ name: "never onto a preprocessor line", lang: "cpp", input: "int main()\n#if 1\n{\n}\n#endif\n", expected: "int main()\n#if 1\n{\n}\n#endif\n" },
	{ name: "JS block after a bare return stays", lang: "js", input: "function f() {\n\treturn\n\t{\n\t}\n}\n", expected: "function f() {\n\treturn\n\t{\n\t}\n}\n" },
	{ name: "subscripts and array items", lang: "php", input: php("$t[$i - 1] = [$a + 1, $b];"), expected: php("$t[$i-1] = [$a+1, $b];") },
	{ name: "null coalescing", lang: "php", input: php("$x = $a??$b;"), expected: php("$x = $a ?? $b;") },
	{ name: "short ternary stays whole", lang: "php", input: php("$x = $a ?: $b;"), expected: php("$x = $a ?: $b;") },
	{ name: "a - -b never fuses", lang: "php", input: php("f($b - -$c);"), expected: php("f($b - -$c);") },
	{ name: "concatenating a number never becomes a float", lang: "php", input: php("$x = $y . 5;\n$z = 1 . $y;"), expected: php("$x = $y . 5;\n$z = 1 . $y;") },
	{ name: "i++ + 1 never fuses", lang: "php", input: php("f($i++ + 1);"), expected: php("f($i++ + 1);") },
	{ name: "a + ++b never fuses", lang: "php", input: php("f($a + ++$b);"), expected: php("f($a + ++$b);") },
	{ name: "comment next to an operator", lang: "php", input: php("$x = $a + /* why */ $b;"), expected: php("$x = $a + /* why */ $b;") },
	{ name: "line breaks stay", lang: "php", input: php("$x = $a\n\t. $b;"), expected: php("$x = $a\n\t.$b;") },
	{ name: "Polish and emoji before code", lang: "php", input: php("// średnia 😀\n$avg = $suma / $n;"), expected: php("// średnia 😀\n$avg = $suma/$n;") },
	{ name: "PHP inside HTML", lang: "php", input: "<p><?= $a * 2 + 1 ?></p>\n<?php if ($x > 0): ?>ok<?php endif; ?>\n", expected: "<p><?= $a*2 + 1 ?></p>\n<?php if ($x > 0): ?>ok<?php endif; ?>\n" },
	{ name: "classic preset spaces everything", lang: "php", preset: "classic", input: php("$p = ($a+$b)*($a-$b);\n$n+=1;"), expected: php("$p = ($a + $b) * ($a - $b);\n$n += 1;") },

	{ name: "C++ for header", lang: "cpp", input: "for (int i = 0; i < n; i++) {}\n", expected: "for (int i=0; i<n; i++) {}\n" },
	{ name: "C++ != in a for header", lang: "cpp", input: "for (int i = 1; i != n && ok; i++) {}\n", expected: "for (int i=1; i!=n && ok; i++) {}\n" },
	{ name: "PHP keeps . spaced next to a digit", lang: "php", input: php("echo \"Wynik: \" . 2 + 3;"), expected: php("echo \"Wynik: \" . 2+3;") },
	{ name: "C++ two counters", lang: "cpp", input: "for (int i = 0, j = n - 1; i < j; i++, j--) {}\n", expected: "for (int i=0, j=n-1; i<j; i++, j--) {}\n" },
	{ name: "C++ arithmetic", lang: "cpp", input: "void f() { x = a * b - c; y = (a + b) * (a - b); }\n", expected: "void f() { x = a*b - c; y = (a+b)*(a-b); }\n" },
	{ name: "C++ if and while", lang: "cpp", input: "void f() { if (a + b > 10) return; while (i < n) i++; }\n", expected: "void f() { if (a+b > 10) return; while (i < n) i++; }\n" },
	{ name: "C++ stream output", lang: "cpp", input: "void f() { cout << a + b << endl; }\n", expected: "void f() { cout << a+b << endl; }\n" },
	{ name: "C++ templates and pointers untouched", lang: "cpp", input: "vector<vector<int>> v(n + 1);\nint* p = &x;\n", expected: "vector<vector<int>> v(n+1);\nint* p = &x;\n" },
	{ name: "C++ compound and unary", lang: "cpp", input: "void f() { y += -a; arr[i - 1] = 2; }\n", expected: "void f() { y+=-a; arr[i-1] = 2; }\n" },
	{ name: "C++ ternary", lang: "cpp", input: "int f() { return a > b ? a : b; }\n", expected: "int f() { return a>b ? a : b; }\n" },
	{ name: "C++ modulo chain", lang: "cpp", input: "long long s = 1LL * a * b % MOD;\n", expected: "long long s = 1LL*a*b%MOD;\n" },
	{ name: "C++ logic", lang: "cpp", input: "bool b = x==1&&y!=2;\n", expected: "bool b = x == 1 && y != 2;\n" },
	{ name: "C++ a / *p never becomes a comment", lang: "cpp", input: "void f() { a = b / *p; }\n", expected: "void f() { a = b / *p; }\n" },

	{ name: "JS for header", lang: "js", input: "for (let i = 0; i < n; i++) {}\n", expected: "for (let i=0; i<n; i++) {}\n" },
	{ name: "JS arithmetic and assignment", lang: "js", input: "x = a * b - c;\ny += -a;\n", expected: "x = a*b - c;\ny+=-a;\n" },
	{ name: "JS condition and arguments", lang: "js", input: "if (a + b > 10 && ok) f(n + 1, t[i - 1]);\n", expected: "if (a+b>10 && ok) f(n+1, t[i-1]);\n" },
	{ name: "JS ternary and strict equality", lang: "js", input: "const m = a > b ? a : b;\nif (a===b) {}\n", expected: "const m = a>b ? a : b;\nif (a === b) {}\n" },
	{ name: "JS strings, templates, objects", lang: "js", input: "s = \"a\" + x;\nf(\"a\" + x);\nt = `${a + b}`;\no = {a: x + 1};\n", expected: "s = \"a\" + x;\nf(\"a\"+x);\nt = `${a+b}`;\no = {a: x+1};\n" },
	{ name: "JS division is not a regex", lang: "js", input: "x = a / b / c;\nr = /a b/.test(s) ? 1 : 2;\n", expected: "x = a/b/c;\nr = /a b/.test(s) ? 1 : 2;\n" },
	{
		name: "JS layout engine, then operators: quotes stay as written",
		lang: "js",
		layout: pantoJs,
		input: "function f(a)\n{\n    switch (a) {\n        case 1: x = 'a' + b; break\n    }\n    for (let i = 0; i < n; i++) y = a * b - c\n    return \"q\" + 'r'\n}\n",
		expected: "function f(a) {\n\tswitch (a) {\n\tcase 1: x = 'a' + b; break;\n\t}\n\tfor (let i=0; i<n; i++) y = a*b - c;\n\treturn \"q\" + 'r';\n}\n",
	},
	{ name: "TypeScript generics untouched", lang: "ts", input: "let v: Array<number> = [a + 1];\n", expected: "let v: Array<number> = [a+1];\n" },
	{ name: "TSX expression", lang: "tsx", input: "const el = <div>{a + b}</div>;\n", expected: "const el = <div>{a+b}</div>;\n" },

	{ name: "C# for, ternary, arguments", lang: "cs", input: "class A { void F() { for (int i = 0; i < n; i++) x = a * b - c; var m = a > b ? a : b; G(n + 1, t[i - 1]); } }\n", expected: "class A { void F() { for (int i=0; i<n; i++) x = a*b - c; var m = a>b ? a : b; G(n+1, t[i-1]); } }\n" },
	{ name: "C# interpolation and ??", lang: "cs", input: "class A { void F() { s = $\"{a + b}\"; x = a??b; } }\n", expected: "class A { void F() { s = $\"{a+b}\"; x = a ?? b; } }\n" },

	{ name: "Java for, while, new array", lang: "java", input: "class A { void f() { for (int i = 0; i < n; i++) x = a * b - c; while (i < n) i++; int[] t = new int[n + 1]; } }\n", expected: "class A { void f() { for (int i=0; i<n; i++) x = a*b - c; while (i < n) i++; int[] t = new int[n+1]; } }\n" },
	{ name: "Java ternary and concatenation", lang: "java", input: "class A { void f() { int m = a > b ? a : b; String s = \"a\" + x; g(\"a\" + x); } }\n", expected: "class A { void f() { int m = a>b ? a : b; String s = \"a\" + x; g(\"a\"+x); } }\n" },

	{ name: "Python arithmetic and calls", lang: "py", input: "x = a * b - c\nif a + b > 10 and ok: f(n + 1, t[i - 1], key=v)\ny += -a\n", expected: "x = a*b - c\nif a+b>10 and ok: f(n+1, t[i-1], key=v)\ny+=-a\n" },
	{ name: "Python chained comparison stays spaced", lang: "py", input: "z = 0<i<=n\nm = a if a > b else b\n", expected: "z = 0 < i <= n\nm = a if a>b else b\n" },
	{ name: "Python power, floor division, f-string", lang: "py", input: "w = (a + b) ** 2\nq = a // b\ns = f\"{a + b}\"\n", expected: "w = (a+b)**2\nq = a//b\ns = f\"{a+b}\"\n" },
	{ name: "Python defaults untouched", lang: "py", input: "def f(x=1, y: int = 2):\n    return x\n", expected: "def f(x=1, y: int = 2):\n    return x\n" },

	{ name: "Rust let, if, calls", lang: "rs", input: "fn f() { let x = a * b - c; if a + b > 10 && ok { g(n + 1, t[i - 1]); } y += -a; }\n", expected: "fn f() { let x = a*b - c; if a+b>10 && ok { g(n+1, t[i-1]); } y+=-a; }\n" },
	{ name: "Rust ranges and macros", lang: "rs", input: "fn f() { for i in 0..n + 1 {} println!(\"{}\", a + b); let v: Vec<i32> = vec![a + 1]; }\n", expected: "fn f() { for i in 0..n+1 {} println!(\"{}\", a + b); let v: Vec<i32> = vec![a + 1]; }\n" },

	{ name: "C call arguments", lang: "c", input: "void f() { printf(\"%d\\n\", a * 2 + 1); }\n", expected: "void f() { printf(\"%d\\n\", a*2+1); }\n" },
	{ name: "C do-while", lang: "c", input: "void f() { do { i++; } while (i < n); }\n", expected: "void f() { do { i++; } while (i < n); }\n" },

	{
		name: "SQL: lists packed, clauses on their own lines",
		lang: "sql",
		input: "SELECT kto,\n\tCOUNT(id) as \"ile\"\nFROM spacery\nGROUP BY kto\nORDER BY ile desc,\n\tkto ASC;\n",
		expected: "SELECT kto, COUNT(id) AS \"ile\"\nFROM spacery\nGROUP BY kto\nORDER BY ile DESC, kto ASC;\n",
	},
	{
		name: "SQL: JOIN at the margin with its ON, LIMIT(1) as written",
		lang: "sql",
		input: "SELECT z.imie\nFROM spacery s\n\tFULL JOIN zwierzeta z ON\n\ts.zwierze_id=z.id\nWHERE z.gatunek = 'pies'\nLIMIT(1);",
		expected: "SELECT z.imie\nFROM spacery s\nFULL JOIN zwierzeta z ON s.zwierze_id = z.id\nWHERE z.gatunek = 'pies'\nLIMIT(1);",
	},
	{ name: "SQL: a short query stays on one line", lang: "sql", input: "select * from ksiazki where polka=15;\n", expected: "SELECT * FROM ksiazki WHERE polka = 15;\n" },
	{
		name: "SQL: a long line is split, its list wraps at 80",
		lang: "sql",
		input: "SELECT d.nazwa_firmy, p.nazwa, COUNT(z.id_zamowienia) AS ilosc, AVG(DATEDIFF(z.a, z.b)) AS dni FROM dostawcy d;\n",
		expected: "SELECT d.nazwa_firmy, p.nazwa, COUNT(z.id_zamowienia) AS ilosc,\n\tAVG(DATEDIFF(z.a, z.b)) AS dni\nFROM dostawcy d;\n",
	},
	{
		name: "SQL: subqueries are indented, short ones stay inline",
		lang: "sql",
		input: "SELECT a FROM t\nWHERE a = (\nSELECT MAX(b) FROM u\nWHERE c IN(SELECT d FROM v)\n);\n",
		expected: "SELECT a\nFROM t\nWHERE a = (\n\tSELECT MAX(b)\n\tFROM u\n\tWHERE c IN (SELECT d FROM v)\n);\n",
	},
	{
		name: "SQL: a condition that is too long breaks before AND and OR, not inside BETWEEN",
		lang: "sql",
		input: "SELECT a\nFROM t\nWHERE pierwsza_kolumna BETWEEN 1 AND 5 AND druga_kolumna IS NOT NULL OR trzecia = 'x';\n",
		expected: "SELECT a\nFROM t\nWHERE pierwsza_kolumna BETWEEN 1 AND 5\n\tAND druga_kolumna IS NOT NULL\n\tOR trzecia = 'x';\n",
	},
	{
		name: "SQL: operators follow precedence",
		lang: "sql",
		input: "UPDATE t SET a=a * 2+1, b = (a + b) * 2 WHERE a > 5 AND b<10 AND c=2;\nSELECT a+b, SUM(a + b), -a, a - -1, COUNT(*) FROM t WHERE a < 10;\n",
		expected: "UPDATE t SET a = a*2 + 1, b = (a+b)*2 WHERE a>5 AND b<10 AND c = 2;\nSELECT a + b, SUM(a+b), -a, a - -1, COUNT(*) FROM t WHERE a < 10;\n",
	},
	{
		name: "SQL: CREATE TABLE, with names that look like keywords left alone",
		lang: "sql",
		input: "create table if not exists klasy\n(\n  id int(11) primary key auto_increment, nazwa varchar(20) not null, -- nazwa\n  date date default null,\n  foreign key (id) references x(id) on delete cascade\n) engine=InnoDB;\n",
		expected: "CREATE TABLE IF NOT EXISTS klasy (\n\tid INT(11) PRIMARY KEY AUTO_INCREMENT,\n\tnazwa VARCHAR(20) NOT NULL, -- nazwa\n\tdate DATE DEFAULT NULL,\n\tFOREIGN KEY (id) REFERENCES x(id) ON DELETE CASCADE\n) ENGINE=InnoDB;\n",
	},
	{
		name: "SQL: columns lined up by hand stay lined up",
		lang: "sql",
		input: "CREATE TABLE t (\n    id   INT         NOT NULL,\n    name VARCHAR(64) NULL\n);\n",
		expected: "CREATE TABLE t (\n\tid   INT         NOT NULL,\n\tname VARCHAR(64) NULL\n);\n",
	},
	{
		name: "SQL: INSERT keeps its grouping of rows",
		lang: "sql",
		input: "insert into t (a,b) values\n  (1,'x'), (2,'y'),\n  (3,'z')\non duplicate key update b=values(b);\n",
		expected: "INSERT INTO t (a, b) VALUES\n(1, 'x'), (2, 'y'),\n(3, 'z')\nON DUPLICATE KEY UPDATE b = values(b);\n",
	},
	{
		name: "SQL: comments stay where they were",
		lang: "sql",
		input: "/* a  b */\nSELECT a, -- first  one\n  b /* x */\nFROM t\n  -- before where\n  WHERE a = 1; -- end\n# mysql  note\n",
		expected: "/* a  b */\nSELECT a, -- first  one\n\tb /* x */\nFROM t\n-- before where\nWHERE a = 1; -- end\n# mysql  note\n",
	},
	{ name: "SQL: names, functions and strings keep their case", lang: "sql", input: "select t.key, left(a, 1), b as desc_, `order`, 'select  from', user from t;\n", expected: "SELECT t.key, left(a, 1), b AS desc_, `order`, 'select  from', user FROM t;\n" },
	{ name: "SQL: a call is never separated from its parenthesis", lang: "sql", input: "select count(a), count (b) from t where a in(1,2);\n", expected: "SELECT count(a), count (b) FROM t WHERE a IN (1, 2);\n" },
	{
		name: "SQL: MySQL strings, quoted names and DELIMITER blocks",
		lang: "sql",
		input: "select 'it\\'s;  ok', \"a  b\" from `my  table`;\nDELIMITER $$\ncreate procedure p() begin select  1; end$$\nDELIMITER ;\nselect  1;\n",
		expected: "SELECT 'it\\'s;  ok', \"a  b\" FROM `my  table`;\nDELIMITER $$\ncreate procedure p() begin select  1; end$$\nDELIMITER ;\nSELECT 1;\n",
	},
	{
		name: "SQL: PostgreSQL casts, dollar quotes, nested comments, json operators",
		lang: "sql",
		input: "select a::text, b->>'x', '{}'::jsonb @> c /* a /* b */ c */ from t;\ncreate function f() returns int as $body$\nbegin  return 1; end\n$body$ language plpgsql;\n",
		expected: "SELECT a::text, b->>'x', '{}'::jsonb @> c /* a /* b */ c */ FROM t;\nCREATE FUNCTION f() returns INT AS $body$\nbegin  return 1; end\n$body$ language plpgsql;\n",
	},
	{ name: "SQL: COPY rows are data", lang: "sql", input: "COPY t (a,b) FROM stdin;\n1\t  select  2\n\\.\n\nselect  1;\n", expected: "COPY t (a, b) FROM stdin;\n1\t  select  2\n\\.\n\nSELECT 1;\n" },
	{ name: "SQL: a trigger body without DELIMITER is left as written", lang: "sql", input: "create trigger g after insert on t begin update  u set a=1; delete  from v; end;\nselect  1;\n", expected: "create trigger g after insert on t begin update  u set a=1; delete  from v; end;\nSELECT 1;\n" },
	{ name: "SQL: UNION", lang: "sql", input: "select a from t where b = 1\nunion all\nselect a\nfrom u;\n", expected: "SELECT a FROM t WHERE b = 1\nUNION ALL\nSELECT a\nFROM u;\n" },
	{ name: "SQL: WITH", lang: "sql", input: "with x as (\nselect 1 as a), y as (select 2 as b)\nselect a, b from x, y;\n", expected: "WITH x AS (\n\tSELECT 1 AS a\n),\ny AS (SELECT 2 AS b)\nSELECT a, b FROM x, y;\n" },
	{ name: "SQL: CASE", lang: "sql", input: "select case when a>5 then 'x' else 'y' end from t;\nselect case a\nwhen 1 then 'x'\nelse 'y' end as z\nfrom t;\n", expected: "SELECT CASE WHEN a > 5 THEN 'x' ELSE 'y' END FROM t;\nSELECT CASE a\n\tWHEN 1 THEN 'x'\n\tELSE 'y'\nEND AS z\nFROM t;\n" },
	{ name: "SQL: a missing semicolon leaves both queries as written", lang: "sql", input: "select  a\nfrom t\n\nselect  b from u;\nselect  c;\n", expected: "select  a\nfrom t\n\nselect  b from u;\nSELECT c;\n" },
	{ name: "SQL: Windows line endings, none added inside a string", lang: "sql", input: "SELECT a,\r\n'x\ny'\r\nFROM t;\r\n", expected: "SELECT a, 'x\ny'\r\nFROM t;\r\n" },
	{
		name: "text: queries between sentences, the rest untouched",
		lang: "txt",
		input: "Zapytanie 1:  wybierające pola\nselect  z tabeli\n\nselect a,b from t where c=1;\n\nupdate t set a  \"x\" where b=1\n",
		expected: "Zapytanie 1:  wybierające pola\nselect  z tabeli\n\nSELECT a, b FROM t WHERE c = 1;\n\nupdate t set a  \"x\" where b=1\n",
	},
	{
		name: "text: nothing happens unless it is turned on",
		lang: "txt",
		sqlInText: "keep",
		input: "select  a,b from t;\n",
		expected: "select  a,b from t;\n",
	},
	{
		name: "text: numbered queries line up after the number",
		lang: "txt",
		input: "1. select a,b from t;\n2. SELECT a FROM t JOIN u ON t.id =\nu.id WHERE b = ';\nx';\na:\n    select a\n    from t;\r\n",
		expected: "1. SELECT a, b FROM t;\n2. SELECT a\n   FROM t\n   JOIN u ON t.id = u.id\n   WHERE b = ';\nx';\na:\n    SELECT a\n    FROM t;\r\n",
	},
	{
		name: "text: a query without a semicolon does not swallow the next one",
		lang: "txt",
		input: "1. select  a from t\n2. select  b from t;\n",
		expected: "1. select  a from t\n2. SELECT b FROM t;\n",
	},
	{
		name: "text: sentences that start like SQL",
		lang: "txt",
		input: "Select an item  from the list;\nselect an item  from list;\nUpdate your  settings;\ncreate user  accounts;\nDelete from  the disk;\nwith care,  as (always);\n",
		expected: "Select an item  from the list;\nselect an item  from list;\nUpdate your  settings;\ncreate user  accounts;\nDelete from  the disk;\nwith care,  as (always);\n",
	},
	{ name: "SQL: the classic preset only spaces operators", lang: "sql", preset: "classic", input: "select a*b+c,\n  d\nfrom t;\n", expected: "select a * b + c,\n  d\nfrom t;\n" },
	{
		name: "HTML: tags that open on one line indent their content once",
		lang: "php",
		input: "<table>\n\t<td><select name=\"a\">\n\t\t\t<option>1</option>\n\t\t\t<?php foreach ($a as $b) { ?>\n\t\t\t\t<option><?= $b ?></option>\n\t\t\t<?php } ?>\n\t\t</select></td>\n</table>\n<section><a href=\"i.html\">\n\t\t<h1>S</h1>\n\t</a></section>\n",
		expected: "<table>\n\t<td><select name=\"a\">\n\t\t<option>1</option>\n\t\t<?php foreach ($a as $b) { ?>\n\t\t\t<option><?= $b ?></option>\n\t\t<?php } ?>\n\t</select></td>\n</table>\n<section><a href=\"i.html\">\n\t<h1>S</h1>\n</a></section>\n",
	},
	{
		name: "HTML: pre, PHP strings and attribute values keep their line starts",
		lang: "php",
		input: "<pre><code>\n\t\ta\n\t</code></pre>\n<div><p title=\"x\n\t\t\ty\">\n\t\t<?php echo 'a\n\t\t\tb'; ?>\n\t\t<textarea>\n\t\t\tq</textarea>\n\t</p></div>\n<ul><li>\n\t\ta <?php echo 'b\n\t\t\tc'; ?>\n\t\t<textarea>\n\t\t\tq</textarea>\n\t</li></ul>\n",
		expected: "<pre><code>\n\t\ta\n\t</code></pre>\n<div><p title=\"x\n\t\t\ty\">\n\t<?php echo 'a\n\t\t\tb'; ?>\n\t<textarea>\n\t\t\tq</textarea>\n</p></div>\n<ul><li>\n\ta <?php echo 'b\n\t\t\tc'; ?>\n\t<textarea>\n\t\t\tq</textarea>\n</li></ul>\n",
	},
	{
		name: "HTML: tags that close on different lines are left alone",
		lang: "php",
		input: "<div><p>\n\t\ta\n\t</p>\n</div>\n<ul><li>\n\t\ta\n\t\t<script>\n\t\t\tb\n\t\t</script>\n\t</li></ul>\n",
		expected: "<div><p>\n\t\ta\n\t</p>\n</div>\n<ul><li>\n\t\ta\n\t\t<script>\n\t\t\tb\n\t\t</script>\n\t</li></ul>\n",
	},
	{
		name: "HTML: JavaScript in <script> gets the same spacing",
		lang: "php",
		input: "<p>2 * 3</p>\n<script>\n\tfor (let i = 0; i < n; i++) x += a * b - 1;\n</script>\n<script type=\"module\">y = a*b+c</script>\n<script type=\"text/template\"><b>a * b</b></script>\n<script>z = <?= $a * 2 ?> * 3;</script>\n<!-- <script>a * b</script> -->\n",
		expected: "<p>2 * 3</p>\n<script>\n\tfor (let i=0; i<n; i++) x+=a*b - 1;\n</script>\n<script type=\"module\">y = a*b + c</script>\n<script type=\"text/template\"><b>a * b</b></script>\n<script>z = <?= $a*2 ?> * 3;</script>\n<!-- <script>a * b</script> -->\n",
	},
	{ name: "Lua: the quiz in Lua", lang: "lua", input: "local delta = b * b - 4 * a * c\nlocal p = (a + b) * (a - b)\nif x > 0 and y < 10 then end\nlocal s=a+b", expected: "local delta = b*b - 4*a*c\nlocal p = (a+b)*(a-b)\nif x>0 and y<10 then end\nlocal s = a + b" },
	{ name: "Lua: concatenation is tight, like PHP's dot", lang: "lua", input: "print(\"Pole: \" .. pole .. \" cm2\")\nlocal s = \"n=\" .. a + 1 .. x1 .. \".\" .. 5", expected: "print(\"Pole: \"..pole..\" cm2\")\nlocal s = \"n=\"..a+1 .. x1..\".\"..5" },
	{ name: "Lua: dots never fuse with numbers or ...", lang: "lua", input: "local s = 1 ..2\nlocal t = a.. .5\nlocal u = 0xff .. x .. .5\nlocal v = ... .. x\nlocal w = x .. 1", expected: "local s = 1 ..2\nlocal t = a.. .5\nlocal u = 0xff .. x .. .5\nlocal v = ... .. x\nlocal w = x..1" },
	{ name: "Lua: ~= // and ^", lang: "lua", input: "if a~=b then end\nlocal q = a // 2 + 2 ^ -n ^ 2\nlocal m = x % 2 ^ 8", expected: "if a ~= b then end\nlocal q = a//2 + 2^-n^2\nlocal m = x%2^8" },
	{ name: "Lua: unary operators stay, minuses never fuse", lang: "lua", input: "local a = - x * # list\nlocal b = not (i + 1 > n)\nlocal c = k * (a - -b)\nlocal d = a * - b\nif a < - 1 then end\nif (a + b) > - 1 then end", expected: "local a = - x*# list\nlocal b = not (i+1>n)\nlocal c = k*(a - -b)\nlocal d = a*- b\nif a < - 1 then end\nif (a+b) > - 1 then end" },
	{ name: "Lua: tight next to a unary minus", lang: "lua", input: "f(a < -1, b .. -c, -d .. e)", expected: "f(a<-1, b..-c, -d..e)" },
	{ name: "Lua: long strings and comments are not touched", lang: "lua", input: "local s = [==[ a + b ]] x * y ]==] .. [[ 1 .. 2 ]]\n--[=[ a * b\n]] c - -d ]=]\nlocal n = 1 + 2 -- a * b\nlocal m = a --[[ x ]] * b", expected: "local s = [==[ a + b ]] x * y ]==]..[[ 1 .. 2 ]]\n--[=[ a * b\n]] c - -d ]=]\nlocal n = 1 + 2 -- a * b\nlocal m = a --[[ x ]] * b" },
	{ name: "Lua: for header, calls, subscripts and tables", lang: "lua", input: "for i = 1, n - 1, 2 do\n\tt[i + 1] = f(i * 2, {x = i + 1, [i - 1] = 0})\nend", expected: "for i=1, n-1, 2 do\n\tt[i+1] = f(i*2, {x = i+1, [i-1] = 0})\nend" },
	{ name: "Lua: one blank line between functions, goto and attributes", lang: "lua", input: "local function a()\n\tgoto done\n\t::done::\nend\nfunction M.b()\n\tlocal x <const> = 1 << 2\nend\n", expected: "local function a()\n\tgoto done\n\t::done::\nend\n\nfunction M.b()\n\tlocal x <const> = 1 << 2\nend\n" },
	{ name: "Lua: CRLF stays CRLF", lang: "lua", input: "function a() end -- x\r\nfunction b() end\r\nfunction c()\r\n\treturn a+b\r\nend\r\n", expected: "function a() end -- x\r\nfunction b() end\r\n\r\nfunction c()\r\n\treturn a + b\r\nend\r\n" },
	{ name: "Luau: compound assignment and continue", lang: "luau", input: "x += 1\ny //= 2\ns ..= \"a\" .. b\nz ^= n - 1\ncoins.Value *= 2\nfor i = 1, 10 do if i % 2 == 0 then continue end end", expected: "x+=1\ny//=2\ns..=\"a\"..b\nz^=n - 1\ncoins.Value*=2\nfor i=1, 10 do if i%2 == 0 then continue end end" },
	{ name: "Luau: type annotations, casts and generics", lang: "luau", input: "type Item = {name: string, price: number?}\ntype Id=string | number\nlocal function first<T>(list: {T}, n: number): T? return list[n + 1] :: T end\nlocal x: Array<number>=(y :: any) :: Array<number>\nlocal f: (number, number) -> number = math.max", expected: "type Item = {name: string, price: number?}\ntype Id = string | number\nlocal function first<T>(list: {T}, n: number): T? return list[n+1] :: T end\nlocal x: Array<number> = (y :: any) :: Array<number>\nlocal f: (number, number) -> number = math.max" },
	{ name: "Luau: an if-expression is a ternary", lang: "luau", input: "local v = if a + 1 > b then a * 2 else b - 1\nlocal w=if x == 1 then y elseif x<0 then -y else 0", expected: "local v = if a+1>b then a*2 else b-1\nlocal w = if x == 1 then y elseif x<0 then -y else 0" },
	{ name: "Luau: interpolated strings", lang: "luau", input: "print(`a + b: {a + b} of {n .. `x * {y - 1}`}`)", expected: "print(`a + b: {a+b} of {n..`x * {y-1}`}`)" },
	{ name: "Luau: the same operator rules as Lua", lang: "luau", input: "if a~=b and not c then d = - e ^ 2 .. 1 ..f end\nlocal s = 1 ..2 .. a.. .5\nlocal m = k * (a - -b)", expected: "if a ~= b and not c then d = - e^2 .. 1 ..f end\nlocal s = 1 ..2 .. a.. .5\nlocal m = k*(a - -b)" },
	{ name: "Luau: syntax the grammar does not know stays, the rest formats", lang: "luau", input: "type Fn = <T>(T) -> T\nlocal n = a * b", expected: "type Fn = <T>(T) -> T\nlocal n = a*b" },
	{ name: "Lua: the classic preset spaces .. and ^", lang: "lua", preset: "classic", input: "local s = a..b^2\nx = a~=b", expected: "local s = a .. b ^ 2\nx = a ~= b" },
];

// Pairs the re-parse check must tell apart (true = same tokens). tree-sitter's
// lexer is more lenient than real compilers: it reads $y.5 as $y . 5 (PHP
// itself fails with "unexpected floating-point number"), a/*p as a / *p and
// $i+++1 as $i++ + 1. Those are stopped earlier by `fuses` in core.ts, which the
// formatting cases above cover; the re-parse is only the second line.
const guard: [string, string, string, boolean][] = [
	["php", "<?php $a - -$b;", "<?php $a--$b;", false],
	["php", "<?php f($a + ++$b);", "<?php f($a+++$b);", false],
	["cpp", "int f() { return a - >b; }", "int f() { return a->b; }", false],
	["php", "<?php $p = ($a + $b) * 2;", "<?php $p = ($a+$b)*2;", true],
	["sql", "select a from t;", "SELECT a\nFROM t;", true],
	["sql", "select a from user;", "SELECT a FROM USER;", false],
	["sql", "SELECT 'a  b';", "SELECT 'a b';", false],
	["sql", "SELECT a - -1;", "SELECT a--1;", false],
	["sql", "SELECT COUNT (a);", "SELECT COUNT(a);", false],
	["sql", "SELECT 'a'\n'b';", "SELECT 'a' 'b';", false],
	["sql", "SELECT a -- x\n, b;", "SELECT a -- x , b;", false],
	["lua", "x = a - -b", "x = a--b", false],
	["lua", "x = 1 .. y", "x = 1..y", false],
	["lua", "x = a - b", "x = a-b", true],
	["lua", "x = [[a  b]]", "x = [[a b]]", false],
	["luau", "x = `a  {b}`", "x = `a {b}`", false],
];

// SQL that cannot be read safely comes back untouched, with the reason.
const refused: [string, string][] = [
	["an unterminated string", "select  'abc;\nselect  1;\n"],
	["an unterminated comment", "select  1; /* abc\n"],
	["SQL Server batches", "select  1\nGO\nselect  2\nGO\n"],
];

export async function selftest(): Promise<boolean> {
	let failed = 0;
	for (const [id, a, b, same] of guard) {
		const got = await tokenizesSame(a, b, languages[id]!);
		if (got === same) {
			console.log(`ok    guard: ${JSON.stringify(b)} ${same ? "accepted" : "rejected"}`);
		} else {
			failed++;
			console.log(`FAIL  guard: ${JSON.stringify(a)} vs ${JSON.stringify(b)} should be ${same ? "same" : "different"}`);
		}
	}
	for (const [name, text] of refused) {
		const result = await format(text, languages.sql!, presets.panto!);
		const ok = result.text === text && result.skipped !== undefined;
		if (!ok) failed++;
		console.log(`${ok ? "ok   " : "FAIL "} refused: ${name}`);
	}
	for (const test of cases) {
		const lang = languages[test.lang]!;
		const preset = presets[test.preset ?? "panto"]!;
		const style: Style = { ...preset, sqlInText: test.sqlInText ?? "format" };
		const laid = (text: string) => test.layout ? jsLayout(text, test.layout.file, test.layout.settings) : text;
		const first = await format(laid(test.input), lang, style);
		const again = await format(laid(test.expected), lang, style);
		const problems: string[] = [];
		if (first.text !== test.expected) problems.push(`got:\n${first.text}\nexpected:\n${test.expected}`);
		if (again.text !== test.expected) problems.push(`not stable, formatting the expected text gives:\n${again.text}`);
		if (first.skipped && test.sqlInText !== "keep") problems.push(`skipped: ${first.skipped}`);
		if (problems.length) {
			failed++;
			console.log(`FAIL  ${test.name}\n${problems.join("\n")}\n`);
		} else {
			console.log(`ok    ${test.name}`);
		}
	}
	const total = cases.length + guard.length + refused.length;
	console.log(`\n${total - failed}/${total} passed`);
	return failed === 0;
}
