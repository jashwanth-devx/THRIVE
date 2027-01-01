import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import multer from 'multer';
import { all, get, getSettings, run, tx } from '../db';
import { PROOF_MAX_FILE_MB } from '../config';
import { asyncRoute, HttpError, parseBody } from '../lib/http';
import {
  createNotification,
  findProfileById,
  ipOf,
  isAdmin,
  listAdminIds,
  logAudit,
  publicBaseUrl,
  requireAuth,
  requireRole,
  signValue,
  safeEqual,
  sha256,
  type ProfileRow,
} from '../lib/auth';
import {
  TX_SELECT,
  attachTransactionDetails,
  serializeEvent,
  serializeProof,
  serializeTransaction,
  type TxRow,
} from '../lib/serializers';
import {
  convertToBase,
  formatMoneyServer,
  getBaseCurrency,
} from '../lib/finance';
import {
  queueRiskScan,
  storeValidatedProof,
  validateUpload,
  type ValidatedUpload,
} from '../lib/verification';
import { downloadProofObject, removeProofObject } from '../lib/proof-storage';
import { evaluateAchievements } from '../lib/achievements';
import { nowIso, todayKey } from '../lib/time';
import {
  TRANSACTION_STATUSES,
  isValidDateKey,
  correctionSchema,
  disputeSchema,
  expenseSchema,
  incomeSchema,
  reversalSchema,
  reviewSchema,
} from '../../src/shared/validation';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: PROOF_MAX_FILE_MB * 1024 * 1024, files: 2, fields: 40 },
});

const uploadFields = upload.fields([
  { name: 'proof', maxCount: 1 },
  { name: 'invoice', maxCount: 1 },
]);

type UploadMap = Record<string, Express.Multer.File[]> | undefined;

function getUpload(req: Request, kind: 'proof' | 'invoice'): Express.Multer.File | undefined {
  const files = req.files as UploadMap;
  return files?.[kind]?.[0];
}

function validateFileField(file: Express.Multer.File | undefined, field: string): ValidatedUpload | undefined {
  if (!file) return undefined;
  try {
    return validateUpload(file);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid file.';
    throw new HttpError(422, message, 'BAD_FILE', { [field]: message });
  }
}

function parseTxForm(req: Request, type: string) {
  if (type === 'expense') return { parsed: parseBody(expenseSchema, req.body), type: 'expense' as const };
  if (type === 'income') return { parsed: parseBody(incomeSchema, req.body), type: 'income' as const };
  throw new HttpError(422, 'Transaction type must be income or expense.', 'BAD_TYPE');
}

function assertDateAllowed(dateKey: string, field = 'originalDate'): void {
  if (!isValidDateKey(dateKey)) {
    throw new HttpError(422, 'Choose a valid date.', 'VALIDATION_ERROR', { [field]: 'Choose a valid date.' });
  }
  if (dateKey > todayKey()) {
    throw new HttpError(422, 'The date cannot be in the future.', 'VALIDATION_ERROR', {
      [field]: 'The date cannot be in the future.',
    });
  }
  if (dateKey < '2000-01-01') {
    throw new HttpError(422, 'The date is too early.', 'VALIDATION_ERROR', { [field]: 'The date is too early.' });
  }
}

function assertProjectAccess(memberId: string, projectId: string | undefined): void {
  if (!projectId) return;
  const project = get<{ id: string; owner_id: string; archived_at: string | null }>(
    'SELECT id, owner_id, archived_at FROM projects WHERE id = ?',
    projectId
  );
  if (!project || project.archived_at) {
    throw new HttpError(422, 'Choose an active business or project.', 'VALIDATION_ERROR', {
      projectId: 'Choose an active business or project.',
    });
  }
  if (project.owner_id === memberId) return;
  const collab = get<{ project_id: string }>(
    'SELECT project_id FROM project_members WHERE project_id = ? AND member_id = ?',
    projectId,
    memberId
  );
  if (!collab) {
    throw new HttpError(403, 'You can only link records to projects you own or collaborate on.', 'PROJECT_ACCESS');
  }
}

function referenceHash(ref: string | undefined): string | null {
  if (!ref) return null;
  return sha256(ref.trim().toLowerCase().replace(/\s+/g, ' '));
}

