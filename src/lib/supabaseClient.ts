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

interface PublicConfigResponse {
  configured?: boolean;
  partiallyConfigured?: boolean;
  projectUrl?: string | null;
  publishableKey?: string | null;
}

let singletonClient: SupabaseClient | null = null;
let activeProjectUrl: string | null = null;
let activePublishableKey: string | null = null;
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

  initPromise = (async () => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10_000);

    try {
      const response = await fetch('/api/public-config', {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
        cache: 'no-store',
        signal: controller.signal,
      });

      if (!response.ok) {
        initResult = {
          status: 'connection_error',
          client: null,
          errorMessage: `تعذر جلب إعدادات الاتصال العامة من الخادم (HTTP ${response.status}).`,
        };
        return initResult;
      }

      const payload = (await response.json()) as PublicConfigResponse;
      const nextUrl = typeof payload.projectUrl === 'string' ? payload.projectUrl.trim() : '';
      const nextKey = typeof payload.publishableKey === 'string' ? payload.publishableKey.trim() : '';

      if (payload.configured && nextUrl && nextKey) {
        if (!singletonClient || activeProjectUrl !== nextUrl || activePublishableKey !== nextKey) {
          singletonClient = createClient(nextUrl, nextKey, {
            auth: {
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: false,
            },
          });
          activeProjectUrl = nextUrl;
          activePublishableKey = nextKey;
        }

        initResult = {
          status: 'ready',
          client: singletonClient,
          errorMessage: null,
        };
        return initResult;
      }

      if (payload.partiallyConfigured) {
        initResult = {
          status: 'incomplete',
          client: null,
          errorMessage:
            'إعدادات الاتصال الفعلية بقاعدة البيانات غير مكتملة على الخادم. تم إيقاف الوضع التجريبي حمايةً للنظام.',
        };
        return initResult;
      }

      initResult = {
        status: 'unconfigured',
        client: null,
        errorMessage: null,
      };
      return initResult;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      initResult = {
        status: 'connection_error',
        client: null,
        errorMessage: isAbort
          ? 'انتهت مهلة تحميل إعدادات الاتصال من الخادم. يرجى التحقق من الشبكة وإعادة المحاولة.'
          : 'فشل الاتصال بخادم التطبيق لتحميل إعدادات الاتصال.',
      };
      return initResult;
    } finally {
      window.clearTimeout(timeoutId);
    }
  })();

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
