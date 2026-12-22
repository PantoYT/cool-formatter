// The HTML around PHP. The layout itself is the base formatter's job; two things
// it gets wrong are put right here:
//
// - elements that open on one line and close on one line (<td><select> ...
//   </select></td>) had their content indented once per element;
// - JavaScript in <script> did not get the operator spacing of a .js file.
//
// Only white space at the start of a line is removed, and never inside <pre>,
// <textarea>, an attribute value or a PHP string.

import type { Node, Tree } from "web-tree-sitter";

const voidTags = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const literalTags = new Set(["pre", "textarea"]);
const phpStrings = new Set(["string", "encapsed_string", "heredoc", "nowdoc", "shell_command_expression"]);
const tagPattern = /<(\/?)([a-z][a-z0-9:_-]*)((?:[\s\x01/](?:"[^"]*"|'[^']*'|[^<>"'])*)?)>/gi;
const skippedPattern = /<!--|<(script|style)\b(?:"[^"]*"|'[^']*'|[^<>"'])*>/gi;
const attributeValue = /"[^"]*"|'[^']*'/g;
const javascript = /^(?:module|(?:text|application)\/(?:java|ecma)script)$/i;

interface Tag {
	name: string;
	closing: boolean;
	start: number;
	end: number;
}

export interface Script {
	start: number;
	end: number;
}

interface Markup {
	tags: Tag[];
	scripts: Script[];                  // the JavaScript between <script> and </script>
	blocks: [number, number][];         // the inside of <script> and <style>
	literals: [number, number][];       // where the start of a line means something
}

function read(source: string, tree: Tree): Markup {
	const literals: [number, number][] = [];
	const chars: string[] = source.replace(/[^\r\n]/g, "\x01").split("");
	const stack: Node[] = [tree.rootNode];
	while (stack.length) {
		const node = stack.pop()!;
		if (node.type === "text") {
			for (let i=node.startIndex; i<node.endIndex; i++) chars[i] = source[i]!;
		} else if (phpStrings.has(node.type)) {
			literals.push([node.startIndex, node.endIndex]);
		} else {
			for (const child of node.children) if (child) stack.push(child);
		}
	}

	// Comments and the inside of <script> and <style> hold no tags.
	const markup = chars.join("");
	const scripts: Script[] = [];
	const blocks: [number, number][] = [];
	const blank = (from: number, to: number) => {
		for (let i=from; i<to; i++) if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = "\x01";
	};
	skippedPattern.lastIndex = 0;
	for (let m = skippedPattern.exec(markup); m; m = skippedPattern.exec(markup)) {
		const after = m.index + m[0].length;
		const closer = m[1] ? new RegExp("</" + m[1] + "(?![\\w-])", "gi") : /-->/g;
		closer.lastIndex = after;
		const found = closer.exec(markup);
		const end = !found ? markup.length : m[1] ? found.index : closer.lastIndex;
		blank(m[1] ? after : m.index, end);
		if (m[1]) blocks.push([after, end]);
		if (found && m[1]?.toLowerCase() === "script" && !markup.slice(m.index, end).includes("\x01")) {
			const type = /\stype\s*=\s*["']?([^"'\s>]*)/i.exec(m[0])?.[1];
			if (!type || javascript.test(type)) scripts.push({ start: after, end });
		}
		skippedPattern.lastIndex = end;
	}

	const tags = [...chars.join("").matchAll(tagPattern)].map(m => {
		for (const value of m[3]!.matchAll(attributeValue)) {
			const from = m.index + m[0].length - 1 - m[3]!.length + value.index;
			literals.push([from, from + value[0].length]);
		}
		return { name: m[2]!.toLowerCase(), closing: m[1] === "/", start: m.index, end: m.index + m[0].length };
	});
	return { tags, scripts, blocks, literals };
}

export function scriptsIn(source: string, tree: Tree): Script[] {
	return read(source, tree).scripts;
}

// Elements that open together on one line and close together on another indent
// their content once. The base formatter adds a level per element, which shows
// as a closing line that is deeper than the opening one.
export function collapseIndent(source: string, tree: Tree): string {
	const { tags, blocks, literals } = read(source, tree);
	const lines = source.split("\n");
	const starts: number[] = [0];
	for (const line of lines) starts.push(starts[starts.length - 1]! + line.length + 1);
	const lineOf = (offset: number): number => {
		let low = 0, high = lines.length - 1;
		while (low<high) {
			const middle = (low+high+1) >> 1;
			if (starts[middle]!<=offset) low = middle;
			else high = middle - 1;
		}
		return low;
	};

	const groups = new Map<string, { from: number; to: number; count: number }>();
	const open: Tag[] = [];
	for (const tag of tags) {
		if (!tag.closing) {
			if (!voidTags.has(tag.name) && source[tag.end - 2] !== "/") open.push(tag);
			continue;
		}
		const at = open.findLastIndex(other => other.name === tag.name);
		if (at<0) continue;
		const opener = open[at]!;
		if (literalTags.has(tag.name)) literals.push([opener.end, tag.start]);
		const literal = open.slice(0, at).some(other => literalTags.has(other.name));
		open.length = at;
		const from = lineOf(opener.start), to = lineOf(tag.start);
		if (literal || from === to || tag.name === "html") continue;
		const key = `${from}:${to}`;
		const group = groups.get(key);
		if (group) group.count++;
		else groups.set(key, { from, to, count: 1 });
	}

	const fixed = new Set<number>(); // lines whose start must stay as it is
	for (const [start, end] of literals) {
		for (let line = lineOf(start) + 1; line<=lineOf(end); line++) fixed.add(line);
	}
	const indentOf = (line: number) => /^[ \t]*/.exec(lines[line]!)![0];
	for (const { from, to, count } of [...groups.values()].sort((a, b) => a.from - b.from || b.to - a.to)) {
		if (count<2 || fixed.has(from) || fixed.has(to)) continue;
		// Moving the lines around a script without the script would look worse.
		if (blocks.some(([start, end]) => lineOf(start)<to && lineOf(end)>from && lineOf(start) !== lineOf(end))) continue;
		const inside: number[] = [];
		for (let line = from + 1; line<to; line++) if (lines[line]!.trim() && !fixed.has(line)) inside.push(line);
		if (!inside.length) continue;
		const base = indentOf(from), last = indentOf(to), first = indentOf(inside[0]!);
		const extra = last.length - base.length;
		if (extra<=0 || !last.startsWith(base) || !first.startsWith(last)) continue;
		if (extra !== (first.length - last.length) * (count-1)) continue;
		if (!inside.every(line => lines[line]!.startsWith(last))) continue;
		for (const line of [...inside, to]) lines[line] = base + lines[line]!.slice(last.length);
	}
	return lines.join("\n");
}

// Same PHP tokens and same markup, apart from white space at the start of lines.
export function sameMarkup(a: Tree, b: Tree): boolean {
	const flat = (tree: Tree) => {
		const out: string[] = [];
		const stack: Node[] = [tree.rootNode];
		while (stack.length) {
			const node = stack.pop()!;
			if (phpStrings.has(node.type)) out.push(node.text);
			else if (!node.childCount) out.push(node.text.replace(/\n[ \t]*/g, "\n"));
			else for (let i=node.childCount - 1; i>=0; i--) stack.push(node.child(i)!);
		}
		return out.join("\x00");
	};
	return a.rootNode.hasError === b.rootNode.hasError && flat(a) === flat(b);
}
