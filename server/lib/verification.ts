import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { all, get, getSetting, run } from '../db';
import { OCR_ENABLED, OCR_MAX_FILE_MB } from '../config';
import { downloadProofObject, removeProofObject, uploadProofObject } from './proof-storage';
import { nowIso, todayKey, daysBetween } from './time';
import { isValidDateKey } from '../../src/shared/validation';

const require = createRequire(import.meta.url);

export interface ValidatedUpload {
  ext: 'jpg' | 'png' | 'pdf';
  mime: string;
  label: string;
  buffer: Buffer;
  originalName: string;
  size: number;
  sha256: string;
}

export function validateUpload(file: Express.Multer.File | undefined): ValidatedUpload {
  if (!file || !file.buffer || file.size === 0) {
    throw new Error('The uploaded file is empty.');
  }
  if (file.size > OCR_MAX_FILE_MB * 1024 * 1024) {
    throw new Error(`File is too large. Maximum size is ${OCR_MAX_FILE_MB} MB.`);
  }
  const buf = file.buffer;
  const original = String(file.originalname || 'proof');
  const extRaw = path.extname(original).toLowerCase().replace('.', '');
  let detected: 'jpg' | 'png' | 'pdf' | null = null;
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) detected = 'jpg';
  else if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  )
    detected = 'png';
  else if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') detected = 'pdf';

  if (!detected) {
    throw new Error('Unsupported file content. Upload a real JPG, PNG or PDF file.');
  }
  const extMatches: Record<string, string[]> = { jpg: ['jpg', 'jpeg'], png: ['png'], pdf: ['pdf'] };
  if (!extMatches[detected].includes(extRaw)) {
    throw new Error('The file extension does not match its content.');
  }
  const canonicalMime = detected === 'jpg' ? 'image/jpeg' : detected === 'png' ? 'image/png' : 'application/pdf';
  return {
    ext: detected,
    mime: canonicalMime,
    label: detected === 'pdf' ? 'PDF' : detected === 'png' ? 'PNG' : 'JPG',
    buffer: buf,
    originalName: original.slice(0, 180),
    size: file.size,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
}

