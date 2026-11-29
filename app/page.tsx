import type { Metadata } from 'next';
import LandingPage from '@/components/landing/LandingPage';

export const metadata: Metadata = {
  title: 'EXELYN AI — Build, preview, and ship in one prompt',
  description:
    'EXELYN AI is a multi-tenant AI app builder. Describe an app, let the agent build it in a cloud sandbox, preview it live, and push it to your GitHub repository.',
  alternates: { canonical: '/' },
};

export default function Page() {
  return <LandingPage />;
}
