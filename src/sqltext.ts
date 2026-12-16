// SQL inside plain text: exercise sheets and notes where queries stand between
// sentences, as in "1. SELECT ... ;" under a description. Only statements that
// start a line, end with a semicolon at the end of a line and have the shape of
// SQL are formatted. Everything else is copied through untouched.

import type { Result } from "./core.ts";
import { formatSql } from "./sql.ts";
import { dialectsOf, lex, SqlError, type Token } from "./sqllexer.ts";
import type { Style } from "./style.ts";

// "1. ", "2) ", "a: " or just the margin, then a word that opens a statement.
const opening = /^([ \t]*(?:(?:\d{1,3}|[a-z])[.):][ \t]*)?)(?=(?:select|insert|replace|update|delete|create|alter|drop|grant|revoke|truncate|with)\b)/i;
const label = /^[ \t]*(?:\d{1,3}|[a-z])[.):](?:[ \t]|$)/i;
const closing = /;[ \t]*(?:--.*)?$/;

// Shapes over the statement's words and punctuation; a name is written as "x",
// a quoted text as "'", an operator or number as itself.
const name = "(?:['`]|x)(?: \\. (?:['`]|x))*";
const exists = "(?: IF(?: NOT)? EXISTS)?";
const shapes = [
	/^SELECT .*\bFROM \S/,
	/^SELECT [^x]* ;/,
	/^WITH (?:RECURSIVE )?x .*\bAS \( (?:SELECT|WITH) /,
	new RegExp(`^(?:INSERT|REPLACE)(?: IGNORE)? INTO ${name} (?:\\(|VALUES|SELECT|SET)`),
	new RegExp(`^UPDATE ${name} .*\\bSET ${name} =`),
	new RegExp(`^DELETE FROM ${name} (?:;|WHERE|ORDER|LIMIT|USING)`),
	new RegExp(`^CREATE (?:OR REPLACE )?(?:TEMPORARY )?TABLE${exists} ${name} (?:\\(|AS|LIKE|SELECT)`),
	new RegExp(`^CREATE (?:OR REPLACE )?VIEW${exists} ${name} (?:\\( .* \\) )?AS (?:SELECT|WITH) `),
	new RegExp(`^CREATE (?:UNIQUE |FULLTEXT )?INDEX${exists} ${name} ON ${name} \\(`),
	new RegExp(`^(?:CREATE|DROP) (?:DATABASE|SCHEMA)${exists} ${name} (?:;|DEFAULT|CHARACTER|COLLATE)`),
	new RegExp(`^CREATE USER${exists} ${name} (?:@|IDENTIFIED BY)`),
	new RegExp(`^DROP (?:TABLE|VIEW|USER|INDEX)${exists} ${name}(?: ;| @| ,| ON)`),
	new RegExp(`^ALTER TABLE ${name} (?:ADD|DROP|MODIFY|CHANGE|RENAME|ALTER|AUTO_INCREMENT|ENGINE|COMMENT)\\b`),
	/^GRANT .* ON .* TO (?:['`]|x)/,
	/^REVOKE .* ON .* FROM (?:['`]|x)/,
	new RegExp(`^TRUNCATE (?:TABLE )?${name} ;`),
];
const shapeWords = new Set(`SELECT FROM WITH RECURSIVE AS INSERT REPLACE IGNORE INTO VALUES SET UPDATE DELETE WHERE ORDER LIMIT USING CREATE OR
	TEMPORARY TABLE VIEW UNIQUE FULLTEXT INDEX ON DATABASE SCHEMA DEFAULT CHARACTER COLLATE USER IDENTIFIED BY DROP ALTER ADD MODIFY CHANGE
	RENAME AUTO_INCREMENT ENGINE COMMENT GRANT REVOKE TO TRUNCATE IF NOT EXISTS LIKE DISTINCT ALL CASE WHEN THEN ELSE END AND IN IS NULL
	BETWEEN DIV MOD XOR INTERVAL TRUE FALSE OVER REGEXP SQL_CALC_FOUND_ROWS`.split(/\s+/));
const prose = new Set("THE YOUR THIS THESE".split(" "));

function looksLikeSql(tokens: Token[]): boolean {
	const code = tokens.filter(token => token.kind !== "comment" && token.kind !== "line");
	if (code[code.length - 1]?.text !== ";" || code.some(token => prose.has(token.upper))) return false;
	const isName = (token: Token | undefined) => token?.kind === "word" && !shapeWords.has(token.upper);
	const shape = code.map(token => isName(token) ? "x" : token.kind === "quoted" ? "'" : token.upper).join(" ");
	if (!shapes.some(pattern => pattern.test(shape))) return false;
	if (code[0]!.upper !== "SELECT") return true;
	// "select an item from ...": two bare words in a row are a sentence, not
	// columns. After a ) or a dotted name the second one can be an alias.
	for (let i=1; i<code.length && code[i]!.upper !== "FROM"; i++) {
		if (isName(code[i]) && isName(code[i + 1]) && code[i - 1]!.text !== ".") return false;
	}
	return true;
}

// Puts the margin before every line the formatter started, never inside a
// string or comment that spans lines.
function indented(text: string, margin: string): string {
	const { tokens } = lex(text, dialectsOf(text)[0]!.dialect);
	return tokens.map(token => token.space.replace(/\n([ \t]*)$/, `\n${margin}$1`) + token.text).join("");
}

export function formatSqlInText(source: string, style: Style, indent = "\t"): Result {
	const unchanged: Result = { text: source, changed: false, edits: 0 };
	if (style.sqlInText === "keep") return { ...unchanged, skipped: `SQL in text files is off, set "sqlInText": "format" in .cool-formatter.json` };
	const lines = source.split(/(?<=\n)/);
	const bare = (line: string) => line.replace(/\r?\n$/, "");
	let out = "";
	let edits = 0;
	for (let at=0; at<lines.length;) {
		const lead = opening.exec(lines[at]!)?.[1];
		const block = lead === undefined ? undefined : statementAt(lines, at, lead, bare);
		if (!block) {
			out+=lines[at++];
			continue;
		}
		// Lines after the first stand under the statement, not under its label.
		const margin = lead!.replace(/\S/g, " ");
		const room = Math.max(20, style.sqlWidth - margin.replace(/\t/g, "    ").length);
		const result = formatSql(block.text, { ...style, sqlWidth: room }, indent);
		const text = result.skipped ? block.text : indented(result.text, margin);
		if (text !== block.text) edits+=Math.max(result.edits, 1);
		const last = lines[block.end]!;
		out+=lead + text + last.slice(bare(last).length);
		at = block.end + 1;
	}
	return out === source ? unchanged : { text: out, changed: true, edits };
}

// The statement that starts on this line: up to the first line that ends in a
// semicolon and leaves no quote open, but never past an empty line or a label.
function statementAt(lines: string[], from: number, lead: string, bare: (line: string) => string): { text: string; end: number } | undefined {
	let text = "";
	for (let end=from; end<lines.length; end++) {
		const line = bare(lines[end]!);
		// The next exercise: this one has no semicolon.
		if (!line.trim() || (end>from && label.test(line))) return undefined;
		text+=end === from ? line.slice(lead.length) : line;
		if (closing.test(line)) {
			try {
				const readings = dialectsOf(text);
				return readings.every(({ lexed }) => looksLikeSql(lexed.tokens)) ? { text: text.trimEnd(), end } : undefined;
			} catch (error) {
				if (!(error instanceof SqlError)) throw error; // an open quote: read on
			}
		}
		text+=lines[end]!.slice(line.length);
	}
	return undefined;
}
