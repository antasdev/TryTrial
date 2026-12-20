import type {
  IEmailSender,
  SendPasswordResetEmailInput,
  SendRegistrationOtpEmailInput,
} from "../../src/application/interfaces/email-sender.interface";

export class FakeEmailSender implements jest.Mocked<IEmailSender> {
  readonly sentOtpsByEmail = new Map<string, string[]>();
  readonly sentResetUrlsByEmail = new Map<string, string[]>();

  getLatestOtp(email: string): string | undefined {
    const otps = this.sentOtpsByEmail.get(email);
    return otps?.[otps.length - 1];
  }

  getOtps(email: string): string[] {
    return this.sentOtpsByEmail.get(email) ?? [];
  }

  getResetUrls(email: string): string[] {
    return this.sentResetUrlsByEmail.get(email) ?? [];
  }

  reset(): void {
    this.sentOtpsByEmail.clear();
    this.sentResetUrlsByEmail.clear();
  }

  sendRegistrationOtp: jest.MockedFunction<
    IEmailSender["sendRegistrationOtp"]
  > = jest.fn((input: SendRegistrationOtpEmailInput) => {
    const list = this.sentOtpsByEmail.get(input.email) ?? [];
    list.push(input.otp);
    this.sentOtpsByEmail.set(input.email, list);
    return Promise.resolve();
  });

  sendPasswordReset: jest.MockedFunction<IEmailSender["sendPasswordReset"]> =
    jest.fn((input: SendPasswordResetEmailInput) => {
      const list = this.sentResetUrlsByEmail.get(input.email) ?? [];
      list.push(input.resetUrl);
      this.sentResetUrlsByEmail.set(input.email, list);
      return Promise.resolve();
    });
}
