/**
 * Project Service - Project management logic (multi-tenant)
 */

import 'server-only';

import { prisma } from '@/lib/db/client';
import type { Project, CreateProjectInput, UpdateProjectInput } from '@/types/backend';
import { normalizeModelId, getDefaultModelForCli } from '@/lib/constants/cliModels';

export function mapProject(project: Record<string, unknown>): Project {
  const typed = project as unknown as Project & { preferredCli?: string | null; selectedModel?: string | null };
  return {
    ...typed,
    selectedModel: normalizeModelId(typed.preferredCli ?? 'claude', typed.selectedModel ?? undefined),
  } as Project;
}

export async function getAllProjects(userId: string): Promise<Project[]> {
  const projects = await prisma.project.findMany({
    where: { userId },
    orderBy: { lastActiveAt: 'desc' },
  });
  return projects.map((project) => mapProject(project as unknown as Record<string, unknown>));
}

export async function getProjectById(id: string, userId?: string): Promise<Project | null> {
  const project = await prisma.project.findFirst({
    where: userId ? { id, userId } : { id },
  });
  if (!project) return null;
  return mapProject(project as unknown as Record<string, unknown>);
}

export async function createProject(userId: string, input: CreateProjectInput): Promise<Project> {
  const preferredCli = input.preferredCli || 'claude';

  const collision = await prisma.project.findUnique({
    where: { id: input.project_id },
    select: { id: true },
  });
  if (collision) throw new Error('Project id already exists');

  const project = await prisma.project.create({
    data: {
      id: input.project_id,
      userId,
      name: input.name,
      description: input.description,
      initialPrompt: input.initialPrompt,
      preferredCli,
      selectedModel: normalizeModelId(preferredCli, input.selectedModel ?? getDefaultModelForCli(preferredCli)),
      status: 'active',
      templateType: 'nextjs',
      lastActiveAt: new Date(),
      previewUrl: null,
      previewPort: null,
    },
  });

  console.log(`[ProjectService] Created project: ${project.id} for user ${userId}`);
  return mapProject(project as unknown as Record<string, unknown>);
}

export async function updateProject(
  id: string,
  input: UpdateProjectInput,
  userId?: string,
): Promise<Project> {
  const existing = await prisma.project.findFirst({
    where: userId ? { id, userId } : { id },
    select: { preferredCli: true },
  });
  if (userId && !existing) throw new Error('Project not found');
  const targetCli = input.preferredCli ?? existing?.preferredCli ?? 'claude';
  const normalizedModel = input.selectedModel ? normalizeModelId(targetCli, input.selectedModel) : undefined;

  const project = await prisma.project.update({
    where: { id },
    data: {
      ...input,
      ...(input.selectedModel ? { selectedModel: normalizedModel } : {}),
      updatedAt: new Date(),
    },
  });

  console.log(`[ProjectService] Updated project: ${id}`);
  return mapProject(project as unknown as Record<string, unknown>);
}

export async function deleteProject(id: string, userId?: string): Promise<void> {
  if (userId) {
    const project = await prisma.project.findFirst({ where: { id, userId }, select: { id: true } });
    if (!project) throw new Error('Project not found');
  }

  await prisma.project.delete({ where: { id } });
  console.log(`[ProjectService] Deleted project: ${id}`);
}

export async function updateProjectActivity(id: string): Promise<void> {
  await prisma.project.update({
    where: { id },
    data: { lastActiveAt: new Date() },
  });
}

export async function updateProjectStatus(
  id: string,
  status: 'idle' | 'running' | 'stopped' | 'error',
): Promise<void> {
  await prisma.project.update({
    where: { id },
    data: { status, updatedAt: new Date() },
  });
  console.log(`[ProjectService] Updated project status: ${id} -> ${status}`);
}

export interface ProjectCliPreference {
  preferredCli: string;
  fallbackEnabled: boolean;
  selectedModel: string | null;
}

export async function getProjectCliPreference(projectId: string): Promise<ProjectCliPreference | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { preferredCli: true, fallbackEnabled: true, selectedModel: true },
  });

  if (!project) return null;

  return {
    preferredCli: project.preferredCli ?? 'claude',
    fallbackEnabled: project.fallbackEnabled ?? false,
    selectedModel: normalizeModelId(project.preferredCli ?? 'claude', project.selectedModel ?? undefined),
  };
}

export async function updateProjectCliPreference(
  projectId: string,
  input: Partial<ProjectCliPreference>,
): Promise<ProjectCliPreference> {
  const existing = await prisma.project.findUnique({
    where: { id: projectId },
    select: { preferredCli: true },
  });
  const targetCli = input.preferredCli ?? existing?.preferredCli ?? 'claude';

  const result = await prisma.project.update({
    where: { id: projectId },
    data: {
      ...(input.preferredCli ? { preferredCli: input.preferredCli } : {}),
      ...(typeof input.fallbackEnabled === 'boolean' ? { fallbackEnabled: input.fallbackEnabled } : {}),
      ...(input.selectedModel
        ? { selectedModel: normalizeModelId(targetCli, input.selectedModel) }
        : input.selectedModel === null
          ? { selectedModel: null }
          : {}),
      updatedAt: new Date(),
    },
    select: { preferredCli: true, fallbackEnabled: true, selectedModel: true },
  });

  return {
    preferredCli: result.preferredCli ?? 'claude',
    fallbackEnabled: result.fallbackEnabled ?? false,
    selectedModel: normalizeModelId(result.preferredCli ?? 'claude', result.selectedModel ?? undefined),
  };
}
