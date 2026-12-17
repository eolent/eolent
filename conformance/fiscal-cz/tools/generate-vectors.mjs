// Regenerates vectors/signature.json from the committed TEST key. Run it after changing lib/message.mjs or the pki/ files.
// The check (selfcheck.test.mjs) recomputes everything and fails when the committed file differs.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { signatureVectors } from "../lib/vectors.mjs";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "vectors", "signature.json");
writeFileSync(out, JSON.stringify(signatureVectors(), null, 2) + "\n");
console.log(`wrote ${out}`);
