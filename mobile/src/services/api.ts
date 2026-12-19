import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Get dynamic API Base URL depending on execution environment:
 * - Web: localhost:3000
 * - Expo Go (physical device or emulator): Host machine IP from hostUri
 * - Fallback: 10.0.2.2 for Android Emulator, localhost for iOS simulator
 */
export function getApiBaseUrl(): string {
  if (Platform.OS === 'web') {
    return 'http://localhost:3000/api';
  }
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const ip = hostUri.split(':')[0];
    return `http://${ip}:3000/api`;
  }
  return Platform.OS === 'android' ? 'http://10.0.2.2:3000/api' : 'http://localhost:3000/api';
}

export const API_BASE_URL = getApiBaseUrl();

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string;
  timeoutMs?: number;
}

/**
 * Core fetch wrapper that handles:
 * - JSON serialization / deserialization
 * - Authorization Bearer token injection
 * - Timeout protection via AbortController
 * - Consistent HTTP error mapping to ApiError
 */
export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, token, timeoutMs = 4000 } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    const baseUrl = getApiBaseUrl();
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (fetchErr: any) {
    if (fetchErr.name === 'AbortError') {
      throw new ApiError(408, 'انتهت مهلة الاتصال بالخادم');
    }
    throw new ApiError(0, 'تعذر الاتصال بالخادم');
  } finally {
    clearTimeout(timeoutId);
  }

  // Parse response body regardless of status (error payloads also contain JSON)
  let data: unknown;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    const message =
      typeof data === 'object' &&
      data !== null &&
      'message' in data &&
      typeof (data as Record<string, unknown>).message === 'string'
        ? (data as Record<string, string>).message
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, message);
  }

  return data as T;
}
