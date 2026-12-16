// SQL layout, keyword case and operator spacing. Unlike the tree-sitter
// languages this one lays the text out itself: no grammar covers MySQL and
// PostgreSQL together, and a lexer is enough to prove that nothing but
// whitespace and keyword case changed (see `difference`).
//
// Statements it does not know keep their line breaks; statements it can't make
// sense of (a missing semicolon, an unbalanced parenthesis, stored-program
// bodies) stay exactly as written.

import type { Result } from "./core.ts";
import { dialectsOf, type Lexed, lex, SqlError, type Token } from "./sqllexer.ts";
import type { Spacing, Style } from "./style.ts";

const words = (list: string) => new Set(list.split(/\s+/));

// Reserved in MySQL or MariaDB, so never a bare name there, and PostgreSQL
// folds bare names to one case anyway: upper-casing these can't rename anything.
const reserved = words(`ADD ALL ALTER ANALYZE AND AS ASC BETWEEN BIGINT BINARY BLOB BY CASCADE CASE CHAR CHARACTER CHECK
	COLLATE COLUMN CONSTRAINT CREATE CROSS CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP DATABASE DECIMAL DEFAULT DELETE DESC
	DESCRIBE DISTINCT DIV DOUBLE DROP ELSE EXCEPT EXISTS EXPLAIN FALSE FLOAT FOR FOREIGN FROM FULLTEXT GRANT GROUP HAVING IF
	IN INDEX INNER INSERT INT INTEGER INTERSECT INTERVAL INTO IS JOIN KEY LEFT LIKE LIMIT LONGTEXT MEDIUMINT MEDIUMTEXT MOD
	NATURAL NOT NULL NUMERIC ON OR ORDER OUTER OVER PARTITION PRIMARY PROCEDURE RECURSIVE REFERENCES REGEXP RENAME REPLACE
	RESTRICT RETURNING REVOKE RIGHT SELECT SET SHOW SMALLINT STRAIGHT_JOIN TABLE THEN TINYINT TINYTEXT TO TRIGGER TRUE UNION
	UNIQUE UNSIGNED UPDATE USE USING VALUES VARBINARY VARCHAR VARYING WHEN WHERE WITH XOR ZEROFILL`);
// Reserved words that are also functions; before a ( they keep the case they have.
const functions = words("CHAR DATABASE IF INSERT LEFT MOD REPLACE RIGHT VALUES");
// Reserved words that are values, so an operator after them is a binary one.
const values = words("CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP FALSE NULL TRUE");

// Not reserved: these are upper-cased only where they can't be a name.
const types = words(`BIGSERIAL BIT BOOL BOOLEAN BYTEA CHAR DATE DATETIME ENUM JSON JSONB MEDIUMBLOB LONGBLOB REAL SERIAL SMALLSERIAL TEXT
	TIME TIMESTAMP TIMESTAMPTZ TINYBLOB UUID YEAR`);
const columnOptions = words("ACTION ALWAYS AUTOINCREMENT AUTO_INCREMENT CHARSET COMMENT DEFERRABLE GENERATED IDENTITY NO PERSISTENT STORED VIRTUAL");
const tableOptions = words("AUTO_INCREMENT CHARSET COMMENT ENGINE ROW_FORMAT");
const constraints = words("CHECK CONSTRAINT EXCLUDE FOREIGN FULLTEXT INDEX KEY LIKE PERIOD PRIMARY SPATIAL UNIQUE");
const objects = words("DATABASE EVENT EXTENSION FUNCTION INDEX PROCEDURE ROLE SCHEMA SEQUENCE TABLE TRIGGER TYPE USER VIEW");
const objectPrefixes = words("CONCURRENTLY MATERIALIZED OR REPLACE TEMP TEMPORARY UNIQUE UNLOGGED FULLTEXT");
const openers = words("BEGIN CALL COMMIT DEALLOCATE EXECUTE PREPARE ROLLBACK START TRUNCATE VACUUM");

const joinWords = words("CROSS FULL INNER LEFT NATURAL OUTER RIGHT");
const setOperators = words("EXCEPT INTERSECT UNION");
const queryStarts = words("SELECT WITH VALUES");
// After these an opening parenthesis is not a call, so it gets a space.
const spacedParen = words(`ALL AND AS BETWEEN BY CASE CHECK DISTINCT ELSE EXCEPT EXISTS FROM HAVING IN INTERSECT INTO IS JOIN LIKE
	NOT ON OR OVER REFERENCES SELECT THEN UNION USING WHEN WHERE XOR`);
// These end one expression and start another.
const delimiters = words(`ADD AS ASC BY CHECK DEFAULT DESC DISTINCT FROM HAVING INTO JOIN LIMIT OFFSET ON ORDER GROUP RETURNING
	SELECT SET UPDATE USING VALUES WHERE UNION INTERSECT EXCEPT WHEN THEN ELSE WITH`);
// A line starting with one of these in the middle of a query means the
// semicolon before it is missing.
const statementStarts = words("ALTER CREATE DELETE DROP INSERT SELECT UPDATE USE");

const comparison = 3; // loosest first: OR, AND, NOT, comparison, + -, * / %
const ranks: Record<string, number> = {
	"OR": 0, "XOR": 0, "AND": 1, "&&": 1, "||": 4,
	"=": comparison, "<=>": comparison, "<>": comparison, "!=": comparison, "<": comparison, ">": comparison, "<=": comparison, ">=": comparison,
	"LIKE": comparison, "ILIKE": comparison, "REGEXP": comparison, "IN": comparison, "IS": comparison, "BETWEEN": comparison,
	"+": 5, "-": 5, "*": 6, "/": 6, "%": 6,
};

