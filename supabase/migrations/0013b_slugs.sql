-- ==============================================================================
-- 0013b: shop addresses people can read
--
-- «صالون الأناقة» used to become shop-5cd38f. Now the name is written in English
-- letters (salon-elanaqa), the owner can change it, and old links keep working.
-- Existing shops keep the address they have until their owner changes it.
-- Runs before 0015: every public_* function finds a shop with walaa_resolve_slug().
-- Safe to run more than once.
-- ==============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.business_slug_aliases (
  slug TEXT PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS business_slug_aliases_business_idx ON public.business_slug_aliases (business_id);
ALTER TABLE public.business_slug_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_slug_aliases FROM PUBLIC, anon, authenticated;

-- Today's address of a shop, given its current or any earlier one ---------------
-- Use:  WHERE slug = public.walaa_resolve_slug(p_slug)
CREATE OR REPLACE FUNCTION public.walaa_resolve_slug(p_slug TEXT)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(
    (SELECT b.slug FROM public.businesses b WHERE b.slug = lower(trim(p_slug))),
    (SELECT b.slug FROM public.business_slug_aliases a JOIN public.businesses b ON b.id = a.business_id
     WHERE a.slug = lower(trim(p_slug))),
    lower(trim(p_slug)));
$$;

-- Earlier addresses, so a phone that saved a card under one still finds it -------
CREATE OR REPLACE FUNCTION public.walaa_old_slugs(p_biz UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(jsonb_agg(a.slug ORDER BY a.created_at DESC), '[]'::jsonb)
  FROM public.business_slug_aliases a WHERE a.business_id = p_biz;
$$;

-- One Arabic word in English letters, the way Egyptians write it -----------------
CREATE OR REPLACE FUNCTION public.walaa_latin_word(p_word TEXT)
RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  -- Words shops really use, where letter by letter reads badly
  c_words CONSTANT JSONB := '{
    "صالون":"salon","كوافير":"coiffeur","كوافيره":"coiffeur","حلاق":"hallaq","الحلاق":"elhallaq","باربر":"barber","باربرشوب":"barbershop","شوب":"shop",
    "كافيه":"cafe","كافية":"cafe","كافيهات":"cafes","قهوه":"ahwa","كوفي":"coffee","كافي":"coffee","مطعم":"mataam","مطاعم":"mataam",
    "مغسله":"maghsala","غسيل":"ghaseel","كار":"car","واش":"wash","سنتر":"center","بيوتي":"beauty","بيوتى":"beauty","سبا":"spa","سنترال":"central",
    "جيم":"gym","فيتنس":"fitness","كلوب":"club","ستور":"store","ماركت":"market","سوبر":"super","ميني":"mini","هايبر":"hyper",
    "صيدليه":"saydaleya","مكتبه":"maktaba","مخبز":"makhbaz","فرن":"forn","حلواني":"halawany","حلويات":"halaweyat","بيتزا":"pizza","برجر":"burger",
    "كشري":"koshary","كشرى":"koshary","فول":"foul","طعميه":"taameya","كبده":"kebda","مشويات":"mashweyat","كباب":"kabab","عصير":"aseer","عصاير":"asayer","عصائر":"asayer",
    "فراخ":"frakh","سمك":"samak","اسماك":"asmak","لحوم":"lohoum","جزاره":"gezara","حواوشي":"hawawshy","شاورما":"shawerma","كريب":"crepe","وافل":"waffle","ايس":"ice","كريم":"karim",
    "ملابس":"malabes","احذيه":"ahzeya","موبايل":"mobile","موبايلات":"mobiles","تاتش":"touch","ستايل":"style","ستايلز":"styles","لوك":"look","نيو":"new","جولد":"gold","جولدن":"golden",
    "فاميلي":"family","هاوس":"house","هوم":"home","سيتي":"city","رويال":"royal","كينج":"king","كوين":"queen","بلاك":"black","وايت":"white","ستار":"star","بلس":"plus","بلانت":"planet",
    "ابو":"abou","ام":"om","ابن":"ibn","اولاد":"awlad","الحاج":"elhag","حاج":"hag","معلم":"moallem","عم":"am","مدام":"madame","دكتور":"doctor","استاذ":"ostaz","اسطى":"osta","بيت":"beit","ركن":"rokn",
    "محمد":"mohamed","احمد":"ahmed","محمود":"mahmoud","مصطفي":"mostafa","مصطفى":"mostafa","علي":"ali","على":"ali","عمر":"omar","عمرو":"amr","حسن":"hassan","حسين":"hussein","حمد":"hamad",
    "ابراهيم":"ibrahim","اسماعيل":"ismail","اسلام":"islam","يوسف":"youssef","خالد":"khaled","طارق":"tarek","كرم":"karam","سمير":"samir","سيد":"sayed","عادل":"adel","عبده":"abdo","عبد":"abd",
    "مينا":"mina","مريم":"mariam","مني":"mona","منى":"mona","نور":"nour","هدي":"hoda","هدى":"hoda","ساره":"sara","فاطمه":"fatma","يارا":"yara","ندي":"nada","ندى":"nada","شريف":"sherif","هشام":"hesham","حماده":"hamada",
    "تامر":"tamer","وليد":"walid","رمضان":"ramadan","شعبان":"shaaban","جمال":"gamal","كمال":"kamal","جورج":"george","بيشوي":"bishoy","الله":"allah","ياسر":"yasser","زياد":"ziad",
    "مصر":"masr","القاهره":"elqahera","اسكندريه":"alexandria","الجيزه":"elgiza","زمالك":"zamalek","معادي":"maadi","دقي":"dokki","مهندسين":"mohandseen","نصر":"nasr","مدينه":"madinet","جديده":"gedida","جديد":"gedid",
    "تجمع":"tagamoa","رحاب":"rehab","شروق":"shorouk","عبور":"obour","هرم":"haram","فيصل":"faisal","شبرا":"shobra","حلوان":"helwan","طنطا":"tanta","منصوره":"mansoura","بورسعيد":"portsaid","سويس":"suez",
    "نيل":"nil","ورد":"ward","ورده":"warda","ذهب":"dahab","دهب":"dahab","قمر":"amar","شمس":"shams","نجوم":"negoum","اصلي":"asly","مدينتي":"madinaty","حي":"hay","ملك":"malek","ملكه":"maleka","برنس":"prince",
    "باور":"power","سلطان":"soltan","عمده":"omda","مهندس":"mohandes","سوق":"souq","يحيي":"yehia","روعه":"rawaa","كفته":"kofta","عربيات":"arabeyat","سيارات":"sayarat","رجالي":"regaly","حريمي":"hareemy","اطفال":"atfal",
    "ليلي":"laila","وايل":"wael","دياب":"diab","نادي":"nady","هاني":"hany",
    "و":"w","في":"fi","من":"men","بن":"bon"
  }';
  c_letters CONSTANT JSONB := '{
    "ب":"b","ت":"t","ث":"s","ج":"g","ح":"h","خ":"kh","د":"d","ذ":"z","ر":"r","ز":"z","س":"s","ش":"sh","ص":"s","ض":"d","ط":"t","ظ":"z",
    "غ":"gh","ف":"f","ق":"q","ك":"k","ل":"l","م":"m","ن":"n","ه":"h","پ":"p","ڤ":"v","چ":"g","گ":"g"
  }';
  w TEXT := p_word;
  v_pre TEXT := '';
  v_out TEXT := '';
  v_run INT := 0;          -- consonants in a row so far
  v_start INT;
  ch TEXT; nx TEXT; pv TEXT;
  n INT; i INT;
  v_vowel BOOLEAN;
