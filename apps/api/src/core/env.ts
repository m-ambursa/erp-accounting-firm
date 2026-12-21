import { z } from 'zod';

const flag = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');
const opt = z.string().optional().transform((v) => v || undefined);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  WEB_URL: z.url().default('http://localhost:3000'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  /** 32 bytes, base64. Encrypts staff bank details, tax IDs and backups. */
  ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'ENCRYPTION_KEY must be 32 bytes in base64'),
  TRUST_PROXY: z.coerce.number().default(0),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  STORAGE_DRIVER: z.enum(['s3', 'local']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('.storage'),
  S3_ENDPOINT: opt, S3_REGION: z.string().default('us-east-1'), S3_BUCKET: opt, S3_ACCESS_KEY: opt, S3_SECRET_KEY: opt,
  S3_FORCE_PATH_STYLE: flag, S3_SSE: flag,
  SMTP_HOST: opt, SMTP_PORT: z.coerce.number().default(587), SMTP_USER: opt, SMTP_PASSWORD: opt, SMTP_FROM: z.string().default('no-reply@example.com'),
  SWAGGER_ENABLED: flag,
  MAX_UPLOAD_MB: z.coerce.number().default(25),
}).refine((e) => e.STORAGE_DRIVER !== 's3' || (e.S3_BUCKET && e.S3_ACCESS_KEY && e.S3_SECRET_KEY), 'S3 storage needs S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY');

export type Env = z.infer<typeof schema>;
function load(): Env {
  const r = schema.safeParse(process.env);
  if (!r.success) throw new Error(`Invalid environment:\n${r.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  return r.data;
}
export const env = load();
