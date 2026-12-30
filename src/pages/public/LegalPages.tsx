import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  HeartHandshake,
  Lock,
  Mail,
  Scale,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import { Card } from '../../components/ui';

function Shell({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-20 pt-10 sm:px-6 sm:pt-14 lg:px-8">
      <div className="max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--violet)]">{eyebrow}</p>
        <h1 className="mt-3 font-display text-[34px] font-extrabold leading-tight sm:text-[46px]">{title}</h1>
        <p className="mt-4 text-[15px] leading-relaxed text-[var(--text-2)]">{intro}</p>
      </div>
      <div className="mt-9">{children}</div>
    </div>
  );
}

function SectionCard({ icon: Icon, title, children }: { icon: typeof ShieldCheck; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]"><Icon size={18} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[17px] font-semibold text-[var(--text)]">{title}</h2>
          <div className="mt-2 space-y-2.5 text-[13.5px] leading-relaxed text-[var(--text-2)]">{children}</div>
        </div>
      </div>
    </Card>
  );
}

export function AboutPage() {
  return (
    <Shell
      eyebrow="About THRIVE"
      title="A scoreboard for people who actually build."
      intro="THRIVE is a private community for ambitious people building their future. It combines a business workspace, a proof-based earning ledger, and a competitive leaderboard. Build. Earn. Verify. Compete. Grow."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard icon={Target} title="Why it exists">
          <p>Most money talk is noise. Claims are easy, screenshots are easy, and revenue without expenses hides the truth. THRIVE makes progress visible by tying every verified number to evidence, a real date, and a reviewer.</p>
          <p>The main ranking uses verified profit, not gross revenue. Other metrics show consistency and craft, so the board rewards a real business rather than one lucky month.</p>
        </SectionCard>
        <SectionCard icon={ShieldCheck} title="How verification works">
          <p>Members submit the amount actually received, the currency, the real date, the source, and a private proof attachment. The platform runs OCR and risk checks, then queues the record for an administrator.</p>
          <p>OCR and image checks are signals, not proof. No earning becomes Verified just because software says it looks fine. A human reviewer who is not the owner of the submission makes the decision.</p>
        </SectionCard>
        <SectionCard icon={Users} title="Who can join">
          <p>Membership is by invitation only. The owner or an administrator creates a one-time link with an expiry date. There is no open sign-up page.</p>
          <p>Public visitors can see this homepage, approved aggregate totals, public leaderboards, public milestones and public member profiles. They cannot see private dashboards, proof files, rejected records or notes.</p>
        </SectionCard>
        <SectionCard icon={FileCheck2} title="What THRIVE will not do">
          <ul className="space-y-2">
            {[
              'It will not mark money verified without a human review.',
              'It will not count pending, disputed or rejected income as verified.',
              'It will not add INR and USD directly.',
              'It will not treat XP as money or let XP change a financial rank.',
              'It will not ask for bank passwords, OTPs, card PINs or full payment credentials.',
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5"><CheckCircle2 size={14} className="mt-1 shrink-0 text-zinc-300" /> {line}</li>
            ))}
          </ul>
        </SectionCard>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)]/50 px-5 py-4">
        <p className="text-sm text-[var(--text-2)]">See the results in public, or sign in to your workspace.</p>
        <div className="flex flex-wrap gap-2">
          <Link to="/leaderboard" className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-white to-white px-4 text-[13px] font-semibold text-black">Explore leaderboard <ArrowRight size={14} /></Link>
          <Link to="/login" className="inline-flex h-10 items-center rounded-xl border border-[var(--border-strong)] px-4 text-[13px] font-semibold text-[var(--text)]">Member Login</Link>
        </div>
      </div>
    </Shell>
  );
}

export function PrivacyPage() {
  return (
    <Shell
      eyebrow="Privacy"
      title="Private proof. Public results."
      intro="THRIVE is designed so the community can see verified performance without exposing the evidence behind it. This page explains what stays private and what can be shown publicly."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard icon={Lock} title="What stays private">
          <ul className="space-y-2">
            {[
              'Proof files, receipts and invoices.',
              'Bank details, account numbers, UPI IDs and full payment references.',
              'Customer names and private notes inside your workspace.',
              'Rejected, pending, disputed and draft submissions.',
              'Private tasks, private goals and private work notes.',
              'Your email address and account settings.',
            ].map((line) => <li key={line} className="flex items-start gap-2.5"><CheckCircle2 size={14} className="mt-1 shrink-0 text-zinc-300" /> {line}</li>)}
          </ul>
          <p>Proof attachments are stored outside the public web root. They are served only through short-lived signed links issued after a permission check. Only the record owner and authorized administrators can open them.</p>
        </SectionCard>
        <SectionCard icon={Sparkles} title="What can appear publicly">
          <ul className="space-y-2">
            {[
              'Aggregate verified revenue, expenses and profit.',
              'Your display name, username, avatar colour and biography if your profile is public.',
              'Approved verified totals and rank history on your public profile.',
              'Public projects with approved verified figures.',
              'Community milestones and approved feed events without amounts or proof.',
            ].map((line) => <li key={line} className="flex items-start gap-2.5"><CheckCircle2 size={14} className="mt-1 shrink-0 text-zinc-300" /> {line}</li>)}
          </ul>
          <p>You can turn your public profile off in Settings. When you do, your profile, events and activity are removed from public pages. Weekly winner announcements remain as part of the archived competition record.</p>
        </SectionCard>
        <SectionCard icon={ShieldCheck} title="How we protect data">
          <p>Permissions are enforced on the server for every protected operation, not just hidden in the interface. Passwords are hashed with a slow one-way function. Sessions use HTTP-only cookies with a same-site policy, and sensitive actions are written to an audit log.</p>
          <p>Uploads are validated by file signature and size, renamed, and kept in private storage. Only JPG, PNG and PDF files are accepted for proofs.</p>
        </SectionCard>
        <SectionCard icon={HeartHandshake} title="Your choices">
          <p>You can update your profile, display currency, timezone, password, theme and notification preferences from Settings. You can hide your profile from public pages at any time. To request an account export or removal, contact the community owner.</p>
          <p>Removing a member ends access. Historical verified records may remain to keep the community totals accurate and auditable.</p>
        </SectionCard>
      </div>
      <p className="mt-5 text-[11.5px] leading-relaxed text-[var(--muted)]">This page describes the product design. It is not legal advice. The community owner should adapt it to local requirements before a public launch.</p>
    </Shell>
  );
}

