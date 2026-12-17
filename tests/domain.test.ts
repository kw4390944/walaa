import { describe, expect, it } from "vitest";
import {
  applyStampTransition,
  CATEGORY_PRESETS,
  evaluateInactivityReminder,
  formatPhoneLocal,
  generateOpaqueQrToken,
  isValidOpaqueQrToken,
  maskPhone,
  normalizeEgyptPhone,
  renderReminderTemplate,
} from "../src/lib/domain";

describe("normalizeEgyptPhone", () => {
  it("normalizes standard Egyptian local formats to E.164", () => {
    expect(normalizeEgyptPhone("01012345678")).toBe("+201012345678");
    expect(normalizeEgyptPhone("011 2345 9012")).toBe("+201123459012");
    expect(normalizeEgyptPhone("+20 128-765-4321")).toBe("+201287654321");
    expect(normalizeEgyptPhone("00201554433221")).toBe("+201554433221");
  });

  it("normalizes Arabic-Indic digits", () => {
    expect(normalizeEgyptPhone("٠١٠١٢٣٤٥٦٧٨")).toBe("+201012345678");
  });

  it("rejects invalid Egyptian mobile prefixes or short numbers", () => {
    expect(normalizeEgyptPhone("01912345678")).toBeNull();
    expect(normalizeEgyptPhone("010123")).toBeNull();
    expect(normalizeEgyptPhone("")).toBeNull();
  });
});

describe("opaque QR token security", () => {
  it("generates a 32-char lowercase hex token that is not a phone or integer ID", () => {
    const tokenA = generateOpaqueQrToken();
    const tokenB = generateOpaqueQrToken();
    expect(isValidOpaqueQrToken(tokenA)).toBe(true);
    expect(isValidOpaqueQrToken(tokenB)).toBe(true);
    expect(tokenA).not.toBe(tokenB);
    expect(isValidOpaqueQrToken("+201012345678")).toBe(false);
    expect(isValidOpaqueQrToken("10042")).toBe(false);
  });
});

describe("applyStampTransition", () => {
  it("increments stamps until reaching threshold, then resets and unlocks reward", () => {
    expect(applyStampTransition(3, 0, 5)).toEqual({
      currentStamps: 4,
      rewardsAvailable: 0,
      rewardUnlocked: false,
    });
    expect(applyStampTransition(4, 0, 5)).toEqual({
      currentStamps: 0,
      rewardsAvailable: 1,
      rewardUnlocked: true,
    });
  });
});

describe("evaluateInactivityReminder", () => {
  const baseVisit = new Date("2026-11-20T12:00:00Z");

  it("marks customer eligible once inactivity_days passes and respects duplicate prevention", () => {
    const day21 = new Date("2026-12-11T12:00:00Z");
    const eligible = evaluateInactivityReminder({
      now: day21,
      businessRemindersEnabled: true,
      inactivityDays: 20,
      minDaysBetweenReminders: 7,
      customerGlobalPushEnabled: true,
      membershipNotificationsEnabled: true,
      lastVisitAt: baseVisit,
      lastReminderSentAt: null,
      inactivityReminderSentForVisitAt: null,
    });
    expect(eligible.eligible).toBe(true);
    expect(eligible.reason).toBe("eligible");

    const duplicate = evaluateInactivityReminder({
      now: day21,
      businessRemindersEnabled: true,
      inactivityDays: 20,
      minDaysBetweenReminders: 7,
      customerGlobalPushEnabled: true,
      membershipNotificationsEnabled: true,
      lastVisitAt: baseVisit,
      lastReminderSentAt: null,
      inactivityReminderSentForVisitAt: baseVisit,
    });
    expect(duplicate.eligible).toBe(false);
    expect(duplicate.reason).toBe("already_sent_for_visit");
  });

  it("respects customer opt-out and frequency caps", () => {
    const day21 = new Date("2026-12-11T12:00:00Z");
    const optedOut = evaluateInactivityReminder({
      now: day21,
      businessRemindersEnabled: true,
      inactivityDays: 20,
      minDaysBetweenReminders: 7,
      customerGlobalPushEnabled: true,
      membershipNotificationsEnabled: false,
      lastVisitAt: baseVisit,
      lastReminderSentAt: null,
      inactivityReminderSentForVisitAt: null,
    });
    expect(optedOut.eligible).toBe(false);
    expect(optedOut.reason).toBe("customer_opted_out");

    const capped = evaluateInactivityReminder({
      now: day21,
      businessRemindersEnabled: true,
      inactivityDays: 20,
      minDaysBetweenReminders: 7,
      customerGlobalPushEnabled: true,
      membershipNotificationsEnabled: true,
      lastVisitAt: baseVisit,
      lastReminderSentAt: new Date("2026-12-09T12:00:00Z"),
      inactivityReminderSentForVisitAt: null,
    });
    expect(capped.eligible).toBe(false);
    expect(capped.reason).toBe("frequency_capped");
  });

  it("renders shop placeholder cleanly in EN and AR", () => {
    expect(renderReminderTemplate("Come back to {shop}!", "Barber Club")).toBe(
      "Come back to Barber Club!",
    );
    expect(renderReminderTemplate("وحشتنا في {shop}!", "باربر كلوب")).toBe(
      "وحشتنا في باربر كلوب!",
    );
  });

  it("formats and masks Egyptian phones and preserves multi-industry presets", () => {
    expect(formatPhoneLocal("+201012345678")).toBe("010 1234 5678");
    expect(maskPhone("+201012345678")).toBe("010••••5678");
    expect(CATEGORY_PRESETS.barbershop.inactivityDays).toBe(20);
    expect(CATEGORY_PRESETS.cafe.inactivityDays).toBe(7);
    expect(CATEGORY_PRESETS.car_wash.inactivityDays).toBe(14);
  });
});
