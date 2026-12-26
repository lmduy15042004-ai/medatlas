import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const errors = [];

const catalogPath = path.join(root, 'data/catalog.json');
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

let hasFrontmatterLesson = false;
let checkedLessons = 0;

for (const year of catalog.years || []) {
  for (const subject of year.subjects || []) {
    for (const lesson of subject.lessons || []) {
      if (lesson.locked) continue;
      checkedLessons += 1;
      if (!lesson.file) {
        errors.push(`Unlocked lesson "${lesson.id}" is missing "file" path.`);
        continue;
      }
      const mdAbs = path.join(root, lesson.file);
      if (!fs.existsSync(mdAbs)) {
        errors.push(`Missing lesson file: ${lesson.file}`);
      } else {
        const head = fs.readFileSync(mdAbs, 'utf8').slice(0, 16);
        if (/^---[\r\n]/.test(head)) {
          hasFrontmatterLesson = true;
        }
      }
      if (lesson.sourceMap) {
        const smAbs = path.join(root, lesson.sourceMap);
        if (!fs.existsSync(smAbs)) {
          errors.push(`Missing sourceMap file: ${lesson.sourceMap}`);
        } else {
          try {
            JSON.parse(fs.readFileSync(smAbs, 'utf8'));
          } catch (e) {
            errors.push(`Invalid JSON in ${lesson.sourceMap}: ${e.message}`);
          }
        }
      }
    }
  }
}

if (hasFrontmatterLesson && !fs.existsSync(path.join(root, '.nojekyll'))) {
  errors.push(
    'Missing .nojekyll at repo root: GitHub Pages Jekyll converts .md files with YAML frontmatter (---) to .html, causing 404 on fetch().'
  );
}

if (errors.length > 0) {
  console.error('GitHub Pages static asset check FAILED:');
  for (const err of errors) console.error(' - ' + err);
  process.exit(1);
}

console.log(
  `GitHub Pages static asset check PASS (${checkedLessons} unlocked lessons verified, .nojekyll present).`
);
