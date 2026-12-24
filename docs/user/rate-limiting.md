# Rate limiting

> **Status: Live, on a few writes.** The API rate-limits
> `checkoutSessions.create()`, `subscriptions.renew()`,
> `feeInvoices.createCheckoutSession()`, the BYOP writes,
> `webhooks.testDelivery()`, the sub-seller writes and the bank-account OTP
> calls. Every other call is unlimited. See
> [`SDK-SPEC.md` §10](../../specs/SDK-SPEC.md).

## What's limited

| Call | Limit | Over the limit |
|---|---|---|
| `checkoutSessions.create()` | 20 sessions a minute, per account | `429` → `RateLimitError` |
| `byop.updatePaymentMethod()`, `byop.replaceCredentials()`, `byop.updateProcessingFee()` | 10 a minute combined, per account (backend default `THROTTLE_RATE_BYOP`; Swagger lists the `429` but not the figure) | `429` → `RateLimitError` |
| `webhooks.testDelivery()` | 10 a minute, per account (default) | `429` → `RateLimitError` |
| `subSellers.register()`, `subSellers.requestConsent()`, `subSellers.resubmitKyc()` | 10 an hour combined, per account (default) | `429` → `RateLimitError` |
| `subSellers.verifyConsent()` | 20 an hour, per account (backend default `THROTTLE_RATE_SUB_SELLER_CONSENT`; Swagger lists the `429` but not the figure) | `429` → `RateLimitError` |
| `subscriptions.renew()` | Shares `checkoutSessions.create()`'s 20 a minute, per account (be-suqo `ExternalSubscriptionRenewView`, scope `checkout_session`; not in Swagger) | `429` → `RateLimitError` |
| `feeInvoices.createCheckoutSession()` | Shares `checkoutSessions.create()`'s 20 a minute, per account (backend default `THROTTLE_RATE_CHECKOUT_SESSION`) | `429` → `RateLimitError` |
| `bankAccounts.sendOtp()` | 2 a minute, per account (backend default `THROTTLE_RATE_RESEND_OTP`; Swagger lists the `429` but not the figure) | `429` → `RateLimitError` |
| `bankAccounts.update()` | 5 a minute, per account (backend default `THROTTLE_RATE_OTP_CONFIRM`; Swagger lists the `429` but not the figure), so the emailed code can't be brute-forced | `429` → `RateLimitError` |

Every other endpoint is unlimited today.

The API names the wait **inside the response's `detail` text**
(`"Request was throttled. Expected available in 41 seconds."`) — it sends no
`Retry-After` header. The SDK reads it for you.

## SDK behaviour

- **`RateLimitError`** is thrown for a `429`. Its `retryAfter` is the
  suggested wait in **milliseconds**: taken from a `Retry-After` header when
  one is present, otherwise parsed from the `detail` text, and capped at 60
  seconds. It's `undefined` only if the API named no wait at all.
- **`checkoutSessions.create()` is never retried automatically.** It's a
  write, and writes don't retry until idempotency ships (see
  [`idempotency.md`](idempotency.md)) — a retried timeout could open a second
  session. Catch the error and retry yourself.
- **Reads** still retry on `429` with exponential backoff and jitter, honouring
  `retryAfter` when the API gives one — no read is rate-limited today, but
  that path is ready if one ever is.

## Recommended client backoff

```ts
import { RateLimitError } from '@suqo/sdk';

try {
  await suqo.checkoutSessions.create({ returnUrl, items });
} catch (err) {
  if (err instanceof RateLimitError) {
    // err.retryAfter — milliseconds to wait before trying again (41_000 for the example above)
    await new Promise((resolve) => setTimeout(resolve, err.retryAfter ?? 60_000));
    // …then retry, or tell the buyer to try again shortly
  } else {
    throw err;
  }
}
```

Open a session when the buyer commits to paying, not when they load a page —
that keeps a busy catalogue well inside the limit.

## Quota metadata — named, not yet built

Beyond `Retry-After`, the SDK Naming Map (§8) reserves names for quota
metadata, following the [IETF `RateLimit-*` draft][ratelimit-draft] that
GitHub and Cloudflare have converged on:

| Response header | SDK field |
|---|---|
| `RateLimit-Limit` | `rateLimitLimit` |
| `RateLimit-Remaining` | `rateLimitRemaining` |
| `RateLimit-Reset` | `rateLimitReset` |

None of these exist in the SDK today — the API doesn't send the headers, and
no code reads them. They're listed here only so the names are settled ahead of
time. Where exactly they'll surface (on every response, only on
`RateLimitError`, or something else) is still open.

[ratelimit-draft]: https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/
