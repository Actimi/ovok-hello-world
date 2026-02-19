
import { MedplumClient, PatchOperation } from '@medplum/core';
import { useMedplum } from '@medplum/react';
import { getConfig } from '../config';
import { medplum } from './medplumClient';

const ovokBaseUrl: string = getConfig().baseUrl ?? '';

// --- Auth error handling ---

export interface ApiErrorAuth {
  statusCode: number;
  error: string;
  timestamp: string;
  path: string;
  message:
    | string
    | string[]
    | Array<{
        path: string[];
        message: string;
      }>;
  requestId: string;
}

function formatErrorMessage(error: ApiErrorAuth): string {
  if (Array.isArray(error.message)) {
    if (error.message.length > 0 && typeof error.message[0] === 'string') {
      return error.message.join(', ');
    }
    return (error.message as Array<{ path: string[]; message: string }>).map((err) => err.message).join(', ');
  }
  return typeof error.message === 'string' ? error.message : '';
}

const handleError = (error: unknown, path?: string): never => {
  if (error && typeof error === 'object' && 'statusCode' in error) {
    const apiError = error as ApiErrorAuth;
    const errorObject = {
      statusCode: apiError.statusCode,
      error: apiError.error,
      timestamp: new Date().toISOString(),
      path: path ?? apiError.path,
      message: formatErrorMessage(apiError),
      requestId: apiError.requestId,
    };
    throw new Error(JSON.stringify(errorObject));
  }
  throw error;
};

// --- Request config / response ---

export interface OvokRequestConfig {
  params?: Record<string, string> | URLSearchParams;
  headers?: Record<string, string>;
}

export interface OvokResponse<T = unknown> {
  data: T;
  status: number;
  statusText: string;
  headers: Record<string, string>;
}

// --- Auth response types ---

export interface LoginStartResponse {
  nextStep: 'mfa' | 'token';
  loginId?: string;
  sessionCode?: string;
  profiles?: Array<{
    tenantCode: string;
    project: { id: string; resourceType: string; name: string };
    profile: {
      resourceType: string;
      id: string;
      meta: {
        project: string;
        versionId: string;
        lastUpdated: string;
        author: { reference: string };
        compartment: Array<{ reference: string }>;
      };
      name: Array<{ given: string[]; family: string }>;
      telecom: Array<{ system: string; use: string; value: string }>;
    };
  }>;
}

export interface LoginMfaResponse {
  nextStep: 'token';
  sessionCode: string;
  profiles: Array<{
    tenantCode: string;
    project: { id: string; resourceType: string; name: string };
    profile: {
      resourceType: string;
      id: string;
      meta: {
        project: string;
        versionId: string;
        lastUpdated: string;
        author: { reference: string };
        compartment: Array<{ reference: string }>;
      };
      name: Array<{ given: string[]; family: string }>;
      telecom: Array<{ system: string; use: string; value: string }>;
    };
  }>;
}

export interface LoginTokenResponse {
  accessToken: string;
  refreshToken: string;
  project: { reference: string; display: string };
  profile: { reference: string; display: string };
  expiresIn: number;
}

export interface LoginCompleteResponse {
  accessToken: string;
  refreshToken: string;
}

export interface ForgotPasswordResponse {
  resourceType: string;
  issue: Array<{
    severity: string;
    code: string;
    details: { text: string };
  }>;
}

export interface ProcessPasswordResetRequest {
  id: string;
  secret: string;
  password: string;
}

export interface ProcessPasswordResetResponse {
  success: boolean;
  message?: string;
}

// --- OvokClient ---

export class OvokClient {
  private baseUrl: string;
  private medplum: MedplumClient;

  constructor(medplum: MedplumClient) {
    const baseUrl = ovokBaseUrl;
    if (!baseUrl) {
      throw new Error('OVOK base URL is not configured');
    }
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
    this.medplum = medplum;
  }

  public needsRecreate(newMedplum: MedplumClient): boolean {
    return this.medplum !== newMedplum;
  }

  private buildUrl(path: string): string {
    const cleanPath = path.startsWith('/') ? path.slice(1) : path;
    return `${this.baseUrl}/${cleanPath}`;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    config: OvokRequestConfig = {}
  ): Promise<OvokResponse<T>> {
    try {
      await this.medplum.refreshIfExpired();

      let url = this.buildUrl(path);
      if (config.params) {
        const params =
          config.params instanceof URLSearchParams ? config.params : new URLSearchParams(config.params);
        url = `${url}?${params.toString()}`;
      }

      const contentType =
        config.headers?.['Content-Type'] ?? (body instanceof FormData ? 'multipart/form-data' : 'application/json');
      const upperMethod = method.toUpperCase();

      let response: T;
      switch (upperMethod) {
        case 'GET':
          response = (await this.medplum.get(url)) as T;
          break;
        case 'POST':
          response = (await this.medplum.post(url, body, contentType)) as T;
          break;
        case 'PUT':
          response = (await this.medplum.put(url, body, contentType)) as T;
          break;
        case 'PATCH':
          response = (await this.medplum.patch(url, body as PatchOperation[])) as T;
          break;
        case 'DELETE':
          response = (await this.medplum.delete(url)) as T;
          break;
        default:
          throw new Error(`Unsupported HTTP method: ${method}`);
      }

      return { data: response, status: 200, statusText: 'OK', headers: {} };
    } catch (error: unknown) {
      if (error && typeof error === 'object' && 'statusCode' in error) {
        handleError(error, path);
      }
      if (error instanceof Error) {
        throw error;
      }
      throw new Error(`An unknown error occurred: ${String(error)}`);
    }
  }

