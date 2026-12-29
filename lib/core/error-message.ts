// 仅格式化异常。由调用方决定是否可向用户展示。
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