function makeRef(prefix = 'TXN'): string {
  const day = todayKey().replace(/-/g, '').slice(2);
  return `${prefix}-${day}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function getDetail(id: string, member: NonNullable<Request['member']>) {
  const row = get<TxRow>(`${TX_SELECT} WHERE t.id = ?`, id);
  if (!row) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
  const isOwner = row.member_id === member.id;
  const admin = isAdmin(member);
  if (!isOwner && !admin) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
  if (row.status === 'Draft' && !isOwner) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');

  let txn = serializeTransaction(row);
  [txn] = attachTransactionDetails([txn], { includeFlags: admin, includeReviews: true, includeOcr: admin });
  if (!admin) txn.verificationConfidence = null;

  const disputes = all<{
    id: string;
    transaction_id: string;
    member_id: string;
    reason: string;
    status: string;
    resolution: string | null;
    resolved_by: string | null;
    resolver_name: string | null;
    created_at: string;
    resolved_at: string | null;
    member_name?: string;
  }>(
    `SELECT d.*, p.display_name AS member_name, r.display_name AS resolver_name
     FROM disputes d JOIN profiles p ON p.id = d.member_id LEFT JOIN profiles r ON r.id = d.resolved_by
     WHERE d.transaction_id = ? ORDER BY d.created_at DESC`,
    id
  ).map((d) => ({
    id: d.id,
    transactionId: d.transaction_id,
    memberId: d.member_id,
    memberName: d.member_name,
    reason: d.reason,
    status: d.status,
    resolution: d.resolution,
    resolvedBy: d.resolved_by,
    resolverName: d.resolver_name,
    createdAt: d.created_at,
    resolvedAt: d.resolved_at,
  }));

  const corrections = all<{
    id: string;
    transaction_id: string;
    member_id: string;
    member_name?: string;
    requested_changes: string;
    reason: string;
    status: string;
    reviewer_id: string | null;
    reviewer_name?: string | null;
    review_note: string | null;
    created_at: string;
    resolved_at: string | null;
  }>(
    `SELECT c.*, p.display_name AS member_name, r.display_name AS reviewer_name
     FROM correction_requests c JOIN profiles p ON p.id = c.member_id LEFT JOIN profiles r ON r.id = c.reviewer_id
     WHERE c.transaction_id = ? ORDER BY c.created_at DESC`,
    id
  ).map((c) => ({
    id: c.id,
    transactionId: c.transaction_id,
    memberId: c.member_id,
    memberName: c.member_name,
    requestedChanges: safeJson(c.requested_changes),
    reason: c.reason,
    status: c.status,
    reviewerId: c.reviewer_id,
    reviewerName: c.reviewer_name,
    reviewNote: c.review_note,
    createdAt: c.created_at,
    resolvedAt: c.resolved_at,
  }));

  const audit = all<{
    id: string;
    actor_id: string | null;
    actor_name?: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    details: string | null;
    ip: string | null;
    created_at: string;
  }>(
    `SELECT a.*, p.display_name AS actor_name FROM audit_logs a LEFT JOIN profiles p ON p.id = a.actor_id
     WHERE a.entity_type = 'transaction' AND a.entity_id = ? ORDER BY a.created_at DESC LIMIT 100`,
    id
  ).map((a) => ({
    id: a.id,
    actorId: a.actor_id,
    actorName: a.actor_name,
    action: a.action,
    details: safeJson(a.details),
    createdAt: a.created_at,
  }));

  const relatedRows = all<TxRow>(
    `${TX_SELECT} WHERE t.parent_transaction_id = ? OR t.id = (SELECT parent_transaction_id FROM transactions WHERE id = ?) ORDER BY t.created_at ASC`,
    id,
    id
  );
  const related = relatedRows.map(serializeTransaction);

  return { transaction: txn, disputes, corrections, audit, related };
}

function safeJson(value: string | null | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

interface CompiledList {
  where: string;
  params: (string | number)[];
  order: string;
  page: number;
  limit: number;
}

function canReadAllTransactions(req: Request): boolean {
  return isAdmin(req.member);
}

function compileListQuery(req: Request): CompiledList {
  const member = req.member!;
  const q = req.query;
  const admin = canReadAllTransactions(req);
  const where: string[] = [];
  const params: (string | number)[] = [];

  const memberId = typeof q.memberId === 'string' && q.memberId ? q.memberId : null;
  if (!admin) {
    if (memberId && memberId !== member.id) {
      throw new HttpError(403, 'You can only view your own transactions.', 'FORBIDDEN');
    }
    where.push('t.member_id = ?');
    params.push(member.id);
  } else if (memberId) {
    where.push('t.member_id = ?');
    params.push(memberId);
  }

  // Drafts stay private to their owner, even from other administrators.
  where.push("(t.status <> 'Draft' OR t.member_id = ?)");
  params.push(member.id);

  const statusRaw = typeof q.status === 'string' && q.status ? q.status : null;
  if (statusRaw === 'review') {
    where.push("t.status IN ('Pending','Under Review')");
  } else if (statusRaw) {
    const statuses = statusRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (statuses.some((s) => !(TRANSACTION_STATUSES as readonly string[]).includes(s))) {
      throw new HttpError(422, 'Unknown status filter.', 'BAD_FILTER');
    }
    where.push(`t.status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }

  const typeRaw = typeof q.type === 'string' && q.type && q.type !== 'all' ? q.type : null;
  if (typeRaw) {
    const types = typeRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (types.some((t) => !['income', 'expense', 'reversal'].includes(t))) {
      throw new HttpError(422, 'Unknown type filter.', 'BAD_FILTER');
    }
    where.push(`t.type IN (${types.map(() => '?').join(',')})`);
    params.push(...types);
  }

  const currency = typeof q.currency === 'string' && q.currency && q.currency !== 'all' ? q.currency : null;
  if (currency) {
    if (!['INR', 'USD'].includes(currency)) throw new HttpError(422, 'Unknown currency filter.', 'BAD_FILTER');
    where.push('t.currency = ?');
    params.push(currency);
  }

  const projectId = typeof q.projectId === 'string' && q.projectId ? q.projectId : null;
  if (projectId) {
    where.push('t.project_id = ?');
    params.push(projectId);
  }

  const from = typeof q.from === 'string' && isValidDateKey(q.from) ? q.from : null;
  if (from) {
    where.push('t.original_date >= ?');
    params.push(from);
  }
  const to = typeof q.to === 'string' && isValidDateKey(q.to) ? q.to : null;
  if (to) {
    where.push('t.original_date <= ?');
    params.push(to);
  }

  const search = typeof q.q === 'string' ? q.q.trim().slice(0, 100) : '';
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    where.push(
      "(t.ref LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.source LIKE ? ESCAPE '\\' OR t.category LIKE ? ESCAPE '\\' OR t.customer_name LIKE ? ESCAPE '\\' OR t.txn_reference LIKE ? ESCAPE '\\' OR pr.name LIKE ? ESCAPE '\\' OR p.display_name LIKE ? ESCAPE '\\')"
    );
    params.push(like, like, like, like, like, like, like, like);
  }

  const sorts: Record<string, string> = {
    date_desc: 't.original_date DESC, t.created_at DESC',
    date_asc: 't.original_date ASC, t.created_at ASC',
    amount_desc: 't.amount DESC',
    amount_asc: 't.amount ASC',
    created_desc: 't.created_at DESC',
    created_asc: 't.created_at ASC',
    status: 't.status ASC, t.original_date DESC',
  };
  const sortKey = typeof q.sort === 'string' && sorts[q.sort] ? q.sort : 'date_desc';

  const page = Math.max(1, Number.parseInt(String(q.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(q.limit || '20'), 10) || 20));

  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params, order: sorts[sortKey], page, limit };
}

