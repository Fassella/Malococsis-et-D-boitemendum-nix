const dsn = (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN)?.trim();
export const sentryEnabled = Boolean(dsn);

const SKIP_INTEGRATIONS = new Set([
  'Prisma',
  'Mongoose',
  'Mongo',
  'Mysql',
  'Mysql2',
  'Postgres',
  'GraphQL',
  'Redis',
  'Express',
  'Fastify',
  'Koa',
  'Hapi',
  'Connect',
  'Nest',
  'LocalVariables',
  'ContextLines',
  'Fs',
  'AnthropicAI',
  'OpenAI',
  'GoogleGenAI',
  'LangChain',
  'VercelAI',
]);

let Sentry = null;

if (sentryEnabled) {
  Sentry = await import('@sentry/node');
  Sentry.init({
    dsn,
    environment:
      process.env.SENTRY_ENVIRONMENT ||
      process.env.VERCEL_ENV ||
      process.env.NODE_ENV ||
      'development',
    release: process.env.VERCEL_GIT_COMMIT_SHA || undefined,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.2),
    sendDefaultPii: false,
    integrations: (defaults) => defaults.filter((i) => !SKIP_INTEGRATIONS.has(i.name)),
  });
}

export async function flushSentry(timeoutMs = 1500) {
  if (sentryEnabled && Sentry) {
    await Sentry.flush(timeoutMs);
  }
}

export { Sentry };
