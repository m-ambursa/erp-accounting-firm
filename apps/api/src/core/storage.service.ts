import { Injectable } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { CryptoService } from './crypto.service.js';
import { env } from './env.js';

/** Files are private: they are only ever served through the API, after an access check. On local disk they are encrypted here; an S3 service encrypts its own. */
@Injectable()
export class StorageService {
  readonly driver = env.STORAGE_DRIVER;
  private readonly s3 = env.STORAGE_DRIVER === 's3' ? new S3Client({
    region: env.S3_REGION, endpoint: env.S3_ENDPOINT, forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY!, secretAccessKey: env.S3_SECRET_KEY! },
  }) : null;

  private readonly crypto = new CryptoService();

  private path(key: string) {
    const root = resolve(env.STORAGE_LOCAL_DIR);
    const p = resolve(root, key);
    if (!p.startsWith(root + sep)) throw new Error('Invalid storage key');
    return p;
  }
  async put(key: string, body: Buffer, contentType: string) {
    if (this.s3) {
      await this.s3.send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: contentType, ...(env.S3_SSE ? { ServerSideEncryption: 'AES256' as const } : {}) }));
      return;
    }
    await mkdir(dirname(this.path(key)), { recursive: true });
    await writeFile(this.path(key), this.crypto.encryptBuffer(body), { mode: 0o600 });
  }
  async get(key: string): Promise<Buffer> {
    if (!this.s3) return this.crypto.decryptBuffer(await readFile(this.path(key)));
    const r = await this.s3.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  async remove(key: string) {
    if (this.s3) await this.s3.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    else await rm(this.path(key), { force: true });
  }
  async healthy() {
    try {
      if (this.s3) await this.s3.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
      else await mkdir(resolve(env.STORAGE_LOCAL_DIR), { recursive: true });
      return true;
    } catch { return false; }
  }
}