export const transactionsRouter = Router();
transactionsRouter.use(requireAuth);

transactionsRouter.get(
  '/export.csv',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const compiled = compileListQuery(req);
    const rows = all<TxRow>(
      `SELECT t.*, p.display_name AS member_name, p.username AS member_username, pr.name AS project_name, v.display_name AS verified_by_name
       FROM transactions t JOIN profiles p ON p.id = t.member_id LEFT JOIN projects pr ON pr.id = t.project_id LEFT JOIN profiles v ON v.id = t.verified_by
       ${compiled.where} ORDER BY ${compiled.order} LIMIT 5000`,
      ...compiled.params
    );
    const esc = (value: unknown): string => {
      let s = value === null || value === undefined ? '' : String(value);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const header = [
      'Transaction ID',
      'Member',
      'Date',
      'Type',
      'Amount',
      'Currency',
      'Source or category',
      'Project',
      'Description',
      'Status',
      'Base currency',
      'Converted amount (base)',
      'Rate to base',
      'Rate date',
      'Verification date',
      'Created at',
    ];
    const lines = [header.map(esc).join(',')];
    for (const r of rows) {
      const t = serializeTransaction(r);
      lines.push(
        [
          t.ref,
          t.memberName || '',
          t.originalDate,
          t.type,
          t.amount.toFixed(2),
          t.currency,
          t.source || t.category || '',
          t.projectName || '',
          t.description,
          t.status,
          t.baseCurrency || getBaseCurrency(),
          t.convertedAmount ?? '',
          t.rateToBase ?? '',
          t.rateDate || '',
          t.status === 'Verified' ? t.verifiedAt || '' : '',
          t.createdAt,
        ]
          .map(esc)
          .join(',')
      );
    }
    const csv = '\uFEFF' + lines.join('\r\n') + '\r\n';
    logAudit(member.id, 'transactions.export', 'transactions', null, { count: rows.length, filters: req.query }, ipOf(req));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="thrive-transactions-${todayKey()}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  })
);

transactionsRouter.get(
  '/export.xls',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const compiled = compileListQuery(req);
    const rows = all<TxRow>(
      `SELECT t.*, p.display_name AS member_name, p.username AS member_username, pr.name AS project_name, v.display_name AS verified_by_name
       FROM transactions t JOIN profiles p ON p.id = t.member_id LEFT JOIN projects pr ON pr.id = t.project_id LEFT JOIN profiles v ON v.id = t.verified_by
       ${compiled.where} ORDER BY ${compiled.order} LIMIT 5000`,
      ...compiled.params
    );
    const xmlEsc = (value: unknown): string =>
      String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    const header = [
      'Transaction ID', 'Member', 'Date', 'Type', 'Amount', 'Currency', 'Source or category', 'Project',
      'Description', 'Status', 'Base currency', 'Converted amount (base)', 'Rate to base', 'Rate date',
      'Verification date', 'Created at',
    ];
    const numericColumns = new Set([4, 11, 12]);
    const rowXml = (cells: unknown[], bold = false) =>
      '<Row>' +
      cells
        .map((cell, i) => {
          const raw = String(cell ?? '');
          const isNum = !bold && numericColumns.has(i) && raw !== '' && Number.isFinite(Number(raw));
          return `<Cell${bold ? ' ss:StyleID="header"' : ''}><Data ss:Type="${isNum ? 'Number' : 'String'}">${xmlEsc(raw)}</Data></Cell>`;
        })
        .join('') +
      '</Row>';
    const body = rows
      .map((r) => {
        const t = serializeTransaction(r);
        return rowXml([
          t.ref, t.memberName || '', t.originalDate, t.type, t.amount.toFixed(2), t.currency,
          t.source || t.category || '', t.projectName || '', t.description, t.status,
          t.baseCurrency || getBaseCurrency(), t.convertedAmount ?? '', t.rateToBase ?? '', t.rateDate || '',
          t.status === 'Verified' ? t.verifiedAt || '' : '', t.createdAt,
        ]);
      })
      .join('');
    const xml =
      '<?xml version="1.0"?>' +
      '<?mso-application progid="Excel.Sheet"?>' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
      '<Styles><Style ss:ID="header"><Font ss:Bold="1"/><Interior ss:Color="#EDE9FE" ss:Pattern="Solid"/></Style></Styles>' +
      `<Worksheet ss:Name="Transactions"><Table>${rowXml(header, true)}${body}</Table></Worksheet></Workbook>`;
    logAudit(member.id, 'transactions.export', 'transactions', null, { count: rows.length, filters: req.query, format: 'xls' }, ipOf(req));
    res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="thrive-transactions-${todayKey()}.xls"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(xml);
  })
);

transactionsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const compiled = compileListQuery(req);
    const total =
      get<{ c: number }>(
        `SELECT COUNT(*) AS c FROM transactions t JOIN profiles p ON p.id = t.member_id LEFT JOIN projects pr ON pr.id = t.project_id ${compiled.where}`,
        ...compiled.params
      )?.c ?? 0;
    const rows = all<TxRow>(
      `${TX_SELECT} ${compiled.where} ORDER BY ${compiled.order} LIMIT ? OFFSET ?`,
      ...compiled.params,
      compiled.limit,
      (compiled.page - 1) * compiled.limit
    );
    const admin = canReadAllTransactions(req);
    let items = rows.map(serializeTransaction);
    items = attachTransactionDetails(items, { includeFlags: admin, includeOcr: admin, includeReviews: false });
    if (!admin) items = items.map((t) => ({ ...t, verificationConfidence: null }));
    res.json({
      rows: items,
      total,
      page: compiled.page,
      limit: compiled.limit,
      pages: Math.max(1, Math.ceil(total / compiled.limit)),
    });
  })
);

transactionsRouter.post(
  '/',
  uploadFields,
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const { parsed, type } = parseTxForm(req, String(req.body.type || ''));
    assertDateAllowed(parsed.originalDate);
    assertProjectAccess(member.id, parsed.projectId);

    const proofUpload = validateFileField(getUpload(req, 'proof'), 'proof');
    const invoiceUpload = validateFileField(getUpload(req, 'invoice'), 'invoice');
    const submitting = parsed.action === 'submit';
    const settings = getSettings();

    if (submitting && !parsed.verifyAccurate) {
      throw new HttpError(422, 'Confirm that the information is accurate before submitting.', 'VALIDATION_ERROR', {
        verifyAccurate: 'Please confirm that the information is accurate.',
      });
    }
    if (submitting && type === 'income' && !proofUpload) {
      throw new HttpError(422, 'Proof of payment is required for income.', 'VALIDATION_ERROR', {
        proof: 'Upload proof of payment (JPG, PNG or PDF).',
      });
    }
    if (submitting && type === 'expense' && settings.expenseRequireProof && !proofUpload) {
      throw new HttpError(422, 'A receipt is required for expenses in this community.', 'VALIDATION_ERROR', {
        proof: 'Upload a receipt (JPG, PNG or PDF).',
      });
    }

    const money = await convertToBase(parsed.amount, parsed.currency);
    const id = crypto.randomUUID();
    const ref = makeRef('TXN');
    const now = nowIso();
    const status = submitting ? 'Pending' : 'Draft';
    const source = type === 'income' ? parsed.source : null;
    const category = type === 'expense' ? parsed.category : null;
    const refHash = referenceHash(parsed.txnReference);

    tx(() => {
      run(
        `INSERT INTO transactions
         (id, ref, member_id, type, amount, currency, original_amount, original_currency, original_date, source, category, project_id, payment_method,
          txn_reference, txn_reference_hash, invoice_number, customer_name, description, notes, status, rate_to_base, rate_date, converted_amount, base_currency, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        ref,
        member.id,
        type,
        parsed.amount,
        parsed.currency,
        parsed.amount,
        parsed.currency,
        parsed.originalDate,
        source,
        category,
        parsed.projectId || null,
        parsed.paymentMethod,
        parsed.txnReference || null,
        refHash,
        parsed.invoiceNumber || null,
        parsed.customerName || null,
        parsed.description,
        parsed.notes || null,
        status,
        money.rateToBase,
        money.rateDate,
        money.convertedAmount,
        money.baseCurrency,
        now,
        now
      );
      if (proofUpload) storeValidatedProof(id, 'proof', proofUpload);
      if (invoiceUpload) storeValidatedProof(id, 'invoice', invoiceUpload);
    });

    logAudit(
      member.id,
      submitting ? 'transaction.submit' : 'transaction.draft',
      'transaction',
      id,
      { ref, type, status, amount: parsed.amount, currency: parsed.currency },
      ipOf(req)
    );

    if (submitting) {
      const amountText = formatMoneyServer(parsed.amount, parsed.currency);
      for (const adminId of listAdminIds()) {
        if (adminId === member.id) continue;
        createNotification(
          adminId,
          'proof',
          'New submission needs review',
          `${member.displayName} submitted ${type === 'income' ? 'income' : 'an expense'} of ${amountText}. Open the verification queue to review it.`,
          `/app/admin?tab=review&tx=${id}`
        );
      }
      if (proofUpload) queueRiskScan(id);
    }

    res.status(201).json(getDetail(id, member));
  })
);

transactionsRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    res.json(getDetail(req.params.id, req.member!));
  })
);

transactionsRouter.patch(
  '/:id',
  uploadFields,
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<TxRow>('SELECT * FROM transactions WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) {
      throw new HttpError(403, 'You can only edit your own drafts.', 'FORBIDDEN');
    }
    if (existing.status !== 'Draft') {
      throw new HttpError(409, 'Only drafts can be edited directly. Submit a correction request for an unverified record.', 'NOT_DRAFT');
    }
    if (!['income', 'expense'].includes(existing.type)) {
      throw new HttpError(409, 'This draft cannot be edited.', 'NOT_EDITABLE');
    }

    const { parsed, type } = parseTxForm(req, existing.type);
    assertDateAllowed(parsed.originalDate);
    assertProjectAccess(member.id, parsed.projectId);

    const proofUpload = validateFileField(getUpload(req, 'proof'), 'proof');
    const invoiceUpload = validateFileField(getUpload(req, 'invoice'), 'invoice');
    const existingProofs = all<{ id: string; kind: string; stored_name: string }>(
      'SELECT id, kind, stored_name FROM transaction_proofs WHERE transaction_id = ?',
      existing.id
    );
    const submitting = parsed.action === 'submit';
    const hasProofAfter = !!proofUpload || existingProofs.some((p) => p.kind === 'proof');
    const settings = getSettings();

    if (submitting && !parsed.verifyAccurate) {
      throw new HttpError(422, 'Confirm that the information is accurate before submitting.', 'VALIDATION_ERROR', {
        verifyAccurate: 'Please confirm that the information is accurate.',
      });
    }
    if (submitting && type === 'income' && !hasProofAfter) {
      throw new HttpError(422, 'Proof of payment is required for income.', 'VALIDATION_ERROR', {
        proof: 'Upload proof of payment (JPG, PNG or PDF).',
      });
    }
    if (submitting && type === 'expense' && settings.expenseRequireProof && !hasProofAfter) {
      throw new HttpError(422, 'A receipt is required for expenses in this community.', 'VALIDATION_ERROR', {
        proof: 'Upload a receipt (JPG, PNG or PDF).',
      });
    }

    const money = await convertToBase(parsed.amount, parsed.currency);
    const status = submitting ? 'Pending' : 'Draft';
    const source = type === 'income' ? parsed.source : null;
    const category = type === 'expense' ? parsed.category : null;
    const refHash = referenceHash(parsed.txnReference);
    const toUnlink: string[] = [];

    tx(() => {
      const replace = (kind: 'proof' | 'invoice', upload: ValidatedUpload | undefined) => {
        if (!upload) return;
        for (const p of existingProofs.filter((x) => x.kind === kind)) {
          run('DELETE FROM transaction_proofs WHERE id = ?', p.id);
          toUnlink.push(p.stored_name);
        }
        storeValidatedProof(existing.id, kind, upload);
      };
      replace('proof', proofUpload);
      replace('invoice', invoiceUpload);

      run(
        `UPDATE transactions SET amount = ?, currency = ?, original_amount = ?, original_currency = ?, original_date = ?, source = ?, category = ?,
           project_id = ?, payment_method = ?, txn_reference = ?, txn_reference_hash = ?, invoice_number = ?, customer_name = ?, description = ?, notes = ?,
           status = ?, verification_confidence = NULL, rate_to_base = ?, rate_date = ?, converted_amount = ?, base_currency = ?, updated_at = ?
         WHERE id = ? AND status = 'Draft'`,
        parsed.amount,
        parsed.currency,
        parsed.amount,
        parsed.currency,
        parsed.originalDate,
        source,
        category,
        parsed.projectId || null,
        parsed.paymentMethod,
        parsed.txnReference || null,
        refHash,
        parsed.invoiceNumber || null,
        parsed.customerName || null,
        parsed.description,
        parsed.notes || null,
        status,
        money.rateToBase,
        money.rateDate,
        money.convertedAmount,
        money.baseCurrency,
        nowIso(),
        existing.id
      );
      if (submitting) run('DELETE FROM verification_flags WHERE transaction_id = ?', existing.id);
    });
    for (const storedName of toUnlink) {
      try {
        removeProofObject(storedName);
      } catch {
        // best-effort cleanup of replaced draft proof objects
      }
    }

    logAudit(member.id, submitting ? 'transaction.submit' : 'transaction.draft_update', 'transaction', existing.id, {
      ref: existing.ref,
      amount: parsed.amount,
      currency: parsed.currency,
    }, ipOf(req));

    if (submitting) {
      const amountText = formatMoneyServer(parsed.amount, parsed.currency);
      for (const adminId of listAdminIds()) {
        if (adminId === member.id) continue;
        createNotification(
          adminId,
          'proof',
          'New submission needs review',
          `${member.displayName} submitted ${type === 'income' ? 'income' : 'an expense'} of ${amountText}. Open the verification queue to review it.`,
          `/app/admin?tab=review&tx=${existing.id}`
        );
      }
      if (hasProofAfter) queueRiskScan(existing.id);
    }

    res.json(getDetail(existing.id, member));
  })
);

transactionsRouter.post(
  '/:id/review',
  requireRole('owner', 'admin'),
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const body = parseBody(reviewSchema, req.body ?? {});
    const existing = get<TxRow>(`${TX_SELECT} WHERE t.id = ?`, req.params.id);
    if (!existing) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
    if (existing.member_id === actor.id) {
      throw new HttpError(403, 'You cannot review or approve your own submission. Ask another administrator.', 'SELF_REVIEW');
    }
    if (['Draft', 'Verified', 'Reversed', 'Rejected', 'Disputed'].includes(existing.status)) {
      const message =
        existing.status === 'Disputed'
          ? 'This record has an open dispute. Resolve the dispute instead.'
          : 'This transaction cannot be reviewed in its current state.';
      throw new HttpError(409, message, 'INVALID_STATE');
    }
    const note = body.note;
    const now = nowIso();

    if (body.action === 'reject' && !note) {
      throw new HttpError(422, 'A reason is required to reject a submission.', 'VALIDATION_ERROR', {
        note: 'Add a clear reason for the member.',
      });
    }
    if (body.action === 'request_info' && !note) {
      throw new HttpError(422, 'Add a message that tells the member what is missing.', 'VALIDATION_ERROR', {
        note: 'Describe the information you need.',
      });
    }
    if (body.action === 'flag' && !(body.flagLabel || note)) {
      throw new HttpError(422, 'Add a flag label or note.', 'VALIDATION_ERROR', {
        note: 'Describe the risk you are flagging.',
      });
    }

    let newlyEarned: unknown[] = [];
    const source = existing.type;
    const amountText = formatMoneyServer(existing.amount, existing.currency);

    if (body.action === 'approve') {
      const proof = get<{ id: string }>(
        "SELECT id FROM transaction_proofs WHERE transaction_id = ? AND kind = 'proof' LIMIT 1",
        existing.id
      );
      if (source === 'income' && !proof) {
        throw new HttpError(409, 'Income cannot be verified without a proof attachment.', 'PROOF_REQUIRED');
      }
      if (source === 'expense' && getSettings().expenseRequireProof && !proof) {
        throw new HttpError(409, 'An expense receipt is required by the current community settings.', 'PROOF_REQUIRED');
      }
      const highFlags = all<{ id: string; label: string }>(
        "SELECT id, label FROM verification_flags WHERE transaction_id = ? AND resolved = 0 AND severity = 'high'",
        existing.id
      );
      if (highFlags.length > 0) {
        if (!body.overrideHighRisk) {
          throw new HttpError(
            409,
            `Resolve high-risk flags first or explicitly override them: ${highFlags.map((f) => f.label).join(', ')}.`,
            'HIGH_RISK_FLAGS'
          );
        }
        if (!note) {
          throw new HttpError(422, 'Add a review note that explains the high-risk override.', 'VALIDATION_ERROR', {
            note: 'Explain why you are approving despite the high-risk flags.',
          });
        }
      }
      tx(() => {
        run(
          "UPDATE transactions SET status = 'Verified', verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?",
          actor.id,
          now,
          now,
          existing.id
        );
        run(
          'UPDATE verification_flags SET resolved = 1, resolved_by = ? WHERE transaction_id = ? AND resolved = 0',
          actor.id,
          existing.id
        );
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'approve', ?, ?)",
          crypto.randomUUID(),
          existing.id,
          actor.id,
          note || (highFlags.length ? 'Approved with high-risk override.' : 'Approved after proof review.'),
          now
        );
      });
      logAudit(actor.id, 'transaction.approve', 'transaction', existing.id, {
        ref: existing.ref,
        memberId: existing.member_id,
        amount: existing.amount,
        currency: existing.currency,
        overrideHighRisk: highFlags.length > 0,
        highRiskFlags: highFlags.map((f) => f.label),
      }, ipOf(req));
      createNotification(
        existing.member_id,
        'proof',
        source === 'income' ? 'Earning verified' : 'Expense verified',
        `${amountText}${existing.project_name ? ` for ${existing.project_name}` : ''} is now Verified and counts toward verified totals and leaderboards.`,
        `/app/transactions/${existing.id}`
      );
      const owner = findProfileById(existing.member_id);
      if (owner) {
        run(
          'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          crypto.randomUUID(),
          owner.id,
          source === 'income' ? 'verified_earning' : 'verified_expense',
          source === 'income' ? `${owner.display_name} verified a new earning` : `${owner.display_name} recorded a verified expense`,
          `A ${source} record${existing.project_name ? ` linked to ${existing.project_name}` : ''} passed proof review.${existing.project_name ? '' : ' Proof and private details stay hidden.'}`,
          `/m/${owner.username}`,
          owner.public_profile ? 1 : 0,
          now
        );
      }
      newlyEarned = evaluateAchievements(existing.member_id);
    } else if (body.action === 'reject') {
      tx(() => {
        run(
          "UPDATE transactions SET status = 'Rejected', verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?",
          actor.id,
          now,
          now,
          existing.id
        );
        run(
          'UPDATE verification_flags SET resolved = 1, resolved_by = ? WHERE transaction_id = ? AND resolved = 0',
          actor.id,
          existing.id
        );
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'reject', ?, ?)",
          crypto.randomUUID(),
          existing.id,
          actor.id,
          note,
          now
        );
      });
      logAudit(actor.id, 'transaction.reject', 'transaction', existing.id, {
        ref: existing.ref,
        memberId: existing.member_id,
        reason: note,
      }, ipOf(req));
      createNotification(
        existing.member_id,
        'proof',
        'Proof rejected',
        `${amountText} was not verified. Reason: ${note}. You can open the record and submit a dispute if you disagree.`,
        `/app/transactions/${existing.id}`
      );
    } else if (body.action === 'request_info') {
      tx(() => {
        run("UPDATE transactions SET status = 'Under Review', updated_at = ? WHERE id = ?", now, existing.id);
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'request_info', ?, ?)",
          crypto.randomUUID(),
          existing.id,
          actor.id,
          note || null,
          now
        );
      });
      logAudit(actor.id, 'transaction.request_info', 'transaction', existing.id, { ref: existing.ref, note }, ipOf(req));
      createNotification(
        existing.member_id,
        'proof',
        'More information requested',
        `A reviewer asked for more information about ${amountText}: ${note}`,
        `/app/transactions/${existing.id}`
      );
    } else if (body.action === 'under_review') {
      tx(() => {
        run("UPDATE transactions SET status = 'Under Review', updated_at = ? WHERE id = ?", now, existing.id);
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'under_review', ?, ?)",
          crypto.randomUUID(),
          existing.id,
          actor.id,
          note || null,
          now
        );
      });
      logAudit(actor.id, 'transaction.under_review', 'transaction', existing.id, { ref: existing.ref, note }, ipOf(req));
    } else if (body.action === 'flag') {
      const label = body.flagLabel || note || 'Manual review flag';
      const severity = body.flagSeverity || 'medium';
      const code = `manual_${crypto.randomBytes(3).toString('hex')}`;
      tx(() => {
        run(
          'INSERT INTO verification_flags (id, transaction_id, code, label, severity, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          crypto.randomUUID(),
          existing.id,
          code,
          label.slice(0, 120),
          severity,
          note || null,
          now
        );
        run("UPDATE transactions SET status = 'Under Review', updated_at = ? WHERE id = ?", now, existing.id);
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'flag', ?, ?)",
          crypto.randomUUID(),
          existing.id,
          actor.id,
          note || label,
          now
        );
      });
      logAudit(actor.id, 'transaction.flag', 'transaction', existing.id, { ref: existing.ref, label, severity, note }, ipOf(req));
    }

    res.json({ ...getDetail(existing.id, actor), newlyEarned });
  })
);

transactionsRouter.post(
  '/:id/dispute',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(disputeSchema, req.body ?? {});
    const existing = get<TxRow>('SELECT * FROM transactions WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) {
      throw new HttpError(403, 'You can only dispute your own submission.', 'FORBIDDEN');
    }
    if (existing.status !== 'Rejected') {
      throw new HttpError(409, 'Only rejected submissions can be disputed.', 'INVALID_STATE');
    }
    const open = get<{ id: string }>("SELECT id FROM disputes WHERE transaction_id = ? AND status = 'Open'", existing.id);
    if (open) throw new HttpError(409, 'A dispute is already open for this transaction.', 'DISPUTE_EXISTS');
    const id = crypto.randomUUID();
    const now = nowIso();
    tx(() => {
      run(
        "INSERT INTO disputes (id, transaction_id, member_id, reason, status, created_at) VALUES (?, ?, ?, ?, 'Open', ?)",
        id,
        existing.id,
        member.id,
        body.reason,
        now
      );
      run("UPDATE transactions SET status = 'Disputed', updated_at = ? WHERE id = ?", now, existing.id);
      run(
        "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'dispute', ?, ?)",
        crypto.randomUUID(),
        existing.id,
        member.id,
        body.reason,
        now
      );
    });
    logAudit(member.id, 'transaction.dispute', 'transaction', existing.id, { ref: existing.ref, disputeId: id, reason: body.reason }, ipOf(req));
    for (const adminId of listAdminIds()) {
      if (adminId === member.id) continue;
      createNotification(
        adminId,
        'proof',
        'Dispute opened',
        `${member.displayName} disputed the rejection of ${existing.ref}. Review the reason and resolve the dispute.`,
        `/app/admin?tab=disputes&dispute=${id}`
      );
    }
    res.status(201).json(getDetail(existing.id, member));
  })
);

transactionsRouter.post(
  '/:id/correction',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(correctionSchema, req.body ?? {});
    const existing = get<TxRow>('SELECT * FROM transactions WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) {
      throw new HttpError(403, 'You can only request corrections for your own records.', 'FORBIDDEN');
    }
    if (!['Verified', 'Pending', 'Under Review'].includes(existing.status)) {
      throw new HttpError(409, 'This record cannot be corrected in its current state. Use a dispute for a rejected record.', 'INVALID_STATE');
    }
    const open = get<{ id: string }>("SELECT id FROM correction_requests WHERE transaction_id = ? AND status = 'Open'", existing.id);
    if (open) throw new HttpError(409, 'A correction request is already open for this transaction.', 'CORRECTION_EXISTS');

    const changes: Record<string, string | number> = {};
    if (body.amount !== undefined) changes.amount = body.amount;
    if (body.originalDate !== undefined) {
      assertDateAllowed(body.originalDate, 'originalDate');
      changes.originalDate = body.originalDate;
    }
    if (body.source !== undefined) changes.source = body.source;
    if (body.category !== undefined) changes.category = body.category;
    if (body.description !== undefined) changes.description = body.description;
    if (body.customerName !== undefined) changes.customerName = body.customerName;
    if (Object.keys(changes).length === 0) {
      throw new HttpError(422, 'Change at least one field before requesting a correction.', 'VALIDATION_ERROR', {
        form: 'Enter at least one corrected value.',
      });
    }
    const id = crypto.randomUUID();
    const now = nowIso();
    run(
      "INSERT INTO correction_requests (id, transaction_id, member_id, requested_changes, reason, status, created_at) VALUES (?, ?, ?, ?, ?, 'Open', ?)",
      id,
      existing.id,
      member.id,
      JSON.stringify(changes),
      body.reason,
      now
    );
    logAudit(member.id, 'transaction.correction_request', 'transaction', existing.id, { ref: existing.ref, correctionId: id, changes, reason: body.reason }, ipOf(req));
    for (const adminId of listAdminIds()) {
      if (adminId === member.id) continue;
      createNotification(
        adminId,
        'proof',
        'Correction requested',
        `${member.displayName} requested a correction to ${existing.ref}. Review the requested changes and audit the decision.`,
        `/app/admin?tab=corrections&correction=${id}`
      );
    }
    res.status(201).json(getDetail(existing.id, member));
  })
);

transactionsRouter.post(
  '/:id/reverse',
  requireRole('owner', 'admin'),
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const body = parseBody(reversalSchema, req.body ?? {});
    const existing = get<TxRow>(`${TX_SELECT} WHERE t.id = ?`, req.params.id);
    if (!existing) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
    if (existing.status !== 'Verified' || !['income', 'expense'].includes(existing.type)) {
      throw new HttpError(409, 'Only verified income or expense records can be reversed.', 'INVALID_STATE');
    }
    const already = get<{ id: string }>('SELECT id FROM transactions WHERE parent_transaction_id = ?', existing.id);
    if (already) throw new HttpError(409, 'This record already has a reversal.', 'ALREADY_REVERSED');

    const reversalId = crypto.randomUUID();
    const ref = makeRef('REV');
    const now = nowIso();
    const today = todayKey();
    tx(() => {
      run("UPDATE transactions SET status = 'Reversed', updated_at = ? WHERE id = ?", now, existing.id);
      run('UPDATE verification_flags SET resolved = 1, resolved_by = ? WHERE transaction_id = ? AND resolved = 0', actor.id, existing.id);
      run(
        `INSERT INTO transactions
         (id, ref, member_id, type, reversal_of_type, amount, currency, original_amount, original_currency, original_date, source, category, project_id, payment_method,
          txn_reference, invoice_number, customer_name, description, notes, status, verification_confidence, rate_to_base, rate_date, converted_amount, base_currency,
          verified_by, verified_at, parent_transaction_id, created_at, updated_at)
         VALUES (?, ?, ?, 'reversal', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Reversal', NULL, NULL, ?, ?, ?, 'Reversed', 100, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        reversalId,
        ref,
        existing.member_id,
        existing.type,
        existing.amount,
        existing.currency,
        existing.original_amount,
        existing.original_currency,
        today,
        existing.source,
        existing.category,
        existing.project_id,
        existing.customer_name,
        `Reversal of ${existing.ref}`,
        body.reason,
        existing.rate_to_base,
        existing.rate_date,
        existing.converted_amount,
        existing.base_currency,
        actor.id,
        now,
        existing.id,
        now,
        now
      );
      run(
        "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'reverse', ?, ?)",
        crypto.randomUUID(),
        existing.id,
        actor.id,
        body.reason,
        now
      );
      run(
        "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'reversal_recorded', ?, ?)",
        crypto.randomUUID(),
        reversalId,
        actor.id,
        `Reversal of ${existing.ref}: ${body.reason}`,
        now
      );
    });
    logAudit(actor.id, 'transaction.reverse', 'transaction', existing.id, {
      ref: existing.ref,
      reversalId,
      reversalRef: ref,
      reason: body.reason,
      amount: existing.amount,
      currency: existing.currency,
    }, ipOf(req));
    createNotification(
      existing.member_id,
      'proof',
      'Verified record reversed',
      `${existing.ref} (${formatMoneyServer(existing.amount, existing.currency)}) was reversed. Reason: ${body.reason}. The reversal now reduces the relevant verified total.`,
      `/app/transactions/${reversalId}`
    );
    res.status(201).json({ ...getDetail(existing.id, actor), reversalId });
  })
);

