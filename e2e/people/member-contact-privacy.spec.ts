import { test, expect, type APIRequestContext } from "@playwright/test";
import { ACCOUNTS, TEST_PASSWORD, apiProxyTarget } from "../helpers/env";

/**
 * OTHER MEMBERS' EMAILS AND GROUNDING REASONS ARE FOR STAFF (Tony, 2026-12-08).
 *
 * A caller who is only a student and/or renter sees their own email and grounding reason, and a
 * student also sees the emails of the instructors assigned to them; everyone else's come back
 * null. Staff (owner, admin, dispatcher, instructor, technician) see what they always did.
 * Server: server/src/utils/memberContactPrivacy.ts. Asserted on the API the console reads.
 *
 * Serial and self-restoring: it may assign the test student to the test instructor, and
 * undoes that if it did.
 */
test.describe.configure({ mode: "serial" });

const base = () => apiProxyTarget().replace(/\/$/, "");

type Row = { id: number; groundedReason?: string | null; user?: { email?: string | null } | null; studentRole?: { id: number } | null; instructorRole?: { id: number } | null };

async function tokenFor(request: APIRequestContext, email: string) {
  const res = await request.post(`${base()}/auth/`, { data: { email, password: TEST_PASSWORD } });
  expect(res.ok(), `auth ${email}`).toBeTruthy();
  return { Authorization: `Bearer ${(await res.json()).auth.accessToken as string}` };
}

async function roster(request: APIRequestContext, headers: Record<string, string>, q?: string): Promise<Row[]> {
  const res = await request.get(`${base()}/orgUsers${q ? `?q=${encodeURIComponent(q)}` : ""}`, { headers });
  expect(res.status()).toBe(200);
  return (await res.json()).data as Row[];
}

const emailsIn = (body: unknown) => [...JSON.stringify(body).matchAll(/"email":"([^"]+)"/g)].map((m) => m[1].toLowerCase());

let owner: Record<string, string>;
let studentRow: Row;
let instructorRow: Row;
let assignedHere = false;

test.beforeAll(async ({ request }) => {
  owner = await tokenFor(request, ACCOUNTS.owner);
  const rows = await roster(request, owner);
  studentRow = rows.find((r) => r.user?.email?.toLowerCase() === ACCOUNTS.student)!;
  instructorRow = rows.find((r) => r.user?.email?.toLowerCase() === ACCOUNTS.instructor)!;
  expect(studentRow?.studentRole?.id, "test student has a student role").toBeTruthy();
  expect(instructorRow?.instructorRole?.id, "test instructor has an instructor role").toBeTruthy();

  const before = await request.get(`${base()}/orgUsers/${instructorRow.id}/users`, { headers: owner });
  const alreadyAssigned = emailsIn(await before.json()).includes(ACCOUNTS.student);
  if (!alreadyAssigned) {
    const res = await request.post(`${base()}/students/assign`, {
      headers: owner,
      data: { studentId: studentRow.studentRole!.id, instructorId: instructorRow.instructorRole!.id },
    });
    expect(res.ok(), `assign: ${res.status()}`).toBeTruthy();
    assignedHere = true;
  }
});

test.afterAll(async ({ request }) => {
  if (!assignedHere) return;
  await request.post(`${base()}/students/unassign`, {
    headers: owner,
    data: { studentId: studentRow.studentRole!.id, instructorId: instructorRow.instructorRole!.id },
  });
});

test("a student sees their own email and their instructor's, nobody else's", async ({ request }) => {
  const student = await tokenFor(request, ACCOUNTS.student);
  const rows = await roster(request, student);
  const visible = rows.filter((r) => r.user?.email).map((r) => r.user!.email!.toLowerCase());
  expect(visible.sort()).toEqual([ACCOUNTS.instructor, ACCOUNTS.student].sort());
  for (const r of rows) {
    if (r.id !== studentRow.id) expect(r.groundedReason ?? null, `reason on member ${r.id}`).toBeNull();
  }

  //A profile: another staff member's address is blank, the instructor's is not.
  const ownerRow = rows.find((r) => r.id !== studentRow.id && r.id !== instructorRow.id)!;
  const other = await (await request.get(`${base()}/orgUsers/${ownerRow.id}/users`, { headers: student })).json();
  expect(other.data.email ?? null).toBeNull();
  const mine = await (await request.get(`${base()}/orgUsers/${instructorRow.id}/users`, { headers: student })).json();
  expect(mine.data.email?.toLowerCase()).toBe(ACCOUNTS.instructor);
  //...and the instructor's student list on that profile names no other student's address.
  expect(emailsIn(mine).filter((e) => e !== ACCOUNTS.instructor && e !== ACCOUNTS.student)).toEqual([]);
});

test("a renter sees only their own email", async ({ request }) => {
  const renter = await tokenFor(request, ACCOUNTS.renter);
  const rows = await roster(request, renter);
  expect(rows.filter((r) => r.user?.email).map((r) => r.user!.email!.toLowerCase())).toEqual([ACCOUNTS.renter]);
});

test("an address typed into search confirms nothing for a student, everything for the desk", async ({ request }) => {
  const student = await tokenFor(request, ACCOUNTS.student);
  expect(await roster(request, student, ACCOUNTS.admin)).toHaveLength(0);
  expect(await roster(request, owner, ACCOUNTS.admin)).toHaveLength(1);

  const search = await (await request.get(`${base()}/search?q=${encodeURIComponent(ACCOUNTS.admin)}`, { headers: student })).json();
  expect(search.data.results.filter((r: { type: string }) => r.type === "person")).toEqual([]);
});

test("bookings name their creator without the address for a student", async ({ request }) => {
  const student = await tokenFor(request, ACCOUNTS.student);
  const now = Date.now();
  const qs = new URLSearchParams({ startDate: new Date(now - 60 * 864e5).toISOString(), endDate: new Date(now + 30 * 864e5).toISOString() });
  const res = await request.get(`${base()}/reservations?${qs}`, { headers: student });
  expect(res.status()).toBe(200);
  const leaked = emailsIn(await res.json()).filter((e) => e !== ACCOUNTS.student && e !== ACCOUNTS.instructor);
  expect(leaked).toEqual([]);
});

test("staff still see every member's email", async ({ request }) => {
  for (const email of [ACCOUNTS.instructor, ACCOUNTS.dispatcher]) {
    const rows = await roster(request, await tokenFor(request, email));
    const withEmail = rows.filter((r) => r.user?.email).length;
    expect(withEmail, `${email} sees addresses`).toBe(rows.length);
  }
});
