// Creates (or reads) the attendance post key of a store: npx tsx --env-file=.env.local scripts/kiosk-key.ts la-fria [--rotate]
// Prints nothing but where it saved it: the key is a secret.
import { writeFileSync } from "node:fs";
import { kioskKey } from "../src/lib/payroll-kiosk";
import type { BusinessBranch } from "../src/types/businessBranch.types";

const branch = process.argv[2] as BusinessBranch;
(async () => {
const key = await kioskKey(branch, process.argv.includes("--rotate"));
const file = `/private/tmp/claude-501/s/407342739520/scratchpad/kiosk-key-${branch}.txt`;
writeFileSync(file, key, { mode: 0o600 });
console.log(`Clave de ${branch} guardada en ${file} (${key.length} caracteres)`);
})();
