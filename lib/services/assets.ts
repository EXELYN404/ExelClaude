import 'server-only';

import { createClient } from '@supabase/supabase-js';
import { getSupabaseServiceEnv } from '@/lib/supabase/env';

const BUCKET = process.env.SUPABASE_ASSETS_BUCKET || 'project-assets';

let bucketChecked = false;

async function getStorageClient() {
  const { url, serviceRoleKey } = getSupabaseServiceEnv();
  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (!bucketChecked) {
    const { data } = await client.storage.getBucket(BUCKET);
    if (!data) {
      await client.storage.createBucket(BUCKET, { public: true });
    }
    bucketChecked = true;
  }

  return client;
}

export async function uploadProjectAsset(
  projectId: string,
  filename: string,
  data: Buffer,
  contentType: string,
): Promise<{ path: string; publicUrl: string }> {
  const client = await getStorageClient();
  const path = `${projectId}/${filename}`;

  const { error } = await client.storage.from(BUCKET).upload(path, data, {
    contentType,
    upsert: true,
  });

  if (error) {
    throw new Error(`Failed to upload asset: ${error.message}`);
  }

  const { data: publicData } = client.storage.from(BUCKET).getPublicUrl(path);
  return { path, publicUrl: publicData.publicUrl };
}

export async function deleteProjectAsset(path: string): Promise<void> {
  const client = await getStorageClient();
  await client.storage.from(BUCKET).remove([path]);
}

export async function getProjectAssetUrl(
  projectId: string,
  filename: string,
): Promise<string> {
  const client = await getStorageClient();
  const { data } = client.storage.from(BUCKET).getPublicUrl(`${projectId}/${filename}`);
  return data.publicUrl;
}
