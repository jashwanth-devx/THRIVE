import {
  Award,
  BadgeCheck,
  Briefcase,
  Crown,
  DollarSign,
  Flame,
  IndianRupee,
  ListChecks,
  Medal,
  Target,
  TrendingUp,
  Trophy,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';

export const ACHIEVEMENT_ICONS: Record<string, LucideIcon> = {
  BadgeCheck,
  UserPlus,
  Briefcase,
  ListChecks,
  Flame,
  TrendingUp,
  DollarSign,
  IndianRupee,
  Trophy,
  Target,
  Crown,
  Medal,
  Award,
};

export function achievementIcon(icon: string): LucideIcon {
  return ACHIEVEMENT_ICONS[icon] || Medal;
}
