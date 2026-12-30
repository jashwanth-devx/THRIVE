import { all, get } from '../db';
import { getProjectFinancials } from './finance';
import { levelFromXp } from './achievements';
import type {
  CommunityEvent,
  LeaderboardRow,
  NotificationItem,
  Project,
  ProofSummary,
  ReviewEntry,
  Transaction,
  VerificationFlag,
} from '../../src/shared/types';

export interface TxRow {
  id: string;
  ref: string;
  member_id: string;
  member_name?: string;
  member_username?: string;
  type: 'income' | 'expense' | 'reversal';
  reversal_of_type?: 'income' | 'expense' | null;
  amount: number;
  currency: string;
  original_amount: number;
  original_currency: string;
  original_date: string;
  source: string | null;
  category: string | null;
  project_id: string | null;
  project_name?: string | null;
  payment_method: string | null;
  txn_reference: string | null;
  txn_reference_hash?: string | null;
  invoice_number: string | null;
  customer_name: string | null;
  description: string;
  notes: string | null;
  status: string;
  verification_confidence: number | null;
  rate_to_base: number | null;
  rate_date: string | null;
  converted_amount: number | null;
  base_currency: string | null;
  verified_by: string | null;
  verified_by_name?: string | null;
  verified_at: string | null;
  parent_transaction_id: string | null;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

export const TX_SELECT = `
  SELECT t.*, p.display_name AS member_name, p.username AS member_username, p.avatar_color AS member_avatar_color,
         pr.name AS project_name, v.display_name AS verified_by_name
  FROM transactions t
  JOIN profiles p ON p.id = t.member_id
  LEFT JOIN projects pr ON pr.id = t.project_id
  LEFT JOIN profiles v ON v.id = t.verified_by
`;

export function serializeTransaction(row: TxRow): Transaction {
  return {
    id: row.id,
    ref: row.ref,
    memberId: row.member_id,
    memberName: row.member_name,
    memberUsername: row.member_username,
    type: row.type,
    reversalOfType: row.reversal_of_type || null,
    amount: row.amount,
    currency: row.currency,
    originalAmount: row.original_amount,
    originalCurrency: row.original_currency,
    originalDate: row.original_date,
    source: row.source,
    category: row.category,
    projectId: row.project_id,
    projectName: row.project_name || null,
    paymentMethod: row.payment_method,
    txnReference: row.txn_reference,
    invoiceNumber: row.invoice_number,
    customerName: row.customer_name,
    description: row.description,
    notes: row.notes,
    status: row.status,
    verificationConfidence: row.verification_confidence,
    rateToBase: row.rate_to_base,
    rateDate: row.rate_date,
    convertedAmount: row.converted_amount,
    baseCurrency: row.base_currency || undefined,
    verifiedBy: row.verified_by,
    verifiedByName: row.verified_by_name || null,
    verifiedAt: row.verified_at,
    parentTransactionId: row.parent_transaction_id,
    isDemo: !!row.is_demo,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } as Transaction;
}

export function serializeProof(
  row: {
    id: string;
    kind: string;
    file_name: string;
    mime_type: string;
    size: number;
    sha256?: string;
    ocr_text: string | null;
    ocr_amount: number | null;
    ocr_date: string | null;
    ocr_confidence: number | null;
  },
  includeOcr: boolean
): ProofSummary & { sha256?: string } {
  return {
    id: row.id,
    kind: row.kind === 'invoice' ? 'invoice' : 'proof',
    fileName: row.file_name,
    mimeType: row.mime_type,
    size: row.size,
    ...(includeOcr
      ? {
          ocrText: row.ocr_text,
          ocrAmount: row.ocr_amount,
          ocrDate: row.ocr_date,
          ocrConfidence: row.ocr_confidence,
          sha256: row.sha256,
        }
      : {}),
  };
}

export function attachTransactionDetails(rows: Transaction[], options?: { includeFlags?: boolean; includeReviews?: boolean; includeOcr?: boolean }): Transaction[] {
  if (rows.length === 0) return rows;
  const includeFlags = options?.includeFlags ?? true;
  const includeReviews = options?.includeReviews ?? false;
  const includeOcr = options?.includeOcr ?? false;
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const proofRows = all<{
    id: string;
    transaction_id: string;
    kind: string;
    file_name: string;
    mime_type: string;
    size: number;
    sha256: string;
    ocr_text: string | null;
    ocr_amount: number | null;
    ocr_date: string | null;
    ocr_confidence: number | null;
  }>(`SELECT * FROM transaction_proofs WHERE transaction_id IN (${placeholders}) ORDER BY kind = 'invoice', created_at`, ...ids);
  const proofsByTx = new Map<string, ProofSummary[]>();
  for (const p of proofRows) {
    const list = proofsByTx.get(p.transaction_id) || [];
    list.push(serializeProof(p, includeOcr));
    proofsByTx.set(p.transaction_id, list);
  }
  const flagsByTx = new Map<string, VerificationFlag[]>();
  if (includeFlags) {
    const flagRows = all<{
      id: string;
      transaction_id: string;
      code: string;
      label: string;
      severity: 'low' | 'medium' | 'high';
      detail: string | null;
      resolved: number;
      created_at: string;
    }>(`SELECT * FROM verification_flags WHERE transaction_id IN (${placeholders}) ORDER BY created_at`, ...ids);
    for (const f of flagRows) {
      const list = flagsByTx.get(f.transaction_id) || [];
      list.push({
        id: f.id,
        transactionId: f.transaction_id,
        code: f.code,
        label: f.label,
        severity: f.severity,
        detail: f.detail,
        resolved: !!f.resolved,
        createdAt: f.created_at,
      });
      flagsByTx.set(f.transaction_id, list);
    }
  }
  const reviewsByTx = new Map<string, ReviewEntry[]>();
  if (includeReviews) {
    const reviewRows = all<{
      id: string;
      transaction_id: string;
      reviewer_id: string | null;
      reviewer_name: string | null;
      action: string;
      note: string | null;
      created_at: string;
    }>(
      `SELECT r.*, p.display_name AS reviewer_name FROM verification_reviews r LEFT JOIN profiles p ON p.id = r.reviewer_id
       WHERE r.transaction_id IN (${placeholders}) ORDER BY r.created_at ASC`,
      ...ids
    );
    for (const r of reviewRows) {
      const list = reviewsByTx.get(r.transaction_id) || [];
      list.push({
        id: r.id,
        reviewerId: r.reviewer_id,
        reviewerName: r.reviewer_name,
        action: r.action,
        note: r.note,
        createdAt: r.created_at,
      });
      reviewsByTx.set(r.transaction_id, list);
    }
  }
  return rows.map((row) => ({
    ...row,
    proofs: proofsByTx.get(row.id) || [],
    ...(includeFlags ? { flags: flagsByTx.get(row.id) || [] } : {}),
    ...(includeReviews ? { reviews: reviewsByTx.get(row.id) || [] } : {}),
  }));
}

export function serializeProject(row: {
  id: string;
  owner_id: string;
  owner_name?: string;
  name: string;
  description: string | null;
  logo: string | null;
  category: string | null;
  kind?: string;
  start_date: string;
  status: string;
  startup_cost: number;
  currency: string;
  is_public: number;
  is_demo?: number;
  archived_at: string | null;
  created_at: string;
  updated_at?: string;
}): Project {
  const fin = getProjectFinancials(row.id);
  const taskCounts = get<{ total: number; open: number }>(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status NOT IN ('Completed','Cancelled') THEN 1 ELSE 0 END) AS open FROM tasks WHERE project_id = ?",
    row.id
  );
  const txCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM transactions WHERE project_id = ?', row.id)?.c ?? 0;
  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    name: row.name,
    description: row.description,
    logo: row.logo,
    category: row.category,
    kind: (row.kind === 'Project' ? 'Project' : 'Business') as 'Business' | 'Project',
    startDate: row.start_date,
    status: row.status,
    startupCost: row.startup_cost,
    currency: row.currency,
    isPublic: !!row.is_public,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    revenue: fin.revenue,
    expenses: fin.expenses,
    profit: fin.profit,
    taskCount: taskCounts?.total ?? 0,
    openTaskCount: taskCounts?.open ?? 0,
    txCount,
  };
}

