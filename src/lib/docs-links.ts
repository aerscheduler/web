/**
 * Every link from inside the product to the public help documentation.
 *
 * One registry rather than URLs scattered through components, for three
 * reasons. The copy in these hints is user-facing writing and belongs
 * somewhere it can be read and edited as a set, not hunted for across forty
 * files. The docs site is a separate repo, so a renamed article would
 * otherwise rot silently into a 404 that nobody notices. And the website's
 * `scripts/check-docs.mjs` reads this file and fails its build if any `href`
 * here is not a real published article, which is only possible because they
 * are all in one place.
 *
 * Adding a hint: add an entry here, then drop `<DocsHint topic="the-key" />`
 * beside the control it explains.
 *
 * Writing one: two sentences at most. Say what the thing does and the one
 * thing people get wrong about it. The article covers the rest, which is what
 * the link is for. No em dashes.
 */

/**
 * The public site. Overridable so a local `website` dev server can stand in,
 * which is the only way to work on the docs search in `lib/docs-search.ts`
 * against unpublished articles.
 */
export const SITE_URL = (
  import.meta.env.VITE_SITE_URL ?? "https://www.aerscheduler.com"
).replace(/\/$/, "");

export const DOCS_BASE_URL = `${SITE_URL}/docs`;

export type DocsTopic = {
  /** Title of the popover. Usually the label of the control it sits beside. */
  title: string;
  /** One or two plain sentences. */
  summary: string;
  /** Path under /docs, e.g. "billing/split-a-flight-between-two-pilots". */
  href: string;
  /** Link label. Defaults to "Read the guide". */
  linkLabel?: string;
};

/**
 * Ordered by module, in the order a school meets them. Keys are kebab-case and
 * name the CONTROL, not the article, because the control is what somebody has
 * on screen when they go looking for the entry.
 */
