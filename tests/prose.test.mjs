import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkText } from '../tools/prose-gate.mjs';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const rules = (text) => checkText(text).map((f) => f.rule);

test('clean copy passes', () => {
  assert.deepEqual(
    rules('Import a map and you get walls, doors and lights you can drag.\n\nEach floor stacks into one scene.\n'),
    [],
  );
});

test('banned words are flagged and code spans are not prose', () => {
  assert.ok(rules('This will leverage the map data.').includes('banned-word'));
  assert.ok(rules('A robust import.').includes('banned-word'));
  assert.deepEqual(rules('The field is called `leverage` in the schema.'), []);
});

test('banned filler phrases are flagged', () => {
  assert.ok(rules("It's worth noting the map imports.").includes('banned-phrase'));
  assert.ok(rules('In order to import, open the dialog.').includes('banned-phrase'));
});

test('stock patterns are flagged', () => {
  assert.ok(rules("It's not a map. It's a scene.").includes('binary-contrast'));
  assert.ok(rules('This is not just an import but a whole scene browser.').includes('binary-contrast'));
  assert.ok(rules("Here's the thing: the walls import.").includes('throat-clearing'));
  assert.ok(rules('What most people miss is the walls.').includes('faux-insight'));
  assert.ok(rules('The update adds levels, showcasing the module.').includes('superficial-ing'));
  assert.ok(rules('This stands as a testament to the mapmaker.').includes('importance-puffery'));
  assert.ok(rules('Experts agree the format is good.').includes('weasel-attribution'));
  assert.ok(rules('In conclusion, the map imports.').includes('recap-ending'));
  assert.ok(rules('**The best part:** it stacks floors.').includes('colon-reveal'));
  assert.ok(rules('## 🔥 Features').includes('emoji-heading'));
});

test('em dashes are capped in prose and ignored in table rows', () => {
  const prose = 'One line — here.\nAnother line — here.\nA third line — here.\n';
  assert.ok(rules(prose).includes('em-dash-count'));
  const table = '| Foundry v14 | Notes |\n| --- | --- |\n| Native — nothing to do | a — b |\n';
  assert.deepEqual(rules(table), []);
  assert.deepEqual(rules('One dash — fine.\nAnother — fine.\n'), []);
});

test('the same bold lead-in on every table row is flagged', () => {
  const rows = Array.from({ length: 4 }, (_, i) => `| **Walls you can drag ${i}.** Description. | pic |`).join('\n');
  assert.ok(rules(rows).includes('stacked-bold-leads'));
  assert.deepEqual(rules('| Walls | pic |\n| Doors | pic |\n'), []);
});

test('the repository documents are clean', () => {
  for (const file of ['../README.md', '../CONTRIBUTING.md', '../docs/features.md']) {
    assert.deepEqual(checkText(read(file)), [], file);
  }
});