BEGIN
  IF c_words ? w THEN RETURN c_words->>w; END IF;
  -- Many people type ى for a final ي
  w := replace(w, 'ى', 'ي');
  IF c_words ? w THEN RETURN c_words->>w; END IF;
  IF w ~ '^و..' AND c_words ? substr(w, 2) THEN RETURN 'w-' || (c_words->>substr(w, 2)); END IF;
  IF w ~ '^[a-z0-9]+$' THEN RETURN w; END IF;

  IF w ~ '^وال..' THEN v_pre := 'wel'; w := substr(w, 4);
  ELSIF w ~ '^لل..' THEN v_pre := 'lel'; w := substr(w, 3);
  ELSIF w ~ '^ال..' THEN v_pre := 'el'; w := substr(w, 3);
  END IF;
  IF v_pre <> '' AND c_words ? w THEN RETURN v_pre || (c_words->>w); END IF;

  n := char_length(w);
  FOR i IN 1..n LOOP
    ch := substr(w, i, 1);
    nx := substr(w, i + 1, 1);
    pv := substr(w, i - 1, 1);
    IF i = 1 THEN pv := ''; END IF;

    IF c_letters ? ch AND NOT (ch = 'ه' AND i = n AND i > 1) THEN
      -- Arabic leaves short vowels out: put an "a" after a first consonant, and
      -- inside any run of three
      IF v_run >= 2 THEN v_out := v_out || 'a'; v_run := 0; END IF;
      v_out := v_out || (c_letters->>ch);
      v_run := v_run + 1;
      IF i = 1 AND n > 1 AND c_letters ? nx AND NOT (nx = 'ه' AND n = 2) THEN
        v_out := v_out || 'a'; v_run := 0;
      END IF;
      CONTINUE;
    END IF;

    v_vowel := TRUE;
    CASE
      WHEN ch = 'ا' THEN v_out := v_out || 'a';
      WHEN ch = 'ع' THEN
        -- "a", unless an "a" is next to it already
        IF nx = 'ا' OR (right(v_out, 1) = 'a' AND i > 2) THEN NULL; ELSE v_out := v_out || 'a'; END IF;
        IF nx IN ('ا') AND i > 1 THEN v_out := v_out || 'a'; END IF;
      WHEN ch = 'ه' THEN v_out := v_out || CASE WHEN right(v_out, 1) IN ('a') THEN 'h' ELSE 'a' END;
      WHEN ch = 'و' THEN
        IF i = 1 OR nx = 'ا' OR pv = 'ا' THEN
          v_out := v_out || 'w'; v_run := 0; v_vowel := FALSE;
          IF i = 1 AND c_letters ? nx THEN v_out := v_out || 'a'; END IF;
        ELSE v_out := v_out || 'o'; END IF;
      WHEN ch = 'ي' THEN
        IF i = 1 OR nx = 'ا' OR (pv = 'ا' AND nx <> '') THEN
          v_out := v_out || 'y'; v_run := 0; v_vowel := FALSE;
          IF i = 1 AND c_letters ? nx THEN v_out := v_out || 'a'; END IF;
        ELSIF i = n - 1 AND nx = 'ه' THEN v_out := v_out || 'ey';
        ELSIF i = n THEN v_out := v_out || CASE WHEN right(v_out, 1) = 'i' THEN '' ELSE 'y' END;
        ELSE v_out := v_out || 'i'; END IF;
      ELSE v_vowel := FALSE;   -- hamza and anything unknown
    END CASE;
    IF v_vowel THEN v_run := 0; END IF;
  END LOOP;

  RETURN v_pre || v_out;
