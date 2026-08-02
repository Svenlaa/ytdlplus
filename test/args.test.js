import assert from 'node:assert/strict';
import test from 'node:test';

import { parseArgs } from '../src/args.js';

test('parseArgs accepts one or more URLs', () => {
  assert.deepEqual(parseArgs(['one', 'two']), {
    output: 'downloads',
    inputFiles: [],
    urls: ['one', 'two'],
    help: false,
    version: false,
  });
});

test('parseArgs accepts both output syntaxes', () => {
  assert.equal(parseArgs(['-o', 'music', 'url']).output, 'music');
  assert.equal(parseArgs(['--output=audio', 'url']).output, 'audio');
});

test('parseArgs accepts repeatable input files', () => {
  const options = parseArgs(['-i', 'one.txt', '--input=two.txt']);
  assert.deepEqual(options.inputFiles, ['one.txt', 'two.txt']);
});

test('parseArgs rejects unknown options and missing values', () => {
  assert.throws(() => parseArgs(['--wat']), /unknown option/);
  assert.throws(() => parseArgs(['--output']), /requires a directory/);
  assert.throws(() => parseArgs(['--input']), /requires a file/);
});

test('parseArgs supports the positional-only separator', () => {
  assert.deepEqual(parseArgs(['--', '-url']).urls, ['-url']);
});
