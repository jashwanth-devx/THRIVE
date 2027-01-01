import { z } from 'zod/v3';

export const CURRENCIES = ['INR', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const TRANSACTION_STATUSES = [
  'Draft',
  'Pending',
  'Under Review',
  'Verified',
  'Rejected',
  'Disputed',
  'Reversed',
] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const TRANSACTION_TYPES = ['income', 'expense', 'reversal'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const PAYMENT_METHODS = [
  'UPI',
  'Bank Transfer',
  'Credit Card',
  'Debit Card',
  'PayPal',
  'Stripe',
  'Wise',
  'Razorpay',
  'Cash',
  'Crypto',
  'Other',
] as const;

export const EXPENSE_CATEGORIES = [
  'Software',
  'Marketing',
  'Advertising',
  'Hosting',
  'Equipment',
  'Contractors',
  'Transportation',
  'Education',
  'Operations',
  'Other',
] as const;

export const INCOME_SOURCES = [
  'Client Work',
  'Consulting',
  'SaaS Revenue',
  'Digital Products',
  'Freelancing',
  'Affiliate',
  'Content',
  'Teaching',
  'Investments',
  'Other',
] as const;

export const ACTIVITY_CATEGORIES = [
  'Product development',
  'Marketing',
  'Sales',
  'Research',
  'Customer support',
  'Learning',
  'Administration',
  'Operations',
  'Other',
] as const;

export const PROJECT_STATUSES = ['Idea', 'Planning', 'Active', 'Paused', 'Completed', 'Cancelled'] as const;
export const TASK_STATUSES = ['To Do', 'In Progress', 'Review', 'Completed', 'Blocked', 'Cancelled'] as const;
export const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
export const GOAL_CATEGORIES = ['Financial', 'Business', 'Professional', 'Personal', 'Productivity', 'Learning'] as const;
export const GOAL_TYPES = [...GOAL_CATEGORIES, 'Daily', 'Weekly', 'Monthly', 'Annual'] as const;
export const GOAL_STATUSES = ['Active', 'Completed', 'Paused', 'Cancelled'] as const;
export const HABIT_COLORS = ['#a1a1aa', '#e4e4e7', '#a1a1aa', '#d4d4d8', '#71717a', '#a1a1aa'] as const;
export const LEADERBOARD_PERIODS = ['daily', 'weekly', 'monthly', 'quarterly', 'all_time'] as const;
export const LEADERBOARD_METRICS = [
  'performance',
  'profit',
  'revenue',
  'margin',
  'consistency',
  'tasks',
  'clients',
  'goals',
  'improvement',
  'productivity',
] as const;

export type LeaderboardPeriod = (typeof LEADERBOARD_PERIODS)[number];
export type LeaderboardMetric = (typeof LEADERBOARD_METRICS)[number];

export const METRIC_LABELS: Record<LeaderboardMetric, string> = {
  performance: 'Performance score',
  profit: 'Verified profit',
  revenue: 'Verified revenue',
  margin: 'Profit margin',
  consistency: 'Work consistency',
  tasks: 'Tasks completed',
  clients: 'New clients',
  goals: 'Goals completed',
  improvement: 'Biggest improvement',
  productivity: 'Productivity score',
};

export const METRIC_HINTS: Record<LeaderboardMetric, string> = {
  performance: 'Combined 0–100 score: verified earnings, financial growth, consistency and goal completion. Weights are set by the owner.',
  profit: 'Verified revenue minus verified expenses.',
  revenue: 'Verified income minus verified reversals. Expenses are not deducted.',
  margin: 'Verified profit as a percentage of verified revenue.',
  consistency: 'Number of distinct days with logged work in the period.',
  tasks: 'Tasks marked Completed in the period.',
  clients: 'Distinct named customers on verified income records in the period.',
  goals: 'Goals marked Completed in the period.',
  improvement: 'Change in verified profit against the previous equal-length period.',
  productivity: 'Hours × 2 + completed tasks × 8 + active days × 3 + completed goals × 10.',
};

export const timezoneOptions = [
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'Europe/Berlin',
  'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Australia/Sydney', 'UTC',
] as const;

const dateKeyRegex = /^\d{4}-\d{2}-\d{2}$/;
export function isValidDateKey(value: string): boolean {
  if (!dateKeyRegex.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .optional()
    .transform((v) => (v ? v : undefined));

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(200),
  password: z.string().min(1, 'Password is required').max(200),
});

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,24}$/, 'Use 3–24 lowercase letters, numbers or underscores');

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(200, 'Password is too long')
  .regex(/[A-Za-z]/, 'Add at least one letter')
  .regex(/[0-9]/, 'Add at least one number');