END;
$$;

-- A whole shop name as an address. NULL when nothing readable is left ------------
CREATE OR REPLACE FUNCTION public.walaa_slug_from_name(p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v TEXT := lower(COALESCE(p_name, ''));
  w TEXT;
  v_out TEXT := '';
  v_next TEXT;
BEGIN
  v := regexp_replace(v, '[' || U&'\0640\064B-\0652\0670' || ']', '', 'g');  -- marks and stretching
  v := translate(v, 'أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹éèêëàâäáîïíìôöóòûüúùçñ',
                    'ااااىهوي01234567890123456789eeeeaaaaiiiioooouuuucn');
  v := replace(v, 'ء', '');
  v := regexp_replace(v, '[''’`]', '', 'g');
  v := regexp_replace(v, '([a-z0-9])([^a-z0-9[:space:]])', '\1 \2', 'g');
  v := regexp_replace(v, '([^a-z0-9[:space:]])([a-z0-9])', '\1 \2', 'g');
  v := regexp_replace(v, '[^a-z0-9' || U&'\0621-\064A' || 'پڤچگ]+', ' ', 'g');

  FOREACH w IN ARRAY regexp_split_to_array(trim(v), '\s+') LOOP
    CONTINUE WHEN w = '';
    v_next := public.walaa_latin_word(w);
    CONTINUE WHEN v_next = '';
    EXIT WHEN v_out <> '' AND char_length(v_out) + char_length(v_next) + 1 > 40;
    v_out := v_out || CASE WHEN v_out = '' THEN '' ELSE '-' END || v_next;
  END LOOP;

  v_out := trim(BOTH '-' FROM left(v_out, 40));
  RETURN CASE WHEN char_length(v_out) < 2 THEN NULL ELSE v_out END;
END;
$$;

CREATE OR REPLACE FUNCTION public.walaa_slug_reserved(p_slug TEXT)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT p_slug = ANY (ARRAY['admin','api','app','auth','billing','card','cards','dashboard','demo','help','home','join','login','logout',
                             'manifest','new','null','undefined','offline','onboarding','owner','settings','shop','signin','signup','staff','start','support',
                             'static','system','tany','taany','walaa','www','test','staging']);
$$;

-- Free for this shop? Its own earlier addresses are.
CREATE OR REPLACE FUNCTION public.walaa_slug_free(p_slug TEXT, p_biz UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT NOT public.walaa_slug_reserved(p_slug)
     AND NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.slug = p_slug AND b.id IS DISTINCT FROM p_biz)
     AND NOT EXISTS (SELECT 1 FROM public.business_slug_aliases a WHERE a.slug = p_slug AND a.business_id IS DISTINCT FROM p_biz);
$$;

-- A free address for a new shop: from the name, with a short tail only on a clash
CREATE OR REPLACE FUNCTION public.walaa_new_slug(p_name TEXT, p_seed UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_base TEXT := public.walaa_slug_from_name(p_name);
  v_hex TEXT := replace(p_seed::text, '-', '');
  v TEXT;
BEGIN
  -- Two shops signing up with one name at the same moment wait for each other
  PERFORM pg_advisory_xact_lock(hashtext('walaa_slug'));
  IF v_base IS NULL THEN RETURN 'shop-' || left(v_hex, 6); END IF;
  IF public.walaa_slug_free(v_base) THEN RETURN v_base; END IF;
  FOR k IN 0..6 LOOP
    v := v_base || '-' || substr(v_hex, 1 + k * 3, 3);
    IF public.walaa_slug_free(v) THEN RETURN v; END IF;
  END LOOP;
  RETURN v_base || '-' || left(v_hex, 12);
END;
$$;

-- What the "shop link" box needs: today's address, one made from the name, and
-- how many changes are left (3 a year, so printed codes stay trustworthy)
CREATE OR REPLACE FUNCTION public.owner_get_slug()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz public.businesses;
  v_base TEXT;
  v_sug TEXT;
BEGIN
  SELECT * INTO v_biz FROM public.businesses WHERE id = public.walaa_require_owner();
  v_base := public.walaa_slug_from_name(COALESCE(NULLIF(v_biz.name_ar, ''), v_biz.name));
  v_sug := CASE WHEN v_base IS NULL OR char_length(v_base) < 3 THEN NULL
                WHEN public.walaa_slug_free(v_base, v_biz.id) THEN v_base
                ELSE v_base || '-' || left(replace(v_biz.id::text, '-', ''), 3) END;
  RETURN jsonb_build_object(
    'ok', true, 'slug', v_biz.slug,
    'suggestion', CASE WHEN v_sug IS DISTINCT FROM v_biz.slug AND public.walaa_slug_free(v_sug, v_biz.id) THEN v_sug END,
    'changesLeft', GREATEST(0, 3 - (SELECT COUNT(*) FROM public.business_slug_aliases a
                                    WHERE a.business_id = v_biz.id AND a.created_at > NOW() - INTERVAL '1 year')));
END;
$$;

-- codes: INVALID_SLUG (3 to 40 of a-z 0-9 -), SLUG_TAKEN, SLUG_LIMIT
CREATE OR REPLACE FUNCTION public.owner_set_slug(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_id UUID := public.walaa_require_owner();
  v_old TEXT;
  v TEXT := trim(BOTH '-' FROM regexp_replace(lower(trim(COALESCE(p_slug, ''))), '[\s_-]+', '-', 'g'));
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('walaa_slug'));
  SELECT slug INTO v_old FROM public.businesses WHERE id = v_id FOR UPDATE;
  IF v = v_old THEN RETURN jsonb_build_object('ok', true, 'slug', v); END IF;
  IF v !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR char_length(v) NOT BETWEEN 3 AND 40 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SLUG');
  END IF;
  IF NOT public.walaa_slug_free(v, v_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SLUG_TAKEN');
  END IF;
  IF (SELECT COUNT(*) FROM public.business_slug_aliases a
      WHERE a.business_id = v_id AND a.slug <> v AND a.created_at > NOW() - INTERVAL '1 year') >= 3 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SLUG_LIMIT');
  END IF;
  DELETE FROM public.business_slug_aliases WHERE slug = v AND business_id = v_id;
  INSERT INTO public.business_slug_aliases (slug, business_id) VALUES (v_old, v_id)
  ON CONFLICT (slug) DO NOTHING;
  UPDATE public.businesses SET slug = v, updated_at = NOW() WHERE id = v_id;
  RETURN jsonb_build_object('ok', true, 'slug', v);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.walaa_resolve_slug(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_old_slugs(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_latin_word(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_slug_from_name(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_slug_reserved(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_slug_free(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_new_slug(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.owner_get_slug() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_set_slug(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_get_slug() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_set_slug(TEXT) TO authenticated;

COMMIT;
