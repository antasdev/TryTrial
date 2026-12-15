export interface ResendOtpCommand {
  email: string;
}

export interface ResendOtpResult {
  otpSent: boolean;
  otpExpiresInSeconds: number;
  resendCooldownSeconds: number;
}
