export interface Invitation {
  id: string;
  email: string;
  role: 'member' | 'admin';
  invitedByName?: string;
  expiresAt: string;
  acceptedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
  status: 'Pending' | 'Accepted' | 'Expired' | 'Revoked';
}
