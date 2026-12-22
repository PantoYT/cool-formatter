// Spacing rules. A style says, per operator, whether it gets a space on both
// sides ("spaced"), none ("tight"), or is left as written ("keep").

export type Spacing = "tight" | "spaced" | "keep" | "align"; // align: only for arrowMultiLine

export interface Style {
	name: string;
	description: string;
	// Operators that are always tight / always spaced, wherever they appear.
	tight: string[];
	spaced: string[];
	// Contextual groups: an operator from a group is spaced only when it is the
	// loosest operator of its expression at statement level. Under a looser
	// operator, inside grouping parentheses, call arguments, subscripts, array
	// literals, a ternary or a for-loop header it is tight.
	contextual: string[][];
	// Operators from `spaced` that are tight inside a for-loop header anyway.
	loopHeaderTight: string[];
	compoundAssignment: Spacing;     // += -= .= ...
	assignment: Spacing;             // = outside for-loop headers
	assignmentInLoopHeader: Spacing; // = inside for (...)
	ternary: Spacing;                // ? and :
	arrowSingleLine: Spacing;        // => in an array literal written on one line
	arrowMultiLine: Spacing;         // => in an array literal spanning lines; "align" lines them up
	functionGap: "one" | "keep";     // blank lines between neighbouring function definitions
	braces: "attach" | "keep";       // { on the line of its header, } else { on one line
	markupIndent: "once" | "keep";   // <td><select> on one line: content one level deeper, not two
	scripts: "format" | "keep";      // JavaScript in the <script> elements of a PHP or HTML file
	sqlLayout: "compact" | "keep";   // a clause per line, lists packed up to sqlWidth
	sqlKeywords: "upper" | "keep";
	sqlWidth: number;                // where compact SQL wraps, with a tab counted as 4
	sqlInText: "format" | "keep";    // SQL statements found inside .txt files; experimental, off in every preset
	// JS/TS layout options (javascript.format.* names) the preset brings along;
	// a value set in VS Code by the user still wins.
	jsLayout: Record<string, unknown>;
}

export const presets: Record<string, Style> = {
	panto: {
		name: "panto",
		description: "2*a + 2*b, (a+b)*(a-b), x>0 && y<10, for (i=0; i<n; i++)",
		tight: ["*", "/", "%", ".", "..", "**", "//", "@"],
		spaced: ["==", "!=", "~=", "===", "!==", "<>", "<=>", "&&", "||", "and", "or", "xor", "??"],
		contextual: [["+", "-"], ["<", ">", "<=", ">="]],
		loopHeaderTight: ["==", "!=", "~=", "===", "!=="],
		compoundAssignment: "tight",
		assignment: "spaced",
		assignmentInLoopHeader: "tight",
		ternary: "spaced",
		arrowSingleLine: "tight",
		arrowMultiLine: "align",
		functionGap: "one",
		braces: "attach",
		markupIndent: "once",
		scripts: "format",
		sqlLayout: "compact",
		sqlKeywords: "upper",
		sqlWidth: 80,
		sqlInText: "keep",
		jsLayout: { semicolons: "insert", indentSwitchCase: false },
	},
	classic: {
		name: "classic",
		description: "a space around every operator, as Prettier and PSR-12 do",
		tight: [],
		spaced: ["*", "/", "%", ".", "..", "**", "//", "@", "==", "!=", "~=", "===", "!==", "<>", "<=>", "&&", "||", "and", "or", "xor", "??", "+", "-", "<", ">", "<=", ">="],
		contextual: [],
		loopHeaderTight: [],
		compoundAssignment: "spaced",
		assignment: "spaced",
		assignmentInLoopHeader: "spaced",
		ternary: "spaced",
		arrowSingleLine: "spaced",
		arrowMultiLine: "keep",
		functionGap: "keep",
		braces: "keep",
		markupIndent: "keep",
		scripts: "format",
		sqlLayout: "keep",
		sqlKeywords: "keep",
		sqlWidth: 80,
		sqlInText: "keep",
		jsLayout: {},
	},
};

export const defaultPreset = "panto";

const spacingValues = new Set(["tight", "spaced", "keep", "align"]);

// Builds a style from a preset name plus optional overrides (from .cool-formatter.json).
export function resolveStyle(preset: string, overrides: Record<string, unknown> = {}): Style {
	const base = presets[preset];
	if (!base) {
		throw new Error(`unknown preset "${preset}" (known: ${Object.keys(presets).join(", ")})`);
	}
	const style: Style = structuredClone(base);
	for (const [key, value] of Object.entries(overrides)) {
		if (key === "preset" || key === "$schema") continue;
		if (!(key in style) || key === "name" || key === "description") {
			throw new Error(`unknown style option "${key}"`);
		}
		const current = (style as unknown as Record<string, unknown>)[key];
		if (key === "functionGap") {
			if (value !== "one" && value !== "keep") throw new Error(`"functionGap" must be one or keep`);
		} else if (key === "braces") {
			if (value !== "attach" && value !== "keep") throw new Error(`"braces" must be attach or keep`);
		} else if (key === "markupIndent") {
			if (value !== "once" && value !== "keep") throw new Error(`"markupIndent" must be once or keep`);
		} else if (key === "scripts") {
			if (value !== "format" && value !== "keep") throw new Error(`"scripts" must be format or keep`);
		} else if (key === "sqlLayout") {
			if (value !== "compact" && value !== "keep") throw new Error(`"sqlLayout" must be compact or keep`);
		} else if (key === "sqlKeywords") {
			if (value !== "upper" && value !== "keep") throw new Error(`"sqlKeywords" must be upper or keep`);
		} else if (key === "sqlInText") {
			if (value !== "format" && value !== "keep") throw new Error(`"sqlInText" must be format or keep`);
		} else if (key === "sqlWidth") {
			if (!Number.isInteger(value) || Number(value)<20) throw new Error(`"sqlWidth" must be a whole number, at least 20`);
		} else if (typeof current === "string" && !spacingValues.has(String(value))) {
			throw new Error(`"${key}" must be tight, spaced, keep or align`);
		}
		if (Array.isArray(current) && !Array.isArray(value)) {
			throw new Error(`"${key}" must be a list`);
		}
		(style as unknown as Record<string, unknown>)[key] = value;
	}
	return style;
}
