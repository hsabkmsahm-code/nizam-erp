import {createClient, type SupabaseClient} from '@supabase/supabase-js';

export type SupabaseClientStatus =
  | 'loading'
  | 'ready'
  | 'unconfigured'
  | 'incomplete'
  | 'connection_error';

export interface SupabaseInitResult {
  status: SupabaseClientStatus;
  client: SupabaseClient | null;
  errorMessage: string | null;
}

let singletonClient: SupabaseClient | null = null;
let activeProjectUrl: string | null = null;
let activeAnonKey: string | null = null;
let initResult: SupabaseInitResult = {
  status: 'loading',
  client: null,
  errorMessage: null,
};
let initPromise: Promise<SupabaseInitResult> | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  return singletonClient;
}

export function getSupabaseInitState(): SupabaseInitResult {
  return initResult;
}

export async function initializeSupabaseClient(): Promise<SupabaseInitResult> {
  if (initPromise) {
    return initPromise;
  }

  initPromise = Promise.resolve().then(() => {
    const projectUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
    const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

    if (!projectUrl && !anonKey) {
      initResult = {
        status: 'unconfigured',
        client: null,
        errorMessage: null,
      };
      return initResult;
    }

    if (!projectUrl || !anonKey) {
      initResult = {
        status: 'incomplete',
        client: null,
        errorMessage:
          'إعدادات الاتصال بقاعدة البيانات غير مكتملة. يرجى ضبط VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY.',
      };
      return initResult;
    }

    if (!singletonClient || activeProjectUrl !== projectUrl || activeAnonKey !== anonKey) {
      singletonClient = createClient(projectUrl, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      });
      activeProjectUrl = projectUrl;
      activeAnonKey = anonKey;
    }

    initResult = {
      status: 'ready',
      client: singletonClient,
      errorMessage: null,
    };
    return initResult;
  });

  return initPromise;
}

export function resetSupabaseInitForRetry(): void {
  if (initResult.status === 'connection_error') {
    initPromise = null;
    initResult = {
      status: 'loading',
      client: null,
      errorMessage: null,
    };
  }
}
