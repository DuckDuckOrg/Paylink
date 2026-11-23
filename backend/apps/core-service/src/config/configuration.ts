export interface AppConfiguration {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  redisUrl: string;
}

export default (): AppConfiguration => ({
  port: Number(process.env.PORT ?? 3000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL,
});
