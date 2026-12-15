export interface AppConfig {
  databaseUrl: string;
  port: number;
  nodeEnv: string;
  appTimezone: string;
  partnerApiKey: string;
  gatewayDelayScale: number;
  sessionCookieSecure: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number.parseInt(env.PORT ?? '3000', 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('PORT inválida.');
  }

  const gatewayDelayScale = Number.parseFloat(env.GATEWAY_DELAY_SCALE ?? '1');
  if (!Number.isFinite(gatewayDelayScale) || gatewayDelayScale <= 0) {
    throw new Error('GATEWAY_DELAY_SCALE inválida.');
  }

  const nodeEnv = env.NODE_ENV ?? 'development';

  return {
    databaseUrl:
      env.DATABASE_URL ?? 'postgres://catraca:catraca@db:5432/catraca',
    port,
    nodeEnv,
    appTimezone: env.APP_TIMEZONE ?? 'UTC',
    partnerApiKey: env.PARTNER_API_KEY ?? 'catraca-partner-key',
    gatewayDelayScale,
    sessionCookieSecure: nodeEnv === 'production',
  };
}
