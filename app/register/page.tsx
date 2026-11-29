import type { Metadata } from 'next';
import AuthView from '@/components/auth/AuthView';

export const metadata: Metadata = {
  title: 'Create account',
  description: 'Create your EXELYN AI workspace. Instant access, no OTP required.',
};

export default function RegisterPage() {
  return <AuthView mode="register" />;
}
