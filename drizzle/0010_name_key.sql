-- The sound of a name, to find it in another spelling: Ayesha, Aisha and Aysha all give " ax", Muhammad and
-- Mohammed " mhmd". From the inside out: letters only; double letters once; sh = x, ph = f; c = k, but not in
-- ch; no h after a consonant (th = t, kh = k); q = k, w = v; a first vowel is a (a, e, i) or o (o, u); other
-- vowels and an h at the end of a word are left out.
CREATE FUNCTION name_key(name text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT ' ' || btrim(regexp_replace(
    regexp_replace(regexp_replace(
      translate(
        regexp_replace(regexp_replace(
          replace(replace(
            regexp_replace(regexp_replace(lower(name), '[^a-z]+', ' ', 'g'), '(.)\1+', '\1', 'g'),
          'sh', 'x'), 'ph', 'f'),
        'c(?!h)', 'k', 'g'), '([bcdgjkt])h', '\1', 'g'),
      'qw', 'kv'),
    '\m[aei]', 'a', 'g'), '\m[ou]', 'o', 'g'),
  '\Y[aeiouy]|\Yh\M', '', 'g'))
$$;
--> statement-breakpoint
CREATE INDEX "patients_name_key_trgm" ON "patients" USING gin (name_key("full_name") gin_trgm_ops);