export function projectSelect(): string {
  return `SELECT pr.*, p.display_name AS owner_name FROM projects pr JOIN profiles p ON p.id = pr.owner_id`;
}

export function serializeNotification(row: {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  is_read: number;
  created_at: string;
}): NotificationItem {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    isRead: !!row.is_read,
    createdAt: row.created_at,
  };
}

export function serializeEvent(row: {
  id: string;
  member_id: string | null;
  display_name?: string | null;
  username?: string | null;
  avatar_color?: string | null;
  event_type: string;
  title: string;
  body: string;
  link: string | null;
  is_public: number;
  created_at: string;
}): CommunityEvent {
  return {
    id: row.id,
    memberId: row.member_id,
    memberName: row.display_name || null,
    memberUsername: row.username || null,
    avatarColor: row.avatar_color || null,
    eventType: row.event_type,
    title: row.title,
    body: row.body,
    link: row.link,
    isPublic: !!row.is_public,
    createdAt: row.created_at,
  };
}

export function publicMemberStats(memberId: string): {
  revenue: number;
  expenses: number;
  profit: number;
  rank: number | null;
  level: number;
  xp: number;
  xpProgress: number;
  tasksCompleted: number;
} {
  const profile = get<{ xp: number }>('SELECT xp FROM profiles WHERE id = ?', memberId);
  const rankRow = get<{ rank: number }>(
    `SELECT rank FROM (
       SELECT member_id, RANK() OVER (ORDER BY profit DESC) AS rank FROM (
         SELECT p.id AS member_id,
           COALESCE(SUM(CASE WHEN t.type='income' THEN t.converted_amount ELSE 0 END),0)
           - COALESCE(SUM(CASE WHEN t.type='expense' THEN t.converted_amount ELSE 0 END),0) AS profit
         FROM profiles p LEFT JOIN transactions t ON t.member_id = p.id AND t.status='Verified'
         WHERE p.status='active' GROUP BY p.id
       ) x
     ) r WHERE member_id = ?`,
    memberId
  );
  const tx = get<{ revenue: number; expenses: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN type='income' THEN converted_amount ELSE 0 END),0) AS revenue,
       COALESCE(SUM(CASE WHEN type='expense' THEN converted_amount ELSE 0 END),0) AS expenses
     FROM transactions WHERE member_id = ? AND status='Verified'`,
    memberId
  ) || { revenue: 0, expenses: 0 };
  const tasks = get<{ c: number }>("SELECT COUNT(*) AS c FROM tasks WHERE member_id = ? AND status='Completed'", memberId)?.c ?? 0;
  const level = levelFromXp(profile?.xp || 0);
  return {
    revenue: tx.revenue,
    expenses: tx.expenses,
    profit: tx.revenue - tx.expenses,
    rank: rankRow?.rank ?? null,
    level: level.level,
    xp: level.xp,
    xpProgress: level.progressPct,
    tasksCompleted: tasks,
  };
}

export function sanitizePublicLeaderboardRow(row: LeaderboardRow): LeaderboardRow {
  return {
    rank: row.rank,
    memberId: row.memberId,
    displayName: row.displayName,
    username: row.username,
    avatarColor: row.avatarColor,
    publicProfile: true,
    revenue: row.revenue,
    expenses: row.expenses,
    profit: row.profit,
    margin: row.margin,
    tasksCompleted: row.tasksCompleted,
    consistency: row.consistency,
    clients: row.clients,
    goalsCompleted: row.goalsCompleted,
    productivity: row.productivity,
    hours: row.hours,
    score: row.score,
    scoreDisplay: row.scoreDisplay,
    rankChange: row.rankChange,
  };
}
