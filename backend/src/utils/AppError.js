// Use this for every expected error: throw new AppError(404, 'NOT_FOUND', 'Patient not found')
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}