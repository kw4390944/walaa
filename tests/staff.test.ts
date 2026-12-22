import { describe, expect, it } from "vitest";
import { isValidEmail, normalizeEmail, staffEmail } from "../src/lib/staff";

describe("staff sign-in", () => {
  it("cleans and checks emails", () => {
    expect(normalizeEmail("  Karim@Example.COM ")).toBe("karim@example.com");
    expect(isValidEmail("karim@example.com")).toBe(true);
    for (const bad of ["", "karim", "karim@", "@example.com", "karim@example", "a b@example.com", "a@@example.com", "a@example."]) {
      expect(isValidEmail(bad), bad).toBe(false);
    }
  });

  it("still finds the login of staff who have an old username", () => {
    expect(staffEmail(" Karim ")).toBe("karim@staff.walaa.app");
  });
});
