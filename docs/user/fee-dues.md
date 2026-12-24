# Fee dues

> **Runnable example:** [`examples/list-fee-dues.ts`](../../examples/list-fee-dues.ts), read-only.

`suqo.feeDues` lists the fee on each of your **live** [BYOP](byop.md) payments, what you still owe, and who you pay it to. It works for any seller. Test-mode payments are never charged, so they aren't listed.

```ts
const page = await suqo.feeDues.list({ dateFrom: '2026-12-01', dateTo: '2026-12-31' });
page.totals.platform.dueNow; // "120.000", owed to SUQO now

for await (const due of suqo.feeDues.autoPaging({ status: 'accruing' })) {
  due.totalFee; // "25.000"
  due.parent;   // null, or { id, platformFee: "15.000", parentFee: "10.000" }
}
```

## Who you pay

| Payment | `totalFee` | `parent` | You pay |
|---|---|---|---|
| Not through a parent, or its MDR is not set | SUQO's platform fee | `null` | SUQO |
| Through a parent with an MDR | Platform fee plus the parent's fee | `{ id, platformFee, parentFee }` | The parent |

`status` is `due` (payable now), `accruing` (waiting for the monthly invoice), `invoiced` or `paid`. For a payment through a parent it follows the parent's invoice.

## `FeeDue`

| Field | Type | Meaning |
|---|---|---|
| `transactionId` | `string` | The payment |
| `date` | `string` | When it was made (ISO 8601) |
| `amount` | `string` | What the buyer paid |
| `gatewayFee` | `string` | The payment gateway's own fee |
| `netAmount` | `string` | The payment's net amount |
| `totalFee` | `string` | What you owe on it |
| `status` | `string` | See above |
| `parent` | `FeeDueParent \| null` | See above |

Amounts are decimal strings with three places.

## Totals

`page.totals` covers **all** your fees, whatever the page or filters:

- `platform`: owed to SUQO, as `dueNow`, `invoiced`, `accruing` and their `total`.
- `parent`: owed to a parent, platform fee included, as `invoiced`, `accruing` and their `total`.
- `gatewayFees`: gateway fees on every payment, paid ones included.

## Filters

- `dateFrom` / `dateTo`: `YYYY-MM-DD`, both inclusive, in Nepal time.
- `status`: matches the status of **SUQO's own fee**. For a payment through a parent that can differ from the row's `status`: once you've paid the parent the row says `paid`, but it still matches `invoiced` until the parent pays SUQO.
- A value the API refuses throws `ValidationError`, keyed on `status`, `date_from` or `date_to`.

## As a parent

On a [`withAccount()`](sub-sellers.md) client you see only that sub-seller's payments made through you:

```ts
const { totals } = await suqo.withAccount(subSeller.id).feeDues.list();
totals.parent.total; // what it owes you
```

Payments it made through you while no MDR applied have `parent: null` and count under `totals.platform`.

## Errors and retries

It's a read, so the SDK retries it like every other read. An account whose KYC isn't verified gets `KycRequiredError` (not enforced on the sandbox). See [errors.md](errors.md).
