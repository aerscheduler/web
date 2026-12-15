import { describe, expect, it } from "vitest";
import type { OrganizationUser, Reservation } from "@/types/api";
import { personnelEntries } from "./meta";

function person(id: number, name: string): OrganizationUser {
  return { id, user: { id: id + 100, name } } as unknown as OrganizationUser;
}

function reservation(
  type: Reservation["type"],
  personnel: Partial<NonNullable<Reservation["personnel"]>>
): Reservation {
  return {
    id: 1,
    type,
    title: "Test flight",
    start: "2026-09-10T14:00:00.000Z",
    end: "2026-09-10T16:00:00.000Z",
    personnel: {
      instructors: [],
      students: [],
      renters: [],
      guests: [],
      ...personnel,
    },
  } as unknown as Reservation;
}

describe("personnelEntries for shared flights", () => {
  it("labels 2 renters as Primary Renter and Secondary Renter", () => {
    const r = reservation("shared", {
      renters: [person(1, "Alice"), person(2, "Bob")],
    });
    expect(personnelEntries(r)).toEqual([
      { name: "Alice", orgUserId: 1, seat: "Primary Renter" },
      { name: "Bob", orgUserId: 2, seat: "Secondary Renter" },
    ]);
  });

  it("labels 3+ renters with Primary Renter, Secondary Renter, Renter 3", () => {
    const r = reservation("shared", {
      renters: [person(1, "Alice"), person(2, "Bob"), person(3, "Carol")],
    });
    expect(personnelEntries(r).map((p) => p.seat)).toEqual([
      "Primary Renter",
      "Secondary Renter",
      "Renter 3",
    ]);
  });

  it("labels shared flights with students as Primary Pilot and Secondary Pilot, never Student", () => {
    const studentsOnly = reservation("shared", {
      students: [person(10, "Sam"), person(11, "Pat")],
    });
    const entries = personnelEntries(studentsOnly);
    expect(entries).toEqual([
      { name: "Sam", orgUserId: 10, seat: "Primary Pilot" },
      { name: "Pat", orgUserId: 11, seat: "Secondary Pilot" },
    ]);
    expect(entries.some((e) => e.seat.includes("Student"))).toBe(false);
  });

  it("labels mixed student + renter shared flights as Primary Pilot and Secondary Pilot", () => {
    const mixed = reservation("shared", {
      students: [person(10, "Sam")],
      renters: [person(20, "Jordan")],
    });
    const entries = personnelEntries(mixed);
    expect(entries).toEqual([
      { name: "Sam", orgUserId: 10, seat: "Primary Pilot" },
      { name: "Jordan", orgUserId: 20, seat: "Secondary Pilot" },
    ]);
    expect(entries.some((e) => e.seat.includes("Student"))).toBe(false);
  });

  it("uses singular Pilot or Renter if a shared flight has only 1 participant", () => {
    const singleStudent = reservation("shared", { students: [person(10, "Sam")] });
    expect(personnelEntries(singleStudent)).toEqual([
      { name: "Sam", orgUserId: 10, seat: "Pilot" },
    ]);

    const singleRenter = reservation("shared", { renters: [person(20, "Jordan")] });
    expect(personnelEntries(singleRenter)).toEqual([
      { name: "Jordan", orgUserId: 20, seat: "Renter" },
    ]);
  });

  it("keeps standard Student / Instructor / Renter labels on non-shared reservations", () => {
    const dual = reservation("dual", {
      instructors: [person(1, "CFI Taylor")],
      students: [person(2, "Sam")],
    });
    expect(personnelEntries(dual).map((e) => e.seat)).toEqual(["Instructor", "Student"]);

    const rental = reservation("rental", {
      renters: [person(3, "Jordan")],
    });
    expect(personnelEntries(rental).map((e) => e.seat)).toEqual(["Renter"]);
  });

  it("deduplicates by orgUserId if legacy shared flight data lists the same person on both sides", () => {
    const duplicate = reservation("shared", {
      students: [person(10, "Sam")],
      renters: [person(10, "Sam"), person(20, "Jordan")],
    });
    expect(personnelEntries(duplicate)).toEqual([
      { name: "Sam", orgUserId: 10, seat: "Primary Pilot" },
      { name: "Jordan", orgUserId: 20, seat: "Secondary Pilot" },
    ]);

    const onlyDuplicate = reservation("shared", {
      students: [person(10, "Sam")],
      renters: [person(10, "Sam")],
    });
    expect(personnelEntries(onlyDuplicate)).toEqual([
      { name: "Sam", orgUserId: 10, seat: "Pilot" },
    ]);
  });
});
