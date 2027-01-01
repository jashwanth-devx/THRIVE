import { PROOF_BUCKET } from '../config';
import { callStorageBridge } from '../db';

/**
 * Private proof objects live in the Supabase Storage bucket "proofs".
 * The bucket is not public. The Express server reads and writes objects with
 * the server-only secret key and serves them only through expiring signed links.
 */

// Historical attachments remain readable. Financial uploads are disabled.
export function uploadProofObject(_storedName: string, _bytes: Buffer, _mime: string): never {
  throw new Error('Financial attachments are no longer supported.');
}

export function downloadProofObject(storedName: string): Buffer {
  const result = callStorageBridge<{ base64: string; contentType: string }>({
    action: 'download',
    bucket: PROOF_BUCKET,
    path: storedName,
  });
  return Buffer.from(result.base64, 'base64');
}

export function removeProofObject(_storedName: string): never {
  throw new Error('Historical financial attachments cannot be deleted.');
}
