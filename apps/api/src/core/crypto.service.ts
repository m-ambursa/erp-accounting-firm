import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from './env.js';

export const sha256 = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');

/** AES-256-GCM. Layout: 12-byte IV, 16-byte tag, ciphertext. */
@Injectable()
export class CryptoService {
  private readonly key = Buffer.from(env.ENCRYPTION_KEY, 'base64');
  encryptBuffer(plain: Buffer) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  }
  decryptBuffer(data: Buffer) {
    const d = createDecipheriv('aes-256-gcm', this.key, data.subarray(0, 12));
    d.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([d.update(data.subarray(28)), d.final()]);
  }
  encrypt(v: string | null | undefined) { return v ? this.encryptBuffer(Buffer.from(v, 'utf8')).toString('base64') : null; }
  decrypt(v: string | null | undefined) { return v ? this.decryptBuffer(Buffer.from(v, 'base64')).toString('utf8') : null; }
}
