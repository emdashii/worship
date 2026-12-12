import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ROOT = resolve(import.meta.dirname, '..');
export const BASELINE = 'tests/comment-baseline.json';

export const FAILURE =
	'Delete the comment instead. If it records a decision a reader could not work out ' +
	'from the code, move it into an ADR in docs/adr/ and delete it here.';

const JS = new Set(['.js', '.mjs', '.cjs', '.ts']);
const SUFFIXES = new Set([...JS, '.css', '.html']);

const TOOL_DIRECTIVE =
	/^(?:#!|\/\/\/\s*<reference|(?:\/\/|\/\*+!?|<!--)[\s*]*(?:eslint-|@ts-|#(?:end)?region|prettier-ignore|(?:istanbul|c8|v8) ignore|@license|copyright|SPDX-License-Identifier))/i;

const DOCSTRING = /^\/\*\*[\s\S]*\*\/$/;
const DECLARATION = /^\s*(?:export|default|async|function|class|const|let|var|static|get|set)\b/;

const JS_TOKEN = new RegExp(
	[
		/(?<skip>'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)/,
		/(?<regex>(?<=(?:[=(,:[!&|?{;]|=>|\breturn)\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/)/,
		/(?<comment>^#![^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/,
	]
		.map((pattern) => pattern.source)
		.join('|'),
	'g',
);
const CSS_TOKEN = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|(?<comment>\/\*[\s\S]*?\*\/)/g;
const HTML_TOKEN =
	/(?<comment><!--[\s\S]*?-->)|(?<open><(?<tag>script|style)\b[^>]*>)(?<body>[\s\S]*?)<\/\k<tag>\s*>/gi;

function scan(text, pattern) {
	return [...text.matchAll(pattern)]
		.filter((match) => match.groups.comment !== undefined)
		.map((match) => ({ start: match.index, text: match[0] }));
}

function scanHtml(text) {
	return [...text.matchAll(HTML_TOKEN)].flatMap((match) => {
		const { comment, open, tag, body } = match.groups;
		if (comment !== undefined) return [{ start: match.index, text: comment }];
		const offset = match.index + open.length;
		const pattern = tag.toLowerCase() === 'script' ? JS_TOKEN : CSS_TOKEN;
		return scan(body, pattern).map((found) => ({ ...found, start: offset + found.start }));
	});
}

export function comments(path, source) {
	const suffix = extname(path);
	const found =
		suffix === '.html' ? scanHtml(source) : scan(source, JS.has(suffix) ? JS_TOKEN : CSS_TOKEN);
	return found.map(({ start, text }) => {
		const attached = DECLARATION.test(source.slice(start + text.length));
		return {
			line: source.slice(0, start).split('\n').length,
			lines: text.split('\n').length,
			text,
			kind: TOOL_DIRECTIVE.test(text)
				? 'tool'
				: suffix !== '.css' && DOCSTRING.test(text) && attached
					? 'doc'
					: 'comment',
		};
	});
}

export function sourceFiles() {
	return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
		cwd: ROOT,
		encoding: 'utf8',
	})
		.split('\0')
		.filter((path) => SUFFIXES.has(extname(path)) && existsSync(join(ROOT, path)))
		.sort();
}

export function counts() {
	const totals = {};
	for (const path of sourceFiles()) {
		const lines = comments(path, readFileSync(join(ROOT, path), 'utf8'))
			.filter((comment) => comment.kind === 'comment')
			.reduce((sum, comment) => sum + comment.lines, 0);
		if (lines) totals[path] = lines;
	}
	return totals;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	for (const path of sourceFiles()) {
		for (const comment of comments(path, readFileSync(join(ROOT, path), 'utf8'))) {
			console.log(
				`${path}:${comment.line}\t${comment.kind}\t${comment.lines}\t${JSON.stringify(comment.text)}`,
			);
		}
	}
}