  public async get<T>(path: string, config?: OvokRequestConfig): Promise<OvokResponse<T>> {
    return this.request<T>('GET', path, undefined, config);
  }

  public async post<T>(path: string, body?: unknown, config?: OvokRequestConfig): Promise<OvokResponse<T>> {
    return this.request<T>('POST', path, body, config);
  }

  public async put<T>(path: string, body?: unknown, config?: OvokRequestConfig): Promise<OvokResponse<T>> {
    return this.request<T>('PUT', path, body, config);
  }

  public async patch<T>(path: string, body?: unknown, config?: OvokRequestConfig): Promise<OvokResponse<T>> {
    return this.request<T>('PATCH', path, body, config);
  }

  public async delete<T>(path: string, config?: OvokRequestConfig): Promise<OvokResponse<T>> {
    return this.request<T>('DELETE', path, undefined, config);
  }

  // --- Auth ---

  public async startLogin(
    email: string,
    password: string,
    codeChallenge: string
  ): Promise<LoginStartResponse> {
    try {
      const url = `${this.baseUrl}/auth/tenant/Practitioner/login/start`;
      return await this.medplum.post(url, { email, password, codeChallenge }, 'application/json');
    } catch (error: unknown) {
      return handleError(error, '/auth/tenant/Practitioner/login/start') as never;
    }
  }

  public async submitMfa(mfaToken: string, loginId: string): Promise<LoginMfaResponse> {
    try {
      const url = `${this.baseUrl}/auth/tenant/Practitioner/login/mfa`;
      return await this.medplum.post(url, { mfaToken, loginId }, 'application/json');
    } catch (error: unknown) {
      return handleError(error, '/auth/tenant/Practitioner/login/mfa') as never;
    }
  }

  public async completeLogin(
    sessionCode: string,
    codeVerifier: string,
    tenantCode: string
  ): Promise<LoginTokenResponse> {
    try {
      const url = `${this.baseUrl}/auth/tenant/Practitioner/login/token`;
      return await this.medplum.post(url, { sessionCode, codeVerifier, tenantCode }, 'application/json');
    } catch (error: unknown) {
      return handleError(error, '/auth/tenant/Practitioner/login/token') as never;
    }
  }

  public async requestPasswordReset(email: string): Promise<ForgotPasswordResponse> {
    try {
      const url = `${this.baseUrl}/v2/auth/reset-password`;
      return await this.medplum.post(url, { email, type: 'Practitioner' }, 'application/json');
    } catch (error: unknown) {
      return handleError(error, '/v2/auth/reset-password') as never;
    }
  }

  public async processPasswordReset(
    request: ProcessPasswordResetRequest
  ): Promise<ProcessPasswordResetResponse> {
    try {
      const url = `${this.baseUrl}/v2/auth/reset-password/process`;
      return await this.medplum.post(url, request, 'application/json');
    } catch (error: unknown) {
      return handleError(error, '/v2/auth/reset-password/process') as never;
    }
  }
}

// --- Singleton and hook ---

export let ovokClient: OvokClient = new OvokClient(medplum);

export function useOvok(): OvokClient {
  const medplumFromHook = useMedplum();
  if (ovokClient.needsRecreate(medplumFromHook)) {
    ovokClient = new OvokClient(medplumFromHook);
  }
  return ovokClient;
}

// --- Standalone auth helpers (use default client) ---

export const startLogin = (
  email: string,
  password: string,
  codeChallenge: string
): Promise<LoginStartResponse> => ovokClient.startLogin(email, password, codeChallenge);

export const submitMfa = (mfaToken: string, loginId: string): Promise<LoginMfaResponse> =>
  ovokClient.submitMfa(mfaToken, loginId);

export const completeLogin = (
  sessionCode: string,
  codeVerifier: string,
  tenantCode: string
): Promise<LoginTokenResponse> => ovokClient.completeLogin(sessionCode, codeVerifier, tenantCode);

export const requestPasswordReset = (email: string): Promise<ForgotPasswordResponse> =>
  ovokClient.requestPasswordReset(email);

export const processPasswordReset = (
  request: ProcessPasswordResetRequest
): Promise<ProcessPasswordResetResponse> => ovokClient.processPasswordReset(request);
