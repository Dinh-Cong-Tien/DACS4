export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function errorMessage(e: unknown, fallback = 'Đã xảy ra lỗi'): string {
  if (e instanceof Error && e.message) return e.message
  return fallback
}
