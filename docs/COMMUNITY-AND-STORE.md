# Forum, Panic Room and the Bazaar: review

## Forum: what exists today

| Part | Status |
| --- | --- |
| Boards (Broadcast Tower, Fine Print, Panic Room, Lobby, On the Calendar …) | Implemented, from `data/forum.json` |
| Pinned posts written by the operator | Implemented, read-only |
| Posting, replies, accounts | **Not implemented.** `engine.type` is empty; the page says threads open once a discussion system is connected |
| Moderation, reporting, blocking | **Not implemented** (nothing to moderate yet) |

Visitors cannot post anything, so there is currently no user-generated content, no personal data
collected and nothing to moderate.

### Before posting is turned on (requirements)

Any discussion system (GitHub Discussions via giscus, a hosted forum, or similar) must provide, at
launch, not later:

1. **Reporting**: a report button on every post, reaching the operator.
2. **Removal**: the operator can hide or delete any post and ban an account.
3. **Rules shown before first post** (the Panic Room rules already exist in `data/forum.json`).
4. **An escalation plan** written down by the operator: who checks reports, how often, and what
   happens with a post saying someone is in danger (reply with the crisis numbers, never handle it
   alone, and contact emergency services if a location and immediate danger are known).
5. **An updated Privacy Policy** (the current one says the site collects nothing, which stops being true): what the system stores (accounts, IP addresses, cookies) and who runs it.
6. **Age**: the Panic Room is recommended for adults; the system must allow at least a 13+ terms
   gate (COPPA) and preferably 18+ for that board.
7. **Copyright takedowns**: the Fine Print already has a takedown post; make sure it names how forum posts are removed.

Items 1, 2, 4 and 6 are not built; all of them are owner decisions.

## Panic Room safety review

- Gated: a notice must be accepted before the room opens, and a crisis strip is shown on the gate
  and the room.
- It states clearly that it is peer support, not professional help or a crisis service, and is
  not watched around the clock.
- Crisis numbers shown (US):
  - 988 Suicide & Crisis Lifeline: call or text 988
  - SAMHSA National Helpline: 1-800-662-4357
  - Never Use Alone: 1-800-484-3731
  - 911 for emergencies; local emergency number outside the US

  **These numbers must be checked by a person against the organisations' own sites before
  launch, and again every few months.** They were not verified as part of this remediation
  (no outside access during the work).
- Rules forbid sourcing, selling and how-to-use content and ask members to stay anonymous.
- Gap: no posting means none of this is exercised yet. When posting arrives, the moderation
  requirements above are mandatory for this board in particular.

## The Bazaar

### What exists

- Listings from `data/shop.json`, with photos in `assets/shop/`.
- Payment by link only: Cash App, PayPal.me, Stripe Payment Links, or an outside marketplace
  "buy" link. **The site never handles card details or money.**
- Links are checked against allowlists in both the code and the schema; anything else is not
  shown. Tested in `tests/browser/store.test.js`.
- Sold-out items show "Sold" and no payment buttons.
- Shipping: a per-item `shipping` amount is added to the total. Items without one now say
  "(item only, shipping quoted by email)" on the button.

### Policies (already published in The Fine Print)

Terms of Use, Privacy Policy, Shipping Policy, Returns & Refunds, Digital Goods, Payments/offers/
donations, "cursed items" disclaimer, General disclaimers, Copyright & takedowns, Accessibility.
They follow common small-shop practice: US-only shipping, buyer pays shipping, 7-day damage
window, 14-day change-of-mind for new items, used items final sale, a no-chargeback-before-contact
request, a Cash App no-buyer-protection warning, and donations stated as non-deductible gifts.

The Shipping Policy says "if a listing says shipping is quoted by email, we'll send the cost
before you pay". Before this remediation, listings without a shipping price did not say that. The
new button label closes that gap.

The Payments post mentions **Pay by card** (Stripe), but no listing has a Stripe link yet, so no
card option appears. That is consistent (it says "may offer") but worth knowing.

These policies have not been reviewed by a lawyer. That is an owner decision once sales are real.

### Findings

| Finding | Severity | Status |
| --- | --- | --- |
| Physical items have no shipping price set, so the Cash App / PayPal amount covered the item only without saying so | Medium | **Resolved** in code: the button now says "item only, shipping quoted by email", matching the Shipping Policy. Setting real shipping prices is an owner task |
| No Stripe links are set and the PayPal handle is empty; Cash App is the only working method | Low | Requires owner decision |
| Cash App links carry no order details: payments are matched to items by the note, and the address arrives by email | Medium | Requires owner decision (Stripe Payment Links can collect address and shipping) |
| Cash App payments have no buyer protection | Medium | Disclosed in the Payments post. Card payments need Stripe links (owner) |
| Sales tax | Owner/accountant | The Payments post reserves it; Stripe Tax or a marketplace can collect it. Requires owner decision |
| Policies not legally reviewed | Low at current volume | Requires owner decision |
