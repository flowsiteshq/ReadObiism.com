// Keep the sales page's public Preface and checkout markup aligned with the homepage.
import { readFile, writeFile } from 'node:fs/promises';
const home = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const path = new URL('../sales.html', import.meta.url);
let sales = await readFile(path, 'utf8');
for (const [id, marker] of [['preface', 'PREFACE'], ['edition', 'EDITION']]) {
  const source = id === 'edition' ? await readFile(new URL('../checkout.html', import.meta.url), 'utf8') : home;
  const match = source.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`));
  if (!match) throw new Error(`Missing public section: ${id}`);
  const boundary = new RegExp(`(<!-- ${marker}:START -->)[\\s\\S]*?(<!-- ${marker}:END -->)`);
  if (!boundary.test(sales)) throw new Error(`Missing sales marker: ${marker}`);
  sales = sales.replace(boundary, `$1\n    ${match[0]}\n    $2`);
}
await writeFile(path, sales);
