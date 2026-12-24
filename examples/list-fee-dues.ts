/**
 * Fee dues: what you owe on your live BYOP payments, and to whom. Read-only.
 *
 * Only live-mode payments are charged, so a sandbox account usually lists none. Set
 * SUQO_SUB_SELLER_ID to see what that sub-seller owes on payments made through you.
 *
 * Run it either inline, or via a .env file (see examples/README.md):
 *   SUQO_API_KEY=su_test_key_... npx tsx examples/list-fee-dues.ts
 */
import "dotenv/config";
import { SuqoClient } from "@suqo/sdk";

const apiKey = process.env.SUQO_API_KEY;
if (!apiKey) throw new Error("Missing required env var SUQO_API_KEY.");

const suqo = new SuqoClient({ apiKey });
const subSellerId = process.env.SUQO_SUB_SELLER_ID;
const client = subSellerId ? suqo.withAccount(subSellerId) : suqo;

const { totals, count } = await client.feeDues.list({ pageSize: 1 });
console.log(`${count} fee(s). Owed to SUQO: ${totals.platform.total} (${totals.platform.dueNow} due now).`);
console.log(`Owed to a parent: ${totals.parent.total}.`);

for await (const due of client.feeDues.autoPaging({ pageSize: 100 })) {
  const payee = due.parent ? `parent ${due.parent.id}` : "SUQO";
  console.log(`${due.date}  ${due.transactionId}  ${due.totalFee} to ${payee}  ${due.status}`);
}
