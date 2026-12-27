#!/usr/bin/env node
// Fail on AI-slop prose in the documents people actually read.
//
// Rules come from the no-ai-slop skill: banned words and phrases, stock
// patterns, decorative formatting and em dash piling. Code spans, fenced blocks,
// link targets and table rows (reference tables use a dash as a column
// separator) are not prose and are skipped.
//
//   node tools/prose-gate.mjs            # README, docs/**, CONTRIBUTING
//   node tools/prose-gate.mjs a.md b.md  # named files only
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BANNED_WORDS =
  /\b(delve[sd]?|delving|foster(s|ed|ing)?|leverag(e|es|ed|ing)|utiliz(e|es|ed|ing)|facilitat(e|es|ed|ing)|empower(s|ed|ing)?|streamlin(e|es|ed|ing)|robust(ly)?|cutting-edge|paradigm shift|game[- ]changer|this is huge|this changes everything|tapestry|realm|beacon|multifaceted|meticulous(ly)?|intricate|paramount|transformative|elevat(e|es|ed|ing)|embark(s|ed|ing)?|supercharge[sd]?|harness(es|ed|ing)?|ever-evolving)\b/i;

const BANNED_PHRASES = [
  /it['’]s worth noting/i,
  /it is worth noting/i,
  /it['’]s important to note/i,
  /it is important to note/i,
  /at the end of the day/i,
  /when it comes to/i,
  /at its core/i,
  /in today['’]s (world|era)/i,
  /in the age of/i,
  /in the world of/i,
  /the reality is\b/i,
  /the truth is\b/i,
  /in terms of\b/i,
  /with regard to\b/i,
  /in order to\b/i,
  /going forward\b/i,
  /in this article\b/i,
  /let['’]s dive in/i,
];

const PATTERNS = [
  {
    id: 'binary-contrast',
    test: /\b(is|are|was|were)n['’]?t\b[^.!?\n]{0,80}[.!?]\s*(it['’]s|it is|that['’]s|they['’]re|they are)\b/i,
    message: 'Binary contrast ("not X. It is Y."). Say Y.',
  },
  {
    id: 'binary-contrast',
    test: /\bnot\s+(?:a|an|just|only)?\s?[^.!?\n]{1,60}[.!?]\s*(it['’]s|it is|that['’]s|this is)\b/i,
    message: 'Binary contrast ("not X. It is Y."). Say Y.',
  },
  {
    id: 'binary-contrast',
    test: /\bnot (just|only)\b[^.!?\n]{1,60}\bbut\b/i,
    message: '"Not just X but Y". Drop the setup and say Y.',
  },
  {
    id: 'negative-listing',
    test: /\bnot an? [^.!?\n]{1,40}[.!?]\s*not an?\b/i,
    message: 'Negative listing ("Not a X. Not a Y."). Just say what it is.',
  },
  {
    id: 'throat-clearing',
    test: /(here['’]s the thing|let me be clear|i['’]ll be honest|the uncomfortable truth is|here['’]s what i mean)\b/i,
    message: 'Throat-clearing opener. Cut it and state the point.',
  },
  {
    id: 'faux-insight',
    test: /\b(most people (skip|get wrong|miss)|what nobody tells you|the part (most people|everyone) (skips|misses)|here['’]s what most people)\b/i,
    message: 'Faux-insight setup. Make the claim stand on its own.',
  },
  {
    id: 'superficial-ing',
    test: /\b(highlighting|underscoring|reflecting|showcasing|illustrating|cementing|solidifying)\b(?=[^.!?\n]{0,60}(?:the|its|their|our)\b)/i,
    message: 'Trailing -ing clause that pretends to explain meaning. State the concrete effect.',
  },
  {
    id: 'importance-puffery',
    test: /\b(a|is|are) testament to\b|\bpivotal moment\b|\bplays a (vital|crucial|key) role\b|\bsolidif(y|ies) (its|the) position\b|\bunderscores? (its|the) significance\b/i,
    message: 'Importance puffery. State the fact and let the reader judge.',
  },
  {
    id: 'weasel-attribution',
    test: /\b(experts agree|studies (show|suggest)|many argue|widely regarded as|industry reports (suggest|show))\b/i,
    message: 'Weasel attribution. Name the source or cut the claim.',
  },
  {
    id: 'recap-ending',
    test: /^(in conclusion|to sum up|in summary)\b/i,
    message: 'Summary recap. End on the last concrete point.',
  },
  {
    id: 'rhetorical-setup',
    test: /\b(what if i told you|think about it:|plot twist:)\b/i,
    message: 'Rhetorical setup. Drop it and make the point.',
  },
  {
    id: 'colon-reveal',
    test: /\*\*[^*\n]{2,60}:\*\*\s+[a-z]/,
    message: 'Colon reveal ("The useful part: it learns."). Rewrite as a plain sentence.',
  },
  {
    id: 'emoji-heading',
    test: /^#{1,6} .*\p{Extended_Pictographic}/u,
    message: 'Emoji in a heading.',
  },
  {
    id: 'dramatic-fragment',
    test: /\b(that['’]s it\. that['’]s the whole thing|and that['’]s the point\.)\b/i,
    message: 'Dramatic fragment. Use a complete sentence.',
  },
];

// Not prose: fenced blocks, code spans, link destinations, HTML tags, table rows.
function proseLines(text) {
  const out = [];
  let fenced = false;
  let tableDashLines = 0;
  text.split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    const isTable = /^\s*\|/.test(line);
    if (isTable) tableDashLines++;
    const body = line
      .replace(/`[^`]*`/g, ' ')
      .replace(/\]\([^)]*\)/g, ']')
      .replace(/<[^>]+>/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ');
    out.push({ line: i + 1, raw: line, text: body, isTable });
    });
  return { lines: out, tableDashLines };
}

export function checkText(text) {
  const findings = [];
  const { lines } = proseLines(text);
  for (const { line, text: body, isTable, raw } of lines) {
    if (!body.trim()) continue;
    const word = BANNED_WORDS.exec(body);
    if (word) findings.push({ line, rule: 'banned-word', message: `"${word[0]}" is on the cut list.`, quote: raw.trim() });
    for (const re of BANNED_PHRASES) {
      const m = re.exec(body);
      if (m) findings.push({ line, rule: 'banned-phrase', message: `"${m[0]}" is filler. Cut it.`, quote: raw.trim() });
    }
    for (const { id, test, message } of PATTERNS) {
      if (test.test(body)) findings.push({ line, rule: id, message, quote: raw.trim() });
    }
  }
  // Em dashes: allowed in a reference table as a separator and sparingly in prose.
  const dashes = lines.filter((l) => !l.isTable && /—/.test(l.text)).length;
  if (dashes > 2)
    findings.push({
      line: 0,
      rule: 'em-dash-count',
      message: `${dashes} prose lines use an em dash; keep it to 2 lines or fewer per file.`,
      quote: '',
    });
  // The same "**Short sentence.**" lead-in on every table row is a tic.
  const boldLeads = lines.filter((l) => /^\|\s*\*\*[^*\n]{3,60}\.\*\*/.test(l.raw)).length;
  if (boldLeads >= 4)
    findings.push({
      line: 0,
      rule: 'stacked-bold-leads',
      message: `${boldLeads} table rows open with a bold sentence; the formula reads as a tic. Vary the rows or drop the bold.`,
      quote: '',
    });
  return findings;
}

const docTargets = () => {
  const docs = ['README.md', 'CONTRIBUTING.md'];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md')) docs.push(path.relative(root, full));
    }
  };
  if (statSync(path.join(root, 'docs'), { throwIfNoEntry: false })?.isDirectory()) walk(path.join(root, 'docs'));
  return docs;
};

const args = process.argv.slice(2);
const files = args.length ? args.map((f) => path.resolve(f)) : docTargets().map((f) => path.join(root, f));
let total = 0;
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const findings = checkText(text);
  total += findings.length;
  for (const f of findings) {
    const where = path.relative(root, file) + (f.line ? `:${f.line}` : '');
    console.log(`${where}  ${f.rule}  ${f.message}`);
    if (f.quote) console.log(`    ${f.quote}`);
  }
}
if (total) {
  console.log(`\nProse gate failed: ${total} finding(s). Rules: no-ai-slop skill (banned words, stock patterns, em dashes, decorative formatting).`);
  process.exit(1);
}
console.log(`Prose gate passed: ${files.length} file(s) clean.`);
