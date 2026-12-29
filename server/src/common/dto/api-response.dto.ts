export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T;
}

export function okResponse<T>(message: string, data: T): ApiResponse<T> {
  return {
    success: true,
    message,
    data,
  };
}

