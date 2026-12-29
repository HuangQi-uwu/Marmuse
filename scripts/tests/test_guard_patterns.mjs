import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesPattern } from '../../lib/guard/access.ts';

const expectMatch = (pattern, value, expected) => {
  assert.strictEqual(
    matchesPattern(pattern, value),
    expected,
    `matchesPattern(${JSON.stringify(pattern)}, ${JSON.stringify(value)}) should return ${expected}`,
  );
};

function matchSingleSegment(pattern, value) {
  const memo = new Map();

  const visit = (patternIndex, valueIndex) => {
    const key = `${patternIndex}:${valueIndex}`;
    if (memo.has(key)) return memo.get(key);

    let result;
    if (patternIndex === pattern.length) {
      result = valueIndex === value.length;
    } else if (pattern[patternIndex] === '*') {
      result = visit(patternIndex + 1, valueIndex)
        || (valueIndex < value.length && visit(patternIndex, valueIndex + 1));
    } else {
      result = valueIndex < value.length
        && pattern[patternIndex] === value[valueIndex]
        && visit(patternIndex + 1, valueIndex + 1);
    }

    memo.set(key, result);
    return result;
  };

  return visit(0, 0);
}

function referenceMatches(patternSegments, valueSegments) {
  const memo = new Map();

  const visit = (patternIndex, valueIndex) => {
    const key = `${patternIndex}:${valueIndex}`;
    if (memo.has(key)) return memo.get(key);

    let result;
    if (patternIndex === patternSegments.length) {
      result = valueIndex === valueSegments.length;
    } else if (patternSegments[patternIndex] === '**') {
      result = false;
      for (let next = valueIndex; next <= valueSegments.length; next += 1) {
        if (visit(patternIndex + 1, next)) {
          result = true;
          break;
        }
      }
    } else if (valueIndex === valueSegments.length) {
      result = false;
    } else {
      result = matchSingleSegment(
        patternSegments[patternIndex],
        valueSegments[valueIndex],
      ) && visit(patternIndex + 1, valueIndex + 1);
    }

    memo.set(key, result);
    return result;
  };

  return visit(0, 0);
}

function buildSegmentLists(atoms, maxLength) {
  const lists = [];

  const walk = (prefix) => {
    if (prefix.length > 0) lists.push(prefix);
    if (prefix.length === maxLength) return;
    for (const atom of atoms) {
      walk([...prefix, atom]);
    }
  };

  walk([]);
  return lists;
}

test('empty strings and preserved empty segments', () => {
  expectMatch('', '', true);
  expectMatch('', 'a', false);
  expectMatch('', '/', false);
  expectMatch('a', '', false);
  expectMatch('/', '', false);
  expectMatch('/', '/', true);
  expectMatch('//', '//', true);
  expectMatch('//', '/', false);
  expectMatch('/a', '/a', true);
  expectMatch('/a', 'a', false);
  expectMatch('a/', 'a/', true);
  expectMatch('a/', 'a', false);
  expectMatch('a/', 'a//', false);
  expectMatch('a//b', 'a//b', true);
  expectMatch('a//b', 'a/b', false);
  expectMatch('a//b', 'a///b', false);
  expectMatch('a/b', 'a//b', false);
  expectMatch('a//*', 'a//b', true);
  expectMatch('a//*', 'a//', true);
  expectMatch('a//*', 'a/b', false);
  expectMatch('a/*/b', 'a//b', true);
  expectMatch('a/*/b', 'a/b', false);
  expectMatch('a/*/b', 'a///b', false);
  expectMatch('/*', '/a', true);
  expectMatch('/*', 'a', false);
  expectMatch('*/', 'a/', true);
  expectMatch('*/', 'a', false);
  expectMatch('/*/', '/a/', true);
  expectMatch('/*/', '/a', false);
  expectMatch('/*/', 'a', false);
  expectMatch('*', '', true);
  expectMatch('**', '', true);
  expectMatch('**', '/', true);
  expectMatch('**', '//', true);
  expectMatch('*', '/', false);
  expectMatch('*/*', '/', true);
  expectMatch('*/*', '//', false);
});

