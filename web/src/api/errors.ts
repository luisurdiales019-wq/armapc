export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number | null = null,
    public readonly detail?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}