export function TermsPage() {
  return (
    <Shell
      eyebrow="Terms of use"
      title="Clear rules for a fair competition."
      intro="THRIVE works when every member trusts the scoreboard. These rules explain what is expected from members and how records can change."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard icon={Scale} title="Accounts and access">
          <p>Accounts are created by invitation only. Keep your password private and do not share your session. You are responsible for activity under your account.</p>
          <p>Administrators can suspend or remove access for breaches of these rules, suspicious submissions, abuse or conduct that harms the community.</p>
        </SectionCard>
        <SectionCard icon={FileCheck2} title="Honest submissions">
          <p>Submit the amount you actually received, on the date you received it, with evidence that belongs to that payment. Do not reuse another payment&apos;s proof, edit evidence to mislead a reviewer, or submit the same payment twice.</p>
          <p>Duplicate files, duplicate references, mismatched amounts, mismatched dates and editing-software signatures create risk flags. They do not prove fraud on their own; an administrator reviews them.</p>
        </SectionCard>
        <SectionCard icon={ShieldCheck} title="Verification and corrections">
          <p>Only Verified records count toward verified totals and leaderboards. No member can approve their own submission. Rejections include a reason, and a member may open a dispute.</p>
          <p>Verified records are not silently edited. Corrections go through a reviewed request, and reversals create a new negative entry so history stays intact. Reversals reduce the relevant verified total.</p>
        </SectionCard>
        <SectionCard icon={Sparkles} title="XP and competition">
          <p>XP, levels, streaks and badges measure productivity and consistency only. XP is not money, cannot be cashed out and never changes a financial ranking.</p>
          <p>Competition weeks run Monday 00:00 to Sunday 23:59 India Standard Time. Ended weeks and months are archived as snapshots. Corrections to old records do not rewrite an archived result without an audited administrative process.</p>
        </SectionCard>
        <SectionCard icon={Target} title="No financial advice">
          <p>THRIVE is a tracking and competition tool. It does not provide investment, tax, accounting or legal advice. Converted totals are estimates using stored exchange rates and are labelled as such.</p>
          <p>You are responsible for keeping your own tax and business records. Do not upload information you are not allowed to share.</p>
        </SectionCard>
        <SectionCard icon={Lock} title="Data and acceptable use">
          <p>Do not attempt to access another member&apos;s records, bypass permissions, probe private proof files, disrupt the service, or submit unlawful content. Administrative actions are logged.</p>
          <p>Backups are the responsibility of the community owner. Guidance for backup and recovery is provided in the project documentation.</p>
        </SectionCard>
      </div>
      <p className="mt-5 text-[11.5px] leading-relaxed text-[var(--muted)]">These rules are product terms, not legal advice. Review them with a qualified professional before launch.</p>
    </Shell>
  );
}

export function ContactPage() {
  return (
    <Shell
      eyebrow="Support"
      title="Talk to the person who runs your community."
      intro="THRIVE is a private community, so support starts with your community owner or an administrator. They can help with invitations, reviews, disputes and account access."
    >
      <div className="grid gap-4 md:grid-cols-[1.1fr_0.9fr]">
        <Card className="p-6">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]"><Mail size={19} /></span>
          <h2 className="mt-4 font-display text-xl font-semibold">What to include in a support request</h2>
          <ul className="mt-4 space-y-3 text-[13.5px] leading-relaxed text-[var(--text-2)]">
            {[
              'Your display name and username.',
              'The transaction reference (for example TXN-…) if the question is about a submission.',
              'What you expected to happen and what you saw instead.',
              'For login problems, the email address on your account. Never send your password.',
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5"><CheckCircle2 size={14} className="mt-1 shrink-0 text-zinc-300" /> {line}</li>
            ))}
          </ul>
          <p className="mt-5 text-[12px] leading-relaxed text-[var(--muted)]">
            This edition uses a manual delivery fallback: the owner generates invitation and password reset links in the Admin Panel and sends them to you privately. Automatic email is not configured.
          </p>
        </Card>
        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="font-display text-[15px] font-semibold">Already a member?</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-2)]">Sign in to open a dispute, request a correction, or check the status of a submission.</p>
            <Link to="/login" className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-white to-white px-4 text-[13px] font-semibold text-black">Member Login <ArrowRight size={14} /></Link>
          </Card>
          <Card className="p-5">
            <h3 className="font-display text-[15px] font-semibold">Need an invitation?</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-2)]">Ask the person who invited you to the community. Invitations are one-time links and expire after seven days by default.</p>
          </Card>
          <Card className="p-5">
            <h3 className="font-display text-[15px] font-semibold">Report a security concern</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-2)]">Tell the owner privately as soon as possible. Include what you saw and when. Do not open or share another member&apos;s proof file to test it.</p>
          </Card>
        </div>
      </div>
    </Shell>
  );
}
