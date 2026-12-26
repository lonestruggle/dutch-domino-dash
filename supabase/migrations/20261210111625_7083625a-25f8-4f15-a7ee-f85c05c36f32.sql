ALTER TABLE public.wd_players ADD COLUMN IF NOT EXISTS avatar jsonb;

ALTER TABLE public.wd_players DROP CONSTRAINT IF EXISTS wd_players_avatar_size;

ALTER TABLE public.wd_players ADD CONSTRAINT wd_players_avatar_size CHECK (avatar IS NULL OR (jsonb_typeof(avatar) = 'object' AND pg_column_size(avatar) < 4000));

ALTER TABLE public.wd_settings ADD COLUMN IF NOT EXISTS avatars_for_all boolean NOT NULL DEFAULT false;