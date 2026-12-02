// Cliente de Supabase para uso en navegador.
(function () {
  const appConfig = window.APP_CONFIG || {};
  const DEFAULT_URL = appConfig.supabaseUrl || '';
  const DEFAULT_ANON_KEY = appConfig.supabaseAnonKey || '';

  function init(url = DEFAULT_URL, key = DEFAULT_ANON_KEY) {
    if (!window.supabase) {
      throw new Error('La librería de Supabase no cargó correctamente.');
    }

    if (!url || !key) {
      throw new Error('Configura SUPABASE_URL y SUPABASE_ANON_KEY en tu .env y ejecuta npm run setup:env');
    }

    if (!window.supabaseClient) {
      window.supabaseClient = window.supabase.createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
          storageKey: 'wappymes-auth'
        }
      });
    }

    return window.supabaseClient;
  }

  async function signUp(email, password) {
    if (!window.supabaseClient) init();
    return await window.supabaseClient.auth.signUp({ email, password });
  }

  async function signIn(email, password) {
    if (!window.supabaseClient) init();
    return await window.supabaseClient.auth.signInWithPassword({ email, password });
  }

  async function signOut() {
    if (!window.supabaseClient) init();
    return await window.supabaseClient.auth.signOut();
  }

  // Envía el correo para crear una contraseña nueva. El enlace vuelve a admin.html?reset=1.
  // La URL debe estar en Supabase > Authentication > URL Configuration > Redirect URLs.
  async function requestPasswordReset(email) {
    if (!window.supabaseClient) init();
    const redirectTo = new URL('admin.html?reset=1', window.location.href).toString();
    return await window.supabaseClient.auth.resetPasswordForEmail(email, { redirectTo });
  }

  async function updatePassword(password) {
    if (!window.supabaseClient) init();
    return await window.supabaseClient.auth.updateUser({ password });
  }

  function onAuthChange(callback) {
    if (!window.supabaseClient) init();
    return window.supabaseClient.auth.onAuthStateChange(callback);
  }

  // Reservas en vivo (Supabase Realtime). Requiere que la tabla bookings esté en la
  // publicación supabase_realtime (ver supabase-schema.sql). RLS sigue aplicando:
  // cada dueño solo recibe las reservas de su negocio. Devuelve una función para cortar.
  function subscribeToBookings(businessId, { onChange, onStatus } = {}) {
    if (!window.supabaseClient) init();
    const client = window.supabaseClient;
    const channel = client
      .channel(`bookings-${businessId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings', filter: `business_id=eq.${businessId}` }, (payload) => onChange?.(payload))
      .subscribe((status) => onStatus?.(status));
    return () => client.removeChannel(channel);
  }

  async function getSession() {
    if (!window.supabaseClient) {
      try {
        init();
      } catch (error) {
        return null;
      }
    }
    const { data: { session }, error } = await window.supabaseClient.auth.getSession();
    if (error) return null;
    return session;
  }

  async function getUser() {
    if (!window.supabaseClient) {
      try {
        init();
      } catch (error) {
        return null;
      }
    }
    const { data: { user }, error } = await window.supabaseClient.auth.getUser();
    if (error) return null;
    return user;
  }

  async function getCurrentUser() {
    if (!window.supabaseClient) {
      try {
        init();
      } catch (error) {
        return null;
      }
    }

    const { data: { session }, error: sessionError } = await window.supabaseClient.auth.getSession();
    if (sessionError || !session) return null;

    const { data: { user }, error } = await window.supabaseClient.auth.getUser();
    if (error) return null;
    return user;
  }

  const LEGACY_COLUMNS = 'id, owner_id, slug_url, name, whatsapp_phone, business_description, open_days, open_time, close_time, slot_minutes, created_at';
  const PUBLIC_LEGACY_COLUMNS = 'id, slug_url, name, whatsapp_phone, business_description, open_days, open_time, close_time, slot_minutes';
  // week_hours (horario por día) existe solo si ya se ejecutó la versión nueva de supabase-schema.sql.
  // Mientras no exista, todo sigue funcionando con el horario general.
  let weekHoursSupported = true;
  const withWeek = (columns) => (weekHoursSupported ? `${columns}, week_hours` : columns);
  const missingWeekHours = (error) => Boolean(error) && (error.code === '42703' || error.code === 'PGRST204' || /week_hours/.test(error.message || ''));

  // Ejecuta la consulta; si la columna week_hours no existe, repite sin ella.
  async function tryWeekHours(run) {
    const result = await run();
    if (weekHoursSupported && missingWeekHours(result.error)) {
      weekHoursSupported = false;
      return await run();
    }
    return result;
  }

  async function saveHours(businessId, { open_days, open_time, close_time, slot_minutes, week_hours }) {
    if (!window.supabaseClient) init();
    const result = await tryWeekHours(() => window.supabaseClient
      .from('businesses')
      .update(weekHoursSupported ? { open_days, open_time, close_time, slot_minutes, week_hours } : { open_days, open_time, close_time, slot_minutes })
      .eq('id', businessId)
      .select(withWeek(LEGACY_COLUMNS)));
    return { ...result, perDaySaved: weekHoursSupported };
  }

  async function getTakenSlots(businessId, date) {
    if (!window.supabaseClient) init();
    const { data, error } = await window.supabaseClient.rpc('get_taken_slots', { p_business_id: businessId, p_date: date });
    const times = (data || []).map((row) => String(typeof row === 'object' && row !== null ? Object.values(row)[0] : row).slice(0, 5));
    return { data: times, error };
  }

  async function getOwnBusiness(owner_id) {
    if (!window.supabaseClient) init();
    const { data, error } = await tryWeekHours(() => window.supabaseClient
      .from('businesses')
      .select(withWeek(LEGACY_COLUMNS))
      .eq('owner_id', owner_id)
      .order('created_at', { ascending: true })
      .limit(1));
    return { data: data?.[0] || null, error };
  }

  // Cada dueño tiene un negocio: si ya existe se actualiza (aunque cambie el slug),
  // si no existe se crea. Un slug ocupado por otro negocio devuelve el código 23505.
  async function saveBusiness({ slug_url, name, whatsapp_phone, owner_id, business_description = null }) {
    if (!window.supabaseClient) init();
    const { data: existing, error: lookupError } = await getOwnBusiness(owner_id);
    if (lookupError) return { data: null, error: lookupError };

    const fields = { slug_url, name, whatsapp_phone, business_description };
    const query = existing
      ? window.supabaseClient.from('businesses').update(fields).eq('id', existing.id)
      : window.supabaseClient.from('businesses').insert([{ ...fields, owner_id }]);
    return await tryWeekHours(() => query.select(withWeek(LEGACY_COLUMNS)));
  }

  async function getBusinessBySlug(slug_url) {
    if (!window.supabaseClient) init();
    return await tryWeekHours(() => window.supabaseClient
      .from('businesses')
      .select(withWeek(PUBLIC_LEGACY_COLUMNS))
      .eq('slug_url', slug_url)
      .maybeSingle());
  }

  async function getServices(businessId) {
    if (!window.supabaseClient) init();
    return await window.supabaseClient
      .from('services')
      .select('id, name, description, price, duration_minutes')
      .eq('business_id', businessId)
      .eq('active', true)
      .order('created_at', { ascending: true });
  }

  async function updateService(id, fields) {
    if (!window.supabaseClient) init();
    return await window.supabaseClient.from('services').update(fields).eq('id', id).select('*');
  }

  async function createBooking(booking) {
    if (!window.supabaseClient) init();
    return await window.supabaseClient.from('bookings').insert(booking);
  }

  window.SB = {
    init,
    getSession,
    signUp,
    signIn,
    signOut,
    requestPasswordReset,
    updatePassword,
    onAuthChange,
    subscribeToBookings,
    getUser,
    getCurrentUser,
    getOwnBusiness,
    saveBusiness,
    saveHours,
    getTakenSlots,
    getBusinessBySlug,
    getServices,
    updateService,
    createBooking
  };
})();