export const registerSchema = z.object({
  displayName: z.string().trim().min(2, 'Enter your name').max(60),
  email: z.string().trim().email('Enter a valid email address').max(200),
  username: usernameSchema,
  password: passwordSchema,
  bio: optionalText(240),
});

export const acceptInviteSchema = z.object({
  token: z.string().min(20, 'Invitation token is invalid'),
  displayName: z.string().trim().min(2, 'Enter your name').max(60),
  username: usernameSchema,
  password: passwordSchema,
  bio: optionalText(240),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20, 'Reset token is invalid'),
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: passwordSchema,
});

const baseTransaction = {
  amount: z.coerce
    .number({ invalid_type_error: 'Enter a valid amount' })
    .positive('Amount must be greater than zero')
    .max(1_000_000_000_000, 'Amount is too large')
    .refine((v) => Number.isFinite(v) && Math.round(v * 100) === v * 100, 'Use at most 2 decimal places'),
  currency: z.enum(CURRENCIES, { errorMap: () => ({ message: 'Choose INR or USD' }) }),
  originalDate: z.string().refine(isValidDateKey, 'Choose a valid date'),
  projectId: optionalText(60),
  paymentMethod: z.enum(PAYMENT_METHODS, { errorMap: () => ({ message: 'Choose a payment method' }) }),
  txnReference: optionalText(100),
  invoiceNumber: optionalText(80),
  customerName: optionalText(100),
  description: z.string().trim().min(5, 'Add a short description (5+ characters)').max(600),
  notes: optionalText(1500),
  action: z.enum(['draft', 'submit']).default('submit'),
  verifyAccurate: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true' || v === 'on'),
};

export const incomeSchema = z.object({
  ...baseTransaction,
  type: z.literal('income').default('income'),
  source: z.string().trim().min(2, 'Choose or enter an income source').max(80),
});

export const expenseSchema = z.object({
  ...baseTransaction,
  type: z.literal('expense').default('expense'),
  category: z.enum(EXPENSE_CATEGORIES, { errorMap: () => ({ message: 'Choose an expense category' }) }),
});

export const projectSchema = z.object({
  name: z.string().trim().min(2, 'Enter a project name').max(80),
  description: optionalText(1000),
  category: z.string().trim().max(60).optional().transform((v) => v || undefined),
  kind: z.enum(['Business', 'Project']).default('Business'),
  startDate: z.string().refine(isValidDateKey, 'Choose a valid start date'),
  status: z.enum(PROJECT_STATUSES),
  startupCost: z.coerce.number().min(0, 'Startup cost cannot be negative').max(1_000_000_000_000).default(0),
  currency: z.enum(CURRENCIES).default('INR'),
  logo: optionalText(500),
  isPublic: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true' || v === 'on'),
});

export const taskSchema = z.object({
  title: z.string().trim().min(2, 'Enter a task title').max(140),
  description: optionalText(1000),
  dueDate: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || isValidDateKey(v), 'Choose a valid due date'),
  priority: z.enum(PRIORITIES).default('Medium'),
  projectId: optionalText(60),
  status: z.enum(TASK_STATUSES).default('To Do'),
  estimatedMinutes: z.coerce.number().int().min(0).max(100000).default(0),
  actualMinutes: z.coerce.number().int().min(0).max(100000).default(0),
  privateNotes: optionalText(1500),
});

