// A lossless SQL lexer for MySQL/MariaDB and PostgreSQL. The two disagree on
// what # and -- start, on backslashes in strings, on $$ and on nested
// comments, so every function takes the dialect whose rules to read by.

export type Dialect = "mysql" | "postgres";

export type Kind =
	| "word"      // keywords and bare names
	| "quoted"    // '...', "...", `...`, $$...$$, with any prefix such as E or N
	| "number"
	| "variable"  // @x, @@x, $1
	| "op"
	| "punct"     // ( ) , ; .
	| "bracket"   // [...], as one token: an array subscript or a quoted name
	| "comment"   // /* ... */
	| "line"      // -- ... and # ..., without the line break
	| "raw";      // client commands and their data: DELIMITER blocks, \commands, COPY rows

export interface Token {
	kind: Kind;
	text: string;
	upper: string;  // text in upper case for words, the text itself otherwise
	start: number;
	end: number;
	space: string;  // the whitespace before it
	breaks: number; // line breaks in that whitespace
}

export interface Lexed {
	tokens: Token[];
	tail: string;   // whitespace after the last token
}

const word = /[\p{L}_][\p{L}\p{N}_$]*/uy;
const number = /(?:0[xX][0-9a-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)[\p{L}\p{N}_$]*/uy;
const mysqlOps = ["->>", "<=>", "<=", ">=", "<>", "!=", "||", "&&", "<<", ">>", "->"];
const postgresOpChars = "+-*/<>=~!@#%^&|?";

// Thrown for text that cannot be read safely; the file is then left alone.
export class SqlError extends Error {}

export function lex(source: string, dialect: Dialect): Lexed {
	const tokens: Token[] = [];
	const mysql = dialect === "mysql";
	let at = 0;
	let statement = 0; // index of the first token of the current statement
	let starts = true; // nothing but comments in it so far

	const fail = (message: string): never => {
		throw new SqlError(`${message} near line ${source.slice(0, at).split("\n").length}`);
	};
	const match = (pattern: RegExp): string => {
		pattern.lastIndex = at;
		return pattern.exec(source)?.[0] ?? "";
	};
	const lineEnd = (from: number): number => {
		const end = source.indexOf("\n", from);
		if (end<0) return source.length;
		return source[end - 1] === "\r" && end>from ? end - 1 : end;
	};
	// The end of a quoted text whose opening quote is at `from`.
	const quoteEnd = (from: number, backslash: boolean): number => {
		const quote = source[from]!;
		for (let i=from + 1; i<source.length; i++) {
			if (backslash && source[i] === "\\") i++;
			else if (source[i] === quote) {
				if (source[i + 1] !== quote) return i + 1;
				i++;
			}
		}
		return fail("unterminated quote");
	};
	const commentEnd = (from: number): number => {
		let depth = 1;
		for (let i=from + 2; i<source.length; i++) {
			if (source[i] === "*" && source[i + 1] === "/") {
				i++;
				if (--depth === 0) return i + 1;
			} else if (!mysql && source[i] === "/" && source[i + 1] === "*") {
				depth++;
				i++;
			}
		}
		return fail("unterminated comment");
	};
	const bracketEnd = (from: number): number => {
		let depth = 0;
		for (let i=from; i<source.length; i++) {
			const c = source[i]!;
			if (c === "'" || c === "\"") i = quoteEnd(i, mysql) - 1;
			else if (c === "[") depth++;
			else if (c === "]" && --depth === 0) return i + 1;
		}
		return fail("unterminated [");
	};

	const next = (): [Kind, number] => {
		const c = source[at]!;
		const two = source.slice(at, at + 2);

		if (two === "--" || (mysql && c === "#")) return ["line", lineEnd(at)];
		if (two === "/*") return ["comment", commentEnd(at)];
		if (c === "\\" && starts) return ["raw", lineEnd(at)];
		if (c === "'" || c === "\"") return ["quoted", quoteEnd(at, mysql)];
		if (c === "`") return ["quoted", quoteEnd(at, false)];
		if (c === "[") return ["bracket", bracketEnd(at)];
		if (c === "$") {
			const parameter = match(/\$\d+/y);
			if (parameter) return ["variable", at + parameter.length];
			const tag = mysql ? "" : match(/\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/uy);
			if (tag) {
				const close = source.indexOf(tag, at + tag.length);
				return ["quoted", close<0 ? fail("unterminated " + tag) : close + tag.length];
			}
		}
		const text = match(word);
		if (text) {
			const end = at + text.length;
			if (starts && text.toUpperCase() === "DELIMITER") {
				// The mysql client's own command: everything up to the line that
				// sets ; again is stored-program code and stays as written.
				const back = /^[ \t]*delimiter[ \t]+;[ \t]*\r?$/gim;
				back.lastIndex = lineEnd(at);
				const found = back.exec(source);
				return ["raw", found ? lineEnd(found.index) : source.trimEnd().length];
			}
			// E'..', N'..', _utf8'..', U&'..': prefix and quote are one literal.
			const quote = source[end]!;
			if (quote === "'" && /^([ebxn]|_\w+)$/i.test(text)) return ["quoted", quoteEnd(end, mysql || /^e$/i.test(text))];
			if (/^u$/i.test(text) && /^&['"]/.test(source.slice(end, end + 2))) return ["quoted", quoteEnd(end + 1, mysql)];
			return ["word", end];
		}
		const before = tokens[tokens.length - 1];
		const afterName = before && before.end === at && before.kind !== "op" && before.kind !== "punct";
		if (/\d/.test(c) || (c === "." && /\d/.test(source[at + 1] ?? "") && !afterName)) return ["number", at + match(number).length];
		if ("(),;.".includes(c)) return ["punct", at + 1];
		if (two === "::" || two === ":=") return ["op", at + 2];
		if (mysql) {
			if (c === "@") {
				const variable = match(/@@?[\p{L}\p{N}_.$]+/uy);
				if (variable) return ["variable", at + variable.length];
			}
			return ["op", at + (mysqlOps.find(op => source.startsWith(op, at))?.length ?? 1)];
		}
		if (!postgresOpChars.includes(c)) return ["op", at + 1];
		let end = at;
		while (end<source.length && postgresOpChars.includes(source[end]!) && !/^(--|\/\*)/.test(source.slice(end, end + 2))) end++;
		// PostgreSQL's rule: such an operator ends in + or - only if it also has
		// one of these characters, so 2*-1 is * and -.
		while (end>at + 1 && /[+-]$/.test(source.slice(at, end)) && !/[~!@#%^&|?]/.test(source.slice(at, end))) end--;
		return ["op", end];
	};

	const add = (kind: Kind, end: number, space: string): void => {
		const text = source.slice(at, end);
		tokens.push({ kind, text, upper: kind === "word" ? text.toUpperCase() : text, start: at, end, space, breaks: space.split("\n").length - 1 });
		at = end;
	};

	if (source.startsWith("﻿")) at = 1;
	for (;;) {
		const space = match(/\s*/y);
		at+=space.length;
		if (at>=source.length) return { tokens, tail: space };
		const [kind, end] = next();
		add(kind, end, space);
		if (kind === "raw") statement = tokens.length;
		else if (kind !== "comment" && kind !== "line") starts = false;
		if (tokens[tokens.length - 1]!.text !== ";") continue;
		starts = true;
		const words = tokens.slice(statement).filter(token => token.kind === "word").map(token => token.upper);
		statement = tokens.length;
		if (words[0] === "COPY" && / FROM STDIN\b/.test(words.join(" "))) {
			// pg_dump: the rows follow, up to a line with \.
			const close = /^\\\.\r?$/gm;
			close.lastIndex = at;
			const found = close.exec(source);
			if (!found) fail("COPY data without \\.");
			add("raw", lineEnd(found!.index), "");
			statement = tokens.length;
		}
	}
}

// Dialects the text can belong to. Constructs only one of them has settle it;
// without any, both stay, and a result has to hold under both sets of rules.
export function dialectsOf(source: string): { dialect: Dialect; lexed: Lexed }[] {
	const readings: { dialect: Dialect; lexed: Lexed; signs: boolean }[] = [];
	let error: unknown;
	for (const dialect of ["mysql", "postgres"] as const) {
		try {
			const lexed = lex(source, dialect);
			const signs = lexed.tokens.some((token, i) => dialect === "mysql"
				? token.text[0] === "`" || token.text[0] === "#" || token.text.startsWith("/*!") || (token.kind === "variable" && token.text[0] === "@")
					|| token.upper === "AUTO_INCREMENT" || (token.upper === "ENGINE" && lexed.tokens[i + 1]?.text === "=")
				: token.text === "::" || (token.kind === "quoted" && /^(\$|e')/i.test(token.text)) || (token.kind === "raw" && token.text[0] === "\\")
					|| /^(BIG|SMALL)?SERIAL$|^JSONB$|^ILIKE$|^PLPGSQL$/.test(token.kind === "word" ? token.upper : ""));
			readings.push({ dialect, lexed, signs });
		} catch (e) {
			if (!(e instanceof SqlError)) throw e;
			error = e;
		}
	}
	if (readings.length === 0) throw error;
	const certain = readings.filter(reading => reading.signs);
	return certain.length === 1 ? certain : readings;
}
