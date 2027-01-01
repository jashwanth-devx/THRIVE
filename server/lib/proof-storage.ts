import { PROOF_BUCKET } from '../config';
import { callStorageBridge } from '../db';

/**
 * Private proof objects live in the Supabase Storage bucket "proofs".
 * The bucket is not public. The Express server reads and writes objects with
 * the server-only secret key and serves them only through expiring signed links.
 */

export function uploadProofObject(storedName: string, bytes: Buffer, mime: string): void {
  callStorageBridge({
    action: 'upload',
    bucket: PROOF_BUCKET,
    path: storedName,
    mime,
    base64: bytes.toString('base64'),
  });
}

export function downloadProofObject(storedName: string): Buffer {
  const result = callStorageBridge<{ base64: string; contentType: string }>({
    action: 'download',
    bucket: PROOF_BUCKET,
    path: storedName,
  });
  return Buffer.from(result.base64, 'base64');
}

export function removeProofObject(storedName: string): void {
  callStorageBridge({ action: 'delete', bucket: PROOF_BUCKET, path: storedName });
}
