import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BASELINE, FAILURE, ROOT, comments, counts } from './comments.mjs';

const baseline = JSON.parse(readFileSync(join(ROOT, BASELINE), 'utf8'));
const found = counts();

function committedBaseline() {
	for (const ref of ['origin/main', 'main']) {
		const shown = spawnSync('git', ['show', `${ref}:${BASELINE}`], { cwd: ROOT, encoding: 'utf8' });
		if (shown.status === 0) return JSON.parse(shown.stdout);
	}
	return undefined;
}

test('no file has more comment lines than the baseline allows', () => {
	const failures = Object.entries(found)
		.filter(([path, lines]) => lines > (baseline[path] ?? 0))
		.map(
			([path, lines]) =>
				`${path}: ${lines} comment line(s), baseline allows ${baseline[path] ?? 0}. ${FAILURE}`,
		);
	assert.ok(failures.length === 0, failures.join('\n'));
});

test('the baseline records the current counts', () => {
	const slack = Object.entries(baseline)
		.filter(([path, allowed]) => (found[path] ?? 0) < allowed)
		.map(([path, allowed]) => `${path}: baseline ${allowed}, now ${found[path] ?? 0}`);
	assert.ok(slack.length === 0, `Lower these entries in ${BASELINE}:\n${slack.join('\n')}`);
});

const previous = committedBaseline();
test('the baseline only goes down', { skip: !previous && 'main has no baseline yet' }, () => {
	const raised = Object.entries(baseline)
		.filter(([path, allowed]) => allowed > (previous[path] ?? 0))
		.map(([path, allowed]) => `${path}: main allows ${previous[path] ?? 0}, this tree ${allowed}`);
	assert.ok(raised.length === 0, `${BASELINE} may only go down. ${FAILURE}\n${raised.join('\n')}`);
});

test('the scanner tells comments from strings, regexes, docstrings, and directives', () => {
	const kinds = (path, source) => comments(path, source).map(({ line, kind }) => `${line} ${kind}`);

	assert.deepEqual(kinds('a.js', "const url = 'https://a.b'; // it's here\n/* one */"), [
		'1 comment',
		'2 comment',
	]);
	assert.deepEqual(kinds('a.js', 'const r = /https?:\\/\\//;\nconst t = `//${r}`;'), []);
	assert.deepEqual(kinds('a.js', '/** Adds. */\nfunction add() {}\n/** Loose. */\nadd();'), [
		'1 doc',
		'3 comment',
	]);
	assert.deepEqual(kinds('a.js', '// eslint-disable-next-line\n// like eslint-disable'), [
		'1 tool',
		'2 comment',
	]);
	assert.deepEqual(kinds('a.css', 'a { content: "/* no */"; } /* yes */'), ['1 comment']);
	assert.deepEqual(
		kinds('a.html', '<!-- a -->\n<style>\n/* b */</style>\n<script>\n// c\n</script>'),
		['1 comment', '3 comment', '5 comment'],
	);
});