export const activitySchema = z.object({
  activityDate: z.string().refine(isValidDateKey, 'Choose a valid date'),
  activityTime: z.string().trim().max(10).optional().transform((v) => v || undefined),
  category: z.enum(ACTIVITY_CATEGORIES, { errorMap: () => ({ message: 'Choose a category' }) }),
  description: z.string().trim().min(3, 'Describe the work').max(500),
  projectId: optionalText(60),
  durationMinutes: z.coerce.number().int().min(1, 'Duration must be at least 1 minute').max(1440, 'Maximum is 24 hours per entry'),
  status: z.enum(['Completed', 'In Progress', 'Planned']).default('Completed'),
  privateNotes: optionalText(1500),
  leads: z.coerce.number().int().min(0).max(100000).default(0),
  contacts: z.coerce.number().int().min(0).max(100000).default(0),
  sales: z.coerce.number().int().min(0).max(100000).default(0),
  productsLaunched: z.coerce.number().int().min(0).max(100000).default(0),
});

export const goalSchema = z.object({
  title: z.string().trim().min(2, 'Enter a goal title').max(140),
  description: optionalText(1000),
  goalType: z.enum(GOAL_TYPES).default('Monthly'),
  targetValue: z.coerce.number().positive('Target must be greater than zero').max(1_000_000_000_000),
  currentValue: z.coerce.number().min(0).max(1_000_000_000_000).default(0),
  unit: z.string().trim().min(1, 'Add a unit').max(24),
  deadline: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || isValidDateKey(v), 'Choose a valid deadline'),
  projectId: optionalText(60),
  visibility: z.enum(['private', 'community', 'public']).default('community'),
  status: z.enum(GOAL_STATUSES).optional(),
  isChallenge: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true' || v === 'on'),
});

export const profileSchema = z.object({
  displayName: z.string().trim().min(2, 'Enter your display name').max(60),
  username: usernameSchema,
  bio: optionalText(400),
  avatarColor: z.string().trim().max(20).optional(),
  avatarUrl: z.string().trim().url('Enter a valid image URL').max(500).optional().or(z.literal('')),
  coverUrl: z.string().trim().url('Enter a valid image URL').max(500).optional().or(z.literal('')),
  socialLinks: z
    .object({ x: z.string().trim().max(200).optional(), linkedin: z.string().trim().max(200).optional(), website: z.string().trim().max(200).optional() })
    .optional(),
  publicProfile: z.coerce.boolean().optional(),
  displayCurrency: z.enum(['INR', 'USD', 'original']).optional(),
  timezone: z.string().trim().min(3).max(60).optional().refine((v) => v === undefined || (timezoneOptions as readonly string[]).includes(v), 'Choose a supported timezone'),
  theme: z.enum(['dark', 'light']).optional(),
  onboardingCompleted: z.coerce.boolean().optional(),
});

export const notificationPrefsSchema = z.object({
  proofUpdates: z.coerce.boolean().default(true),
  deadlines: z.coerce.boolean().default(true),
  leaderboard: z.coerce.boolean().default(true),
  achievements: z.coerce.boolean().default(true),
  community: z.coerce.boolean().default(true),
  emailEnabled: z.coerce.boolean().default(false),
});

export const inviteSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(200),
  role: z.enum(['member', 'admin']).default('member'),
  expiresInDays: z.coerce.number().int().min(1).max(30).default(7),
});

export const reviewSchema = z.object({
  action: z.enum(['approve', 'reject', 'request_info', 'under_review', 'flag']),
  note: z.string().trim().max(1000).optional().transform((v) => (v ? v : undefined)),
  flagCode: z.string().trim().max(40).optional(),
  flagLabel: z.string().trim().max(120).optional(),
  flagSeverity: z.enum(['low', 'medium', 'high']).optional(),
  overrideHighRisk: z.boolean().optional(),
});

export const disputeSchema = z.object({
  reason: z.string().trim().min(10, 'Explain why this decision should be reviewed (10+ characters)').max(1500),
});

export const disputeResolveSchema = z.object({
  action: z.enum(['uphold', 'overturn', 'reopen']),
  resolution: z.string().trim().min(5, 'Add a resolution note (5+ characters)').max(1500),
});

