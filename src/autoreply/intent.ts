const messageContentFlags = (1 << 18) | (1 << 19);

export async function hasMessageContentIntent(token: string, applicationId: string, request = fetch): Promise<boolean> {
  try {
    const response = await request('https://discord.com/api/v10/applications/@me', {
      headers: { Authorization: `Bot ${token}` },
      signal: AbortSignal.timeout(4500),
      redirect: 'error',
    });
    if (!response.ok) return false;
    const app = await response.json() as { id?: string; flags?: number };
    return app.id === applicationId && typeof app.flags === 'number' && Boolean(app.flags & messageContentFlags);
  } catch {
    return false;
  }
}
