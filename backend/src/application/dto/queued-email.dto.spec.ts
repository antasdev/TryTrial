import {
  parseTransactionalEmailJobPayload,
  safeParseTransactionalEmailJobPayload,
} from "./queued-email.dto";

describe("queued-email.dto validation", () => {
  it("accepts and sanitizes valid transactional email payloads", () => {
    const verified = parseTransactionalEmailJobPayload({
      type: "ACCOUNT_VERIFIED",
      to: " player@example.com ",
      displayName: "Rahul\r\nMenon",
    });
    expect(verified).toEqual({
      type: "ACCOUNT_VERIFIED",
      to: "player@example.com",
      displayName: "Rahul Menon",
    });

    const invite = parseTransactionalEmailJobPayload({
      type: "CLUB_INVITATION",
      to: "scout@example.com",
      displayName: "Arjun Nair",
      clubName: "Kochi United FC",
      inviterName: "Coach Thomas",
      invitationUrl: "https://trytrial.app/invites/abc",
    });
    expect(invite.type).toBe("CLUB_INVITATION");

    const reg = parseTransactionalEmailJobPayload({
      type: "TRIAL_REGISTRATION_CONFIRMED",
      to: "player@example.com",
      displayName: "Kiran Das",
      trialTitle: "U-19 State Selection Trial",
      clubName: "Kerala FA",
      trialDateIso: "2027-01-15T09:00:00.000Z",
    });
    expect(reg.type).toBe("TRIAL_REGISTRATION_CONFIRMED");

    const decision = parseTransactionalEmailJobPayload({
      type: "TRIAL_APPLICATION_STATUS",
      to: "player@example.com",
      displayName: "Kiran Das",
      trialTitle: "U-19 State Selection Trial",
      clubName: "Kerala FA",
      decision: "SELECTED",
    });
    expect(decision.type).toBe("TRIAL_APPLICATION_STATUS");
  });

  it("rejects forbidden sensitive fields such as OTPs, reset tokens, reset URLs, and passwords", () => {
    expect(() =>
      parseTransactionalEmailJobPayload({
        type: "ACCOUNT_VERIFIED",
        to: "player@example.com",
        displayName: "Rahul",
        otp: "123456",
      }),
    ).toThrow(/Forbidden sensitive field 'otp'/);

    expect(() =>
      parseTransactionalEmailJobPayload({
        type: "ACCOUNT_VERIFIED",
        to: "player@example.com",
        displayName: "Rahul",
        resetUrl: "https://trytrial.app/reset#token=abc",
      }),
    ).toThrow(/Forbidden sensitive field 'resetUrl'/);

    expect(() =>
      parseTransactionalEmailJobPayload({
        type: "ACCOUNT_VERIFIED",
        to: "player@example.com",
        displayName: "Rahul",
        resetToken: "secret-reset-token",
      }),
    ).toThrow(/Forbidden sensitive field 'resetToken'/);

    expect(
      safeParseTransactionalEmailJobPayload({
        type: "CLUB_INVITATION",
        to: "player@example.com",
        displayName: "Rahul",
        clubName: "Club",
        inviterName: "Coach",
        invitationUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
  });
});
