export interface ForgotPasswordCommand {
  email: string;
}

export interface ForgotPasswordResult {
  requested: true;
  message: string;
}
