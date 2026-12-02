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

  async function getSession() {
    if (!window.supabaseClient) init();
    const { data: { session }, error } = await window.supabaseClient.auth.getSession();
    if (error) return null;
    return session;
  }

  async function getUser() {
    if (!window.supabaseClient) init();
    return await window.supabaseClient.auth.getUser();
  }

  async function getCurrentUser() {
    if (!window.supabaseClient) init();

    const { data: { session }, error: sessionError } = await window.supabaseClient.auth.getSession();
    if (sessionError || !session) return null;

    const { data: { user }, error } = await window.supabaseClient.auth.getUser();
    if (error) return null;
    return user;
  }

  async function getOwnBusiness(owner_id) {
    if (!window.supabaseClient) init();
    const { data, error } = await window.supabaseClient
      .from('businesses')
      .select('id, owner_id, slug_url, name, whatsapp_phone, business_description, created_at')
      .eq('owner_id', owner_id)
      .order('created_at', { ascending: true })
      .limit(1);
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
    return await query.select('id, owner_id, slug_url, name, whatsapp_phone, business_description, created_at');
  }

  async function getBusinessBySlug(slug_url) {
    if (!window.supabaseClient) init();
    return await window.supabaseClient
      .from('businesses')
      .select('id, slug_url, name, whatsapp_phone, business_description')
      .eq('slug_url', slug_url)
      .maybeSingle();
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
    getUser,
    getCurrentUser,
    getOwnBusiness,
    saveBusiness,
    getBusinessBySlug,
    getServices,
    createBooking
  };
})();