export const correctionSchema = z.object({
  reason: z.string().trim().min(10, 'Explain why this record needs a correction (10+ characters)').max(1500),
  amount: z.preprocess(
    (v) => (v === '' || v === undefined || v === null ? undefined : v),
    z.coerce.number().positive().max(1_000_000_000_000).optional(),
  ),
  originalDate: z.preprocess(
    (v) => (v === '' || v === undefined || v === null ? undefined : v),
    z.string().refine(isValidDateKey, 'Choose a valid date').optional(),
  ),
  source: optionalText(80),
  category: optionalText(60),
  description: optionalText(600),
  customerName: optionalText(100),
});

export const correctionResolveSchema = z.object({
  action: z.enum(['approve', 'reject']),
  note: z.string().trim().min(3, 'Add a review note').max(1000),
});

export const reversalSchema = z.object({
  reason: z.string().trim().min(10, 'Explain why this record is reversed (10+ characters)').max(1000),
});

export const adminMemberSchema = z.object({
  status: z.enum(['active', 'suspended', 'removed']).optional(),
  role: z.enum(['owner', 'admin', 'member']).optional(),
});

export const adminApprovalSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(500).optional(),
});

export const appSettingsSchema = z.object({
  communityName: z.string().trim().min(2).max(60),
  baseCurrency: z.enum(CURRENCIES),
  expenseRequireProof: z.coerce.boolean(),
  publicStatsEnabled: z.coerce.boolean(),
  publicLeaderboardEnabled: z.coerce.boolean(),
  allowPublicProfiles: z.coerce.boolean(),
  allowRegistration: z.coerce.boolean().optional(),
  registrationNote: z.string().trim().max(300).optional(),
  scoreWeights: z
    .object({
      earnings: z.coerce.number().min(0).max(1),
      growth: z.coerce.number().min(0).max(1),
      consistency: z.coerce.number().min(0).max(1),
      goals: z.coerce.number().min(0).max(1),
    })
    .optional(),
  riskReviewThreshold: z.coerce.number().int().min(0).max(100).optional(),
  riskManualValue: z.coerce.number().min(0).max(1_000_000_000).optional(),
});

export const habitSchema = z.object({
  name: z.string().trim().min(2, 'Enter a habit name').max(80),
  description: optionalText(400),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Choose a valid color').optional(),
  targetPerWeek: z.coerce.number().int().min(1).max(7).default(7),
});

export const habitCheckinSchema = z.object({
  date: z.string().refine(isValidDateKey, 'Choose a valid date').optional(),
});

export const budgetSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES, { errorMap: () => ({ message: 'Choose an expense category' }) }),
  monthlyLimit: z.coerce.number().positive('Budget must be greater than zero').max(1_000_000_000_000),
  currency: z.enum(CURRENCIES).default('INR'),
});

export const recurringExpenseSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES, { errorMap: () => ({ message: 'Choose an expense category' }) }),
  amount: z.coerce.number().positive('Amount must be greater than zero').max(1_000_000_000_000),
  currency: z.enum(CURRENCIES).default('INR'),
  paymentMethod: z.enum(PAYMENT_METHODS, { errorMap: () => ({ message: 'Choose a payment method' }) }),
  description: z.string().trim().min(3, 'Add a short description').max(300),
  projectId: optionalText(60),
  frequency: z.enum(['weekly', 'monthly', 'yearly']).default('monthly'),
  nextDate: z.string().refine(isValidDateKey, 'Choose a valid next date'),
  endDate: z.string().refine(isValidDateKey, 'Choose a valid end date').optional().or(z.literal('')),
  isActive: z.coerce.boolean().optional(),
});

export const communityCommentSchema = z.object({
  body: z.string().trim().min(1, 'Write a comment').max(500),
});

export const communityLikeSchema = z.object({
  kind: z.enum(['like', 'celebrate']).default('like'),
});

export const accountDeleteSchema = z.object({
  password: z.string().min(1, 'Enter your password'),
  confirmation: z.literal('DELETE', { errorMap: () => ({ message: 'Type DELETE to confirm' }) }),
});

export type IncomeInput = z.input<typeof incomeSchema>;
export type ExpenseInput = z.input<typeof expenseSchema>;