// ---------------------------------------------------------------------------
// Private proof access: short-lived signed URLs, issued only after an access check.
// ---------------------------------------------------------------------------

export const proofsRouter = Router();

proofsRouter.get('/signed/:proofId', (req, res, next) => {
  try {
    const proofId = req.params.proofId;
    const expiresRaw = String(req.query.expires || '');
    const sig = String(req.query.sig || '');
    const expires = Number(expiresRaw);
    if (!Number.isFinite(expires) || expires < Date.now()) {
      throw new HttpError(403, 'This proof link has expired. Open the transaction again.', 'LINK_EXPIRED');
    }
    const expected = signValue(`${proofId}.${expiresRaw}`);
    if (!sig || !safeEqual(sig, expected)) {
      throw new HttpError(403, 'This proof link is not valid.', 'BAD_SIGNATURE');
    }
    const proof = get<{ stored_name: string; mime_type: string; file_name: string }>(
      'SELECT stored_name, mime_type, file_name FROM transaction_proofs WHERE id = ?',
      proofId
    );
    if (!proof) throw new HttpError(404, 'Proof not found.', 'NOT_FOUND');
    let bytes: Buffer;
    try {
      bytes = downloadProofObject(proof.stored_name);
    } catch {
      throw new HttpError(404, 'Proof file is missing.', 'NOT_FOUND');
    }
    res.setHeader('Content-Type', proof.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${proof.file_name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (proof.mime_type === 'application/pdf') res.setHeader('Content-Security-Policy', 'sandbox');
    res.send(bytes);
  } catch (error) {
    next(error);
  }
});

proofsRouter.get(
  '/:proofId/signed',
  requireAuth,
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const proof = get<{
      id: string;
      transaction_id: string;
      kind: string;
      member_id: string;
      status: string;
    }>(
      `SELECT tp.id, tp.transaction_id, tp.kind, t.member_id, t.status FROM transaction_proofs tp JOIN transactions t ON t.id = tp.transaction_id WHERE tp.id = ?`,
      req.params.proofId
    );
    if (!proof) throw new HttpError(404, 'Proof not found.', 'NOT_FOUND');
    const isOwner = proof.member_id === member.id;
    const admin = isAdmin(member);
    if (!isOwner && !(admin && proof.status !== 'Draft')) {
      throw new HttpError(403, 'You do not have access to this proof.', 'FORBIDDEN');
    }
    const expires = Date.now() + 5 * 60 * 1000;
    const sig = signValue(`${proof.id}.${expires}`);
    logAudit(member.id, 'transaction.proof_view', 'transaction', proof.transaction_id, { proofId: proof.id, kind: proof.kind }, ipOf(req));
    res.json({
      url: `/api/proofs/signed/${proof.id}?expires=${expires}&sig=${encodeURIComponent(sig)}`,
      expiresAt: new Date(expires).toISOString(),
    });
  })
);

// Keep these imports used so future route additions do not silently drop them.
void serializeProof;
void serializeEvent;
void publicBaseUrl;
void getBaseCurrency;
void ({} as ProfileRow | undefined);
