export type Role = 'owner' | 'admin' | 'member';
export type AccountStatus = 'active' | 'suspended' | 'removed';

export interface Member {
  id: string;
  email: string;
  displayName: string;
  username: string;
  bio?: string | null;
  avatarColor?: string | null;
  role: Role;
  status: AccountStatus;
  approvalStatus: 'approved' | 'pending' | 'rejected';
  onboardingCompleted?: boolean;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  socialLinks?: { x?: string; linkedin?: string; website?: string } | null;
  joinedAt: string;
  publicProfile: boolean;
  displayCurrency: 'INR' | 'USD' | 'original';
  timezone: string;
  theme: 'dark' | 'light';
  xp: number;
  streakCurrent: number;
  streakBest: number;
  isDemo?: boolean;
  lastActivityDate?: string | null;
}

export interface FxInfo {
  baseCurrency: string;
  rates: Record<string, number>;
}

export interface AuthResponse {
  user: Member;
  prefs?: NotificationPrefs;
  demoMode?: boolean;
  fx?: FxInfo;
}

export interface NotificationPrefs {
  proofUpdates: boolean;
  deadlines: boolean;
  leaderboard: boolean;
  achievements: boolean;
  community: boolean;
  emailEnabled: boolean;
}

export interface Project {
  id: string;
  ownerId: string;
  ownerName?: string;
  name: string;
  description?: string | null;
  logo?: string | null;
  category?: string | null;
  kind?: 'Business' | 'Project';
  startDate: string;
  status: string;
  startupCost: number;
  currency: string;
  isPublic: boolean;
  archivedAt?: string | null;
  createdAt: string;
  // computed
  revenue?: number;
  expenses?: number;
  profit?: number;
  taskCount?: number;
  openTaskCount?: number;
  txCount?: number;
}

export interface ProofSummary {
  id: string;
  kind: 'proof' | 'invoice';
  fileName: string;
  mimeType: string;
  size: number;
  ocrText?: string | null;
  ocrAmount?: number | null;
  ocrDate?: string | null;
  ocrConfidence?: number | null;
}

export interface VerificationFlag {
  id: string;
  transactionId: string;
  code: string;
  label: string;
  severity: 'low' | 'medium' | 'high';
  detail?: string | null;
  resolved: boolean;
  createdAt: string;
}

export interface ReviewEntry {
  id: string;
  reviewerId?: string | null;
  reviewerName?: string | null;
  action: string;
  note?: string | null;
  createdAt: string;
}

export interface Transaction {
  id: string;
  ref: string;
  memberId: string;
  memberName?: string;
  memberUsername?: string;
  type: 'income' | 'expense' | 'reversal';
  reversalOfType?: 'income' | 'expense' | null;
  amount: number;
  currency: string;
  originalAmount?: number;
  originalCurrency?: string;
  originalDate: string;
  source?: string | null;
  category?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  paymentMethod?: string | null;
  txnReference?: string | null;
  invoiceNumber?: string | null;
  customerName?: string | null;
  description: string;
  notes?: string | null;
  status: string;
  verificationConfidence?: number | null;
  rateToBase?: number | null;
  rateDate?: string | null;
  convertedAmount?: number | null;
  baseCurrency?: string;
  verifiedBy?: string | null;
  verifiedByName?: string | null;
  verifiedAt?: string | null;
  parentTransactionId?: string | null;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
  proofs?: ProofSummary[];
  flags?: VerificationFlag[];
  reviews?: ReviewEntry[];
}

export interface LeaderboardRow {
  rank: number;
  memberId: string;
  displayName: string;
  username: string;
  avatarColor?: string | null;
  publicProfile: boolean;
  revenue: number;
  expenses: number;
  profit: number;
  margin: number;
  tasksCompleted: number;
  consistency: number;
  clients: number;
  goalsCompleted: number;
  productivity: number;
  hours: number;
  score: number;
  scoreDisplay: string;
  rankChange: number | null;
}

