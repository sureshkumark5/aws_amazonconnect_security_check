import { writeFileSync } from 'node:fs';
import { rulesMarkdown } from '../engine/report.js';
writeFileSync(new URL('../docs/RULES.md', import.meta.url), rulesMarkdown());