const isComment = (token: Token | undefined) => token?.kind === "comment" || token?.kind === "line";
const isOpen = (token: Token | undefined) => token?.kind === "punct" && token.text === "(";
const isClose = (token: Token | undefined) => token?.kind === "punct" && token.text === ")";
const isComma = (token: Token | undefined) => token?.kind === "punct" && token.text === ",";

// Can a value end here? Then an operator after it has two operands.
function endsOperand(token: Token | undefined): boolean {
	if (!token) return false;
	if (token.kind === "word") return !reserved.has(token.upper) || values.has(token.upper);
	return token.kind === "quoted" || token.kind === "number" || token.kind === "variable" || token.kind === "bracket" || isClose(token);
}

interface Options {
	style: Style;
	indent: string; // one level
}

// One statement, without its semicolon.
class Statement {
	tokens: Token[];
	options: Options;
	text: string[];        // the tokens as they will be written
	gaps: string[];        // the space before each token when it stays on the line
	depth: number[] = [];  // parentheses and CASE ... END around each token
	close = new Map<number, number>(); // ( -> ) and CASE -> END
	ends = new Set<number>();          // those END and )
	between = new Set<number>();       // the AND of BETWEEN ... AND
	breaks: number[] = [0];            // running count of line breaks, to test a range quickly
	kind: string;          // its first word, past comments
	sane = true;

	constructor(tokens: Token[], options: Options) {
		this.tokens = tokens;
		this.options = options;
		this.text = tokens.map(token => token.text);
		this.kind = tokens.find(token => !isComment(token))?.upper ?? "";
		this.pair();
		this.gaps = tokens.map((token, i) => this.gap(token, i));
		for (let i=0; i<tokens.length; i++) {
			this.breaks.push(this.breaks[i]! + (i>0 ? tokens[i]!.breaks : 0) + (tokens[i]!.text.includes("\n") ? 1 : 0));
		}
		if (!this.sane) return;
		if (options.style.sqlKeywords === "upper") this.upperCase();
		this.operators();
	}

	// --- structure

