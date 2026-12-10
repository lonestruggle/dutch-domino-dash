DROP POLICY IF EXISTS "Anyone can log auth attempts" ON public.auth_attempts;

DROP POLICY IF EXISTS "Anyone can insert analytics" ON public.analytics;

CREATE POLICY "Insert own analytics" ON public.analytics FOR INSERT TO anon, authenticated WITH CHECK (user_id IS NULL OR user_id = auth.uid());