export const DOCS_TOPICS = {
  "logbook-matches": {
    title: "Possible matches",
    summary: "Skip the row if it is already logged. Import both only for separate flights, even when they share an aircraft and date.",
    href: "scheduling/personal-flight-log-and-foreflight-export",
  },
  "logbook-currency": {
    title: "Currency estimates",
    summary: "Each aircraft class has its own day and night estimates across schools. Check the underlying entries and aircraft category before relying on them.",
    href: "scheduling/personal-flight-log-and-foreflight-export",
  },

  /* ── Maintenance reminders ─────────────────────────────────────────────── */

  "reminder-steps": {
    title: "Reminders",
    summary:
      "Each step goes once per cycle, and only the nearest one. Due always goes out, and the shop hears once more if it is still not signed off a day later. Lists you have not changed follow their default.",
    href: "maintenance/who-gets-maintenance-reminders-and-squawk-alerts#choose-when-reminders-go-out",
  },

  /* ── Training and curriculum ──────────────────────────────────────────── */

  "course-regulatory-part": {
    title: "Part 61 or Part 141",
    summary:
      "This decides every gate on the course, and it can never be changed afterwards. Part 141 needs a published syllabus before anyone can enroll, and blocks graduation until every FAA requirement is met.",
    href: "training/part-61-vs-part-141",
  },
  "syllabus-version": {
    title: "Syllabus version",
    summary:
      "This picks which revision of the syllabus everything below describes, and only a draft can be edited. Each student is pinned to the version they enrolled on, whatever you do to the course later.",
    href: "training/publish-a-syllabus-version",
  },
  "publish-syllabus": {
    title: "Publishing is permanent",
    summary:
      "Publishing locks this version forever: its lessons, tasks and requirements can never be edited again. To change it later you create a new version and publish that, and anyone already enrolled finishes on the old one.",
    href: "training/publish-a-syllabus-version",
  },
  "credits-toward": {
    title: "Credits toward",
    summary:
      "Tick the requirements this lesson should feed, and signing it posts the lesson's hours to every one of them at once. A lesson with nothing ticked credits no hours anywhere.",
    href: "training/build-a-syllabus",
  },
  "requirement-source": {
    title: "Comes from",
    summary:
      "Only a Part 61 or Part 141 requirement can block a Part 141 graduation. Choose Our own for a bar your organization sets above the regulation: it is shown to the student but never stops them graduating.",
    href: "training/add-hour-requirements",
  },
  "grading-scale": {
    title: "Grading scale",
    summary:
      "The marks this course uses, and which of them count a lesson as complete. Close-out, the training record, and the iOS app all offer this same scale.",
    href: "training/set-the-grading-scale",
  },
  "enrollment-fee": {
    title: "Enrollment fee",
    summary:
      "Each student records this amount as owed on the day they enroll, and it is billed in one click from their record. Changing it later never re-prices anyone already training.",
    href: "training/course-enrollment-fee",
  },
  "grade-at-close-out": {
    title: "Training record",
    summary:
      "This appears when the booking is dual, ground, sim or solo and a student on it is enrolled on a course with a matching lesson. Signing here freezes the record and credits the hours.",
    href: "training/grade-a-lesson-at-close-out",
  },
  "lessons-vs-hours": {
    title: "Lessons and hours",
    summary:
      "Two different measures: lessons say how far through the syllabus a student is, requirements say whether they have the flight time to test. One flight can credit several requirements at once, so the two move independently.",
    href: "training/read-a-training-record",
  },
  "checkride-readiness": {
    title: "Checkride readiness",
    summary:
      "What an examiner will ask for: the syllabus finished, every FAA hour minimum met inside its window, the knowledge and practical test endorsements, and an A.1 signed within the two calendar months before the month of the test. It is a checklist; it never blocks anything.",
    href: "training/read-a-training-record",
  },
  "amend-signed-lesson": {
    title: "Amending a signed record",
    summary:
      "A signed record can never be edited, so amending strikes the original through and creates a correction beside it. The hours the original credited come back only when you sign the correction.",
    href: "training/correct-a-signed-lesson",
  },
  "prior-training-credit": {
    title: "When it was flown",
    summary:
      "Enter the date from the logbook, not today. Some requirements only count training from the last few calendar months, and this date is what decides whether these hours count.",
    href: "training/credit-prior-training",
  },
  "endorsement-blanks": {
    title: "Blanks to fill in",
    summary:
      "Anything in braces is yours to complete before you sign. The text is stored exactly as you sign it and is never regenerated, so a blank left in stays on the endorsement.",
    href: "training/sign-an-endorsement",
  },
  "what-a-course-is": {
    title: "Courses",
    summary:
      "A course is a syllabus and the students on it: stages, lessons, graded tasks, and the hours a student has to build up before they can test. Starting from a built-in syllabus saves you writing the hour requirements yourself.",
    href: "training/create-a-course",
    linkLabel: "What a course is",
  },
  "enrolling-a-student": {
    title: "Enrollments",
    summary:
      "Enrolling puts a student on one exact version of a syllabus and opens their training record. Hours credit themselves from then on, as each lesson is graded and signed.",
    href: "training/enroll-a-student",
    linkLabel: "How enrolling works",
  },

  /* ── Billing and payments ─────────────────────────────────────────────── */

  "quickbooks-books-ownership": {
    title: "What else records this revenue",
    summary:
      "If a bank feed rule, Stripe's own QuickBooks app, another tool or your bookkeeper already puts flight revenue into QuickBooks, AerScheduler posting it too counts every payment twice. QuickBooks can't tell which tool made an entry, so this is asked, not detected.",
    href: "billing/send-paid-invoices-to-quickbooks#what-setup-asks",
  },
  "quickbooks-start-date": {
    title: "QuickBooks start date",
    summary:
      "Invoices paid on or after this day post, and nothing before it ever does. Pick today to start fresh, or an earlier day to bring history in after seeing exactly what would post.",
    href: "billing/send-paid-invoices-to-quickbooks#what-setup-asks",
  },
  "quickbooks-needs-attention": {
    title: "When an invoice can't post to QuickBooks",
    summary:
      "An invoice that needs a person lands under Needs attention with a sentence saying what to fix. Retry once it's fixed, or mark it Handled once you've dealt with it in QuickBooks yourself.",
    href: "billing/send-paid-invoices-to-quickbooks#when-something-cant-post",
  },
  "invoice-sales-tax": {
    title: "Sales tax on a line",
    summary:
      "Each line is taxed by your organization's rule for what it is: in most states parts are taxed and labor listed separately is not. Untick or tick a line when it is the exception, like a warranty part.",
    href: "billing/charge-sales-tax",
  },
  "sales-tax-settings": {
    title: "Sales tax",
    summary:
      "Add your rate, then say which kinds of line it applies to; those lines are ticked Taxable for you. Flight bills from close-out are never taxed.",
    href: "billing/charge-sales-tax",
  },
  "tax-exempt": {
    title: "Tax exempt",
    summary:
      "Bills you raise by hand for this customer carry no sales tax and print the reason. Keep their certificate on file: the state holds your organization responsible for it.",
    href: "billing/charge-sales-tax",
  },
  "service-fee": {
    title: "Service fee",
    summary:
      "Your own surcharge, not AerScheduler's and not Stripe's, added as a line on every invoice you raise. A booking split between three people carries it three times, once on each person's invoice.",
    href: "billing/turn-on-invoicing-and-card-payments",
  },
  "billing-currency": {
    title: "Billing currency",
    summary:
      "Every price, invoice and balance in your organization is in this one currency. Only the owner can change it, and only before anyone has been billed.",
    href: "billing/choose-your-billing-currency",
  },
  "how-members-pay": {
    title: "How members pay",
    summary:
      "Invoice each booking (flights, sims, ground, and fees) or use an account ledger balance. Guests always get a pay-this-visit invoice. Only the organization owner can change this.",
    href: "billing/choose-invoice-or-account-ledger",
  },
  "ledger-topup-card-fee": {
    title: "Card fee on account top-ups",
    summary:
      "Optional percent and/or flat fee when members add funds by card. They pay a little more and still get the credit they asked for. Desk cash and check are credited in full.",
    href: "billing/set-a-card-fee-on-account-top-ups",
  },
  "prepaid-blocks": {
    title: "Prepaid blocks",
    summary:
      "Sell credit up front with a bonus, for example pay 1,700 and get 1,800. Members buy blocks from Add funds and the desk can sell one too; the bonus is never refundable.",
    href: "billing/sell-prepaid-blocks",
  },
  "post-to-ledger": {
    title: "Post to ledger",
    summary:
      "With Account ledger on, a member flight posts a balance charge instead of a Stripe invoice. Guests still get a pay-this-visit invoice. Retrying after a live charge does nothing.",
    href: "billing/charge-a-flight-to-the-account-ledger",
  },
  "ledger-accounts": {
    title: "Account balances",
    summary:
      "Who has credit and who owes, for the whole organization. Click a row to open that member's ledger. Guest invoices stay on the Invoices tab. Age and export live under Reports → Accounts receivable.",
    href: "billing/review-account-balances-and-who-owes",
  },
  "account-ledger": {
    title: "Account ledger",
    summary:
      "Running balance for this member. Posted by is who put the row on; click a row to open the detail panel.",
    href: "billing/manage-a-member-account-ledger",
  },
  "ledger-receipt": {
    title: "Receipt",
    summary:
      "Printable line items for a live flight charge, fee, or desk charge. Reversed charges and top-ups have no receipt here.",
    href: "billing/manage-a-member-account-ledger#receipts",
  },
  "reassign-flight-charge": {
    title: "Reassign flight charge",
    summary:
      "Moves a live flight charge to another member by reversing the original and posting a new one. Admins only. Fees and desk charges cannot be reassigned.",
    href: "billing/manage-a-member-account-ledger#reassign-a-flight-charge",
  },
  "ledger-statement": {
    title: "Account statement",
    summary:
      "Pick a date range to see opening balance, every entry with a running total, and closing. Print or email it. This is not a Stripe invoice and does not go to QuickBooks.",
    href: "billing/manage-a-member-account-ledger#statements",
  },
  "ledger-booking-gates": {
    title: "Minimum credit and max owing",
    summary:
      "When the organization uses an account ledger, you can require prepaid credit before self-book, or stop members who already owe more than a cap. A shared flight checks every billed seat. Owners, admins, and dispatchers still book on someone's behalf. Invoice-mode organizations ignore these.",
    href: "scheduling/booking-rules-and-settings#account-ledger-booking-gates",
  },
  "ledger-dispatch-gates": {
    title: "Minimum credit and max owing at dispatch",
    summary:
      "Same idea as the self-book gates, checked when someone ramps out. Leave them blank and booking rules are not re-applied at dispatch. Owners, admins, and dispatchers still override. Invoice-mode organizations ignore these.",
    href: "scheduling/booking-rules-and-settings#account-ledger-dispatch-gates",
  },
  "ledger-auto-refill": {
    title: "Auto-refill",
    summary:
      "Charges the default card on a schedule: when the balance drops under a floor, to pay what they owe, or a fixed amount even at zero. Daily or monthly. Three failed charges pause it; the card is not deleted.",
    href: "billing/manage-a-member-account-ledger#auto-refill",
  },
  "ledger-late-fees": {
    title: "Late fees",
    summary:
      "Once a month, members who have stayed owing past the grace period get a fee posted to the ledger. Percent of the amount owing, plus an optional flat amount. Ledger mode only.",
    href: "billing/manage-a-member-account-ledger#late-fees",
  },
  "ledger-refund": {
    title: "Refund",
    summary:
      "Original card can only return what is still unused on the charge you pick, even if the account is higher; refund each charge separately, or use check/cash for the full balance. Card fees stay charged.",
    href: "billing/manage-a-member-account-ledger#refund",
  },
  "overnight-minimum": {
    title: "Overnight minimum",
    summary:
      "Counted in nights away, not days, so a booking back the same day is never affected. It applies to the whole booking, so two people sharing a trip owe one minimum between them.",
    href: "billing/charge-a-minimum-for-overnight-trips",
  },
  "unpaid-invoice-grounding": {
    title: "Grounding for unpaid invoices",
    summary:
      "A count of unpaid invoices, not days late and not the amount owed. A member at or over this number cannot book an aircraft until they pay, and ground school, simulators and rooms are never blocked.",
    href: "billing/chase-unpaid-invoices",
  },
  "zero-charge-closeout": {
    title: "Complete (no charge)",
    summary:
      "Administratively close out a zero-time or zero-charge reservation without waiting for pilot PIN sign-offs. Only staff can use it, and no invoice or ledger charge is created.",
    href: "billing/zero-charge-closeout",
  },
  "cost-splitting": {
    title: "Cost splitting",
    summary:
      "One rule per booking type decides how the aircraft time and the instruction divide between the people on board, and each of them then gets their own invoice. Each pays in full is not a split: everybody is charged the whole amount.",
    href: "billing/set-up-cost-splitting",
  },
  "who-pays-what": {
    title: "Who pays what",
    summary:
      "Fill in whichever fields your organization's splitting rule uses: a Hobbs reading each when everyone pays their own time, shares when the split is set, nothing at all for an even split. Anything else is kept as a record of the flight but is not billed.",
    href: "billing/who-pays-what-at-close-out",
  },
  "rate-basis": {
    title: "Wet and dry rates",
    summary:
      "Wet includes fuel and dry does not, and AerScheduler never adds fuel to an invoice either way. On a dry rate, bill the fuel separately on a manual invoice.",
    href: "billing/set-aircraft-and-instruction-rates",
  },
  "mark-an-invoice-paid": {
    title: "Marking an invoice paid",
    summary:
      "Record how it was paid and the day the money arrived. The person billed is emailed a receipt saying so; your note stays with you.",
    href: "billing/mark-an-invoice-paid-void-or-refund-it",
  },
  "void-an-invoice": {
    title: "Voiding an invoice",
    summary:
      "Voiding is not a refund, and an invoice that has already been paid cannot be voided. Refunds are done in your own Stripe dashboard, and they do not change anything here.",
    href: "billing/mark-an-invoice-paid-void-or-refund-it",
  },
  autopay: {
    title: "Autopay",
    summary:
      "Autopay charges invoices raised from your flights to your default card. Invoices your organization types up by hand are always sent for you to pay, and autopay switches off if your default card is removed.",
    href: "billing/pay-an-invoice-and-save-a-card",
  },
  "membership-dues": {
    title: "Plans and dues",
    summary:
      "A plan is what belonging costs: a join fee, recurring dues, and what the tier gets in return. Prices only apply to people who join after you change them, so existing members keep the price they joined at.",
    href: "billing/set-up-membership-dues",
  },

  /* ── Scheduling and dispatch ──────────────────────────────────────────── */

  "reservation-type": {
    title: "Reservation type",
    summary:
      "The type decides what resource is booked, who may be on it, how many, and who gets the invoice. Dual is an instructor with a student, solo is one pilot alone, and a shared flight is two or more pilots with no instructor.",
    href: "scheduling/reservation-types",
  },
  "schedule-colors": {
    title: "Schedule colors",
    summary:
      "Pick the color each reservation type has on the schedule. It applies to everyone in the organization, on the web and in the app. Colors must be dark enough to read on white.",
    href: "scheduling/schedule-colors",
  },
  "video-call": {
    title: "Video call",
    summary:
      "Hold a ground lesson over Google Meet or Zoom, made on your own connected account. With a call the room is optional, and everyone on the booking gets a Join link, in the app and in their calendar.",
    href: "scheduling/remote-ground-lessons",
  },
  "available-times": {
    title: "Available times",
    summary:
      "Only times when the resource and everyone assigned are all free are offered. Adding another person shortens the list, so removing somebody or trying another aircraft or date usually opens more slots.",
    href: "scheduling/book-a-reservation",
  },
  "repeat-booking": {
    title: "Repeating bookings",
    summary:
      "A repeat creates a real, separate booking for every date, so each one is ramped, reviewed and invoiced on its own. If any single date conflicts, none of them are booked.",
    href: "scheduling/set-up-a-repeating-booking",
  },
  "airworthiness-notice": {
    title: "Airworthiness",
    summary:
      "This is what the aircraft's record says right now, and it does not block the booking. Open squawks are a warning, and only a grounded aircraft is refused.",
    href: "scheduling/why-was-my-booking-refused",
  },
  "confirmation-pin": {
    title: "Confirmation PIN",
    summary:
      "Your four character PIN is your signature on the flight record, and it cannot be undone. Every pilot on the booking has to enter theirs before the invoice is raised.",
    href: "scheduling/sign-off-with-your-pin",
  },
  "incomplete-flight-grounding": {
    title: "Grounding for incomplete flights",
    summary:
      "Automatically grounds students and renters who have a flight awaiting close-out or sign-off, and removes the restriction once completed. Instructors and manual groundings are never affected.",
    href: "scheduling/auto-ground-incomplete-flights",
  },
  "instruction-time": {
    title: "Instruction time",
    summary:
      "Ground instruction time in hours, billed at the instructor rate. On a lesson with no aircraft it is the only figure recorded, so it is required there.",
    href: "scheduling/close-out-a-ground-lesson",
  },
  "cancellation-reason": {
    title: "Reason type",
    summary:
      "Pick the closest one, because the cancellation report counts these and consistent answers are what make it useful. A no-show is recorded by cancelling with the No-show reason after the start time.",
    href: "scheduling/cancel-a-reservation",
  },
  "standby-for-booking": {
    title: "Stand by",
    summary:
      "Join standby on this booking if you want it when it opens. You get a time-limited offer to accept, not an automatic rebook. Standing preferences for days and types live under Profile → Standby.",
    href: "scheduling/standby-and-slot-offers",
  },
  "standing-preferences": {
    title: "Standing preferences",
    summary:
      "Days, times, reservation types, aircraft, and instructors you want. Pick at least one day and leave the rest blank to mean any. When the organization requires checkouts, aircraft are limited to what you are approved on. Matching openings become time-limited offers.",
    href: "scheduling/standby-and-slot-offers",
  },
  "suggested-slots": {
    title: "Suggested slots",
    summary:
      "When nobody on standby can take a cancelled slot, it can be suggested to up to three members whose flying fits it best (same aircraft, instructor, weekday and time), and the first to accept books it. At most 3 a week, paused for 30 days after you pass on 3 in a row. Turning this off does not affect slots you stand by for yourself.",
    href: "scheduling/standby-and-slot-offers#suggested-slots",
  },
  "slot-offers": {
    title: "Offers",
    summary:
      "When a time you asked for opens, everyone who asked is told at once and the first to book it gets it. Nothing is held, and it stays bookable until 30 minutes before the slot. If your bookings need approval, booking it sends a request. Organizations set quiet hours, decline cooldown and whether to suggest slots to members who didn't ask under Booking preferences.",
    href: "scheduling/standby-and-slot-offers",
  },
  "slot-offer-quiet-hours": {
    title: "Quiet hours",
    summary:
      "During this local window, cancel recovery waits before telling anyone, so a late-night cancel does not wake people up. Uses the airport time zone, then the organization zone. Desk offers still go out immediately.",
    href: "scheduling/standby-and-slot-offers#quiet-hours",
  },
  "slot-offer-decline-cooldown": {
    title: "Decline cooldown",
    summary:
      "After someone declines or lets an offer expire, they are not offered another overlapping window on that same aircraft for this long. It is not limited to one cancelled booking.",
    href: "scheduling/standby-and-slot-offers#decline-cooldown",
  },
  "slot-offer-max-pending-per-member": {
    title: "Max pending offers per person",
    summary:
      "Limits how many open desk offers and suggestions one member can have at once (default 2), so one inbox does not fill up. Slots a member asked for are not counted.",
    href: "scheduling/standby-and-slot-offers#max-pending-offers-per-person",
  },
  "slot-offer-ai-scanner": {
    title: "Fill idle time automatically",
    summary:
      "AerScheduler AI watches flying-day open aircraft time that matches standing preferences and sends offers. Off by default. Respects gap cooldown and a daily offer budget. Nobody is booked until they accept.",
    href: "scheduling/standby-and-slot-offers#fill-idle-time-automatically",
  },
  "slot-offer-scanner-min-gap": {
    title: "Minimum idle gap",
    summary:
      "AerScheduler AI ignores free scraps shorter than this. Shorter windows stay open for walk-up bookings.",
    href: "scheduling/standby-and-slot-offers#minimum-idle-gap--look-ahead", // em-dash-ok: MDX heading anchor
  },
  "slot-offer-scanner-horizon": {
    title: "Look-ahead window",
    summary:
      "How many days ahead AerScheduler AI looks for matching idle aircraft time.",
    href: "scheduling/standby-and-slot-offers#minimum-idle-gap--look-ahead", // em-dash-ok: MDX heading anchor
  },
  "slot-offer-scanner-max-day": {
    title: "Max AI offers per day",
    summary:
      "Caps how many new AerScheduler AI offers the organization can create in a local day, so reserved windows and notifications stay bounded.",
    href: "scheduling/standby-and-slot-offers#max-ai-offers-per-day",
  },
  "pending-slot-offers": {
    title: "Pending offers",
    summary:
      "Offers made before 14 October 2026 that still hold time on the schedule, shown as dashed blocks on the day and week boards. Offers no longer hold anything, so this list empties as those end. Withdraw frees the window so it can be booked by hand. Instructors see and can withdraw the offers holding their own time.",
    href: "scheduling/standby-and-slot-offers#offers-that-still-hold-time",
  },
  "aircraft-category-class": {
    title: "Category and class",
    summary:
      "What the aircraft is, in the same words a certificate uses. Pick the category first and the class narrows to the ones that belong to it. A glider or a powered lift has no class rating, so that field switches off.",
    href: "getting-started/aircraft-categories-and-meters",
  },
  "aircraft-meters": {
    title: "Meters",
    summary:
      "Which meters this aircraft has. Hours for billing come from the difference between two readings, so an aircraft set to None is not invoiced automatically and you raise those invoices by hand. Booking, ramp-out and ramp-in all work normally.",
    href: "getting-started/aircraft-categories-and-meters#meters",
  },
  "flying-day-hours": {
    title: "Flying day",
    summary:
      "The local hours when aircraft can be booked on a normal day. Same-day bookings must start and finish inside this window. Multi-day trips skip it. An aircraft can override the organization default on its edit screen.",
    href: "scheduling/booking-rules-and-settings#flying-day",
  },
  "multi-day-bookings": {
    title: "Multi-day bookings",
    summary:
      "A trip's bill depends on how many nights it spans, and nights can only be counted in the airport's own time zone. Set a time zone first, or two people booking the same trip would be billed differently.",
    href: "scheduling/overnight-and-multi-day-trips",
  },
  "approved-resources": {
    title: "Approved resources",
    summary:
      "With this on, a student or renter booking themselves is refused any aircraft or simulator they aren't checked out on. Instructors, admins and dispatchers are never held to the list. Approve people from the aircraft or from their profile. This is not people groups.",
    href: "scheduling/booking-rules-and-settings",
  },
  "approve-members": {
    title: "Approve someone on an aircraft",
    summary:
      "Flip the switch on the aircraft (Approve members) or on their profile under Compliance, Approved aircraft. Students and renters both appear. Instructors are never held to the list. People groups are for currency rules, not checkouts.",
    href: "getting-started/approve-a-member-on-an-aircraft",
  },
  "booking-policy-rules": {
    title: "Booking and cancellation rules",
    summary:
      "Opt-in shared calendar rules: cancel/edit lock, late-cancel fee, max upcoming bookings, max reservation length, minimum notice, booking horizon, start time interval, fixed duration, buffers before and after, and (ledger mode) minimum credit or max owing to self-book. Shared means they apply to every booking on the schedule. Front desk staff can still create a walk-up inside the notice or horizon window. Off by default, and members see a clear reason when a rule refuses them. Currency checks at book stay always on under Compliance.",
    href: "scheduling/booking-rules-and-settings#booking-and-cancellation-rules",
  },
  "booking-approval-required": {
    title: "Booking approval required",
    summary:
      "Members with these roles or in these groups submit a request instead of booking instantly. Staff approve from Calendar → Booking requests; approval creates the reservation. Desk scheduling is unchanged.",
    href: "scheduling/booking-approval-requests",
  },
  "pending-booking-requests": {
    title: "Booking requests",
    summary:
      "Pending requests waiting for a desk decision, from members who need approval and from guests who used a public booking link. Approve to book the slot, or decline to close it. Approved public guests can be invited as a student or renter.",
    href: "scheduling/booking-approval-requests#approve-or-decline-front-desk",
  },
  "public-booking-links": {
    title: "Public booking links",
    summary:
      "A shareable page for guests who do not have an account. They pick a day and start time, confirm by email, and you approve from Calendar → Booking requests. Members still book with Solo, Dual, Ground and the rest. This does not replace reservation types.",
    href: "scheduling/public-booking-requests",
  },
  "booking-offerings": {
    title: "Booking links",
    summary:
      "Public pages for discovery flights and other guest requests. Every organization starts with a Discovery flight. Active rows get a public link once you turn on Allow public requests under Settings → Booking links.",
    href: "scheduling/public-booking-requests",
  },
  "collection-style": {
    title: "How this booking is billed",
    summary:
      "Bill after the flight prices Hobbs at close-out. Charge a package price when booked emails a Stripe invoice when the reservation is created. If they already paid by check or cash, record it on the booking. If the invoice never went out, send it from there too. Close-out records Hobbs and does not bill the hop a second time.",
    href: "billing/charge-a-package-price-when-booked",
  },
  "public-booking-branding": {
    title: "Guest page look",
    summary:
      "Accent, light or dark, density, and corners on the public /book page. There is no custom CSS. The organization logo is already the header mark.",
    href: "scheduling/public-booking-requests",
  },
  "public-booking-embed-hosts": {
    title: "Websites that may embed",
    summary:
      "Leave this empty to keep the share link only. Add your site host, one per line, before you paste an iframe. www and the bare domain are different sites: list both if both serve your pages. Other domains cannot show the page until they are listed. AerScheduler can still open the link in its own tab.",
    href: "scheduling/public-booking-requests",
  },
  "calendar-visibility": {
    title: "Calendar visibility",
    summary:
      "These dropdowns are for people picking a time on a public page or offering, not the staff Calendar. Owners, admins, and dispatchers always see the full board.",
    href: "scheduling/calendar-visibility",
  },
  "calendar-visibility-guests": {
    title: "Guests (public booking)",
    summary:
      "People with no account on a public /book link. Open slots only is the usual choice: they see times they can request, not who is already flying.",
    href: "scheduling/calendar-visibility",
  },
  "calendar-visibility-students": {
    title: "Students",
    summary:
      "Signed-in members with the student role, when they pick times on an offering. This does not change what they see on Calendar.",
    href: "scheduling/calendar-visibility",
  },
  "calendar-visibility-renters": {
    title: "Renters",
    summary:
      "Signed-in members with the renter role, when they pick times on an offering. This does not change what they see on Calendar.",
    href: "scheduling/calendar-visibility",
  },
  "calendar-visibility-instructors": {
    title: "Instructors",
    summary:
      "Signed-in members with the instructor role, when they pick times on an offering. This does not change what they see on Calendar.",
    href: "scheduling/calendar-visibility",
  },
  "calendar-visibility-members": {
    title: "Other members",
    summary:
      "Signed-in people who are not student, renter, or instructor. Desk staff are never in this list: they always see the full board.",
    href: "scheduling/calendar-visibility",
  },
  "calendar-visibility-levels": {
    title: "What each option means",
    summary:
      "Open slots only lists times they can book. The other options add anonymous busy times, their own flights by name, or the full schedule (including tails when the offering lets them pick an aircraft).",
    href: "scheduling/calendar-visibility",
  },
  "what-you-can-book": {
    title: "What you can book",
    summary:
      "You only see the kinds of booking your roles allow, so an account with no flying role has nothing to offer. Ask an admin to add student, renter, instructor or technician to you under People.",
    href: "scheduling/who-can-do-what-on-the-schedule",
    linkLabel: "Who can book what",
  },

  /* ── Organization ─────────────────────────────────────────────────────── */

  "member-documents": {
    title: "Documents",
    summary:
      "Your organization sets the types (medical, certificate, renter agreement). Upload your own from You, Documents, or an admin can file one on your People record.",
    href: "getting-started/member-documents",
    linkLabel: "How documents work",
  },
  "add-an-aircraft": {
    title: "Aircraft",
    summary:
      "Add a tail from Aircraft, with its meters and category. Until one is on the list there is nothing to book, inspect, or check people out on.",
    href: "getting-started/add-an-aircraft",
    linkLabel: "How to add an aircraft",
  },
  "run-a-work-order": {
    title: "Work orders",
    summary:
      "One work order per job on an aircraft: who pays, what the owner asked for, when it is promised back, and where it stands. Only owners, admins and technicians can see them.",
    href: "maintenance/run-a-work-order",
    linkLabel: "Running a work order",
  },
  "work-order-items": {
    title: "The work on a job",
    summary:
      "Add what the owner asked for and what you found, and record what the owner said on the phone. An item tied to an inspection or a squawk is done when that is signed off or resolved, here or on the phone.",
    href: "maintenance/run-a-work-order#the-work-on-the-job",
    linkLabel: "The work on a job",
  },
  "work-order-invoice": {
    title: "Preview a work order invoice",
    summary: "Review charges, tax and fees before connecting Stripe or adding an owner email. Only raising the invoice sends it.",
    href: "maintenance/run-a-work-order#raise-the-invoice",
    linkLabel: "Preview and send an invoice",
  },
  "work-order-lines": {
    title: "Work and charges",
    summary:
      "What the owner asked for and what you found, each with the labor and parts done for it underneath. Labor is hours at the shop rate; a part is its cost plus your markup. An admin raises the invoice from these lines, then they are frozen until the invoice is voided.",
    href: "maintenance/run-a-work-order#the-work-on-the-job",
    linkLabel: "The work, labor and parts",
  },
  "work-order-rates": {
    title: "Rates for a customer or a job",
    summary:
      "A customer's own labor rate and markups (staff at cost, an agreed rate) price every new line on jobs billed to them, and a job can set its own. Blank follows the level above: the job, then the customer, then the shop.",
    href: "maintenance/run-a-work-order#rates-for-a-customer-or-a-job",
    linkLabel: "Rates for a customer or a job",
  },
  "saved-parts": {
    title: "Saved parts",
    summary:
      "Parts, supplies and fees the shop uses often, picked onto a job instead of typed. A saved cost is marked up by the job's own markup. Changing one never changes a line already on a job.",
    href: "maintenance/save-parts-you-use-often",
    linkLabel: "Save parts you use often",
  },
  "shop-rates": {
    title: "Shop rates",
    summary: "The labor rate and markups that price new work order lines. Changing them never changes a line already on a job.",
    href: "maintenance/run-a-work-order#shop-rates",
    linkLabel: "Shop rates",
  },
  "shop-labor-rate": {
    title: "Labor rate per hour",
    summary:
      "Every new labor line on a work order starts at this rate, times the hours entered. Technicians log their hours at it and cannot change it; an admin can change the rate on one line. Until it is set, only an admin can enter labor.",
    href: "maintenance/run-a-work-order#labor-and-parts",
    linkLabel: "Labor and parts",
  },
  "shop-parts-markup": {
    title: "Markup on parts",
    summary:
      "A part is billed at what the shop paid plus this percentage: 15 bills a part that cost 100.00 at 115.00. An admin can type a different price on one line. The owner sees only the price, never your cost or markup.",
    href: "maintenance/run-a-work-order#labor-and-parts",
    linkLabel: "Labor and parts",
  },
  "shop-outside-markup": {
    title: "Markup on outside work",
    summary:
      "For work you send out, like a propeller overhaul or a radio repair: billed at what the vendor charged you plus this percentage. An admin can type a different price on one line.",
    href: "maintenance/run-a-work-order#labor-and-parts",
    linkLabel: "Labor and parts",
  },
  "work-on-a-customers-aircraft": {
    title: "Customer aircraft",
    summary:
      "An aeroplane somebody else owns, in your shop. It keeps its own inspections and history, it can never be booked to fly, and it is not counted on your plan.",
    href: "maintenance/work-on-a-customers-aircraft",
    linkLabel: "Working on a customer's aircraft",
  },
  "customer-aircraft-owners": {
    title: "Owners",
    summary:
      "The owner marked Billed is who this aircraft's work is invoiced to. AerScheduler never messages them and they cannot sign in; if they later sign up with the email and name you recorded, the record becomes theirs.",
    href: "maintenance/work-on-a-customers-aircraft#add-another-owner",
    linkLabel: "Adding and billing an owner",
  },
  "add-a-simulator-or-classroom": {
    title: "Simulators and rooms",
    summary:
      "Simulators and ground-school rooms live under Facilities, and each one is based at a location. Add the airport first if you have not already.",
    href: "getting-started/add-a-simulator-or-classroom",
    linkLabel: "How to add a simulator or room",
  },
  "location-airport": {
    title: "Airport identifier",
    summary:
      "Pick the field from the list so we store its identifier (KAPA). Weather then comes from that airport, not a nearby reporter. Typing a private strip by hand is fine; that site has no weather unless you later pick it from the list.",
    href: "scheduling/airport-time-and-time-zones",
  },
  "invite-people": {
    title: "Invite people",
    summary:
      "An invite email lets someone join this organization with the roles you pick. Until they accept they are not on the roster and cannot book.",
    href: "getting-started/invite-people",
    linkLabel: "How inviting works",
  },
  "join-a-school": {
    title: "Join an organization",
    summary:
      "Ask an admin for the organization code, then join from the join page. You can belong to more than one organization and switch between them from the sidebar.",
    href: "getting-started/join-a-school",
    linkLabel: "How to join an organization",
  },
  "book-a-reservation": {
    title: "Book a reservation",
    summary:
      "Pick the type, the aircraft or room, who is on it, and a time when everyone is free. The board and You, Book both create a real reservation.",
    href: "scheduling/book-a-reservation",
    linkLabel: "How to book",
  },
  "how-billing-works": {
    title: "Billing",
    summary:
      "A flight invoices itself at close-out, or posts to the member's account ledger if that is how the organization bills. Manual invoices cover everything else.",
    href: "billing/how-billing-works",
    linkLabel: "How billing works",
  },
  "how-reporting-works": {
    title: "Reports",
    summary:
      "Each report is a saved question over a date range. What you can open depends on your roles, so a dispatcher and an owner do not see the same catalog.",
    href: "reports/how-reporting-works",
    linkLabel: "How reports work",
  },
  "email-a-report": {
    title: "Scheduled reports",
    summary:
      "Save a view, then use the clock beside it to email that exact report on a cadence. The dates it was saved with travel with it, so reset them if you want this month.",
    href: "reports/email-a-report-on-a-schedule",
  },
  "check-your-currency": {
    title: "Currencies",
    summary:
      "These are the medicals, flight reviews and checkouts your organization tracks for you. A lapsed one can stop you booking until it is signed off again.",
    href: "scheduling/check-your-currency-status",
    linkLabel: "How currency status works",
  },
  "my-training": {
    title: "My training",
    summary:
      "Your lessons, hours and endorsements for the course you are enrolled on. Hours appear when a lesson is graded and signed, not when the flight is booked.",
    href: "training/my-training-for-students",
    linkLabel: "How my training works",
  },
  "build-a-syllabus": {
    title: "Syllabus",
    summary:
      "A syllabus is stages of lessons, with the hour requirements a student has to build up. Start from a built-in Private Pilot course if you do not want to write one from scratch.",
    href: "training/build-a-syllabus",
    linkLabel: "How to build a syllabus",
  },
  "hide-announcement": {
    title: "Got it",
    summary:
      "Hides this notice from your Home. It stays on this page until an admin deletes it or it expires. Other members still see it until they tap Got it themselves.",
    href: "getting-started/post-an-announcement",
  },
  "delete-organization": {
    title: "Delete this organization",
    summary:
      "This schedules permanent deletion in 30 days. The organization keeps working until then, and any admin or owner can cancel from this page. Every admin and owner is emailed when the countdown starts.",
    href: "getting-started/delete-your-school",
  },

  /* ── Maintenance ──────────────────────────────────────────────────────── */

  "go-no-go-board": {
    title: "Go / No-Go",
    summary:
      "This board collects grounded aircraft and members in one place. Open an item to review the reason and use its full Aircraft or People page for the next action.",
    href: "maintenance/use-the-go-no-go-board",
  },
  "currency-rule-details": {
    title: "Currency rule details",
    summary:
      "This page shows who the rule covers, who needs attention, and which required documents are attached or missing. Sign off here when the rule allows it, or open the member to review their evidence.",
    href: "scheduling/manage-a-currency-rule",
  },
  "squawk-grounding": {
    title: "Grounding on a squawk",
    summary:
      "This records the reporter's judgement that the aircraft should not fly, and it does not take the tail off the line. To stop it being booked, an admin has to ground the aircraft from its own page.",
    href: "maintenance/report-a-squawk",
  },
  "squawk-notes": {
    title: "Notes on a squawk",
    summary:
      "Record what is happening without closing the squawk: part ordered, waiting on a hangar slot, ran it again and it did not repeat. You can attach photos or a PDF. Nobody can edit or delete a note afterwards, so correct a mistake by adding another.",
    href: "maintenance/add-a-note-to-a-squawk",
  },
  "squawk-attach": {
    title: "Photos and PDFs on a squawk",
    summary:
      "Attach up to five photos or PDFs when you report a squawk, or on a note. They stay with the thread and cannot be deleted afterwards.",
    href: "maintenance/report-a-squawk",
  },
  "aircraft-history": {
    title: "Maintenance history",
    summary:
      "Everything done to this aircraft, newest first: inspections signed off (one-time ones too), squawks resolved and work orders completed. Open a row for the full record. Work orders show only to owners, admins and technicians.",
    href: "maintenance/aircraft-history-and-invoices",
    linkLabel: "An aircraft's history and invoices",
  },
  "aircraft-invoices": {
    title: "Invoices for this aircraft",
    summary:
      "Every bill tied to this aircraft: the bookings that flew it and the shop's bills for work on it. Admins only. Open one to see it on Billing.",
    href: "maintenance/aircraft-history-and-invoices#invoices",
    linkLabel: "An aircraft's history and invoices",
  },
  "customer-files": {
    title: "A customer's files",
    summary:
      "Signed authorizations, insurance, letters. The shop's own unless you show one to the owner. What the owner adds from their account is always theirs to see, so it cannot be hidden from them.",
    href: "maintenance/work-on-a-customers-aircraft#files-on-a-customers-account",
    linkLabel: "Files on a customer's account",
  },
  "aircraft-papers": {
    title: "Aircraft papers",
    summary:
      "A copy of the airworthiness certificate and the registration, the current POH and weight and balance for this tail. Members who can book it can open the ones marked for bookers; staff can replace a stale file.",
    href: "maintenance/aircraft-papers",
  },
  "aircraft-ads": {
    title: "ADs for this aircraft",
    summary:
      "Airworthiness Directives that name this aircraft's airframe, engine or propeller. A match means read it, not that it applies: decide each one, and say why when it does not.",
    href: "maintenance/review-the-ads-for-an-aircraft",
  },  "fleet-ads": {
    title: "Fleet ADs",
    summary:
      "Every aircraft's Airworthiness Directives in one list: the ADs that name each one's airframe, engine or propeller, grouped by aircraft or by status. Open one to read it and decide it here, the same decision as on the aircraft.",
    href: "maintenance/airworthiness-directives-across-the-fleet",
  },
  "ad-library": {
    title: "AD library",
    summary:
      "Every Airworthiness Directive in the library, checked for new ones every hour. Search by AD number, maker, model or any word in it, and open one to read it laid out as published.",
    href: "maintenance/airworthiness-directives-across-the-fleet",
  },

  "aircraft-components": {
    title: "Life-limited components",
    summary:
      "A part with a limit (hours since new or overhaul, months, or both) and its time now, counted from the aircraft's tach. Each limit is tracked as an inspection, so it warns, reminds owners and grounds like the rest; record when the part comes off, do not delete it.",
    href: "maintenance/track-life-limited-components",
  },
  "inspection-last-done": {
    title: "When was it last done?",
    summary:
      "Leave this blank only if the work was just done, because the countdown otherwise starts today at the current meter. On an aircraft already partway through its interval, fill it in or the first reminder lands late.",
    href: "maintenance/set-when-an-inspection-was-last-done",
  },
  "inspection-grounds": {
    title: "Grounds the aircraft",
    summary:
      "When this inspection comes due the aircraft is grounded automatically and can only be booked for maintenance. Signing it off puts the aircraft back on the line by itself.",
    href: "maintenance/when-aerscheduler-grounds-an-aircraft",
  },
  "inspection-not-applicable": {
    title: "Not applicable",
    summary:
      "For an inspection this one aircraft does not need, like a VOR check on a VFR-only aircraft. It is never reminded about or grounds the aircraft, and it stays marked after a sign-off until you say it applies again.",
    href: "maintenance/mark-an-inspection-not-applicable",
  },
  "track-inspections": {
    title: "Inspections",
    summary:
      "An inspection is what an aircraft owes on a schedule: the annual, the 100 hour, the transponder check, an oil change. AerScheduler counts each one down on hours or days and warns you before it is due.",
    href: "maintenance/add-the-standard-airworthiness-inspections",
    linkLabel: "How inspection tracking works",
  },

  /* ── Airworthiness Directives ─────────────────────────────────────────── */

  "ad-tracking-mode": {
    title: "Find the ADs for our aircraft",
    summary:
      "Off by default. On, AerScheduler lists every AD in the library that names each aircraft's make and model, engine or propeller, alerts you when a new one is published, and keeps the AD status report. A person decides whether each one applies; AerScheduler never does.",
    href: "maintenance/choose-how-we-handle-airworthiness-directives",
  },
  "inspection-source": {
    title: "Where this comes from",
    summary:
      "An Airworthiness Directive is binding under 14 CFR Part 39; a Service Bulletin is the manufacturer's advice. Saying which one this is puts a badge on the inspection and makes the sign-off keep a permanent compliance record.",
    href: "maintenance/track-airworthiness-directives",
  },
  "ad-revision-date": {
    title: "Revision date",
    summary:
      "The effective date of the AD version you complied with, which is the field 14 CFR 91.417(a)(2)(v) actually asks for. The amendment number beside it is the one a mechanic reads off the document.",
    href: "maintenance/track-airworthiness-directives",
  },
  "compliance-record": {
    title: "Keep a compliance record",
    summary:
      "A permanent entry saying what was done, the meter readings and who certified it. It cannot be edited or deleted by anyone once signed, including us, and a correction is a later record. It does not replace your 14 CFR 43.9 logbook entry.",
    href: "maintenance/sign-off-an-inspection",
  },
  "compliance-meters": {
    title: "Meter readings at compliance",
    summary:
      "Both meters are captured whatever the inspection counted, so the record still reads correctly to somebody working off the other clock. Neither is time in service as 14 CFR 1.1 defines it, which is wheels-off to touchdown.",
    href: "maintenance/sign-off-an-inspection",
  },
  "calendar-interval-unit": {
    title: "Days, weeks or calendar months",
    summary:
      "A calendar month runs to the END of the month, so 14 CFR 91.409(a)'s 12 calendar months makes an annual signed in February good through the end of February the following year. Setting it as 365 days brings it due up to a month early. Weeks are simply seven days each.",
    href: "maintenance/add-your-own-inspection",
    linkLabel: "Days, weeks, or calendar months",
  },
  "one-off-at-hours": {
    title: "Due at an hour reading",
    summary:
      "A deadline on the meter rather than the calendar, for an AD that says to comply within the next so many hours. Enter the reading it comes due AT, not how many hours from now, and it does not come back once signed off.",
    href: "maintenance/track-airworthiness-directives",
  },
  "inspection-files": {
    title: "Files on an open inspection",
    summary:
      "Photos and PDFs sit on the open inspection until you sign off. If you keep a compliance record they copy onto it, then come off this cycle so they do not follow the next one.",
    href: "maintenance/sign-off-an-inspection",
  },
  "compliance-log-scope": {
    title: "The compliance log",
    summary:
      "Every inspection signed off here, newest first: evidence of what was done. Which ADs apply to each aircraft is in Maintenance > Fleet ADs and the AD status report.",
    href: "maintenance/track-airworthiness-directives",
  },
  "aircraft-serial-number": {
    title: "Serial number",
    summary:
      "On the data plate, not the tail number. It is what lets us tell whether an Airworthiness Directive applies to this aeroplane, because applicability is written against serial number ranges. Picking a US tail number from the lookup fills it in for you.",
    href: "maintenance/choose-how-we-handle-airworthiness-directives",
  },

  /* ── Reports ──────────────────────────────────────────────────────────── */

  "report-date-basis": {
    title: "Which date the range applies to",
    summary:
      "Every report states the date its window is measured on. Revenue counts an invoice on the day it was raised and Payments received counts it on the day it was paid, so the same window gives two different totals and both are right.",
    href: "reports/date-ranges-and-time-zones",
  },
  "saved-view-dates": {
    title: "Saved views",
    summary:
      "A saved view remembers the filters, grouping, columns and sort that were on screen, plus the exact dates it was saved over rather than the words Last 30 days. Reset the date range if you want this month's numbers.",
    href: "reports/save-a-report-view",
  },
  "audit-who": {
    title: "Who",
    summary:
      "AerScheduler in this column means the system did it: a scheduled job, a payment webhook, or an invoice raised by a close-out. It is not a missing name.",
    href: "reports/audit-log",
  },

  /* ── Profile / calendars ──────────────────────────────────────────────── */

  "notification-preferences": {
    title: "Notification channels",
    summary:
      "Email, push, and SMS share the same categories, and each channel has its own master switch. SMS needs a verified US mobile first and is included in your plan. Reply STOP on any AerScheduler text to opt out.",
    href: "getting-started/notifications-and-emails",
  },
  messages: {
    title: "Messages",
    summary:
      "Message anyone in your organization one to one, start a group, or talk on a booking. Type @ to point at a person, an aircraft, a booking or a work order; each reader sees only what they are allowed to open.",
    href: "getting-started/messages",
  },
  "appearance-theme": {
    title: "Appearance",
    summary:
      "Light and Dark stay fixed on this device. System follows this device's appearance setting and changes with it.",
    href: "getting-started/your-profile-and-time-zone#appearance",
  },
  "personal-calendar-sync": {
    title: "Personal calendars",
    summary:
      "Google gets a live push to your primary calendar. Apple Calendar and Outlook subscribe with a private link. Both are one-way from AerScheduler; regenerate the link if it ever leaks.",
    href: "scheduling/sync-your-personal-calendar",
  },
  "own-an-airplane": {
    title: "I own an airplane",
    summary:
      "This path is for a tail you already have. You become owner, admin and renter, not a student, and the hourly rate can stay at zero.",
    href: "getting-started/set-up-a-privately-owned-airplane",
  },
  "aircraft-expenses": {
    title: "Aircraft expenses",
    summary:
      "Record fuel, hangar, insurance, annuals and repairs per tail to see fixed vs. variable cost per flight hour, equal partner shares, and per-tail profit. Hidden from students and renters.",
    href: "billing/track-aircraft-expenses",
  },
  "paper-expiry": {
    title: "Expiration date",
    summary:
      "Optional renewal date for FAA registration or annual insurance policies. Papers due within 30 days show Expiring soon; past-due papers show Expired.",
    href: "maintenance/aircraft-papers#expiration-dates-on-aircraft-papers",
  },
  "compliance-export": {
    title: "AC 120-78B compliance export",
    summary:
      "Every signed compliance record stores a tamper-evident SHA-256 digest and mechanic certificate details. Export CSV or print a 14 CFR 91.417 maintenance binder anytime for FAA inspections or independent backups.",
    href: "maintenance/sign-off-an-inspection#keeping-a-compliance-record-faa-ac-120-78b",
  },
} satisfies Record<string, DocsTopic>;

export type DocsTopicKey = keyof typeof DOCS_TOPICS;

export function docsUrl(href: string): string {
  return `${DOCS_BASE_URL}/${href.replace(/^\//, "")}`;
}
