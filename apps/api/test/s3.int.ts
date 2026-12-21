import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, expect, it } from 'vitest';

// Speaks just enough of the S3 protocol to check what the adapter puts on the wire.
const objects = new Map<string, Buffer>(); const seen: { method: string; sse?: string; auth?: string }[] = [];
const s3 = createServer((q, r) => {
  const chunks: Buffer[] = [];
  q.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
    seen.push({ method: q.method!, sse: q.headers['x-amz-server-side-encryption'] as string, auth: q.headers.authorization });
    const key = decodeURIComponent(q.url!.split('?')[0]!);
    if (q.method === 'PUT') { objects.set(key, Buffer.concat(chunks)); r.end(); }
    else if (q.method === 'GET') { const o = objects.get(key); r.statusCode = o ? 200 : 404; r.end(o ?? '<Error><Code>NoSuchKey</Code></Error>'); }
    else if (q.method === 'DELETE') { objects.delete(key); r.statusCode = 204; r.end(); } else r.end();
  });
});
await new Promise<void>((ok) => { s3.listen(0, '127.0.0.1', ok); });
afterAll(() => { s3.close(); s3.closeAllConnections(); });
Object.assign(process.env, { STORAGE_DRIVER: 's3', S3_ENDPOINT: `http://127.0.0.1:${(s3.address() as AddressInfo).port}`, S3_BUCKET: 'files', S3_ACCESS_KEY: 'key', S3_SECRET_KEY: 'secret-value', S3_FORCE_PATH_STYLE: 'true', S3_SSE: 'true' });
const { StorageService } = await import('../src/core/storage.service.js');

it('stores, reads and removes objects with signed requests and encryption at rest', async () => {
  const s = new StorageService(); const body = Buffer.from([0, 1, 2, 250, 251]);
  expect(await s.healthy()).toBe(true);
  await s.put('documents/a/1', body, 'application/pdf');
  expect([...objects.keys()]).toEqual(['/files/documents/a/1']);
  expect((await s.get('documents/a/1')).equals(body)).toBe(true);
  await s.remove('documents/a/1');
  await expect(s.get('documents/a/1')).rejects.toThrow();
  expect(seen.find((x) => x.method === 'PUT')!.sse).toBe('AES256');
  expect(seen.every((x) => x.auth?.startsWith('AWS4-HMAC-SHA256') && !x.auth.includes('secret-value'))).toBe(true);
});
