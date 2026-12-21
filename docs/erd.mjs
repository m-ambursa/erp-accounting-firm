// Writes docs/03-data-model.md from the Prisma schema. Run: pnpm docs:erd
import { readFileSync, writeFileSync } from 'node:fs';

const src = readFileSync(new URL('../apps/api/prisma/schema.prisma', import.meta.url), 'utf8');
const names = new Set([...src.matchAll(/^model (\w+)/gm)].map((m) => m[1]));
const areas = []; let area;
for (const block of src.matchAll(/^\/\/ ─+ (.+?) ─+$|^model (\w+) \{\n([\s\S]*?)^\}/gm)) {
  if (block[1]) { area = { title: block[1], models: [] }; areas.push(area); continue; }
  const fields = block[3].split('\n').map((l) => /^\s+(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(l)).filter(Boolean).map(([, name, type, list, optional, rest]) => ({ name, type, list: !!list, optional: !!optional, rest }));
  area.models.push({ name: block[2], fields });
}
const all = areas.flatMap((a) => a.models);
const section = ({ title, models }) => {
  const own = new Set(models.map((m) => m.name)); const edges = []; const outside = new Set();
  const boxes = models.map((m) => {
    const refs = m.fields.filter((f) => names.has(f.type) && /fields: \[(\w+)/.test(f.rest));
    const keys = new Map(refs.map((f) => [/fields: \[(\w+)/.exec(f.rest)[1], f]));
    for (const [key, f] of keys) {
      const one = m.fields.find((x) => x.name === key); const single = /@unique|@id/.test(one?.rest ?? '');
      if (!own.has(f.type)) outside.add(f.type);
      edges.push(`  ${f.type} ${one?.optional ? '|o' : '||'}--${single ? 'o|' : 'o{'} ${m.name} : ${key.replace(/Id$/, '')}`);
    }
    const rows = m.fields.filter((f) => !names.has(f.type) && !f.list && !['createdAt', 'updatedAt'].includes(f.name)).map((f) => `    ${f.type} ${f.name}${/@id/.test(f.rest) ? ' PK' : keys.has(f.name) ? ' FK' : /@unique/.test(f.rest) ? ' UK' : ''}`);
    return `  ${m.name} {\n${rows.join('\n')}\n  }`;
  });
  return `## ${title}\n\n${outside.size ? `Also linked to: ${[...outside].sort().join(', ')}.\n\n` : ''}\`\`\`mermaid\nerDiagram\n${edges.join('\n')}\n${boxes.join('\n')}\n\`\`\`\n`;
};
writeFileSync(new URL('03-data-model.md', import.meta.url), `# Data model

Generated from \`apps/api/prisma/schema.prisma\` by \`pnpm docs:erd\`. ${all.length} tables in ${areas.length} areas. Lists of related rows and timestamps are left out.

Rules the database itself enforces, in \`prisma/migrations/20260101000100_ledger_guards\`:

- a journal entry can only be posted when it balances, has two or more lines and falls in an open period
- a posted entry and its lines cannot be changed or deleted; a reversal is a new entry that points back at it
- the activity log, sign-in log, document access log and document versions can only be added to

${areas.filter((a) => a.models.length).map(section).join('\n')}`);
