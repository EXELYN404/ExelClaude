import type { Metadata } from 'next';
import SandboxWake from '@/components/system/SandboxWake';

export const metadata: Metadata = {
  title: 'Workspace',
};

export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SandboxWake />
      {children}
    </>
  );
}