test('wildcards and literals handle embedded newlines', () => {
  expectMatch('fiction/*', 'fiction/line1\nline2', true);
  expectMatch('fiction/*', 'fiction/\n', true);
  expectMatch('fiction/*', 'fiction/line1\r\nline2', true);
  expectMatch('fiction/*', 'fiction/a/b\nc', false);
  expectMatch('fiction/*/end', 'fiction/line1\nline2/end', true);
  expectMatch('fiction/chapter-*.txt', 'fiction/chapter-one\ntwo.txt', true);
  expectMatch('fiction/chapter-*-end', 'fiction/chapter-\n-end', true);
  expectMatch('fiction/line1\nline2', 'fiction/line1\nline2', true);
  expectMatch('fiction/line1\nline2', 'fiction/line1 line2', false);
  expectMatch('fiction/line1\nline2', 'fiction/line1xline2', false);
  expectMatch('fiction/**/end', 'fiction/line1\nline2/end', true);
  expectMatch('fiction/**/end', 'fiction/a/b\nc/d/end', true);
  expectMatch('fiction/**/end', 'fiction/a\nb/c', false);
  expectMatch('fiction/**', 'fiction/a\nb/c\nd', true);
  expectMatch('**', 'a\nb/c\nd', true);
});

test('** matches zero or more whole segments', () => {
  expectMatch('a/**/b', 'a/b', true);
  expectMatch('a/**/b', 'a/x/b', true);
  expectMatch('a/**/b', 'a/x/y/z/b', true);
  expectMatch('a/**/b', 'a//b', true);
  expectMatch('a/**/b', 'a///b', true);
  expectMatch('a/**/b', 'a/b/c', false);
  expectMatch('a/**/b', 'a/x', false);
  expectMatch('a/**/b', 'x/a/b', false);
  expectMatch('a/**/b', 'a', false);
  expectMatch('a/**', 'a', true);
  expectMatch('a/**', 'a/', true);
  expectMatch('a/**', 'a/b', true);
  expectMatch('a/**', 'a/b/c/d', true);
  expectMatch('a/**', 'b/a', false);
  expectMatch('a/**', '', false);
  expectMatch('**/b', 'b', true);
  expectMatch('**/b', '/b', true);
  expectMatch('**/b', '//b', true);
  expectMatch('**/b', 'a/b', true);
  expectMatch('**/b', 'a/x/b', true);
  expectMatch('**/b', 'b/x', false);
  expectMatch('**/b', 'a', false);
  expectMatch('**', 'a/b/c', true);
  expectMatch('**', '', true);
  expectMatch('**/**', '', true);
  expectMatch('**/**', 'a/b/c', true);
  expectMatch('**/**', '/', true);
});

test('multiple ** segments compose in order', () => {
  const pattern = 'root/**/alpha/**/beta/**';

  expectMatch(pattern, 'root/alpha/beta', true);
  expectMatch(pattern, 'root/x/alpha/y/beta/z', true);
  expectMatch(pattern, 'root/x/y/alpha/z/beta', true);
  expectMatch(pattern, 'root/alpha/beta/tail', true);
  expectMatch(pattern, 'root/alpha/x/y/beta/z/w', true);
  expectMatch(pattern, 'root/alpha/beta/x/y', true);
  expectMatch(pattern, 'root/beta/alpha', false);
  expectMatch(pattern, 'root/alpha', false);
  expectMatch(pattern, 'root/alpha/x', false);
  expectMatch(pattern, 'root/beta', false);
  expectMatch(pattern, 'alpha/beta', false);
  expectMatch(pattern, 'root/x/y', false);

  expectMatch('**/a/**/b/**/c', 'a/b/c', true);
  expectMatch('**/a/**/b/**/c', 'x/a/y/b/z/c', true);
  expectMatch('**/a/**/b/**/c', 'x/y/a/z/w/b/q/r/c', true);
  expectMatch('**/a/**/b/**/c', 'x/a/b/w/c', true);
  expectMatch('**/a/**/b/**/c', 'a/c/b', false);
  expectMatch('**/a/**/b/**/c', 'a/b/c/d', false);
  expectMatch('**/a/**/b/**/c', 'x/a/b', false);

  expectMatch('**/**/a', 'a', true);
  expectMatch('**/**/a', 'x/y/a', true);
  expectMatch('**/**/a', 'a/x', false);
  expectMatch('a/**/**', 'a', true);
  expectMatch('a/**/**', 'a/b/c', true);
  expectMatch('a/**/**', 'b/a', false);
  expectMatch('a/**/**/b', 'a/b', true);
  expectMatch('a/**/**/b', 'a/x/b', true);
  expectMatch('a/**/**/b', 'a/x/y/z/b', true);
  expectMatch('a/**/**/b', 'a/c', false);
});

