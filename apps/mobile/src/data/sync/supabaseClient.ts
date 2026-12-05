import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }

  return cachedClient;
}

export async function getAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signInWithEmailPassword(
  email: string,
  password: string,
): Promise<{ accessToken: string | null; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return { accessToken: null, error: 'Supabase is not configured' };
  }

  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    return { accessToken: null, error: error.message };
  }
  return { accessToken: data.session?.access_token ?? null, error: null };
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
): Promise<{ accessToken: string | null; needsConfirmation: boolean; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      accessToken: null,
      needsConfirmation: false,
      error: 'Supabase is not configured',
    };
  }

  const { data, error } = await client.auth.signUp({ email, password });
  if (error) {
    return { accessToken: null, needsConfirmation: false, error: error.message };
  }
  const token = data.session?.access_token ?? null;
  return {
    accessToken: token,
    needsConfirmation: token === null && Boolean(data.user),
    error: null,
  };
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    await client.auth.signOut();
  }
}

export async function getAuthenticatedUserId(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }
  const { data } = await client.auth.getSession();
  return data.session?.user?.id ?? null;
}

export function subscribeRealtimeSync(
  userId: string,
  onRemoteChange: () => void,
): () => void {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return () => {};
  }

  try {
    const channel = client
      .channel(`daypilot-sync-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: `user_id=eq.${userId}` },
        () => onRemoteChange(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'schedule_blocks',
          filter: `user_id=eq.${userId}`,
        },
        () => onRemoteChange(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_preferences',
          filter: `user_id=eq.${userId}`,
        },
        () => onRemoteChange(),
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  } catch {
    return () => {};
  }
}