export function storeValidatedProof(
  transactionId: string,
  kind: 'proof' | 'invoice',
  upload: ValidatedUpload
): { id: string; storedName: string } {
  const id = crypto.randomUUID();
  const storedName = `${transactionId}/${id}.${upload.ext}`;
  // Upload to the private Supabase Storage bucket first, then record metadata.
  uploadProofObject(storedName, upload.buffer, upload.mime);
  try {
    run(
      `INSERT INTO transaction_proofs (id, transaction_id, kind, file_name, stored_name, mime_type, size, sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      transactionId,
      kind,
      upload.originalName,
      storedName,
      upload.mime,
      upload.size,
      upload.sha256,
      nowIso()
    );
  } catch (error) {
    // Do not leave an orphan object if the metadata insert fails.
    try {
      removeProofObject(storedName);
    } catch {
      // ignore cleanup error and keep the original failure
    }
    throw error;
  }
  return { id, storedName };
}

/** Small PDF writer used for seeded, clearly labelled demo proofs. */
export function makeSimplePdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7e]/g, ' ');
  let content = 'BT\n/F1 12 Tf\n50 760 Td\n18 TL\n';
  for (const line of lines) content += `(${esc(line)}) Tj\nT*\n`;
  content += 'ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}endstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

// ---------------------------------------------------------------------------
// OCR + text extraction
// ---------------------------------------------------------------------------

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function extractPdfText(buffer: Buffer): Promise<{ text: string; confidence: number }> {
  try {
    const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (b: Buffer) => Promise<{ text: string }>;
    const data = await withTimeout(pdfParse(buffer), 10_000, 'PDF text extraction');
    const text = (data.text || '').trim();
    return { text, confidence: text.length >= 20 ? 95 : 0 };
  } catch {
    return { text: '', confidence: 0 };
  }
}

async function extractImageText(buffer: Buffer): Promise<{ text: string; confidence: number }> {
  type OcrWorker = { recognize: (b: Buffer) => Promise<{ data: { text: string; confidence: number } }>; terminate: () => Promise<unknown> };
  let worker: OcrWorker | null = null;
  try {
    const tesseract = await import('tesseract.js');
    worker = (await withTimeout(tesseract.createWorker('eng', 1), 30_000, 'OCR worker start')) as unknown as OcrWorker;
    const result = await withTimeout(worker!.recognize(buffer), 35_000, 'OCR');
    return { text: result.data.text || '', confidence: result.data.confidence || 0 };
  } catch {
    return { text: '', confidence: 0 };
  } finally {
    try {
      await worker?.terminate();
    } catch {
      // ignore cleanup errors
    }
  }
}

// ---------------------------------------------------------------------------
// Extraction helpers (exported for tests)
// ---------------------------------------------------------------------------

function parseNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function extractAmounts(text: string): { amount: number; currency: 'INR' | 'USD' | null }[] {
  const results: { amount: number; currency: 'INR' | 'USD' | null }[] = [];
  const normalized = text.replace(/\u00a0/g, ' ');
  const regex = /(₹|Rs\.?|INR|\$|USD)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(normalized))) {
    const n = parseNumber(m[2]);
    if (n !== null && n > 0) {
      const sym = m[1].toUpperCase();
      const currency = sym === '$' || sym === 'USD' ? 'USD' : 'INR';
      results.push({ amount: n, currency });
    }
  }
  if (results.length === 0) {
    const fallback = /(?:^|\s)([0-9][0-9,]*\.[0-9]{2})(?=\s|$)/g;
    while ((m = fallback.exec(normalized))) {
      const n = parseNumber(m[1]);
      if (n !== null && n > 0) results.push({ amount: n, currency: null });
    }
  }
  return results;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidDateKey(key) ? key : null;
}

export function extractDates(text: string): string[] {
  const dates = new Set<string>();
  const normalized = text.replace(/\u00a0/g, ' ');
  // YYYY-MM-DD or YYYY/MM/DD
  for (const m of normalized.matchAll(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) {
    const k = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (k) dates.add(k);
  }
  // DD/MM/YYYY or DD-MM-YYYY (assume day first for Indian context)
  for (const m of normalized.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    let k = validYmd(y, b, a);
    if (!k) k = validYmd(y, a, b);
    if (k) dates.add(k);
  }
  // 28 Dec 2026 / 28 December, 2026
  for (const m of normalized.matchAll(/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(20\d{2})\b/g)) {
    const month = MONTHS[m[2].toLowerCase()];
    if (month) {
      const k = validYmd(Number(m[3]), month, Number(m[1]));
      if (k) dates.add(k);
    }
  }
  // Dec 28, 2026
  for (const m of normalized.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(20\d{2})\b/g)) {
    const month = MONTHS[m[1].toLowerCase()];
    if (month) {
      const k = validYmd(Number(m[3]), month, Number(m[2]));
      if (k) dates.add(k);
    }
  }
  return Array.from(dates).sort();
}

function diffDays(a: string, b: string): number {
  return Math.abs(daysBetween(a, b));
}

interface FlagInput {
  code: string;
  label: string;
  severity: 'low' | 'medium' | 'high';
  detail: string;
}

/**
 * OCR and heuristic risk checks. These signals help reviewers prioritize work.
 * They never mark a transaction Verified; an authorized human always decides.
 */
export async function runRiskScan(transactionId: string): Promise<void> {
  const txn = get<{
    id: string;
    member_id: string;
    type: 'income' | 'expense' | 'reversal';
    amount: number;
    currency: 'INR' | 'USD';
    converted_amount: number | null;
    original_date: string;
    status: string;
    txn_reference_hash: string | null;
    description: string;
  }>('SELECT id, member_id, type, amount, currency, converted_amount, original_date, status, txn_reference_hash, description FROM transactions WHERE id = ?', transactionId);
  if (!txn) return;
  if (!['Pending', 'Under Review'].includes(txn.status)) return;

  const proofs = all<{
    id: string;
    kind: string;
    stored_name: string;
    mime_type: string;
    size: number;
    sha256: string;
  }>(`SELECT id, kind, stored_name, mime_type, size, sha256 FROM transaction_proofs WHERE transaction_id = ? ORDER BY kind = 'invoice', created_at`, transactionId);

  const flags: FlagInput[] = [];

  // Backdated submissions
  const ageDays = daysBetween(txn.original_date, todayKey());
  if (ageDays > 45) {
    flags.push({
      code: 'backdated',
      label: 'Backdated submission',
      severity: 'low',
      detail: `Claimed date is ${ageDays} days before today. Confirm the payment date in the proof.`,
    });
  }

  // Duplicate reference
  if (txn.txn_reference_hash) {
    const dupRef = get<{ id: string; ref: string; status: string }>(
      `SELECT id, ref, status FROM transactions WHERE txn_reference_hash = ? AND id <> ? AND status NOT IN ('Rejected','Draft') LIMIT 1`,
      txn.txn_reference_hash,
      transactionId
    );
    if (dupRef) {
      flags.push({
        code: 'duplicate_reference',
        label: 'Duplicate transaction reference',
        severity: 'high',
        detail: `The same reference already exists on ${dupRef.ref} (${dupRef.status}).`,
      });
    }
  }

  // Duplicate file hash
  for (const proof of proofs) {
    if (proof.kind !== 'proof') continue;
    const dupFile = get<{ ref: string; status: string }>(
      `SELECT t.ref, t.status FROM transaction_proofs p JOIN transactions t ON t.id = p.transaction_id
       WHERE p.sha256 = ? AND p.transaction_id <> ? AND t.status NOT IN ('Rejected','Draft') LIMIT 1`,
      proof.sha256,
      transactionId
    );
    if (dupFile) {
      flags.push({
        code: 'duplicate_file',
        label: 'Possible duplicate proof file',
        severity: 'high',
        detail: `This exact file is already attached to ${dupFile.ref} (${dupFile.status}).`,
      });
    }
  }

  const primary = proofs.find((p) => p.kind === 'proof') || proofs[0];
  let allText = '';
  let bestConfidence = 0;
  const amountsFound: { amount: number; currency: 'INR' | 'USD' | null }[] = [];
  const datesFound = new Set<string>();
  let ocrRan = false;

  for (const proof of proofs) {
    let buffer: Buffer;
    try {
      buffer = downloadProofObject(proof.stored_name);
    } catch {
      continue;
    }
    let text = '';
    let confidence = 0;
    if (proof.mime_type === 'application/pdf') {
      if (OCR_ENABLED) {
        const res = await extractPdfText(buffer);
        text = res.text;
        confidence = res.confidence;
        ocrRan = true;
      }
    } else if (proof.mime_type === 'image/jpeg' || proof.mime_type === 'image/png') {
      if (OCR_ENABLED && proof.size <= OCR_MAX_FILE_MB * 1024 * 1024) {
        const res = await extractImageText(buffer);
        text = res.text;
        confidence = res.confidence;
        ocrRan = true;
      }
      // Heuristic metadata check: never treated as proof of editing.
      const tail = buffer.subarray(Math.max(0, buffer.length - 250_000)).toString('latin1');
      const tools = ['Adobe Photoshop', 'GIMP', 'Snapseed', 'PicsArt', 'Pixlr', 'Lightroom', 'Photo Editor', 'Canva'];
      const foundTool = tools.find((tool) => tail.toLowerCase().includes(tool.toLowerCase()));
      if (foundTool) {
        flags.push({
          code: 'image_edit_metadata',
          label: 'Editing software signature found',
          severity: 'medium',
          detail: `File metadata mentions ${foundTool}. This is a heuristic signal, not proof that the image was altered.`,
        });
      }
      if (proof.size < 12 * 1024) {
        flags.push({
          code: 'very_small_image',
          label: 'Very small image file',
          severity: 'low',
          detail: 'Small or compressed screenshots may hide details. Check the proof carefully.',
        });
      }
    }
    if (proof.kind === 'proof') {
      allText += `\n${text}`;
      bestConfidence = Math.max(bestConfidence, confidence);
      for (const a of extractAmounts(text)) amountsFound.push(a);
      for (const d of extractDates(text)) datesFound.add(d);
    }
    run(
      'UPDATE transaction_proofs SET ocr_text = ?, ocr_confidence = ? WHERE id = ?',
      text.slice(0, 6000) || null,
      confidence || null,
      proof.id
    );
  }

  // Pick the detected proof amount that is closest to submitted (ties keep first).
  let chosenAmount: { amount: number; currency: 'INR' | 'USD' | null } | null = null;
  const sameCurrency = amountsFound.filter((a) => a.currency === txn.currency || a.currency === null);
  const pool = sameCurrency.length > 0 ? sameCurrency : amountsFound;
  if (pool.length > 0) {
    chosenAmount = pool.reduce((best, cur) => {
      const bestDiff = Math.abs(best.amount - txn.amount);
      const curDiff = Math.abs(cur.amount - txn.amount);
      if (curDiff < bestDiff) return cur;
      if (curDiff === bestDiff && best.currency === null && cur.currency !== null) return cur;
      return best;
    });
  }
  const detectedDates = Array.from(datesFound).sort();
  let chosenDate: string | null = detectedDates[0] || null;
  if (chosenDate && detectedDates.length > 0) {
    chosenDate = detectedDates.reduce((best, cur) =>
      diffDays(cur, txn.original_date) < diffDays(best, txn.original_date) ? cur : best
    );
  }
  if (primary) {
    run(
      'UPDATE transaction_proofs SET ocr_amount = ?, ocr_date = ? WHERE id = ?',
      chosenAmount?.amount ?? null,
      chosenDate,
      primary.id
    );
  }

  // Amount and date checks
  if (ocrRan) {
    const trimmed = allText.replace(/\s+/g, ' ').trim();
    if (!primary) {
      flags.push({
        code: 'missing_proof',
        label: 'Proof attachment missing',
        severity: 'high',
        detail: 'No proof file is attached to this submission.',
      });
    } else if (trimmed.length < 20 || bestConfidence < 55) {
      flags.push({
        code: 'unreadable_proof',
        label: 'Proof may be unreadable',
        severity: 'medium',
        detail: `OCR extracted very little text${bestConfidence ? ` (confidence ${Math.round(bestConfidence)}%)` : ''}. Review the file manually.`,
      });
    } else {
      if (amountsFound.length === 0) {
        flags.push({
          code: 'amount_not_detected',
          label: 'Amount not detected in proof',
          severity: 'low',
          detail: 'OCR did not detect a currency amount. Check the proof manually.',
        });
      } else {
        const tolerance = Math.max(1, txn.amount * 0.01);
        const matches = amountsFound.some((a) => Math.abs(a.amount - txn.amount) <= tolerance);
        if (!matches) {
          flags.push({
            code: 'amount_mismatch',
            label: 'Amount may not match the proof',
            severity: 'high',
            detail: `Submitted ${txn.currency} ${txn.amount}. OCR found amount candidates: ${amountsFound
              .slice(0, 4)
              .map((a) => `${a.currency || ''} ${a.amount}`)
              .join(', ')}.`,
          });
        }
        // Currency consistency
        const hasInrSymbol = /₹|\bINR\b|\bRs\.?\s*\d/i.test(allText);
        const hasUsdSymbol = /\$|\bUSD\b/i.test(allText);
        if (txn.currency === 'INR' && hasUsdSymbol && !hasInrSymbol) {
          flags.push({
            code: 'currency_mismatch',
            label: 'Currency mismatch',
            severity: 'medium',
            detail: 'The proof shows a USD symbol but the submission is in INR.',
          });
        } else if (txn.currency === 'USD' && hasInrSymbol && !hasUsdSymbol) {
          flags.push({
            code: 'currency_mismatch',
            label: 'Currency mismatch',
            severity: 'medium',
            detail: 'The proof shows an INR symbol but the submission is in USD.',
          });
        }
      }
      if (detectedDates.length === 0) {
        flags.push({
          code: 'date_not_detected',
          label: 'Date not detected in proof',
          severity: 'low',
          detail: 'OCR did not detect a payment date. Confirm the date manually.',
        });
      } else if (!detectedDates.some((d) => diffDays(d, txn.original_date) <= 2)) {
        flags.push({
          code: 'date_mismatch',
          label: 'Date may not match the proof',
          severity: 'medium',
          detail: `Submitted date ${txn.original_date}. OCR found: ${detectedDates.slice(0, 4).join(', ')}.`,
        });
      }
    }
  } else {
    flags.push({
      code: 'ocr_unavailable',
      label: 'Manual evidence review needed',
      severity: 'low',
      detail: 'Automatic text extraction was not available for this file. An administrator must review it manually.',
    });
  }

  const weights: Record<string, number> = {
    duplicate_file: 45,
    duplicate_reference: 40,
    amount_mismatch: 30,
    currency_mismatch: 25,
    unreadable_proof: 25,
    ocr_unavailable: 20,
    image_edit_metadata: 20,
    date_mismatch: 20,
    missing_proof: 40,
    backdated: 8,
    amount_not_detected: 10,
    date_not_detected: 5,
    very_small_image: 5,
  };
  let confidence = 96;
  for (const f of flags) confidence -= weights[f.code] ?? 10;
  confidence = Math.max(0, Math.min(100, Math.round(confidence)));

  // Replace only previous automatic flags (manual flags are kept).
  run("DELETE FROM verification_flags WHERE transaction_id = ? AND code NOT LIKE 'manual_%'", transactionId);
  for (const flag of flags) {
    run(
      'INSERT INTO verification_flags (id, transaction_id, code, label, severity, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(),
      transactionId,
      flag.code,
      flag.label,
      flag.severity,
      flag.detail,
      nowIso()
    );
  }
  // Tiered review: administrators configure the score threshold and the high-value amount (base currency).
  const scoreThreshold = Math.max(0, Math.min(100, Number(getSetting('riskReviewThreshold')) || 45));
  const manualValue = Math.max(0, Number(getSetting('riskManualValue')) || 50000);
  const highValue = manualValue > 0 && (txn.converted_amount ?? txn.amount) >= manualValue;
  if (highValue) {
    flags.push({
      code: 'high_value',
      label: 'High-value manual review',
      severity: 'low',
      detail: `Converted value meets or exceeds the admin-set manual review threshold. The record stays Pending or moves to Under Review for a human decision.`,
    });
    run('DELETE FROM verification_flags WHERE transaction_id = ? AND code = ?', transactionId, 'high_value');
    run(
      'INSERT INTO verification_flags (id, transaction_id, code, label, severity, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(),
      transactionId,
      'high_value',
      'High-value manual review',
      'low',
      `Converted value meets or exceeds the manual review threshold of ${manualValue}.`,
      nowIso()
    );
  }
  const risky = flags.some((f) => f.severity === 'high' || f.severity === 'medium') || confidence < scoreThreshold || highValue;
  run(
    'UPDATE transactions SET verification_confidence = ?, status = ?, updated_at = ? WHERE id = ?',
    confidence,
    risky ? 'Under Review' : txn.status,
    nowIso(),
    transactionId
  );
}

/** Run the scan without blocking the HTTP response. */
export function queueRiskScan(transactionId: string): void {
  setImmediate(() => {
    runRiskScan(transactionId)
      .then(() => {
        const txn = get<{ status: string }>('SELECT status FROM transactions WHERE id = ?', transactionId);
        if (txn && ['Pending', 'Under Review'].includes(txn.status)) {
          // If no reviewer and the scan finds no risk, the record stays Pending for human approval.
        }
      })
      .catch((error) => console.error('[verification] risk scan failed', transactionId, error));
  });
}