	pair(): void {
		const stack: number[] = [];
		let range = 0; // BETWEENs waiting for their AND
		this.tokens.forEach((token, i) => {
			const closes = isClose(token) || (token.upper === "END" && this.tokens[stack[stack.length - 1] ?? -1]?.upper === "CASE");
			if (closes) {
				const open = stack.pop();
				if (open === undefined || isOpen(this.tokens[open]) !== isClose(token)) this.sane = false;
				else {
					this.close.set(open, i);
					this.ends.add(i);
				}
			}
			this.depth.push(stack.length);
			if (isOpen(token) || (token.upper === "CASE" && token.kind === "word")) stack.push(i);
			if (token.upper === "BETWEEN") range++;
			if (token.upper === "AND" && range>0) {
				range--;
				this.between.add(i);
			}
			if (token.kind === "op" && !/^[-+*/<>=~!@#%^&|?:]+$/.test(token.text)) this.sane = false;
		});
		if (stack.length) this.sane = false;
	}

	word(i: number): string {
		const token = this.tokens[i];
		return token?.kind === "word" ? token.upper : "";
	}

	// Neighbours that are not comments.
	next(i: number, step = 1): number {
		do i+=step; while (isComment(this.tokens[i]));
		return i;
	}

	// Whether the range was written on one line.
	single(from: number, to: number): boolean {
		return this.breaks[to]! - this.breaks[from + 1]! === 0 && !this.tokens[from]?.text.includes("\n");
	}

	// Half-typed code: a second statement starting on its own line.
	runsOn(): boolean {
		let selects = 0;
		for (let i=0; i<this.tokens.length; i++) {
			if (this.depth[i] !== 0) continue;
			const now = this.word(i);
			const before = this.word(this.next(i, -1));
			if (setOperators.has(now)) selects = 0;
			if (now === "SELECT" && ++selects>1) return true;
			if (i === 0 || !this.tokens[i]!.breaks || !statementStarts.has(now) || now === "SELECT") continue;
			if (this.next(i, -1)<0 || this.kind === "WITH" || (this.kind === "ALTER" && (now === "DROP" || now === "ALTER"))) continue;
			if (!["ON", "FOR", "DO", "KEY"].includes(before)) return true;
		}
		return false;
	}

	// --- keyword case

	upperCase(): void {
		const raise = (i: number, when?: Set<string>): void => {
			const token = this.tokens[i];
			if (token?.kind === "word" && (!when || when.has(token.upper)) && !this.isName(i)) this.text[i] = token.upper;
		};
		for (let i=0; i<this.tokens.length; i++) {
			const now = this.word(i);
			if (!now) continue;
			const after = this.word(this.next(i));
			const before = this.word(this.next(i, -1));
			if (reserved.has(now)) {
				if (functions.has(now) && isOpen(this.tokens[this.next(i)]) && !this.rowsKeyword(i)) continue;
				raise(i);
			} else if (now === "END" && this.ends.has(i)) raise(i);
			else if (now === "FULL" && (after === "JOIN" || after === "OUTER")) raise(i);
			else if (now === "OFFSET" && this.tokens[this.next(i)]?.kind !== "punct" && this.tokens[this.next(i, -1)]?.kind === "number") raise(i);
			else if ((now === "NULLS" && /^(FIRST|LAST)$/.test(after)) || (/^(FIRST|LAST)$/.test(now) && before === "NULLS")) raise(i);
			else if ((now === "DUPLICATE" || now === "CONFLICT") && before === "ON") raise(i);
			else if (now === "IDENTIFIED" && after === "BY") raise(i);
			else if ((now === "DO" && /^(UPDATE|NOTHING)$/.test(after)) || (now === "NOTHING" && before === "DO")) raise(i);
			else if (now === "PRECISION" && before === "DOUBLE") raise(i);
			else if (/^(WITH|WITHOUT)$/.test(now) && after === "TIME") raise(i);
			else if ((now === "TIME" && /^(WITH|WITHOUT)$/.test(before)) || (now === "ZONE" && before === "TIME")) raise(i);
			else if (now === "TRANSACTION" && (before === "START" || before === "BEGIN")) raise(i);
		}
		const first = this.next(-1);
		raise(first, openers);
		if (["CREATE", "DROP", "ALTER"].includes(this.kind)) {
			for (let i=this.next(first); i<this.tokens.length; i = this.next(i)) {
				if (objects.has(this.word(i))) {
					raise(i);
					break;
				}
				if (!objectPrefixes.has(this.word(i))) break;
				raise(i);
			}
		}
		if (this.kind === "ALTER") {
			for (let i=0; i<this.tokens.length; i++) {
				if (this.depth[i] === 0 && (this.word(i) === "MODIFY" || this.word(i) === "CHANGE") && endsOperand(this.tokens[this.next(i)])) raise(i);
				if (this.depth[i] === 0 && this.tokens[this.next(i)]?.text === "=") raise(i, tableOptions);
				if (this.depth[i] !== 0 || !/^(ADD|MODIFY|CHANGE)$/.test(this.word(i))) continue;
				// ADD [COLUMN] name type, CHANGE [COLUMN] old new type
				let name = this.next(i);
				while (/^(COLUMN|IF|NOT|EXISTS)$/.test(this.word(name))) name = this.next(name);
				if (this.word(i) === "CHANGE") name = this.next(name);
				if (!constraints.has(this.word(name))) raise(this.next(name), types);
			}
		}
		const body = this.tableBody();
		if (body<0) return;
		const end = this.close.get(body)!;
		for (const [from, to] of this.split(body + 1, end, 1)) {
			const name = this.next(from - 1);
			// KEY varchar(5) is a column called key, KEY idx (a) is an index.
			const second = this.word(this.next(name));
			const constraint = constraints.has(this.word(name)) && !types.has(second) && !/^(VARCHAR|INT|INTEGER|CHAR)$/.test(second);
			if (!constraint) this.text[name] = this.tokens[name]?.text ?? "";
			for (let i=this.next(name); i<to; i = this.next(i)) {
				if (this.depth[i] !== 1) continue;
				if (!constraint && i === this.next(name)) raise(i, types);
				else raise(i, constraint ? words("ACTION NO") : columnOptions);
			}
		}
		for (let i=end + 1; i<this.tokens.length; i++) raise(i, tableOptions);
	}

	// Part of a dotted name, an alias, or glued to a cast: never a keyword.
	isName(i: number): boolean {
		const before = this.tokens[i - 1];
		if (before?.text === "." || this.tokens[i + 1]?.text === "." || before?.text === "::" || before?.text === ":") return true;
		if (before?.kind === "number" && before.end === this.tokens[i]!.start) return true;
		if (this.word(this.next(i, -1)) !== "AS") return false;
		return !/^(SELECT|WITH|VALUES|NOT|TABLE|IDENTITY)$/.test(this.word(i)) && !this.inCast(i);
	}

	inCast(i: number): boolean {
		let open = i;
		while (open>=0 && !(isOpen(this.tokens[open]) && this.close.get(open)!>i)) open--;
		return open>0 && this.word(this.next(open, -1)) === "CAST";
	}

	// The VALUES that introduces rows, not the function VALUES(column) of
	// ON DUPLICATE KEY UPDATE.
	rowsKeyword(i: number): boolean {
		if (this.word(i) !== "VALUES" || this.depth[i] !== 0 || !/^(INSERT|REPLACE|VALUES)$/.test(this.kind)) return false;
		for (let j=0; j<i; j++) if (this.depth[j] === 0 && /^(UPDATE|SET|VALUES)$/.test(this.word(j))) return false;
		return true;
	}

	// --- spacing

	gap(token: Token, i: number): string {
		const before = this.tokens[i - 1];
		if (!before) return "";
		const written = token.space ? " " : "";
		if (token.kind === "line") return token.breaks ? " " : token.space || " ";
		if (isComment(token) || isComment(before)) return written;
		if (isComma(token)) return "";
		if (isComma(before)) return " ";
		if (isOpen(before) || isClose(token)) return "";
		if (isOpen(token) && before.upper === "VALUES" && this.rowsKeyword(i - 1)) return " ";
		if (isOpen(token)) return before.kind === "word" && spacedParen.has(before.upper) && this.tokens[i - 2]?.text !== "." ? " " : written;
		if (isClose(before) && (token.kind === "word" || token.kind === "quoted")) return " ";
		if (before.kind === "word" && /^(SELECT|DISTINCT|ALL)$/.test(before.upper) && token.text === "*") return " ";
		if (before.text === "*" && token.kind === "word" && reserved.has(token.upper)) return " ";
		if (before.kind === "word" && reserved.has(before.upper) && token.kind === "quoted" && this.tokens[i - 2]?.text !== ".") return " ";
		return written;
	}

	operators(): void {
		const { style } = this.options;
		const contextual = new Map(style.contextual.flatMap(group => group.map(op => [op, true] as const)));
		// Statements with key=value options of their own keep those as written.
		const options = !["SELECT", "INSERT", "REPLACE", "UPDATE", "DELETE", "WITH", "SET", "VALUES", "EXPLAIN", "("].includes(this.kind);
		const body = this.tableBody();
		interface Frame { nested: boolean; keep: boolean; assigns: boolean; left: boolean; found: { at: number; rank: number; assignment: boolean }[] }
		const open = (nested: boolean, keep = false): Frame => ({ nested, keep, assigns: false, left: false, found: [] });
		const stack: Frame[] = [open(false, options)];

		const settle = (frame: Frame): void => {
			const loosest = Math.min(...frame.found.map(found => found.rank));
			for (const { at, rank, assignment } of frame.found) {
				const op = this.tokens[at]!;
				if (op.kind !== "op") continue;
				let spacing: Spacing = "keep";
				if (assignment) spacing = style.assignment;
				else if (contextual.has(op.text)) spacing = !frame.nested && rank<=loosest ? "spaced" : "tight";
				else if (style.tight.includes(op.text)) spacing = "tight";
				else if (style.spaced.includes(op.text) || op.text === "=" || op.text === "||") spacing = "spaced";
				if (frame.keep && op.text === "=") spacing = "keep";
				this.space(at, spacing);
			}
			frame.found = [];
			frame.left = false;
		};

		this.tokens.forEach((token, i) => {
			let frame = stack[stack.length - 1]!;
			if (isComment(token)) return;
			const now = this.word(i);
			const before = this.next(i, -1);
			if (isOpen(token) || now === "CASE") {
				const fresh = queryStarts.has(this.word(this.next(i))) && this.word(this.next(i)) !== "VALUES";
				const statement = i === body || fresh || (isOpen(token) && this.word(before) === "CHECK");
				stack.push(open(isOpen(token) ? !statement : frame.nested, i === body));
				return;
			}
			if (this.ends.has(i)) {
				settle(frame);
				stack.pop();
				return;
			}
			if (isComma(token)) return settle(frame);
			if (now && delimiters.has(now) && this.tokens[i - 1]?.text !== ".") {
				// UPDATE t SET, ON DUPLICATE KEY UPDATE, SET @x: = assigns here.
				const assigns = frame.assigns;
				settle(frame);
				if (now === "SELECT") frame.keep = false;
				if (now === "SET" || (now === "UPDATE" && this.word(before) === "KEY")) frame.assigns = true;
				else frame.assigns = assigns && !/^(WHERE|FROM|ORDER|LIMIT|RETURNING|SELECT|ON|JOIN)$/.test(now);
				return;
			}
			if (token.text === ":=" && token.kind === "op") {
				frame.found.push({ at: i, rank: Infinity, assignment: true });
				return;
			}
			const rank = token.kind === "op" ? ranks[token.text] : ranks[now];
			if (rank === undefined || this.between.has(i)) return;
			if (token.kind === "op" && (!(endsOperand(this.tokens[before]) || /^(::|\.)$/.test(this.tokens[before - 1]?.text ?? "")) || !this.startsOperand(this.next(i)))) return;
			const assignment = token.text === "=" && frame.assigns && !frame.left;
			if (assignment) frame.left = true;
			frame.found.push({ at: i, rank: assignment ? Infinity : rank, assignment });
		});
		settle(stack[0]!);
	}

	startsOperand(i: number): boolean {
		const token = this.tokens[i];
		if (!token) return false;
		if (token.kind === "word") return !reserved.has(token.upper) || values.has(token.upper) || /^(CASE|INTERVAL|NOT|BINARY|IF|LEFT|RIGHT|REPLACE|MOD|ALL|EXISTS|DATABASE|CHAR|INSERT|VALUES)$/.test(token.upper);
		return !isComma(token) && !isClose(token);
	}

	space(i: number, spacing: Spacing): void {
		const before = this.tokens[i - 1];
		const after = this.tokens[i + 1];
		if (!before || !after || isComment(before) || isComment(after) || spacing === "keep" || spacing === "align") return;
		// Two operator characters in a row could be read as one operator or as
		// the start of a comment (a - -1), so such a pair stays as written.
		if (spacing === "tight" && /^[-+*/<>=~!@#%^&|?:]/.test(after.text)) return;
		this.gaps[i] = this.gaps[i + 1] = spacing === "spaced" ? " " : "";
	}

	// --- layout

	flat(from: number, to: number): string {
		let out = "";
		for (let i=from; i<to; i++) out+=(i>from ? this.gaps[i] : "") + this.text[i];
		return out;
	}

	width(text: string): number {
		return [...text].reduce((sum, c) => sum + (c === "\t" ? 4 : 1), 0);
	}

	fits(text: string, level: number): boolean {
		return (this.margin(level) + text).split("\n").every(line => this.width(line) + 1<=this.options.style.sqlWidth);
	}

	margin(level: number): string {
		return this.options.indent.repeat(level);
	}

	line(level: number): string {
		return "\n" + this.margin(level);
	}

	// Tokens on one line, apart from subqueries, long CASEs and comments.
	inline(from: number, to: number, level: number): string {
		let out = "";
		for (let i=from; i<to; i++) {
			const token = this.tokens[i]!;
			const before = this.tokens[i - 1];
			if (i>from) {
				// PostgreSQL joins 'a' 'b' only across a line break.
				const pieces = before?.kind === "quoted" && token.kind === "quoted" && token.breaks>0;
				const own = (isComment(token) || before?.kind === "comment") && token.breaks>0;
				out+=before?.kind === "line" || pieces || own ? this.line(level + 1) : this.gaps[i];
			}
			const end = this.close.get(i);
			if (end === undefined || end>=to) {
				out+=this.text[i];
				continue;
			}
			const query = isOpen(token) && queryStarts.has(this.word(this.next(i)));
			const choice = token.upper === "CASE";
			const short = this.single(i, end + 1) && this.fits(this.flat(i, end + 1), level);
			if (short || !(query || choice)) {
				if (short) {
					out+=this.flat(i, end + 1);
					i = end;
				} else out+=this.text[i];
				continue;
			}
			if (query) out+="(" + this.line(level + 1) + this.query(i + 1, end, level + 1) + this.line(level) + ")";
			else {
				const starts = [i];
				for (let j=i + 1; j<end; j++) {
					if (this.depth[j] === this.depth[i]! + 1 && /^(WHEN|ELSE)$/.test(this.word(j))) starts.push(j);
				}
				out+=starts.map((start, n) => this.inline(start, starts[n + 1] ?? end, level + (n ? 1 : 0))).join(this.line(level + 1));
				out+=this.line(level) + this.text[end];
			}
			i = end;
		}
		return out;
	}

	// Ranges between the commas of one depth. A comment on the same line as
	// the comma belongs to the item before it.
	split(from: number, to: number, depth: number): [number, number][] {
		const out: [number, number][] = [];
		let start = from;
		for (let i=from; i<to; i++) {
			if (!isComma(this.tokens[i]) || this.depth[i] !== depth) continue;
			while (i + 1<to && isComment(this.tokens[i + 1]) && this.trailing(i + 1, to)) i++;
			out.push([start, i + 1]);
			start = i + 1;
		}
		if (start<to) out.push([start, to]);
		return out;
	}

	// A comment that ends its line.
	trailing(i: number, to: number): boolean {
		const token = this.tokens[i]!;
		return token.breaks === 0 && (token.kind === "line" || i + 1>=to || this.tokens[i + 1]!.breaks>0);
	}

	// Items one after another, with a new line only where the width runs out.
	pack(items: [number, number][], level: number): string {
		let out = "";
		let wrapped = 0;
		items.forEach(([from, to], n) => {
			const here = this.inline(from, to, level + wrapped);
			if (n === 0) {
				out = here;
				return;
			}
			const column = this.width(out.slice(out.lastIndexOf("\n") + 1)) + (out.includes("\n") ? 0 : this.width(this.margin(level)));
			const first = this.width(here.split("\n")[0]!);
			const comment = this.tokens[from - 1]!.kind === "line" || (isComment(this.tokens[from]) && this.tokens[from]!.breaks>0);
			if (comment || column + 1 + first + (n === items.length - 1 ? 1 : 0)>this.options.style.sqlWidth) {
				wrapped = 1;
				out+=this.line(level + 1) + this.inline(from, to, level + 1);
			} else out+=(this.gaps[from] || " ") + here;
		});
		return out;
	}

	// WHERE, HAVING, JOIN ... ON: one line, or one line per AND / OR.
	condition(from: number, to: number, level: number): string {
		const whole = this.inline(from, to, level);
		if (this.fits(whole, level)) return whole;
		const starts = [from];
		for (let i=from + 1; i<to; i++) {
			if (this.depth[i] === this.depth[from] && /^(AND|OR|XOR)$/.test(this.word(i)) && !this.between.has(i)) starts.push(i);
		}
		return starts.map((start, n) => this.inline(start, starts[n + 1] ?? to, level + (n ? 1 : 0))).join(this.line(level + 1));
	}

	// Does a clause that gets its own line start here?
	clause(i: number, from: number): boolean {
		const now = this.word(i);
		const previous = this.next(i, -1);
		const before = previous<from ? "" : this.word(previous);
		if (!now || this.tokens[i - 1]?.text === "." || this.tokens[i + 1]?.text === ".") return false;
		const after = this.word(this.next(i));
		switch (now) {
			case "SELECT": case "WHERE": case "HAVING": case "RETURNING": case "UNION": case "INTERSECT": case "EXCEPT":
				return true;
			case "LIMIT":
				return true;
			case "FROM":
				return before !== "DELETE" && !(before === "DISTINCT" && /^(IS|NOT)$/.test(this.word(this.next(previous, -1))));
			case "GROUP": case "ORDER":
				return after === "BY";
			case "SET":
				return before !== "UPDATE" && ["UPDATE", "INSERT", "REPLACE", "WITH"].includes(this.kind);
			case "FOR":
				return after === "UPDATE" || after === "SHARE";
			case "ON":
				return after === "DUPLICATE" || after === "CONFLICT";
			case "INSERT": case "UPDATE": case "DELETE":
				return this.kind === "WITH" && before !== "KEY" && before !== "DO" && before !== "FOR";
			case "STRAIGHT_JOIN":
				return before !== "SELECT";
			case "JOIN":
				return !joinWords.has(before);
		}
		if (!joinWords.has(now) || joinWords.has(before)) return false;
		let j = i;
		while (joinWords.has(this.word(j))) j = this.next(j);
		return this.word(j) === "JOIN";
	}

	// A query, or any statement made of clauses.
	query(from: number, to: number, level: number): string {
		if (this.single(from, to) && this.fits(this.flat(from, to), level)) return this.flat(from, to);
		const depth = this.depth[from]!;
		const starts = [from];
		for (let i=from + 1; i<to; i++) if (this.depth[i] === depth && this.clause(i, from)) starts.push(i);

		// Units: a set operator, or everything up to the next one. INSERT ...,
		// CREATE ... AS and WITH ... end where their SELECT starts.
		const units: number[][] = [];
		starts.forEach((start, n) => {
			const now = this.word(start);
			const last = this.word(units[units.length - 1]?.[0] ?? -1);
			const main = /^(SELECT|INSERT|UPDATE|DELETE)$/.test(now);
			if (n === 0 || setOperators.has(now) || setOperators.has(last) || (main && !isOpen(this.tokens[start]))) units.push([start]);
			else units[units.length - 1]!.push(start);
		});
		const all = units.flat();
		const endOf = (start: number) => all[all.indexOf(start) + 1] ?? to;
		return units.map(unit => {
			const end = endOf(unit[unit.length - 1]!);
			const [cut, comments] = this.ownComments(unit[0]!, end, level);
			const text = this.flat(unit[0]!, cut);
			if (units.length>1 && this.single(unit[0]!, cut) && this.fits(text, level) && !this.rows(unit[0]!, cut)) return text + comments;
			return unit.map(start => {
				const [stop, after] = this.ownComments(start, endOf(start), level);
				return this.part(start, stop, level) + after;
			}).join(this.line(level));
		}).join(this.line(level));
	}

	// Comments on lines of their own before the next clause stay at its margin.
	ownComments(from: number, to: number, level: number): [number, string] {
		let cut = to;
		while (cut - 1>from && isComment(this.tokens[cut - 1]) && this.tokens[cut - 1]!.breaks>0) cut--;
		return [cut, this.text.slice(cut, to).map(text => this.line(level) + text).join("")];
	}

	part(from: number, to: number, level: number): string {
		const now = this.word(this.next(from - 1));
		if (/^(WHERE|HAVING|JOIN|STRAIGHT_JOIN)$/.test(now) || joinWords.has(now)) return this.condition(from, to, level);
		const items = this.split(from, to, this.depth[from]!);
		if (now === "WITH") return items.map(([a, b]) => this.inline(a, b, level)).join(this.line(level));
		const values = this.rows(from, to);
		if (!values) return this.pack(items, level);

		// VALUES: a row per line, or as many per line as they were written.
		const head = this.inline(from, values, level);
		const rows = this.split(values, to, this.depth[from]!);
		const grouped = rows.slice(1).some(([a]) => this.tokens[a]!.breaks>0);
		return head + rows.map(([a, b], n) => {
			const token = this.tokens[a]!;
			const same = n>0 && grouped && token.breaks === 0 && this.tokens[a - 1]!.kind !== "line";
			return (same ? " " : (token.breaks>1 && n>0 ? "\n" : "") + this.line(level)) + this.inline(a, b, level);
		}).join("");
	}

	// The first row of VALUES in this clause, or 0.
	rows(from: number, to: number): number {
		if (!/^(INSERT|REPLACE|VALUES|WITH)$/.test(this.kind) || !/^(INSERT|REPLACE|VALUES)$/.test(this.word(from))) return 0;
		for (let i=from; i<to; i++) {
			const next = this.next(i);
			if (this.depth[i] === this.depth[from] && this.word(i) === "VALUES" && next<to && (isOpen(this.tokens[next]) || this.word(next) === "ROW")) return i + 1;
		}
		return 0;
	}

	// The ( of CREATE TABLE name (...), or -1.
	tableBody(): number {
		if (this.kind !== "CREATE") return -1;
		let table = false;
		for (let i=0; i<this.tokens.length; i++) {
			if (this.word(i) === "TABLE") table = true;
			else if (!table && objects.has(this.word(i))) return -1;
			if (this.word(i) === "AS") return -1;
			if (isOpen(this.tokens[i])) return table && this.close.has(i) && !queryStarts.has(this.word(this.next(i))) ? i : -1;
		}
		return -1;
	}

	table(body: number): string {
		const end = this.close.get(body)!;
		const items = this.split(body + 1, end, 1);
		// Columns lined up by hand stay lined up; a stray double space does not.
		const padded = (i: number) => this.tokens[i]!.breaks === 0 && this.tokens[i]!.space.length>1;
		let pads = 0;
		for (const [from, to] of items) {
			for (let i=from + 1; i<to; i++) if (padded(i) && !isComment(this.tokens[i])) pads++;
		}
		const aligned = pads>1;
		let out = this.inline(0, body, 0) + (this.tokens[body - 1]?.kind === "line" ? "\n(" : " (");
		let first = true;
		for (const [from, to] of items) {
			let start = from;
			const open = () => {
				out+=(!first && this.tokens[start]!.breaks>1 ? "\n" : "") + this.line(1);
				first = false;
			};
			if (from === body + 1 && this.tokens[from]!.kind === "line" && this.tokens[from]!.breaks === 0) {
				out+=this.gaps[from]! + this.text[from];
				start++;
			}
			while (start<to && isComment(this.tokens[start]) && (this.tokens[start]!.kind === "line" || this.tokens[start + 1]!.breaks>0)) {
				open();
				out+=this.text[start++];
			}
			if (start>=to) continue;
			open();
			const [stop, comments] = this.ownComments(start, to, 1);
			if (aligned) {
				for (let i=start + 1; i<stop; i++) if (padded(i)) this.gaps[i] = this.tokens[i]!.space;
			}
			out+=this.inline(start, stop, 1) + comments;
		}
		out+="\n" + this.text[end];
		if (end + 1>=this.tokens.length) return out;
		return out + this.keep(end + 1, this.tokens.length);
	}

	// ALTER TABLE: a line per action.
	alter(): string {
		let i = this.next(-1);
		while (i<this.tokens.length && this.word(i) !== "TABLE") i = this.next(i);
		i = this.next(i);
		while (/^(IF|EXISTS|ONLY)$/.test(this.word(i))) i = this.next(i);
		while (this.tokens[this.next(i)]?.text === ".") i = this.next(this.next(i));
		const start = i + 1;
		if (start>=this.tokens.length) return this.inline(0, this.tokens.length, 0);
		return this.inline(0, start, 0) + this.split(start, this.tokens.length, 0).map(([from, to]) => this.line(1) + this.inline(from, to, 1)).join("");
	}

	// Line breaks as written, spaces tidied.
	keep(from: number, to: number): string {
		let out = "";
		for (let i=from; i<to; i++) {
			const token = this.tokens[i]!;
			out+=(i === 0 ? "" : token.breaks ? "\n".repeat(token.breaks) + token.space.slice(token.space.lastIndexOf("\n") + 1) : this.gaps[i]) + this.text[i];
		}
		return out;
	}

	format(): string | null {
		if (!this.sane || this.tokens.some(token => token.text === "\\") || this.runsOn()) return null;
		const all = this.tokens.length;
		if (this.options.style.sqlLayout === "keep") return this.keep(0, all);
		const short = this.single(0, all) && this.fits(this.flat(0, all), 0);
		if (short) return this.flat(0, all);
		if (["SELECT", "INSERT", "REPLACE", "UPDATE", "DELETE", "WITH", "VALUES", "("].includes(this.kind)) return this.query(0, all, 0);
		if (this.kind === "ALTER" && this.word(this.next(this.next(-1))) === "TABLE") return this.alter();
		if (this.kind === "CREATE") {
			const body = this.tableBody();
			if (body>=0) return this.table(body);
			const select = this.tokens.findIndex((_, i) => this.depth[i] === 0 && /^(SELECT|WITH)$/.test(this.word(i)) && this.word(this.next(i, -1)) === "AS");
			if (select>0) return this.inline(0, select, 0) + "\n" + this.query(select, all, 0);
		}
		return this.keep(0, all);
	}
}

// Where the statement starting at `from` ends: the index of its semicolon, or
// of the first token that does not belong to it.
function statementEnd(tokens: Token[], from: number): { end: number; program: boolean } {
	const head: string[] = [];
	let program = false;
	let depth = 0;
	for (let i=from; i<tokens.length; i++) {
		const token = tokens[i]!;
		if (token.kind === "raw") return { end: i, program };
		if (token.kind === "word") {
			if (head.length<12) head.push(token.upper);
			// CREATE TRIGGER ... BEGIN ...; ...; END without DELIMITER
			if (head[0] === "CREATE" && head.some(name => /^(PROCEDURE|FUNCTION|TRIGGER|EVENT)$/.test(name))) {
				if (token.upper === "BEGIN" || (token.upper === "CASE" && depth && tokens[i - 1]?.upper !== "END")) {
					program = true;
					depth++;
				} else if (token.upper === "END" && depth && !/^(IF|LOOP|WHILE|REPEAT|FOR)$/.test(tokens[i + 1]?.upper ?? "")) depth--;
			}
		}
		if (token.text === ";" && depth === 0) return { end: i, program };
	}
	return { end: tokens.length, program };
}

function layout(source: string, { tokens, tail }: Lexed, options: Options): string {
	let out = source.startsWith("﻿") ? "﻿" : "";
	let previous: Token | undefined;
	// `asWritten` keeps the margin too; everything else starts at the left edge.
	const place = (token: Token, text: string, asWritten: boolean): void => {
		if (token.breaks>0 || !previous) {
			const column = token.space.slice(token.space.lastIndexOf("\n") + 1);
			out+="\n".repeat(token.breaks) + (asWritten ? column : "");
		} else if (token.text === ";" || token.kind === "raw") out+=token.space;
		else out+=isComment(token) || isComment(previous) ? token.space || " " : "\n";
		out+=text;
	};
	for (let i=0; i<tokens.length;) {
		const token = tokens[i]!;
		if (isComment(token) || token.kind === "raw" || token.text === ";") {
			place(token, token.text, token.kind === "raw" || (token.kind === "comment" && token.text.includes("\n")));
			previous = token;
			i++;
			continue;
		}
		const { end, program } = statementEnd(tokens, i);
		// Comments after the last token but before the next statement (no
		// semicolon at the end of the file) are not part of this one.
		let stop = end;
		if (tokens[end]?.text !== ";") while (isComment(tokens[stop - 1])) stop--;
		const text = program ? null : new Statement(tokens.slice(i, stop), options).format();
		place(token, text ?? source.slice(token.start, tokens[stop - 1]!.end), text === null);
		previous = tokens[stop - 1];
		i = stop;
		if (tokens[i]?.text === ";") {
			const semicolon = tokens[i]!;
			if (text === null) out+=semicolon.space;
			else if (previous?.kind === "line") out+="\n";
			out+=";";
			previous = semicolon;
			i++;
		}
	}
	return out + (tail.includes("\n") ? "\n".repeat(tail.split("\n").length - 1) : "");
}

// The line of the first token that differs by more than whitespace around it
// or the case of a keyword; 0 when there is none.
export function difference(a: Lexed, b: Lexed): number {
	const lineOf = (i: number) => a.tokens.slice(0, i + 1).reduce((sum, token) => sum + token.breaks + token.text.split("\n").length - 1, 1);
	for (let i=0; i<Math.max(a.tokens.length, b.tokens.length); i++) {
		const x = a.tokens[i];
		const y = b.tokens[i];
		if (!x || !y || x.kind !== y.kind) return lineOf(i) || 1;
		const before = a.tokens[i - 1];
		if (x.text !== y.text && !(x.kind === "word" && y.text === x.upper && mayRaise(a.tokens, i))) return lineOf(i);
		// name( is a call in MySQL and name ( may not be, so that stays too.
		if (isOpen(x) && before?.kind === "word" && !x.space !== !y.space && !spacedParen.has(before.upper)
			&& !(y.space && (before.upper === "VALUES" || namesTable(a.tokens, i)))) return lineOf(i);
		// 'a' 'b' on one line and on two are different things in PostgreSQL.
		if (x.kind === "quoted" && before?.kind === "quoted" && (!x.space !== !y.space || !x.breaks !== !y.breaks)) return lineOf(i);
	}
	return 0;
}

// CREATE TABLE name( ... : here the parenthesis is never a call.
function namesTable(tokens: Token[], open: number): boolean {
	for (let i=open - 1; i>=0 && tokens[i]!.text !== ";" && !isOpen(tokens[i]); i--) if (tokens[i]!.upper === "TABLE") return true;
	return false;
}

// A second opinion on keyword case, apart from the code that chose it: a word
// that is not reserved may change only where no name can stand.
function mayRaise(tokens: Token[], i: number): boolean {
	const token = tokens[i]!;
	if (reserved.has(token.upper)) return true;
	if (!contextual.has(token.upper)) return false;
	do i--; while (isComment(tokens[i]));
	const before = tokens[i];
	if (!before || before.text === ";" || before.kind === "raw") return true;
	if (before.upper === "AS") return types.has(token.upper) || token.upper === "IDENTITY";
	if (before.upper === "ON") return token.upper === "DUPLICATE" || token.upper === "CONFLICT";
	if (before.text === ",") {
		// ALTER TABLE t ADD ..., MODIFY ...  and  ) ENGINE=InnoDB, COMMENT='x'
		let first = i;
		while (first>0 && tokens[first - 1]!.text !== ";" && tokens[first - 1]!.kind !== "raw") first--;
		while (isComment(tokens[first])) first++;
		return /^(ALTER|CREATE)$/.test(tokens[first]!.upper) && (/^(MODIFY|CHANGE)$/.test(token.upper) || tableOptions.has(token.upper));
	}
	return before.kind !== "op" && !/^[(.,]$/.test(before.text) && !/^(AND|BY|FROM|HAVING|INTO|JOIN|OR|SELECT|SET|TABLE|UPDATE|WHERE)$/.test(before.upper);
}

const contextual = new Set([...types, ...columnOptions, ...tableOptions, ...objects, ...objectPrefixes, ...openers,
	..."END FULL OFFSET NULLS FIRST LAST DUPLICATE CONFLICT TRANSACTION MODIFY CHANGE PRECISION WITHOUT ZONE DO NOTHING IDENTIFIED".split(" ")]);

export function formatSql(source: string, style: Style, indent = "\t"): Result {
	const unchanged = (skipped?: string): Result => ({ text: source, changed: false, edits: 0, ...(skipped ? { skipped } : {}) });
	if (/^[ \t]*(GO|\/)[ \t]*\r?$/im.test(source)) return unchanged("SQL Server and Oracle scripts are not supported");
	try {
		const readings = dialectsOf(source);
		const eol = source.includes("\r\n") ? "\r\n" : "\n";
		const laid = layout(source, readings[0]!.lexed, { style, indent });
		// Only line breaks this pass wrote get the file's ending: those inside
		// strings and comments are part of the token and stay.
		const text = withEnding(laid, eol, readings[0]!.dialect);
		let edits = 0;
		for (const { dialect, lexed } of readings) {
			const result = lex(text, dialect);
			const line = difference(lexed, result);
			if (line) return unchanged(`safety check failed: the result would read differently near line ${line}`);
			edits = result.tokens.filter((token, i) => token.text !== lexed.tokens[i]!.text || token.space !== lexed.tokens[i]!.space).length;
		}
		if (text === source) return unchanged();
		return { text, changed: true, edits: Math.max(edits, 1) };
	} catch (error) {
		if (error instanceof SqlError) return unchanged(error.message);
		throw error;
	}
}

// The check `formatSql` makes, for the selftest: same tokens under the rules
// of every dialect the first text can be.
export function readsSame(a: string, b: string): boolean {
	try {
		return dialectsOf(a).every(({ dialect, lexed }) => difference(lexed, lex(b, dialect)) === 0);
	} catch (error) {
		if (error instanceof SqlError) return false;
		throw error;
	}
}

function withEnding(text: string, eol: string, dialect: "mysql" | "postgres"): string {
	if (eol === "\n") return text;
	const { tokens, tail } = lex(text, dialect);
	const convert = (space: string) => space.replace(/\r?\n/g, eol);
	return (text.startsWith("﻿") ? "﻿" : "") + tokens.map(token => convert(token.space) + token.text).join("") + convert(tail);
}