test('non-exact double-star segments do not span segments', () => {
  expectMatch('fiction/***', 'fiction/a/b', false);
  expectMatch('fiction/***/end', 'fiction/a/b/end', false);
  expectMatch('fiction/**x/end', 'fiction/a/b/end', false);
  expectMatch('fiction/a**b/end', 'fiction/a/x/b/end', false);
  expectMatch('fiction/**-suffix/end', 'fiction/a/b-suffix/end', false);
  expectMatch('fiction/***x/end', 'fiction/a/x/end', false);
  expectMatch('fiction/***/end', 'fiction/***/end', true);
});

test('* matches exactly one segment', () => {
  expectMatch('a/*/c', 'a/b/c', true);
  expectMatch('a/*/c', 'a//c', true);
  expectMatch('a/*/c', 'a/b\nc/c', true);
  expectMatch('a/*/c', 'a/c', false);
  expectMatch('a/*/c', 'a/b/d/c', false);
  expectMatch('a/*/c', 'a/b/c/d', false);
  expectMatch('a/*', 'a/', true);
  expectMatch('a/*', 'a', false);
  expectMatch('a/*', 'a/b/c', false);
  expectMatch('a/*/*', 'a//', true);
  expectMatch('a/*/*', 'a/b/c', true);
  expectMatch('a/*/*', 'a/b/c/d', false);
  expectMatch('*', 'fictional', true);
  expectMatch('*', '', true);
  expectMatch('*', 'a/b', false);
});

test('* inside a segment matches runs of non-slash characters', () => {
  expectMatch('docs/*.txt', 'docs/readme.txt', true);
  expectMatch('docs/*.txt', 'docs/.txt', true);
  expectMatch('docs/*.txt', 'docs/a\nb.txt', true);
  expectMatch('docs/*.txt', 'docs/readme.md', false);
  expectMatch('docs/*.txt', 'docs/readme.txt.bak', false);
  expectMatch('docs/*.txt', 'docs/nested/readme.txt', false);
  expectMatch('docs/file-*', 'docs/file-', true);
  expectMatch('docs/file-*', 'docs/file-report', true);
  expectMatch('docs/file-*', 'docs/file', false);
  expectMatch('docs/file-*', 'docs/file-a/b', false);
  expectMatch('docs/*-*', 'docs/-', true);
  expectMatch('docs/*-*', 'docs/a-b', true);
  expectMatch('docs/*-*', 'docs/a-', true);
  expectMatch('docs/*-*', 'docs/-b', true);
  expectMatch('docs/*-*', 'docs/ab', false);
  expectMatch('docs/pre*mid*post', 'docs/premidpost', true);
  expectMatch('docs/pre*mid*post', 'docs/pre-X-mid-Y-post', true);
  expectMatch('docs/pre*mid*post', 'docs/pre-mid-post-extra', false);
  expectMatch('docs/pre*mid*post', 'docs/pre-post-mid', false);
  expectMatch('docs/a*b*c', 'docs/abc', true);
  expectMatch('docs/a*b*c', 'docs/a\nb\tc', true);
  expectMatch('docs/a*b*c', 'docs/acb', false);
  expectMatch('docs/a*b*c', 'docs/ab', false);
  expectMatch('**/*.log', 'app.log', true);
  expectMatch('**/*.log', 'var/app.log', true);
  expectMatch('**/*.log', 'var/log/app.log', true);
  expectMatch('**/*.log', 'var/app.log.bak', false);
  expectMatch('**/*.log', 'var/app.txt', false);
  expectMatch('fiction/*.env', 'fiction/.env', true);
  expectMatch('fiction/*.env', 'fiction/app.env', true);
  expectMatch('fiction/*.env', 'fiction/app.env.local', false);
  expectMatch('fiction/*.env', 'fiction/nested/app.env', false);
});

