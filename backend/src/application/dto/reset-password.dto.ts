export interface ResetPasswordCommand {
  token: string;
  newPassword: string;
}

export interface ResetPasswordResult {
  passwordReset: true;
  message: string;
}
