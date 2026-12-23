import { validateContent } from "../src/lines.ts";

const { issues, checked } = validateContent();
if (issues.length > 0) {
  for (const issue of issues) console.error(`${issue.where}: ${issue.problem}`);
  console.error(`\n${issues.length} line issue(s) in ${checked} checked entries.`);
  process.exit(1);
}
console.log(`Content table OK: ${checked} entries checked.`);