export interface Achievement {
  id: string;
  code: string;
  title: string;
  description: string;
  icon: string;
  xp: number;
  tier: string;
  earnedAt?: string | null;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface CommunityEvent {
  id: string;
  memberId?: string | null;
  memberName?: string | null;
  memberUsername?: string | null;
  avatarColor?: string | null;
  eventType: string;
  title: string;
  body: string;
  link?: string | null;
  isPublic: boolean;
  createdAt: string;
  likesCount?: number;
  likedByMe?: boolean;
  likedKind?: 'like' | 'celebrate' | null;
  commentsCount?: number;
  comments?: { id: string; memberId: string; memberName: string; memberUsername?: string | null; avatarColor?: string | null; body: string; createdAt: string }[];
}

export interface SeriesPoint {
  date: string;
  label: string;
  revenue: number;
  expenses: number;
  profit: number;
  hours?: number;
  activities?: number;
}

export interface AnalyticsPayload {
  baseCurrency: string;
  range: { key: string; from: string; to: string; label: string };
  summary: {
    claimed: number;
    pending: number;
    verifiedRevenue: number;
    verifiedExpenses: number;
    verifiedProfit: number;
    rejected: number;
    reversed: number;
    draft: number;
    pendingExpenses: number;
    workHours: number;
    completedTasks: number;
    activeBusinesses: number;
    activeProjects: number;
    activeDays: number;
  };
  series: SeriesPoint[];
  monthly: SeriesPoint[];
  dailyActivity: { date: string; label: string; hours: number; entries: number }[];
  sourceBreakdown: { name: string; value: number }[];
  categoryBreakdown: { name: string; value: number }[];
  currencyBreakdown: {
    currency: string;
    originalTotal: number;
    convertedTotal: number;
    count: number;
  }[];
  projectPerformance: {
    projectId: string;
    name: string;
    revenue: number;
    expenses: number;
    profit: number;
    status: string;
  }[];
}

export interface AppSettings {
  communityName: string;
  baseCurrency: string;
  expenseRequireProof: boolean;
  publicStatsEnabled: boolean;
  publicLeaderboardEnabled: boolean;
  allowPublicProfiles: boolean;
  allowRegistration?: boolean;
  registrationNote?: string;
  scoreWeights?: { earnings: number; growth: number; consistency: number; goals: number };
  riskReviewThreshold?: number;
  riskManualValue?: number;
  demoDataLoaded?: boolean;
}

export interface DashboardPayload {
  analytics: AnalyticsPayload;
  leaderboard: { rank: number | null; total: number; metric: string };
  todayTasks: TaskItem[];
  recentTransactions: Transaction[];
  pendingReviewCount: number;
  myPendingCount: number;
  weeklyGoals: GoalItem[];
  recentAchievements: Achievement[];
  community: CommunityEvent[];
  nextMilestone: GoalItem | null;
}

export interface TaskItem {
  id: string;
  memberId: string;
  projectId?: string | null;
  projectName?: string | null;
  title: string;
  description?: string | null;
  dueDate?: string | null;
  priority: string;
  status: string;
  estimatedMinutes: number;
  actualMinutes: number;
  privateNotes?: string | null;
  completedAt?: string | null;
  createdAt: string;
}

export interface ActivityItem {
  id: string;
  memberId: string;
  activityDate: string;
  activityTime?: string | null;
  category: string;
  description: string;
  projectId?: string | null;
  projectName?: string | null;
  durationMinutes: number;
  status: string;
  privateNotes?: string | null;
  leads: number;
  contacts: number;
  sales: number;
  productsLaunched: number;
  createdAt: string;
}

export interface GoalItem {
  id: string;
  memberId: string;
  memberName?: string;
  projectId?: string | null;
  projectName?: string | null;
  title: string;
  description?: string | null;
  goalType: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  deadline?: string | null;
  status: string;
  visibility: string;
  isChallenge: boolean;
  completedAt?: string | null;
  createdAt: string;
}

export interface ApiErrorShape {
  error: string;
  code?: string;
  fields?: Record<string, string>;
}
