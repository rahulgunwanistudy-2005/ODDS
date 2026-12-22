import type { ApiErrorKind } from './contracts.ts';
export class AppError extends Error {
  readonly kind: ApiErrorKind;
  constructor(kind: ApiErrorKind, message: string) { super(message); this.kind = kind; }
}
export class JiraError extends Error {
  readonly status: number;
  readonly retryAfter: number | null;
  constructor(status: number, retryAfter: number | null) {
    super('Jira returned HTTP ' + status);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
