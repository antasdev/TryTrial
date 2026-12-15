export const EMAIL_SENDER = Symbol("EMAIL_SENDER");

export interface SendRegistrationOtpEmailInput {
  email: string;
  displayName: string;
  otp: string;
  expiresInMinutes: number;
}

export interface SendPasswordResetEmailInput {
  email: string;
  displayName: string;
  resetUrl: string;
  expiresInMinutes: number;
}

export interface IEmailSender {
  sendRegistrationOtp(input: SendRegistrationOtpEmailInput): Promise<void>;
  sendPasswordReset(input: SendPasswordResetEmailInput): Promise<void>;
}