test('wildcard segments treat regex punctuation as literal text', () => {
  expectMatch('docs/a.b*', 'docs/a.bXYZ', true);
  expectMatch('docs/a.b*', 'docs/axbXYZ', false);
  expectMatch('docs/.*', 'docs/.hidden', true);
  expectMatch('docs/.*', 'docs/hidden', false);
  expectMatch('docs/(a+b)-*.txt', 'docs/(a+b)-draft.txt', true);
  expectMatch('docs/(a+b)-*.txt', 'docs/aaab-draft.txt', false);
  expectMatch('docs/[x]?*', 'docs/[x]?tail', true);
  expectMatch('docs/[x]?*', 'docs/xtail', false);
  expectMatch('docs/archive-*.tar.gz', 'docs/archive-2026.tar.gz', true);
  expectMatch('docs/archive-*.tar.gz', 'docs/archive-2026.tarXgz', false);
  expectMatch('Fiction/Report-*.TXT', 'Fiction/Report-Q1.TXT', true);
  expectMatch('Fiction/Report-*.TXT', 'fiction/report-q1.txt', false);
  expectMatch('Fiction/Report-*.TXT', 'Fiction/Report-Q1.txt', false);
});

test('patterns enforce exact and flexible path depth', () => {
  expectMatch('a/b', 'a/b', true);
  expectMatch('a/b', 'a/b/c', false);
  expectMatch('a/b', 'a', false);
  expectMatch('a/*', 'a/b', true);
  expectMatch('a/*', 'a/b/c', false);
  expectMatch('a/*/*', 'a/b/c', true);
  expectMatch('a/*/*', 'a/b/c/d', false);
  expectMatch('a/*/*/d', 'a/b/c/d', true);
  expectMatch('a/*/*/d', 'a/b/d', false);
  expectMatch('a/*/*/d', 'a/b/c/e/d', false);
  expectMatch('a/**/d', 'a/d', true);
  expectMatch('a/**/d', 'a/b/d', true);
  expectMatch('a/**/d', 'a/b/c/d', true);
  expectMatch('a/**/d', 'a/b/c/e/d', true);
  expectMatch('a/**/d', 'a/b/c', false);
  expectMatch('a/**/d/e', 'a/b/c/d/e', true);
  expectMatch('a/**/d/e', 'a/d/e', true);
  expectMatch('a/**/d/e', 'a/b/d', false);
  expectMatch('*/*/*', 'a/b/c', true);
  expectMatch('*/*/*', 'a//c', true);
  expectMatch('*/*/*', '//', true);
  expectMatch('*/*/*', '/', false);
  expectMatch('*/*/*', 'a/b/c/d', false);
  expectMatch('**/x/*/y/**', 'x/a/y', true);
  expectMatch('**/x/*/y/**', 'pre/x/a/y/post/end', true);
  expectMatch('**/x/*/y/**', 'x/a/b/y', false);
  expectMatch('**/x/*/y/**', 'x/y', false);
  expectMatch('**/x/*/y/**', 'pre/x/a/z/y/post', false);
});

