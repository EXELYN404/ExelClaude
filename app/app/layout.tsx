import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Workspace',
  description: 'Your EXELYN AI workspace — projects, chat, previews, and GitHub delivery.',
};

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return children;
}
