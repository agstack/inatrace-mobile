/*
 * Summarise the lcov report produced by `npm run test:coverage`.
 * Jest instruments only the files loaded by the tests, so these totals are
 * not app-wide coverage.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const lcovPath = path.join(root, 'coverage', 'lcov.info');
const summaryPath = path.join(root, 'coverage', 'coverage-summary.json');

if (!fs.existsSync(lcovPath)) {
  console.error(`Missing ${path.relative(root, lcovPath)}. Run npm run test:coverage first.`);
  process.exit(1);
}

const totals = {
  lines: { covered: 0, total: 0 },
  branches: { covered: 0, total: 0 },
  functions: { covered: 0, total: 0 }
};
const files = new Map();
let current = null;

function isTestFile(file) {
  return /(^|\/)__tests__\//.test(file) || /\.test\.[jt]sx?$/.test(file);
}

for (const rawLine of fs.readFileSync(lcovPath, 'utf8').split(/\r?\n/)) {
  const line = rawLine.trim();
  if (line.startsWith('SF:')) {
    const file = line.slice(3).replace(/\\/g, '/');
    current = isTestFile(file) ? null : { file, linesHit: 0 };
    if (current) {
      files.set(file, { linesHit: 0 });
    }
  } else if (current) {
    if (line.startsWith('LF:')) {
      totals.lines.total += Number(line.slice(3));
    } else if (line.startsWith('LH:')) {
      current.linesHit = Number(line.slice(3));
      totals.lines.covered += current.linesHit;
    } else if (line.startsWith('BRF:')) {
      totals.branches.total += Number(line.slice(4));
    } else if (line.startsWith('BRH:')) {
      totals.branches.covered += Number(line.slice(4));
    } else if (line.startsWith('FNF:')) {
      totals.functions.total += Number(line.slice(4));
    } else if (line.startsWith('FNH:')) {
      totals.functions.covered += Number(line.slice(4));
    } else if (line === 'end_of_record') {
      files.get(current.file).linesHit = current.linesHit;
      current = null;
    }
  }
}

const filesInReport = [...files.values()];
const filesWithExecutedLine = filesInReport.filter(file => file.linesHit > 0).length;
const percent = (covered, total) => total === 0 ? '0.00' : (covered * 100 / total).toFixed(2);
const format = value => value.toLocaleString('en-US');

const summary = {
  totals,
  files: {
    inReport: filesInReport.length,
    withExecutedLine: filesWithExecutedLine
  }
};
fs.writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);

console.log('## Mobile unit-test coverage');
console.log('');
console.log('| Metric | Covered | Total | % |');
console.log('|---|---:|---:|---:|');
for (const [label, key] of [['Lines', 'lines'], ['Branches', 'branches'], ['Functions', 'functions']]) {
  const metric = totals[key];
  console.log(`| ${label} | ${format(metric.covered)} | ${format(metric.total)} | ${percent(metric.covered, metric.total)}% |`);
}
console.log('');
console.log(`- Files in report: ${format(filesInReport.length)}`);
console.log(`- Files with at least one executed line: ${format(filesWithExecutedLine)}`);
console.log('');
console.log('The report only includes files loaded by the Jest tests; it is not app-wide coverage.');