test('literal segments keep punctuation, dots, backslashes, and case', () => {
  expectMatch('fiction/a.b', 'fiction/a.b', true);
  expectMatch('fiction/a.b', 'fiction/axb', false);
  expectMatch('fiction/a.b', 'fiction/aab', false);
  expectMatch('fiction/a+b', 'fiction/a+b', true);
  expectMatch('fiction/a+b', 'fiction/aaab', false);
  expectMatch('fiction/a+b', 'fiction/ab', false);
  expectMatch('fiction/a?b', 'fiction/a?b', true);
  expectMatch('fiction/a?b', 'fiction/ab', false);
  expectMatch('fiction/a?b', 'fiction/axb', false);
  expectMatch('fiction/[ab]', 'fiction/[ab]', true);
  expectMatch('fiction/[ab]', 'fiction/a', false);
  expectMatch('fiction/(a|b)', 'fiction/(a|b)', true);
  expectMatch('fiction/(a|b)', 'fiction/a', false);
  expectMatch('fiction/(a|b)', 'fiction/b', false);
  expectMatch('fiction/{a,b}', 'fiction/{a,b}', true);
  expectMatch('fiction/{a,b}', 'fiction/a', false);
  expectMatch('fiction/^a$', 'fiction/^a$', true);
  expectMatch('fiction/^a$', 'fiction/a', false);
  expectMatch('fiction/(a+b).[x]$^', 'fiction/(a+b).[x]$^', true);
  expectMatch('fiction/(a+b).[x]$^', 'fiction/aaab.x', false);
  expectMatch('fiction/a\\b', 'fiction/a\\b', true);
  expectMatch('fiction/a\\b', 'fiction/ab', false);
  expectMatch('fiction\\.guard/a', 'fiction\\.guard/a', true);
  expectMatch('fiction\\.guard/a', 'fiction.guard/a', false);
  expectMatch('fiction/.env', 'fiction/.env', true);
  expectMatch('fiction/.env', 'fiction/xenv', false);
  expectMatch('fiction/.env', 'fiction/.env.local', false);
  expectMatch('Fiction/Alpha', 'Fiction/Alpha', true);
  expectMatch('Fiction/Alpha', 'fiction/alpha', false);
  expectMatch('Fiction/Alpha', 'Fiction/alpha', false);
  expectMatch('Fiction/Alpha', 'FICTION/ALPHA', false);
  expectMatch('Fiction/*', 'Fiction/ALPHA', true);
  expectMatch('Fiction/*', 'fiction/ALPHA', false);
  expectMatch('**/BETA', 'FICTION/ALPHA/BETA', true);
  expectMatch('**/BETA', 'FICTION/ALPHA/beta', false);
});

test('literals and wildcards handle Unicode exactly', () => {
  expectMatch('虚构/目录/报告.txt', '虚构/目录/报告.txt', true);
  expectMatch('虚构/目录/报告.txt', '虚构/目録/报告.txt', false);
  expectMatch('虚构/*/📄.txt', '虚构/第一章\n附录/📄.txt', true);
  expectMatch('虚构/*/📄.txt', '虚构/第一章/附录/📄.txt', false);
  expectMatch('fiction/😀', 'fiction/😀', true);
  expectMatch('fiction/😀', 'fiction/😁', false);
  expectMatch('fiction/😀', 'fiction/😀/tail', false);
  expectMatch('fiction/*', 'fiction/👩‍🔬\n🚀', true);
  expectMatch('fiction/🚀*', 'fiction/🚀 launch', true);
  expectMatch('fiction/🚀*', 'fiction/🛰️ launch', false);
  expectMatch('fiction/café', 'fiction/café', true);
  expectMatch('fiction/café', 'fiction/cafe\u0301', false);
  expectMatch('fiction/cafe*', 'fiction/cafe\u0301', true);
  expectMatch('fiction/cafe*', 'fiction/café', false);
  expectMatch('fiction/caf*', 'fiction/café', true);
  expectMatch('fiction/caf*', 'fiction/cafe\u0301', true);
  expectMatch('fiction/naïve-*', 'fiction/naïve-test', true);
  expectMatch('fiction/naïve-*', 'fiction/nai\u0308ve-test', false);
  expectMatch('fiction/Дом', 'fiction/Дом', true);
  expectMatch('fiction/Дом', 'fiction/дом', false);
  expectMatch('fiction/*/Δ', 'fiction/κόσμος/Δ', true);
  expectMatch('fiction/*/Δ', 'fiction/κόσμος/δ', false);
});

test('short segment arrays agree with a naive recursive oracle', () => {
  const patternAtoms = ['', 'a', '*', '**', 'a.b', 'a*b'];
  const valueAtoms = ['', 'a', 'b', 'ab', 'a.b', 'A', 'a\nb'];

  // split('/') always produces at least one segment, so [] is not representable.
  const patternLists = buildSegmentLists(patternAtoms, 3);
  const valueLists = buildSegmentLists(valueAtoms, 3);

  let comparisons = 0;

  for (const patternSegments of patternLists) {
    const pattern = patternSegments.join('/');

    for (const valueSegments of valueLists) {
      const value = valueSegments.join('/');
      const actual = matchesPattern(pattern, value);
      const expected = referenceMatches(patternSegments, valueSegments);

      if (actual !== expected) {
        assert.fail(
          `matchesPattern(${JSON.stringify(pattern)}, ${JSON.stringify(value)}) returned ${actual}; expected ${expected}`,
        );
      }

      comparisons += 1;
    }
  }

  assert.strictEqual(comparisons, patternLists.length * valueLists.length);
});
