CREATE TABLE public.wd_ghosts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(btrim(name)) BETWEEN 2 AND 32),
  active boolean NOT NULL DEFAULT true,
  coins integer NOT NULL DEFAULT 1000 CHECK (coins >= 0),
  games integer NOT NULL DEFAULT 0 CHECK (games >= 0),
  wins integer NOT NULL DEFAULT 0 CHECK (wins >= 0),
  changas integer NOT NULL DEFAULT 0 CHECK (changas >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wd_ghosts TO authenticated;
GRANT ALL ON public.wd_ghosts TO service_role;
ALTER TABLE public.wd_ghosts ENABLE ROW LEVEL SECURITY;
CREATE POLICY wd_ghosts_read ON public.wd_ghosts FOR SELECT TO authenticated USING (true);
CREATE POLICY wd_ghosts_admin_insert ON public.wd_ghosts FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY wd_ghosts_admin_update ON public.wd_ghosts FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY wd_ghosts_admin_delete ON public.wd_ghosts FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.wd_ghosts (name, coins, games, wins, changas) VALUES
  ('Junny', 4850, 312, 121, 14),
  ('Sharlon', 3920, 268, 97, 9),
  ('Gino', 3410, 190, 74, 11),
  ('Cheno', 2975, 241, 82, 6),
  ('Milouska', 2640, 156, 58, 7),
  ('Rignald', 2380, 204, 66, 5),
  ('Papito', 2150, 133, 49, 8),
  ('Curtley', 1980, 178, 55, 4),
  ('Djanick', 1790, 97, 36, 5),
  ('Sherwin', 1620, 142, 44, 3),
  ('Roxanne', 1475, 88, 31, 4),
  ('Nathalie', 1340, 115, 35, 2),
  ('Giovanny', 1210, 73, 24, 3),
  ('Ashwin', 1120, 64, 19, 1),
  ('Wendell', 1045, 51, 15, 2),
  ('Xaviera', 980, 39, 11, 1);