-- Auto-close is run by the scheduler only. Nobody signed in to the app can trigger it.
revoke all on function public.auto_close_stale_shifts() from public, anon, authenticated;
