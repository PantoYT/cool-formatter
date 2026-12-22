// Runs inside the VS Code extension host started by run.js.

const vscode = require("vscode");
const fs = require("node:fs");
const path = require("node:path");

const results = [];
const sleep = ms => new Promise(done => setTimeout(done, ms));

function check(name, got, want) {
	results.push({ name, ok: got === want, got, want });
}

function contains(name, text, part) {
	results.push({ name, ok: text.includes(part), got: text, want: `contains ${part}` });
}

async function open(file, content) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
	const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
	await vscode.window.showTextDocument(doc);
	return doc;
}

async function formatted(file, content) {
	const doc = await open(file, content);
	await vscode.commands.executeCommand("editor.action.formatDocument");
	return doc.getText();
}

// Base formatters register only once their servers are up. The probe file has
// no operators, so any edit at all means the base formatter answered.
async function waitForBase(file, probe) {
	const doc = await open(file, probe);
	for (let i=0; i<120; i++) {
		const edits = await vscode.commands.executeCommand("vscode.executeFormatDocumentProvider", doc.uri, { insertSpaces: false, tabSize: 4 });
		if (edits && edits.length) return true;
		await sleep(500);
	}
	return false;
}

exports.run = async function () {
	const ws = vscode.workspace.workspaceFolders[0].uri.fsPath;
	try {
		await vscode.extensions.getExtension("panto.cool-formatter").activate();

		const cpp = "int main()\n{\n    for (int i = 0; i < n; i++) x = a * b - c;\n}\n";
		if (process.env.COOL_FORMATTER_CPPTOOLS) {
			check("C/C++ extension came up", await waitForBase(path.join(ws, "ready.cpp"), "int f() {\nreturn 1;\n}\n"), true);
			const out = await formatted(path.join(ws, "a.cpp"), cpp);
			contains("C++: clang-format ran (its default style breaks the loop body)", out, "for (int i=0; i<n; i++)\n");
			contains("C++: brace on the header line without any clang-format style", out, "int main() {");
			contains("C++: operators", out, "x = a*b - c;");
		} else {
			check("C++ without a base formatter",
				await formatted(path.join(ws, "a.cpp"), cpp),
				"int main()\n{\n    for (int i=0; i<n; i++) x = a*b - c;\n}\n");
		}

		// JS: VS Code's own formatter first (Prettier is disabled for JS in the
		// workspace and must not run: it would turn 'a' into "a"), then the operators.
		const js = await formatted(path.join(ws, "a.js"), "function f(a)\n{\n    for (let i = 0; i < n; i++) y = a * b - c\n    return 'a' + b\n}\n");
		contains("JS: quotes left as written", js, "'a'");
		contains("JS: built-in formatter added semicolons", js, "y = a*b - c;");
		contains("JS: brace on the same line", js, "function f(a) {");
		contains("JS: for header tight", js, "for (let i=0; i<n; i++)");

		check("Java without a base formatter",
			await formatted(path.join(ws, "A.java"), "class A { int f() { return (a + b) * 2; } }\n"),
			"class A { int f() { return (a+b)*2; } }\n");

		check("Lua without a base formatter",
			await formatted(path.join(ws, "a.lua"), "local x = a * b - c\nlocal s = \"n=\" .. x\n"),
			"local x = a*b - c\nlocal s = \"n=\"..x\n");

		// No Luau extension here, so VS Code calls the file plain text.
		check("a .luau file is formatted as Luau",
			await formatted(path.join(ws, "a.luau"), "local n: number = (a + b) * 2\nn += 1\n"),
			"local n: number = (a+b)*2\nn+=1\n");

		// A language without an adapter is passed on to its own formatter.
		const html = await formatted(path.join(ws, "a.html"), "<div><p>x</p>\n</div>\n");
		check("HTML is passed on to VS Code's HTML formatter", html !== "<div><p>x</p>\n</div>\n", true);

		check("a .txt file is left alone by default", await formatted(path.join(ws, "off.txt"), "select a,b from t;\n"), "select a,b from t;\n");
		await vscode.workspace.getConfiguration("coolFormatter").update("sqlInText", true, vscode.ConfigurationTarget.Global);
		check("SQL in a .txt file", await formatted(path.join(ws, "a.txt"), "Opis  1:\nselect a,b from t;\n"), "Opis  1:\nSELECT a, b FROM t;\n");

		await vscode.commands.executeCommand("coolFormatter.useEverywhere");
		check("the setup command makes it the default formatter",
			vscode.workspace.getConfiguration("editor").inspect("defaultFormatter").globalValue, "panto.cool-formatter");

		// SQL has its own layout and needs no base formatter.
		check("SQL", await formatted(path.join(ws, "a.sql"), "select kto,\n\tcount(id) as ile\nfrom spacery\ngroup by kto;\n"), "SELECT kto, count(id) AS ile\nFROM spacery\nGROUP BY kto;\n");

		check(".cool-formatter.json picks the classic preset",
			await formatted(path.join(ws, "classic", "b.php"), "<?php\n$p = ($a+$b)*($a-$b);\n"),
			"<?php\n$p = ($a + $b) * ($a - $b);\n");

		const doc = await open(path.join(ws, "c.php"), "<?php\n$x = 1;\n");
		await doc.save();
		const editor = vscode.window.activeTextEditor;
		await editor.edit(edit => edit.replace(new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), "<?php\n$x = $a * 2 + 1;\n"));
		await doc.save();
		check("format on save", doc.getText().includes("$x = $a*2 + 1;"), true);

		if (process.env.COOL_FORMATTER_INTELEPHENSE) {
			const ready = await waitForBase(path.join(ws, "ready.php"), "<?php\nfunction f() {\nreturn 1;\n}\n");
			check("Intelephense came up", ready, true);
			const text = await formatted(path.join(ws, "d.php"),
				"<?php\nfunction srednia(array $zmienne)\n{\n$suma = 0;\nforeach ($zmienne as $z) {\n$suma += $z;\n}\nreturn $suma / count($zmienne);\n}\n");
			contains("PHP: brace on the header line without the k&r setting", text, "function srednia(array $zmienne) {");
			contains("Intelephense ran first: indentation", text, "\n\t$suma = 0;");
			contains("then the operators: compound", text, "$suma+=$z;");
			contains("then the operators: division", text, "return $suma/count($zmienne);");

			check("HTML in a PHP file: one level for <td><select>, JS spacing in <script>",
				await formatted(path.join(ws, "f.php"), "<table><tr><td><select><option>1</option><option>2</option></select></td></tr></table>\n<script>\nfor(let i=0;i<n;i++) x = a * b - 1;\n</script>\n"),
				"<table>\n\t<tr>\n\t\t<td><select>\n\t\t\t<option>1</option>\n\t\t\t<option>2</option>\n\t\t</select></td>\n\t</tr>\n</table>\n<script>\n\tfor (let i=0; i<n; i++) x = a*b - 1;\n</script>");

			await vscode.workspace.getConfiguration("coolFormatter").update("baseFormatter", "none", vscode.ConfigurationTarget.Workspace);
			await sleep(300);
			check("baseFormatter none skips Intelephense",
				await formatted(path.join(ws, "e.php"), "<?php\nfunction f()\n{\nreturn $a * 2;\n}\n"),
				"<?php\nfunction f() {\nreturn $a*2;\n}\n");
		}
	} catch (error) {
		results.push({ name: "suite crashed", ok: false, got: String(error && error.stack || error), want: "no exception" });
	} finally {
		fs.writeFileSync(process.env.COOL_FORMATTER_RESULTS, JSON.stringify(results, null, 1));
	}
};
