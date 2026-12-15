export const OTP_SERVICE = Symbol("OTP_SERVICE");

export interface IOtpService {
  generateOtp(): string;
  generateOpaqueToken(): string;
  hashOtp(otp: string): string;
  hashToken(token: string): string;
}
