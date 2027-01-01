import crypto from 'node:crypto';
import { all, get, run, setSetting, tx } from './db';
import { SEED } from './config';
import { getExchangeRate, round2 } from './lib/finance';
import { hashPassword, sha256, ensurePrefs } from './lib/auth';
import { ACHIEVEMENT_DEFS, evaluateAchievements, recomputeMemberStreak } from './lib/achievements';
import { finalizePeriod } from './lib/finance';
import { ensureSupabaseUser } from './lib/supabase';
import { makeSimplePdf, storeValidatedProof, type ValidatedUpload } from './lib/verification';
import { addDaysKey, addMonthsKey, getPeriod, monthStartKey, nowIso, shiftAnchor, todayKey } from './lib/time';

function isoAgo(days: number, hours = 0, minutes = 0): string {
  return new Date(Date.now() - days * 86_400_000 - hours * 3_600_000 - minutes * 60_000).toISOString();
}

function refFor(dateKey: string, suffix: string): string {
  return `TXN-${dateKey.replace(/-/g, '').slice(2)}-${suffix}`;
}

function addProof(
  txId: string,
  ref: string,
  originalDate: string,
  amount: number,
  currency: 'INR' | 'USD',
  label: string,
  ocrOverride?: { amount?: number; date?: string; confidence?: number; text?: string }
): void {
  const amountText = `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const lines = [
    'THRIVE DEMO PAYMENT PROOF',
    'This is synthetic sample evidence for a development workspace.',
    `Transaction: ${ref}`,
    `Date: ${originalDate}`,
    `Amount: ${amountText}`,
    `Purpose: ${label}`,
    'Status: Sample only - not a real payment receipt',
  ];
  const pdf = makeSimplePdf(lines);
  const upload: ValidatedUpload = {
    ext: 'pdf',
    mime: 'application/pdf',
    label: 'PDF',
    buffer: pdf,
    originalName: `${ref}-demo-proof.pdf`,
    size: pdf.length,
    sha256: sha256(pdf),
  };
  const stored = storeValidatedProof(txId, 'proof', upload);
  const ocrText =
    ocrOverride?.text ||
    lines.join('\n');
  const ocrAmount = ocrOverride?.amount !== undefined ? ocrOverride.amount : amount;
  const ocrDate = ocrOverride?.date !== undefined ? ocrOverride.date : originalDate;
  const conf = ocrOverride?.confidence !== undefined ? ocrOverride.confidence : 96;
  run('UPDATE transaction_proofs SET ocr_text = ?, ocr_amount = ?, ocr_date = ?, ocr_confidence = ? WHERE id = ?', ocrText, ocrAmount, ocrDate, conf, stored.id);
}

interface SeedTx {
  id: string;
  memberId: string;
  type: 'income' | 'expense';
  amount: number;
  currency: 'INR' | 'USD';
  daysAgo: number;
  originalDate?: string;
  source?: string;
  category?: string;
  projectId?: string | null;
  paymentMethod: string;
  customerName?: string;
  description: string;
  status: 'Pending' | 'Under Review' | 'Verified' | 'Rejected';
  submittedDaysAgo?: number;
  submittedHoursAgo?: number;
  verifiedDaysAgo?: number;
  verifiedHoursAgo?: number;
  verifiedBy?: string | null;
  rejectReason?: string;
  proofLabel?: string;
  ocrOverride?: { amount?: number; date?: string; confidence?: number; text?: string };
  notes?: string;
  refSuffix: string;
}

export async function seedDatabase(): Promise<void> {
  // Achievement catalog is safe to upsert on every start (one round trip).
  const achievementValues = ACHIEVEMENT_DEFS.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
  run(
    `INSERT INTO achievements (id, code, title, description, icon, xp, tier) VALUES ${achievementValues} ON CONFLICT (id) DO NOTHING`,
    ...ACHIEVEMENT_DEFS.flatMap((a) => [`ach-${a.code}`, a.code, a.title, a.description, a.icon, a.xp, a.tier])
  );

  const existing = get<{ c: number }>('SELECT COUNT(*) AS c FROM profiles')?.c ?? 0;
  if (existing > 0) return;

  // Every account gets a Supabase Auth identity so RLS can map auth.uid() to its profile.
  const ownerAuth = await ensureSupabaseUser(SEED.ownerEmail, SEED.ownerPassword, {
    display_name: SEED.ownerName,
    thrive_profile_id: 'm-owner',
    role: 'owner',
  });
  const riyaAuth = await ensureSupabaseUser(SEED.memberEmail, SEED.memberPassword, {
    display_name: SEED.memberName,
    thrive_profile_id: 'm-riya',
    role: 'admin',
  });
  const kabirAuth = SEED.demoData
    ? await ensureSupabaseUser(SEED.demoMemberEmail, SEED.demoMemberPassword, {
        display_name: SEED.demoMemberName,
        thrive_profile_id: 'm-kabir',
        role: 'member',
      })
    : null;

  const usdRate = await getExchangeRate('USD', 'INR');
  const usdInr = usdRate.rate || 88.5;
  const today = todayKey();
  const now = nowIso();

  const ownerId = 'm-owner';
  const riyaId = 'm-riya';
  const kabirId = 'm-kabir';

  const ownerUsername = 'aarav';
  const riyaUsername = 'riya';
  const kabirUsername = 'kabir';

  const baseSettings: [string, string][] = [
    ['communityName', 'THRIVE'],
    ['baseCurrency', 'INR'],
    ['expenseRequireProof', 'false'],
    ['publicStatsEnabled', 'true'],
    ['publicLeaderboardEnabled', 'true'],
    ['allowPublicProfiles', 'true'],
    ['registrationNote', 'Membership is by invitation only.'],
    ['demoDataLoaded', SEED.demoData ? 'true' : 'false'],
  ];

  tx(() => {
    for (const [k, v] of baseSettings) setSetting(k, v, null);

    // Real seed accounts (the owner and one co-admin). The third account is clearly demo-only.
    run(
      `INSERT INTO profiles (id, auth_user_id, email, password_hash, display_name, username, bio, avatar_color, role, status, public_profile, xp, is_demo, joined_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'owner', 'active', 1, 0, 0, ?, ?)`,
      ownerId,
      ownerAuth.id,
      SEED.ownerEmail,
      'supabase-auth',
      SEED.ownerName,
      ownerUsername,
      'Building useful products, one verified week at a time.',
      '#3f3f46',
      isoAgo(160),
      now
    );
    run(
      `INSERT INTO profiles (id, auth_user_id, email, password_hash, display_name, username, bio, avatar_color, role, status, public_profile, xp, is_demo, joined_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'admin', 'active', 1, 0, 0, ?, ?)`,
      riyaId,
      riyaAuth.id,
      SEED.memberEmail,
      'supabase-auth',
      SEED.memberName,
      riyaUsername,
      'Co-founder. Content strategist. Helping local brands grow with clarity.',
      '#52525b',
      isoAgo(150),
      now
    );
    if (SEED.demoData) {
      run(
        `INSERT INTO profiles (id, auth_user_id, email, password_hash, display_name, username, bio, avatar_color, role, status, public_profile, xp, is_demo, joined_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'member', 'active', 1, 0, 1, ?, ?)`,
        kabirId,
        kabirAuth!.id,
        SEED.demoMemberEmail,
        'supabase-auth',
        SEED.demoMemberName,
        kabirUsername,
        'Motion designer turning quiet brands into memorable stories.',
        '#71717a',
        isoAgo(130),
        now
      );
    }
    ensurePrefs(ownerId);
    ensurePrefs(riyaId);
    if (SEED.demoData) ensurePrefs(kabirId);

    if (!SEED.demoData) {
      run(
        'INSERT INTO notifications (id, member_id, type, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        crypto.randomUUID(),
        ownerId,
        'community',
        'Welcome to THRIVE',
        'Your workspace is ready. Invite a member from the Admin Panel, then submit your first verified earning.',
        '/app/admin?tab=invitations',
        now
      );
      run(
        'INSERT INTO notifications (id, member_id, type, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        crypto.randomUUID(),
        riyaId,
        'community',
        'Welcome to THRIVE',
        'You have administrator access. Review submissions and manage the community from the Admin Panel.',
        '/app/admin',
        now
      );
      return;
    }

    // -----------------------------------------------------------------------
    // Projects
    // -----------------------------------------------------------------------
    const projects = [
      ['pr-northstar', ownerId, 'Northstar Studio', 'Brand and web studio for ambitious small businesses.', 'Agency', 'Business', 150, 'Active', 25000, 'INR', 1],
      ['pr-promptkit', ownerId, 'PromptKit', 'A focused library of launch-ready prompts and workflows for founders.', 'SaaS', 'Business', 90, 'Active', 8000, 'INR', 1],
      ['pr-portfolio', ownerId, 'Portfolio Refresh', 'Case studies and a sharper personal site for Northstar.', 'Personal Brand', 'Project', 60, 'Active', 2000, 'INR', 1],
      ['pr-bloom', riyaId, 'Bloom Social', 'Content and social growth partner for local service brands.', 'Agency', 'Business', 120, 'Active', 12000, 'INR', 1],
      ['pr-templates', riyaId, 'Template Studio', 'Notion and Canva templates for wellness founders.', 'Digital Products', 'Business', 30, 'Planning', 3000, 'INR', 1],
      ['pr-pixelforge', kabirId, 'PixelForge', 'Motion design and editing studio for creators and cafes.', 'Creative Studio', 'Business', 75, 'Active', 15000, 'INR', 1],
    ] as const;
    for (const p of projects) {
      run(
        `INSERT INTO projects (id, owner_id, name, description, category, kind, start_date, status, startup_cost, currency, is_public, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        p[0],
        p[1],
        p[2],
        p[3],
        p[4],
        p[5],
        addDaysKey(today, -p[6]),
        p[7],
        p[8],
        p[9],
        p[10],
        isoAgo(p[6], 3),
        now
      );
    }

    // -----------------------------------------------------------------------
    // Transactions + proof files + review history
    // -----------------------------------------------------------------------
    const txs: SeedTx[] = [
      // Owner — verified
      { id: 'tx-o1', memberId: ownerId, type: 'income', amount: 85000, currency: 'INR', daysAgo: 45, source: 'Client Work', projectId: 'pr-northstar', paymentMethod: 'Bank Transfer', customerName: 'Acme Labs', description: 'Website redesign — Acme Labs', status: 'Verified', verifiedDaysAgo: 44, verifiedBy: riyaId, proofLabel: 'Website redesign', refSuffix: 'A001' },
      { id: 'tx-o2', memberId: ownerId, type: 'income', amount: 42000, currency: 'INR', daysAgo: 22, source: 'Client Work', projectId: 'pr-northstar', paymentMethod: 'UPI', customerName: 'Lumen Yoga', description: 'Brand identity sprint — Lumen Yoga', status: 'Verified', verifiedDaysAgo: 21, verifiedBy: riyaId, proofLabel: 'Brand identity sprint', refSuffix: 'A002' },
      { id: 'tx-o3', memberId: ownerId, type: 'income', amount: 620, currency: 'USD', daysAgo: 9, source: 'SaaS Revenue', projectId: 'pr-promptkit', paymentMethod: 'Stripe', customerName: 'Stripe payout', description: 'Pro subscription payouts — November', status: 'Verified', verifiedDaysAgo: 8, verifiedBy: riyaId, proofLabel: 'PromptKit subscriptions', refSuffix: 'A003' },
      { id: 'tx-o4', memberId: ownerId, type: 'income', amount: 1250, currency: 'USD', daysAgo: 2, source: 'SaaS Revenue', projectId: 'pr-promptkit', paymentMethod: 'Stripe', customerName: 'AppSumo', description: 'Lifetime deal batch — PromptKit', status: 'Verified', verifiedDaysAgo: 2, verifiedBy: riyaId, proofLabel: 'Lifetime deal payout', refSuffix: 'A004' },
      { id: 'tx-o5', memberId: ownerId, type: 'expense', amount: 6800, currency: 'INR', daysAgo: 30, category: 'Software', projectId: 'pr-northstar', paymentMethod: 'Credit Card', description: 'Figma + Adobe subscriptions', status: 'Verified', verifiedDaysAgo: 29, verifiedBy: riyaId, proofLabel: 'Design software', refSuffix: 'A005' },
      { id: 'tx-o6', memberId: ownerId, type: 'expense', amount: 48, currency: 'USD', daysAgo: 8, category: 'Hosting', projectId: 'pr-promptkit', paymentMethod: 'Credit Card', description: 'Cloud hosting — November', status: 'Verified', verifiedDaysAgo: 7, verifiedBy: riyaId, proofLabel: 'Cloud hosting', refSuffix: 'A006' },
      // Owner — pending (another admin must review; owner cannot approve these)
      { id: 'tx-o7', memberId: ownerId, type: 'income', amount: 30000, currency: 'INR', daysAgo: 0, source: 'Consulting', projectId: 'pr-northstar', paymentMethod: 'Bank Transfer', customerName: 'Acme Labs', description: 'Consulting retainer — December', status: 'Pending', submittedHoursAgo: 3, proofLabel: 'Consulting retainer', refSuffix: 'A007' },
      { id: 'tx-o8', memberId: ownerId, type: 'expense', amount: 12000, currency: 'INR', daysAgo: 1, category: 'Contractors', projectId: 'pr-northstar', paymentMethod: 'UPI', description: 'Landing page copy — contractor', status: 'Pending', submittedDaysAgo: 1, proofLabel: 'Copywriting invoice', refSuffix: 'A008' },
      // Riya — verified
      { id: 'tx-r1', memberId: riyaId, type: 'income', amount: 38000, currency: 'INR', daysAgo: 40, source: 'Client Work', projectId: 'pr-bloom', paymentMethod: 'UPI', customerName: 'Nova Cafe', description: 'Social media retainer — Nova Cafe', status: 'Verified', verifiedDaysAgo: 39, verifiedBy: ownerId, proofLabel: 'Social retainer', refSuffix: 'R001' },
      { id: 'tx-r2', memberId: riyaId, type: 'income', amount: 24000, currency: 'INR', daysAgo: 16, source: 'Client Work', projectId: 'pr-bloom', paymentMethod: 'UPI', customerName: 'Lumen Yoga', description: 'Instagram management — Lumen Yoga', status: 'Verified', verifiedDaysAgo: 15, verifiedBy: ownerId, proofLabel: 'Instagram management', refSuffix: 'R002' },
      { id: 'tx-r3', memberId: riyaId, type: 'income', amount: 46000, currency: 'INR', daysAgo: 6, source: 'Client Work', projectId: 'pr-bloom', paymentMethod: 'Bank Transfer', customerName: 'Orbit Fitness', description: 'Content campaign — Orbit Fitness', status: 'Verified', verifiedDaysAgo: 5, verifiedBy: ownerId, proofLabel: 'Content campaign', refSuffix: 'R003' },
      { id: 'tx-r4', memberId: riyaId, type: 'income', amount: 185, currency: 'USD', daysAgo: 4, source: 'Digital Products', projectId: 'pr-templates', paymentMethod: 'Stripe', customerName: 'Gumroad', description: 'Notion template pack sales', status: 'Verified', verifiedDaysAgo: 3, verifiedBy: ownerId, proofLabel: 'Template sales', refSuffix: 'R004' },
      { id: 'tx-r5', memberId: riyaId, type: 'income', amount: 18000, currency: 'INR', daysAgo: 0, source: 'Client Work', projectId: 'pr-bloom', paymentMethod: 'UPI', customerName: 'Saffron House', description: 'Landing page audit — Saffron House', status: 'Verified', verifiedDaysAgo: 0, verifiedHoursAgo: 3, verifiedBy: ownerId, proofLabel: 'Landing page audit', refSuffix: 'R005' },
      { id: 'tx-r6', memberId: riyaId, type: 'expense', amount: 9500, currency: 'INR', daysAgo: 5, category: 'Advertising', projectId: 'pr-bloom', paymentMethod: 'Credit Card', description: 'Meta ads — November', status: 'Verified', verifiedDaysAgo: 4, verifiedBy: ownerId, proofLabel: 'Meta ads invoice', refSuffix: 'R006' },
      { id: 'tx-r7', memberId: riyaId, type: 'expense', amount: 2200, currency: 'INR', daysAgo: 14, category: 'Software', projectId: 'pr-bloom', paymentMethod: 'Credit Card', description: 'Canva Pro + scheduling tools', status: 'Verified', verifiedDaysAgo: 13, verifiedBy: ownerId, proofLabel: 'Software subscription', refSuffix: 'R007' },
      // Riya — pending / under review / rejected
      { id: 'tx-r8', memberId: riyaId, type: 'income', amount: 28500, currency: 'INR', daysAgo: 0, source: 'Client Work', projectId: 'pr-bloom', paymentMethod: 'UPI', customerName: 'Saffron House', description: 'Brand kit — Saffron House', status: 'Pending', submittedHoursAgo: 1, proofLabel: 'Brand kit', refSuffix: 'R008' },
      { id: 'tx-r9', memberId: riyaId, type: 'income', amount: 22000, currency: 'INR', daysAgo: 1, source: 'Client Work', projectId: 'pr-bloom', paymentMethod: 'Bank Transfer', customerName: 'Orbit Fitness', description: 'Reel campaign — Orbit Fitness', status: 'Under Review', submittedDaysAgo: 1, proofLabel: 'Reel campaign', refSuffix: 'R009', ocrOverride: { amount: 20000, date: addDaysKey(today, -3), confidence: 84, text: 'PAYMENT RECEIPT\nDate: ' + addDaysKey(today, -3) + '\nAmount: INR 20,000.00\nPaid by: Orbit Fitness\nReference: demo-mismatch' } },
      { id: 'tx-r10', memberId: riyaId, type: 'income', amount: 5000, currency: 'INR', daysAgo: 3, source: 'Teaching', projectId: 'pr-bloom', paymentMethod: 'Cash', customerName: 'Workshop attendee', description: 'Cash workshop fee', status: 'Rejected', verifiedDaysAgo: 2, verifiedBy: ownerId, rejectReason: 'No payment reference was visible. Add a bank or UPI reference and dispute this decision if you have supporting proof.', proofLabel: 'Workshop fee', refSuffix: 'R010', ocrOverride: { confidence: 42 } },
      // Kabir — verified / pending
      { id: 'tx-k1', memberId: kabirId, type: 'income', amount: 340, currency: 'USD', daysAgo: 18, source: 'Client Work', projectId: 'pr-pixelforge', paymentMethod: 'Stripe', customerName: 'Tidal Coffee', description: 'Logo animation pack — Tidal Coffee', status: 'Verified', verifiedDaysAgo: 17, verifiedBy: ownerId, proofLabel: 'Logo animation pack', refSuffix: 'K001' },
      { id: 'tx-k2', memberId: kabirId, type: 'income', amount: 32000, currency: 'INR', daysAgo: 7, source: 'Client Work', projectId: 'pr-pixelforge', paymentMethod: 'UPI', customerName: 'Creator Collective', description: 'YouTube editing — 4 videos', status: 'Verified', verifiedDaysAgo: 6, verifiedBy: ownerId, proofLabel: 'Video editing', refSuffix: 'K002' },
      { id: 'tx-k3', memberId: kabirId, type: 'income', amount: 14000, currency: 'INR', daysAgo: 0, source: 'Client Work', projectId: 'pr-pixelforge', paymentMethod: 'UPI', customerName: 'Tidal Coffee', description: 'Thumbnail design retainer', status: 'Verified', verifiedDaysAgo: 0, verifiedHoursAgo: 1, verifiedBy: ownerId, proofLabel: 'Thumbnail retainer', refSuffix: 'K003' },
      { id: 'tx-k4', memberId: kabirId, type: 'expense', amount: 55, currency: 'USD', daysAgo: 12, category: 'Software', projectId: 'pr-pixelforge', paymentMethod: 'Credit Card', description: 'After Effects plugins', status: 'Verified', verifiedDaysAgo: 11, verifiedBy: ownerId, proofLabel: 'Plugin licence', refSuffix: 'K004' },
      { id: 'tx-k5', memberId: kabirId, type: 'income', amount: 700, currency: 'USD', daysAgo: 1, source: 'Client Work', projectId: 'pr-pixelforge', paymentMethod: 'Wise', customerName: 'Northwind Films', description: 'Motion graphics — launch film', status: 'Pending', submittedDaysAgo: 1, proofLabel: 'Launch film milestone', refSuffix: 'K005' },
    ];

    const txRefs = new Map<string, string>();
    for (const t of txs) {
      const originalDate = t.originalDate || addDaysKey(today, -t.daysAgo);
      const ref = refFor(originalDate, t.refSuffix);
      txRefs.set(t.id, ref);
      const rate = t.currency === 'INR' ? 1 : usdInr;
      const converted = round2(t.amount * rate);
      const createdAt = t.submittedHoursAgo !== undefined ? isoAgo(0, t.submittedHoursAgo, 15) : isoAgo(t.submittedDaysAgo ?? t.daysAgo, 3, 20);
      let verifiedAt: string | null = null;
      if (t.status === 'Verified' || t.status === 'Rejected') {
        verifiedAt = t.verifiedHoursAgo !== undefined ? isoAgo(0, t.verifiedHoursAgo, 5) : isoAgo(t.verifiedDaysAgo ?? 0, 4, 10);
      }
      const confidence = t.status === 'Under Review' ? 35 : t.status === 'Pending' ? 96 : t.status === 'Rejected' ? 42 : 97;
      run(
        `INSERT INTO transactions
         (id, ref, member_id, type, amount, currency, original_amount, original_currency, original_date, source, category, project_id, payment_method,
          txn_reference, txn_reference_hash, invoice_number, customer_name, description, notes, status, verification_confidence, rate_to_base, rate_date, converted_amount,
          base_currency, verified_by, verified_at, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, 1, ?, ?)`,
        t.id,
        ref,
        t.memberId,
        t.type,
        t.amount,
        t.currency,
        t.amount,
        t.currency,
        originalDate,
        t.type === 'income' ? t.source || 'Other' : null,
        t.type === 'expense' ? t.category || 'Other' : null,
        t.projectId || null,
        t.paymentMethod,
        `DEMO-${t.refSuffix}-${t.currency}`,
        sha256(`demo-${t.refSuffix}-${t.currency}`),
        t.type === 'expense' ? `INV-${t.refSuffix}` : null,
        t.customerName || null,
        t.description,
        t.notes || null,
        t.status,
        confidence,
        rate,
        today,
        converted,
        t.verifiedBy || null,
        t.verifiedBy ? verifiedAt : null,
        createdAt,
        now
      );

      // Synthetic demo proof file + stored OCR details.
      addProof(t.id, ref, originalDate, t.amount, t.currency, t.proofLabel || t.description, t.ocrOverride);

      if (t.status === 'Verified') {
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'approve', ?, ?)",
          crypto.randomUUID(),
          t.id,
          t.verifiedBy,
          'Proof and payment reference checked against the submitted details.',
          verifiedAt
        );
        const profile = get<{ display_name: string; username: string; public_profile: number }>('SELECT display_name, username, public_profile FROM profiles WHERE id = ?', t.memberId);
        const project = t.projectId ? get<{ name: string }>('SELECT name FROM projects WHERE id = ?', t.projectId) : undefined;
        if (profile) {
          run(
            'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            crypto.randomUUID(),
            t.memberId,
            t.type === 'income' ? 'verified_earning' : 'verified_expense',
            t.type === 'income' ? `${profile.display_name} verified a new earning` : `${profile.display_name} recorded a verified expense`,
            `A ${t.type} record${project ? ` linked to ${project.name}` : ''} passed proof review. Proof and private details stay hidden.`,
            `/m/${profile.username}`,
            profile.public_profile ? 1 : 0,
            verifiedAt
          );
        }
      } else if (t.status === 'Rejected') {
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'reject', ?, ?)",
          crypto.randomUUID(),
          t.id,
          t.verifiedBy,
          t.rejectReason || 'Proof did not support the submitted details.',
          verifiedAt
        );
      } else if (t.status === 'Under Review') {
        run(
          'INSERT INTO verification_flags (id, transaction_id, code, label, severity, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          crypto.randomUUID(),
          t.id,
          'amount_mismatch',
          'Amount may not match the proof',
          'high',
          `Submitted INR ${t.amount.toLocaleString('en-IN')}. OCR found amount candidate: INR 20,000.`,
          isoAgo(1, 1)
        );
        run(
          'INSERT INTO verification_flags (id, transaction_id, code, label, severity, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          crypto.randomUUID(),
          t.id,
          'date_mismatch',
          'Date may not match the proof',
          'medium',
          `Submitted date ${originalDate}. OCR found: ${addDaysKey(today, -3)}.`,
          isoAgo(1, 1)
        );
      }
    }

    // -----------------------------------------------------------------------
    // Tasks (today's work + completed history)
    // -----------------------------------------------------------------------
    const taskRows: [string, string, string | null, string, string | null, string, string, number, number, number | null][] = [
      ['tk-o1', ownerId, 'pr-northstar', 'Send Northstar proposal to Horizon Labs', today, 'High', 'In Progress', 45, 20, null],
      ['tk-o2', ownerId, 'pr-promptkit', 'Record demo walkthrough for PromptKit', today, 'Medium', 'To Do', 60, 0, null],
      ['tk-o3', ownerId, null, 'Review weekly profit numbers', addDaysKey(today, 1), 'Medium', 'To Do', 30, 0, null],
      ['tk-o4', ownerId, 'pr-portfolio', 'Update portfolio case studies', addDaysKey(today, -3), 'Urgent', 'In Progress', 90, 35, null],
      ['tk-r1', riyaId, 'pr-bloom', 'Draft December content calendar', today, 'High', 'In Progress', 60, 30, null],
      ['tk-r2', riyaId, 'pr-bloom', 'Send Nova Cafe monthly report', today, 'Medium', 'To Do', 30, 0, null],
      ['tk-r3', riyaId, 'pr-templates', 'Record Loom for Saffron House', addDaysKey(today, 1), 'Medium', 'To Do', 25, 0, null],
      ['tk-k1', kabirId, 'pr-pixelforge', 'Export logo animations for Tidal Coffee', today, 'High', 'In Progress', 50, 25, null],
      ['tk-k2', kabirId, 'pr-pixelforge', 'Storyboard launch film', addDaysKey(today, 1), 'Medium', 'To Do', 75, 0, null],
    ];
    for (const t of taskRows) {
      const [id, memberId, projectId, title, dueDate, priority, status, est, actual, completedAt] = t;
      run(
        `INSERT INTO tasks (id, member_id, project_id, title, priority, status, due_date, estimated_minutes, actual_minutes, completed_at, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        id,
        memberId,
        projectId,
        title,
        priority,
        status,
        dueDate,
        est,
        actual,
        completedAt,
        isoAgo(2, 5),
        now
      );
    }
    const completedTasks: [string, string | null, string, number, number, string][] = [
      ['tk-oc1', 'pr-promptkit', 'Publish PromptKit pricing page', 0, 4, 'pr-promptkit'],
      ['tk-oc2', 'pr-northstar', 'Polish Northstar onboarding email', 1, 6, ''],
      ['tk-oc3', 'pr-northstar', 'Write launch post for brand sprint', 2, 5, 'pr-northstar'],
      ['tk-oc4', 'pr-portfolio', 'Refresh case study layout', 5, 3, 'pr-portfolio'],
      ['tk-oc5', null, 'Call three past prospects', 8, 4, ''],
      ['tk-oc6', 'pr-promptkit', 'Fix invoice email template', 11, 2, 'pr-promptkit'],
      ['tk-oc7', 'pr-northstar', 'Design Lumen Yoga logo options', 14, 7, 'pr-northstar'],
      ['tk-oc8', 'pr-promptkit', 'Set up analytics events', 18, 3, 'pr-promptkit'],
      ['tk-oc9', null, 'Plan Q1 service offer', 24, 5, ''],
      ['tk-oc10', 'pr-northstar', 'Collect Lumen Yoga testimonial', 30, 2, 'pr-northstar'],
      ['tk-rc1', 'pr-bloom', 'Schedule Nova Cafe content week', 0, 2, 'pr-bloom'],
      ['tk-rc2', 'pr-bloom', 'Design Orbit Fitness reel covers', 2, 5, 'pr-bloom'],
      ['tk-rc3', 'pr-bloom', 'Send Lumen Yoga analytics report', 6, 3, 'pr-bloom'],
      ['tk-rc4', 'pr-templates', 'Publish November template update', 12, 4, 'pr-templates'],
      ['tk-kc1', 'pr-pixelforge', 'Deliver Tidal Coffee animation files', 0, 5, 'pr-pixelforge'],
      ['tk-kc2', 'pr-pixelforge', 'Colour grade YouTube episode 12', 3, 6, 'pr-pixelforge'],
      ['tk-kc3', 'pr-pixelforge', 'Revise thumbnail pack v2', 9, 4, 'pr-pixelforge'],
    ];
    for (const [id, projectId, title, daysAgo, hoursAgo, _p] of completedTasks) {
      const memberId = id.startsWith('tk-oc') ? ownerId : id.startsWith('tk-rc') ? riyaId : kabirId;
      const completedAt = daysAgo === 0 ? isoAgo(0, hoursAgo) : isoAgo(daysAgo, hoursAgo);
      run(
        `INSERT INTO tasks (id, member_id, project_id, title, priority, status, due_date, estimated_minutes, actual_minutes, completed_at, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'Medium', 'Completed', ?, 45, ?, ?, 1, ?, ?)`,
        id,
        memberId,
        projectId,
        title,
        addDaysKey(today, -daysAgo),
        35,
        completedAt,
        isoAgo(daysAgo + 1, 4),
        completedAt
      );
    }

    // -----------------------------------------------------------------------
    // Activities (streaks + heatmap)
    // -----------------------------------------------------------------------
    const activityCats = ['Product development', 'Marketing', 'Sales', 'Research', 'Operations', 'Learning', 'Customer support'];
    const activityPlans: [string, string | null, number, number, string][] = [
      // [category, projectId, daysAgo window, duration, description]
      ['Product development', 'pr-promptkit', 0, 110, 'Built the new PromptKit onboarding flow'],
      ['Sales', 'pr-northstar', 1, 65, 'Followed up with two warm website leads'],
      ['Marketing', 'pr-promptkit', 2, 80, 'Wrote launch notes for the lifetime deal'],
      ['Product development', 'pr-northstar', 3, 125, 'Finished the Horizon Labs homepage wireframe'],
      ['Operations', null, 4, 50, 'Updated invoices and reviewed weekly numbers'],
      ['Customer support', 'pr-northstar', 5, 45, 'Collected feedback from Lumen Yoga'],
      ['Research', 'pr-promptkit', 6, 70, 'Compared competitor pricing pages'],
      ['Sales', 'pr-northstar', 7, 60, 'Prepared a proposal for Horizon Labs'],
      ['Learning', null, 8, 40, 'Studied conversion copywriting examples'],
      ['Marketing', 'pr-portfolio', 9, 55, 'Outlined two new case studies'],
    ];
    for (let d = 0; d < 10; d++) {
      const p = activityPlans[d];
      run(
        `INSERT INTO activities (id, member_id, activity_date, activity_time, category, description, project_id, duration_minutes, status, is_demo, created_at)
         VALUES (?, ?, ?, '10:00', ?, ?, ?, ?, 'Completed', 1, ?)`,
        `act-o-${d}`,
        ownerId,
        addDaysKey(today, -d),
        p[0],
        p[4],
        p[1],
        p[3],
        isoAgo(d, 2)
      );
    }
    const ownerExtra = [12, 14, 15, 17, 19, 22, 23, 26, 29, 33];
    ownerExtra.forEach((d, i) => {
      run(
        `INSERT INTO activities (id, member_id, activity_date, activity_time, category, description, project_id, duration_minutes, status, is_demo, created_at)
         VALUES (?, ?, ?, '16:30', ?, ?, ?, ?, 'Completed', 1, ?)`,
        `act-ox-${i}`,
        ownerId,
        addDaysKey(today, -d),
        activityCats[i % activityCats.length],
        'Focused work block on a project deliverable',
        i % 2 === 0 ? 'pr-northstar' : 'pr-promptkit',
        70 + (i % 4) * 20,
        isoAgo(d, 1)
      );
    });
    const riyaPlan: [number, string, string | null, string, number][] = [
      [0, 'Marketing', 'pr-bloom', 'Scheduled Nova Cafe content for the week', 75],
      [1, 'Marketing', 'pr-bloom', 'Edited three reels for Orbit Fitness', 90],
      [2, 'Sales', 'pr-bloom', 'Sent a proposal to Saffron House', 55],
      [3, 'Customer support', 'pr-bloom', 'Monthly check-in call with Lumen Yoga', 40],
      [4, 'Product development', 'pr-templates', 'Reworked the wellness template landing page', 85],
      [5, 'Research', 'pr-templates', 'Researched Notion template pricing', 45],
      [6, 'Operations', null, 'Planned next week and updated invoices', 35],
    ];
    riyaPlan.forEach(([d, cat, projectId, desc, mins]) => {
      run(
        `INSERT INTO activities (id, member_id, activity_date, activity_time, category, description, project_id, duration_minutes, status, is_demo, created_at)
         VALUES (?, ?, ?, '11:00', ?, ?, ?, ?, 'Completed', 1, ?)`,
        `act-r-${d}`,
        riyaId,
        addDaysKey(today, -d),
        cat,
        desc,
        projectId,
        mins,
        isoAgo(d, 2)
      );
    });
    [9, 11, 13, 16, 20].forEach((d, i) => {
      run(
        `INSERT INTO activities (id, member_id, activity_date, activity_time, category, description, project_id, duration_minutes, status, is_demo, created_at)
         VALUES (?, ?, ?, '15:30', 'Marketing', ?, 'pr-bloom', ?, 'Completed', 1, ?)`,
        `act-rx-${i}`,
        riyaId,
        addDaysKey(today, -d),
        'Content batching and client reporting',
        60 + i * 10,
        isoAgo(d, 1)
      );
    });
    const kabirPlan: [number, string, string, number][] = [
      [0, 'Product development', 'Rendered final Tidal Coffee logo animations', 120],
      [1, 'Sales', 'Sent launch film proposal to Northwind Films', 45],
      [3, 'Product development', 'Edited YouTube episode 12', 140],
      [5, 'Marketing', 'Published motion reel on social channels', 50],
      [8, 'Learning', 'Studied advanced motion curves', 40],
      [12, 'Operations', 'Updated plugin licences and invoices', 30],
      [16, 'Research', 'Collected references for a cafe brand', 55],
    ];
    kabirPlan.forEach(([d, cat, desc, mins], i) => {
      run(
        `INSERT INTO activities (id, member_id, activity_date, activity_time, category, description, project_id, duration_minutes, status, is_demo, created_at)
         VALUES (?, ?, ?, '12:00', ?, ?, 'pr-pixelforge', ?, 'Completed', 1, ?)`,
        `act-k-${i}`,
        kabirId,
        addDaysKey(today, -d),
        cat,
        desc,
        mins,
        isoAgo(d, 1)
      );
    });

    recomputeMemberStreak(ownerId);
    recomputeMemberStreak(riyaId);
    recomputeMemberStreak(kabirId);

    // -----------------------------------------------------------------------
    // Goals and challenges
    // -----------------------------------------------------------------------
    const monthEnd = addDaysKey(addMonthsKey(monthStartKey(today), 1), -1);
    const yearEnd = `${today.slice(0, 4)}-12-31`;
    const goalRows: [string, string, string | null, string, string, string, number, number, string, string | null, string, string, number, number | null][] = [
      // id, memberId, projectId, title, description, type, target, current, unit, deadline, status, visibility, isChallenge, completedDaysAgo
      ['gl-o1', ownerId, 'pr-northstar', 'Ship 5 client deliverables this week', 'Close the current sprint for Northstar Studio.', 'Weekly', 5, 3, 'deliverables', addDaysKey(today, 6), 'Active', 'community', 0, null],
      ['gl-o2', ownerId, null, 'Reach ₹2,00,000 verified revenue this month', 'Only verified income counts toward this goal.', 'Financial', 200000, 160000, 'INR', monthEnd, 'Active', 'private', 0, null],
      ['gl-o3', ownerId, null, 'Publish 12 long-form posts this year', 'Share lessons from building in public.', 'Annual', 12, 4, 'posts', yearEnd, 'Active', 'community', 0, null],
      ['gl-o4', ownerId, 'pr-promptkit', 'Launch PromptKit v1', 'Ship the first public version of PromptKit.', 'Monthly', 1, 1, 'launch', addDaysKey(today, -11), 'Completed', 'public', 0, 9],
      ['gl-r1', riyaId, 'pr-bloom', 'Onboard two new retainer clients', 'Add two monthly clients to Bloom Social.', 'Monthly', 2, 1, 'clients', monthEnd, 'Active', 'community', 0, null],
      ['gl-r2', riyaId, 'pr-bloom', 'Post 16 short videos this month', 'Keep the content engine moving.', 'Monthly', 16, 11, 'videos', monthEnd, 'Active', 'community', 0, null],
      ['gl-r3', riyaId, 'pr-bloom', 'Deliver November content sprint', 'Complete all four November client sprints.', 'Monthly', 4, 4, 'sprints', addDaysKey(today, -16), 'Completed', 'public', 0, 15],
      ['gl-k1', kabirId, 'pr-pixelforge', 'Deliver 6 animation packs', 'Ship six paid client packs this month.', 'Monthly', 6, 4, 'packs', monthEnd, 'Active', 'community', 0, null],
      // Community challenges
      ['gl-c1', ownerId, null, '30-Day Consistency Challenge', 'Log at least one focused work block every day for 30 days.', 'Productivity', 30, 10, 'days', addDaysKey(today, 20), 'Active', 'community', 1, null],
      ['gl-c2', riyaId, 'pr-bloom', 'January Revenue Sprint', 'Verify ₹1,00,000 of income before the sprint ends.', 'Financial', 100000, 72000, 'INR', addDaysKey(today, 34), 'Active', 'community', 1, null],
    ];
    for (const g of goalRows) {
      const completedAt = g[13] !== null ? isoAgo(g[13]!, 4) : null;
      run(
        `INSERT INTO goals (id, member_id, project_id, title, description, goal_type, target_value, current_value, unit, deadline, status, visibility, is_challenge, completed_at, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        g[0],
        g[1],
        g[2],
        g[3],
        g[4],
        g[5],
        g[6],
        g[7],
        g[8],
        g[9],
        g[10],
        g[11],
        g[12],
        completedAt,
        isoAgo(20, 3),
        completedAt || now
      );
    }
    // Seed feed entries for completed goals.
    run(
      'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
      crypto.randomUUID(),
      ownerId,
      'goal_completed',
      `${SEED.ownerName} completed a goal: Launch PromptKit v1`,
      'Reached 1 launch for PromptKit.',
      '/m/aarav',
      isoAgo(9, 4)
    );
    run(
      'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
      crypto.randomUUID(),
      riyaId,
      'goal_completed',
      `${SEED.memberName} completed a goal: Deliver November content sprint`,
      'Reached 4 sprints.',
      '/m/riya',
      isoAgo(15, 4)
    );

    // Community milestones (approved aggregate facts only).
    run(
      'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
      crypto.randomUUID(),
      null,
      'milestone',
      'Community crossed ₹4,00,000 in verified revenue',
      'Calculated only from Verified records. Pending, disputed and rejected money is never included.',
      '/leaderboard',
      isoAgo(12, 5)
    );
    run(
      'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
      crypto.randomUUID(),
      null,
      'milestone',
      'Three member businesses reached verified profit',
      'Northstar Studio, Bloom Social and PixelForge each have positive verified profit.',
      '/leaderboard',
      isoAgo(5, 5)
    );

    // -----------------------------------------------------------------------
    // Achievements, notifications, and archived leaderboards
    // -----------------------------------------------------------------------
    evaluateAchievements(ownerId);
    evaluateAchievements(riyaId);
    evaluateAchievements(kabirId);

    // Actionable notifications for both administrators.
    run(
      'INSERT INTO notifications (id, member_id, type, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(),
      ownerId,
      'proof',
      'New submission needs review',
      `${SEED.memberName} submitted income of ₹28,500 (Brand kit — Saffron House).`,
      '/app/admin?tab=review&tx=tx-r8',
      isoAgo(0, 1)
    );
    run(
      'INSERT INTO notifications (id, member_id, type, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(),
      ownerId,
      'proof',
      'New submission needs review',
      `${SEED.memberName} submitted income of ₹22,000 (Reel campaign — Orbit Fitness). OCR found risk signals.`,
      '/app/admin?tab=review&tx=tx-r9',
      isoAgo(1, 1)
    );
    run(
      'INSERT INTO notifications (id, member_id, type, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(),
      riyaId,
      'proof',
      'New submission needs review',
      `${SEED.ownerName} submitted income of ₹30,000 (Consulting retainer — December).`,
      '/app/admin?tab=review&tx=tx-o7',
      isoAgo(0, 3)
    );
    run(
      'INSERT INTO notifications (id, member_id, type, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(),
      riyaId,
      'proof',
      'Proof rejected',
      '₹5,000 (Cash workshop fee) was not verified. Reason: No payment reference was visible. Add a bank or UPI reference and dispute this decision if you have supporting proof.',
      '/app/transactions/tx-r10',
      isoAgo(2, 4)
    );

    // Archive the previous full week and month, so history and archives work immediately.
    try {
      const prevWeekAnchor = shiftAnchor('weekly', today, -1);
      const prevWeek = getPeriod('weekly', prevWeekAnchor);
      finalizePeriod('weekly', prevWeek.startKey, null);
      if (process.env.SEED_SKIP_PREV_MONTH !== 'true') {
        const prevMonthAnchor = shiftAnchor('monthly', today, -1);
        const prevMonth = getPeriod('monthly', prevMonthAnchor);
        finalizePeriod('monthly', prevMonth.startKey, null);
      }
    } catch (error) {
      console.error('[seed] Could not archive previous periods', error);
    }
  });
}
