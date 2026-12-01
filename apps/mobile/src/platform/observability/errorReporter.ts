export interface ErrorReporterConfig {
  dsn?: string | null;
  environment?: string;
}

let reporterConfig: ErrorReporterConfig = {
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? null,
  environment: process.env.NODE_ENV ?? 'development',
};

export function configureErrorReporter(config: ErrorReporterConfig): void {
  reporterConfig = {
    ...reporterConfig,
    ...config,
  };
}

export function isErrorReportingEnabled(): boolean {
  return typeof reporterConfig.dsn === 'string' && reporterConfig.dsn.trim().length > 0;
}

export function captureError(
  error: unknown,
  context?: Record<string, string | number | boolean>,
): void {
  try {
    if (!isErrorReportingEnabled()) {
      return;
    }

    const message = error instanceof Error ? error.message : String(error);
    // Non-PII structured diagnostic hook when DSN is configured
    console.error('[DayPilot ErrorReporter]', {
      environment: reporterConfig.environment,
      message,
      context: context ?? {},
    });
  } catch {
    // Error reporting must never crash the application
  }
}
