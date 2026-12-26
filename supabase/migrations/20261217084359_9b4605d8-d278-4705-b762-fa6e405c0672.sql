-- Wegi Domino – het uiterlijk van een tafel (tafelmodel, tafelblad, stenen, achterkant, sfeer).

-- De maker kiest het bij het maken van de tafel; iedereen aan die tafel ziet hetzelfde.

-- Alleen de server schrijft het (na controle op toegestane waarden); lezen gaat zoals de rest van de tafel.



ALTER TABLE public.wd_tables ADD COLUMN IF NOT EXISTS look jsonb NOT NULL DEFAULT '{}'::jsonb;