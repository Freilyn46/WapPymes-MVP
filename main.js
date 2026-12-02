(function () {
  const appConfig = window.APP_CONFIG || {};

  function normalizePhone(phone) {
    const normalized = String(phone || '').replace(/\D/g, '');
    if (/^(809|829|849)\d{7}$/.test(normalized)) return `1${normalized}`;
    return normalized;
  }

  function slugify(text) {
    return String(text || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64)
      .replace(/-+$/g, '');
  }

  function setStatus(element, message, isError = false) {
    if (!element) return;

    if (isError) {
      element.textContent = message || 'Ocurrió un error. Inténtalo de nuevo.';
      element.style.display = 'block';
      element.hidden = false;
      element.style.color = '#991b1b';
      return;
    }

    element.textContent = message;
    element.style.display = 'block';
    element.hidden = false;
    element.style.color = '#374151';
    element.dataset.state = 'ready';
  }

  function buildPublicUrl(slug) {
    const baseUrl = new URL('business.html', window.location.href);
    baseUrl.searchParams.set('slug', slug);
    return baseUrl.toString();
  }

  function isValidWhatsAppPhone(phone) {
    return /^\d{11,15}$/.test(phone);
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    }[character]));
  }

  const DAY_NAMES = ['', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];

  function toMinutes(time) {
    const [hours, minutes] = String(time || '00:00').split(':').map(Number);
    return hours * 60 + minutes;
  }

  function fromMinutes(total) {
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function formatTime12(time) {
    const [hours, minutes] = String(time).split(':').map(Number);
    const suffix = hours < 12 ? 'a. m.' : 'p. m.';
    return `${((hours + 11) % 12) + 1}:${String(minutes).padStart(2, '0')} ${suffix}`;
  }

  function formatLongDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return date;
    return new Date(`${date}T00:00:00`).toLocaleDateString('es-DO', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function isoDay(date) {
    const day = new Date(`${date}T00:00:00`).getDay();
    return day === 0 ? 7 : day;
  }

  function localDateString(date = new Date()) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }

  function describeDays(days) {
    const sorted = [...new Set(days)].sort((a, b) => a - b);
    if (sorted.length === 7) return 'todos los días';
    const isRange = sorted.every((day, index) => index === 0 || day === sorted[index - 1] + 1);
    if (isRange && sorted.length > 2) return `${DAY_NAMES[sorted[0]]} a ${DAY_NAMES[sorted[sorted.length - 1]]}`;
    return sorted.map((day) => DAY_NAMES[day]).join(', ');
  }

  function getBusinessHours(business) {
    return {
      days: Array.isArray(business?.open_days) && business.open_days.length ? business.open_days.map(Number) : [1, 2, 3, 4, 5, 6],
      open: String(business?.open_time || '09:00').slice(0, 5),
      close: String(business?.close_time || '18:00').slice(0, 5),
      step: Number(business?.slot_minutes) || 30
    };
  }

  function buildSlots(hours, date, taken = []) {
    if (!hours.days.includes(isoDay(date))) return [];
    const now = new Date();
    const isToday = date === localDateString(now);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const slots = [];
    for (let minute = toMinutes(hours.open); minute < toMinutes(hours.close); minute += hours.step) {
      const time = fromMinutes(minute);
      if (isToday && minute <= nowMinutes) continue;
      if (taken.includes(time)) continue;
      slots.push(time);
    }
    return slots;
  }

  function getReservationMessage({ service, date, time, client, customerPhone, detail, businessName }) {
    const lines = [
      'Hola! Quisiera realizar la siguiente reserva:',
      '',
      `Negocio: ${businessName || 'Mi negocio'}`,
      `Servicio: ${service || 'Sin servicio específico'}`,
      `Cliente: ${client || 'Cliente'}`,
      `Teléfono: ${customerPhone || 'No indicado'}`,
      ...(detail ? [`Nota: ${detail}`] : []),
      ...(date ? [`Fecha: ${formatLongDate(date)}`] : []),
      ...(time ? [`Hora: ${/^\d{2}:\d{2}$/.test(time) ? formatTime12(time) : time}`] : [])
    ];
    return lines.join('\n');
  }

  function ensureSupabaseReady(statusElement = document.getElementById('supabaseStatus')) {
    if (!window.supabase) {
      setStatus(statusElement, 'Estamos preparando la conexión. Inténtalo de nuevo en unos minutos.', true);
      return null;
    }

    const supabaseUrl = appConfig.supabaseUrl || '';
    const supabaseKey = appConfig.supabaseAnonKey || '';

    if (!supabaseUrl || !supabaseKey) {
      setStatus(statusElement, 'La conexión estará disponible en breve.', true);
      return null;
    }

    try {
      if (window.SB && !window.supabaseClient) {
        window.SB.init();
      }
    } catch (error) {
      console.error(error);
      setStatus(statusElement, 'La conexión estará disponible en breve.', true);
      return null;
    }

    if (!window.supabaseClient) {
      setStatus(statusElement, 'La conexión estará disponible en breve.', true);
      return null;
    }

    return window.supabaseClient;
  }

  async function ensureLoggedIn(statusElement = document.getElementById('authStatus')) {
    const client = ensureSupabaseReady(document.getElementById('supabaseStatus') || statusElement);
    if (!client) return null;

    const user = window.SB ? await window.SB.getCurrentUser() : await client.auth.getUser().then((res) => res.data?.user ?? null);
    if (!user) {
      setStatus(statusElement, 'Inicia sesión para guardar los datos del negocio.', true);
      return null;
    }

    setStatus(statusElement, `Sesión activa: ${user.email}`);
    return user;
  }

  function updateAuthUI(user = null) {
    const authLoggedOut = document.getElementById('authLoggedOut');
    const authLoggedIn = document.getElementById('authLoggedIn');
    const authUserEmail = document.getElementById('authUserEmail');
    const saveLinkBtn = document.getElementById('saveLinkBtn');

    if (authLoggedOut) authLoggedOut.classList.toggle('hidden', !!user);
    if (authLoggedIn) authLoggedIn.classList.toggle('hidden', !user);
    if (authUserEmail && user) authUserEmail.textContent = user.email || 'usuario';

    if (saveLinkBtn) {
      saveLinkBtn.dataset.mode = user ? 'save' : 'login';
      saveLinkBtn.textContent = user ? 'Guardar en mi panel' : 'Crear cuenta para guardarlo';
    }
  }

  async function refreshAuthState() {
    const statusElement = document.getElementById('authStatus');
    const user = window.SB ? await window.SB.getCurrentUser() : null;
    updateAuthUI(user);
    if (user) {
      setStatus(statusElement, `Sesión activa: ${user.email}`);
      return;
    }

    const session = window.SB ? await window.SB.getSession() : null;
    if (session?.user) {
      updateAuthUI(session.user);
      setStatus(statusElement, `Sesión restaurada: ${session.user.email}`);
      return;
    }

    setStatus(statusElement, 'No has iniciado sesión todavía.');
  }

  async function signUp() {
    const email = document.getElementById('authEmail')?.value.trim();
    const password = document.getElementById('authPassword')?.value.trim();
    const authStatusEl = document.getElementById('authStatus');

    if (!email || !password) {
      setStatus(authStatusEl, 'Escribe email y contraseña para registrarte.', true);
      return;
    }

    try {
      const { data, error } = await window.SB.signUp(email, password);
      if (error) {
        console.error(error);
        setStatus(authStatusEl, 'No se pudo completar el registro. Revisa tus datos e inténtalo de nuevo.', true);
        return;
      }

      updateAuthUI(data.user || null);
      setStatus(authStatusEl, 'Registro correcto. Revisa tu correo si Supabase lo requiere.');
    } catch (error) {
      console.error(error);
      setStatus(authStatusEl, 'No se pudo registrar el usuario.', true);
    }
  }

  async function signIn() {
    const email = document.getElementById('authEmail')?.value.trim();
    const password = document.getElementById('authPassword')?.value.trim();
    const authStatusEl = document.getElementById('authStatus');

    if (!email || !password) {
      setStatus(authStatusEl, 'Escribe email y contraseña para iniciar sesión.', true);
      return;
    }

    try {
      const { data, error } = await window.SB.signIn(email, password);
      if (error) {
        console.error(error);
        setStatus(authStatusEl, 'No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.', true);
        return;
      }

      updateAuthUI(data.user || null);
      setStatus(authStatusEl, `Sesión iniciada como ${data.user?.email ?? 'usuario'}.`);
    } catch (error) {
      console.error(error);
      setStatus(authStatusEl, 'No se pudo iniciar sesión.', true);
    }
  }

  async function signOut() {
    const authStatusEl = document.getElementById('authStatus');

    try {
      const { error } = await window.SB.signOut();
      if (error) {
        console.error(error);
        setStatus(authStatusEl, 'No se pudo cerrar la sesión. Inténtalo de nuevo.', true);
        return;
      }

      updateAuthUI(null);
      setStatus(authStatusEl, 'Sesión cerrada.');
    } catch (error) {
      console.error(error);
      setStatus(authStatusEl, 'No se pudo cerrar la sesión.', true);
    }
  }

  async function testSupabaseConnection() {
    const client = ensureSupabaseReady(document.getElementById('supabaseStatus'));
    if (!client) return;

    try {
      const { data, error } = await client.from('businesses').select('slug_url').limit(1);
      if (error) {
        setStatus(document.getElementById('supabaseStatus'), 'El servicio estará disponible en breve.', true);
        console.warn('Supabase connection warning:', error.message);
        return;
      }

      setStatus(document.getElementById('supabaseStatus'), 'Conexión con Supabase correcta y lista para guardar links.');
      console.log('Supabase ready:', data);
    } catch (error) {
      console.error(error);
      setStatus(document.getElementById('supabaseStatus'), 'El servicio estará disponible en breve.', true);
    }
  }

  function generateWhatsAppLink() {
    const phone = document.getElementById('businessPhone')?.value || '';
    const service = document.getElementById('serviceName')?.selectedOptions?.[0]?.textContent || 'Servicio';
    const date = document.getElementById('orderDate')?.value || '';
    const time = document.getElementById('orderTime')?.value || '';
    const client = document.getElementById('clientName')?.value || 'Cliente';
    const businessName = document.getElementById('businessName')?.textContent || 'Mi negocio';
    const preview = document.getElementById('previewMessage');
    const message = getReservationMessage({ service, date, time, client, businessName });

    if (preview) preview.textContent = message;

    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) {
      setStatus(document.getElementById('genStatus'), 'Escribe un número de WhatsApp válido para continuar.', true);
      return;
    }

    const encodedMessage = encodeURIComponent(message);
    const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodedMessage}`;
    window.open(whatsappUrl, '_blank');
  }

  function initializeLandingPage() {
    const supabaseStatusEl = document.getElementById('supabaseStatus');
    const authStatusEl = document.getElementById('authStatus');
    const testSupabaseBtn = document.getElementById('testSupabaseBtn');
    const signUpBtn = document.getElementById('signUpBtn');
    const signInBtn = document.getElementById('signInBtn');
    const signOutBtn = document.getElementById('signOutBtn');
    const generatorName = document.getElementById('generatorName');
    const generatorSlug = document.getElementById('generatorSlug');
    const generateBtn = document.getElementById('generateBtn');
    const generatedLink = document.getElementById('generatedLink');
    const copyLinkBtn = document.getElementById('copyLinkBtn');
    const saveLinkBtn = document.getElementById('saveLinkBtn');
    const generatorPhone = document.getElementById('generatorPhone');
    const genStatus = document.getElementById('genStatus');
    const orderForm = document.getElementById('orderForm');

    if (!supabaseStatusEl && !authStatusEl && !generateBtn && !saveLinkBtn) {
      return;
    }

    if (testSupabaseBtn) testSupabaseBtn.addEventListener('click', testSupabaseConnection);
    if (signUpBtn) signUpBtn.addEventListener('click', signUp);
    if (signInBtn) signInBtn.addEventListener('click', signIn);
    if (signOutBtn) signOutBtn.addEventListener('click', signOut);
    orderForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      generateWhatsAppLink();
    });

    // Demo: fecha de hoy por defecto y vista previa del mensaje mientras se escribe.
    const demoDate = document.getElementById('orderDate');
    if (orderForm && demoDate && !demoDate.value) {
      const now = new Date();
      demoDate.value = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    }
    const updateDemoPreview = () => {
      const preview = document.getElementById('previewMessage');
      if (!preview) return;
      preview.textContent = getReservationMessage({
        service: document.getElementById('serviceName')?.selectedOptions?.[0]?.textContent || 'Servicio',
        date: document.getElementById('orderDate')?.value || '',
        time: document.getElementById('orderTime')?.value || '',
        client: document.getElementById('clientName')?.value || 'Cliente',
        businessName: 'Mi negocio'
      });
    };
    orderForm?.addEventListener('input', updateDemoPreview);
    orderForm?.addEventListener('change', updateDemoPreview);
    if (orderForm) updateDemoPreview();

    generateBtn?.addEventListener('click', () => {
      const name = generatorName?.value.trim() || '';
      const custom = generatorSlug?.value.trim() || '';
      const slug = slugify(custom || name);

      if (!slug) {
        setStatus(genStatus, 'Escribe un nombre o un slug válido.', true);
        return;
      }

      const url = buildPublicUrl(slug);
      if (generatedLink) {
        generatedLink.href = url;
        generatedLink.textContent = url;
        generatedLink.dataset.generated = 'true';
        generatedLink.removeAttribute('aria-disabled');
      }
      setStatus(genStatus, 'Así se vería tu enlace. Guárdalo en tu panel para empezar a recibir reservas.');
    });

    copyLinkBtn?.addEventListener('click', async () => {
      try {
        if (!generatedLink?.dataset.generated) {
          setStatus(genStatus, 'Primero genera un enlace válido.', true);
          return;
        }
        await navigator.clipboard.writeText(generatedLink.href);
        setStatus(genStatus, 'Enlace copiado al portapapeles.');
      } catch (error) {
        console.error(error);
        setStatus(genStatus, 'No se pudo copiar automáticamente. Copia el enlace manualmente.', true);
      }
    });

    saveLinkBtn?.addEventListener('click', async () => {
      if (saveLinkBtn.dataset.mode === 'login') {
        window.location.href = 'admin.html';
        return;
      }
      const slug = slugify(generatorSlug?.value.trim() || generatorName?.value.trim() || '');
      const businessName = generatorName?.value.trim() || 'Mi negocio';
      const whatsappPhone = normalizePhone(generatorPhone?.value || '');

      if (!slug) {
        setStatus(genStatus, 'Primero genera un link válido.', true);
        return;
      }
      if (!businessName || !isValidWhatsAppPhone(whatsappPhone)) {
        setStatus(genStatus, 'Escribe el nombre y un WhatsApp válido con código de país.', true);
        return;
      }

      const user = await ensureLoggedIn(authStatusEl || genStatus);
      if (!user) return;

      try {
        const { data, error } = await window.SB.saveBusiness({
          slug_url: slug,
          name: businessName,
          whatsapp_phone: whatsappPhone,
          owner_id: user.id,
        });

        if (error?.code === '23505') {
          setStatus(genStatus, `El enlace "${slug}" ya lo usa otro negocio. Elige otro slug.`, true);
          return;
        }
        if (error) throw error;

        setStatus(genStatus, 'Enlace guardado en tu panel.');
        console.log('Business saved:', data);
      } catch (error) {
        console.error(error);
        setStatus(genStatus, 'No se pudo guardar ahora. Inténtalo de nuevo en unos minutos.', true);
      }
    });

    refreshAuthState().catch((error) => console.error(error));
    window.generateWhatsAppLink = generateWhatsAppLink;
  }

  async function initializeBusinessPage() {
    const form = document.getElementById('businessReservationForm');
    const slug = new URLSearchParams(window.location.search).get('slug');

    if (!form) {
      return;
    }

    const setUnavailableState = (titleText, metaText, statusText) => {
      document.getElementById('businessName').textContent = titleText;
      document.getElementById('businessMeta').textContent = metaText;
      document.getElementById('reservationStatus').textContent = statusText;
      form.querySelectorAll('input, select, textarea, button').forEach((control) => {
        control.disabled = true;
      });
    };

    if (!slug) {
      setUnavailableState(
        'Enlace incompleto',
        'A este enlace le falta el nombre del negocio.',
        'Solicita al negocio su enlace de reservas completo.'
      );
      return;
    }

    try {
      if (!window.SB) {
        throw new Error('Supabase no está listo.');
      }

      const { data: business, error } = await window.SB.getBusinessBySlug(slug);
      if (error) throw error;
      if (!business) {
        setUnavailableState(
          'Negocio no encontrado',
          'Este enlace no corresponde a un negocio publicado.',
          'Solicita al negocio un enlace actualizado.'
        );
        return;
      }

      document.getElementById('businessName').textContent = business.name || 'Mi negocio';
      const hours = getBusinessHours(business);
      let scheduleText = `Atiende ${describeDays(hours.days)}, de ${formatTime12(hours.open)} a ${formatTime12(hours.close)}`;
      if (!scheduleText.endsWith('.')) scheduleText += '.';
      document.getElementById('businessMeta').textContent = business.business_description
        ? `${business.business_description} ${scheduleText}`
        : `${scheduleText} Elige tu servicio y una hora libre.`;
      document.getElementById('businessPhone').value = business.whatsapp_phone || '';

      const serviceSelect = document.getElementById('serviceName');
      const { data: services, error: servicesError } = await window.SB.getServices(business.id);
      if (servicesError) throw servicesError;

      serviceSelect.replaceChildren(new Option('Sin servicio específico', ''));
      (services || []).forEach((service) => {
        const details = [
          service.price !== null && service.price !== undefined ? `RD$${Number(service.price).toLocaleString('es-DO')}` : '',
          service.duration_minutes ? `${service.duration_minutes} min` : ''
        ].filter(Boolean).join(' · ');
        const option = new Option(details ? `${service.name} (${details})` : service.name, service.id);
        option.dataset.name = service.name;
        serviceSelect.append(option);
      });

      const preview = document.getElementById('previewMessage');
      const customerNameInput = document.getElementById('clientName');
      const customerPhoneInput = document.getElementById('clientPhone');
      const orderDateInput = document.getElementById('orderDate');
      const orderTimeInput = document.getElementById('orderTime');
      const customerMessageInput = document.getElementById('clientMessage');
      const reservationStatus = document.getElementById('reservationStatus');
      const submitButton = form.querySelector('button[type="submit"]');

      const todayString = localDateString();
      orderDateInput.min = todayString;
      const maxDate = new Date();
      maxDate.setDate(maxDate.getDate() + 60);
      orderDateInput.max = localDateString(maxDate);

      // Primer día con horas libres a partir de hoy
      const firstOpen = new Date();
      for (let i = 0; i < 14; i += 1) {
        const candidate = localDateString(firstOpen);
        if (buildSlots(hours, candidate).length) {
          orderDateInput.value = candidate;
          break;
        }
        firstOpen.setDate(firstOpen.getDate() + 1);
      }

      let slotsRequest = 0;
      const refreshSlots = async () => {
        const date = orderDateInput.value;
        const requestId = ++slotsRequest;
        const setOptions = (placeholder, slots = []) => {
          orderTimeInput.replaceChildren(new Option(placeholder, ''));
          slots.forEach((time) => orderTimeInput.append(new Option(formatTime12(time), time)));
          orderTimeInput.disabled = !slots.length;
        };
        if (!date) return setOptions('Elige primero una fecha');
        if (!hours.days.includes(isoDay(date))) {
          return setOptions(`Cerrado ese día (atiende ${describeDays(hours.days)})`);
        }
        setOptions('Buscando horas libres...');
        let taken = [];
        try {
          const { data, error } = await window.SB.getTakenSlots(business.id, date);
          if (error) throw error;
          taken = data;
        } catch (error) {
          console.warn('No se pudieron consultar las horas ocupadas:', error);
        }
        if (requestId !== slotsRequest) return;
        const slots = buildSlots(hours, date, taken);
        setOptions(slots.length ? 'Elige una hora' : 'No quedan horas libres ese día', slots);
        updatePreview();
      };
      orderDateInput.addEventListener('change', refreshSlots);

      const updatePreview = () => {
        const selectedService = services?.find((service) => String(service.id) === serviceSelect.value);
        const payload = {
          service: selectedService?.name || 'Sin servicio específico',
          client: customerNameInput.value || 'Cliente',
          customerPhone: customerPhoneInput.value || 'No indicado',
          date: orderDateInput.value || 'Por confirmar',
          time: orderTimeInput.value || 'Por confirmar',
          detail: customerMessageInput.value || '',
          businessName: business.name || 'Mi negocio'
        };
        preview.textContent = getReservationMessage(payload);
      };

      serviceSelect.addEventListener('change', updatePreview);
      customerNameInput.addEventListener('input', updatePreview);
      customerPhoneInput.addEventListener('input', updatePreview);
      orderDateInput.addEventListener('input', updatePreview);
      orderTimeInput.addEventListener('change', updatePreview);
      customerMessageInput.addEventListener('input', updatePreview);
      updatePreview();
      refreshSlots();

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const phone = document.getElementById('businessPhone').value;
        const selectedService = services?.find((service) => String(service.id) === serviceSelect.value);
        const customerName = customerNameInput.value.trim();
        const customerPhone = normalizePhone(customerPhoneInput.value);
        const message = getReservationMessage({
          service: selectedService?.name || 'Sin servicio específico',
          date: orderDateInput.value,
          time: orderTimeInput.value,
          client: customerName || 'Cliente',
          customerPhone,
          detail: customerMessageInput.value.trim(),
          businessName: business.name || 'Mi negocio'
        });

        if (!customerName || !customerPhone || !orderDateInput.value || !orderTimeInput.value) {
          reservationStatus.textContent = 'Completa tu nombre, teléfono, fecha y una hora libre antes de continuar.';
          return;
        }
        if (!/^\d{10,15}$/.test(customerPhone)) {
          reservationStatus.textContent = 'Escribe un teléfono válido con código de país.';
          return;
        }

        if (new Date(`${orderDateInput.value}T${orderTimeInput.value}`) < new Date()) {
          reservationStatus.textContent = 'Esa fecha y hora ya pasaron. Elige un horario futuro.';
          return;
        }

        const cleanPhone = normalizePhone(phone);
        if (!isValidWhatsAppPhone(cleanPhone)) {
          reservationStatus.textContent = 'Este negocio no tiene un número de WhatsApp configurado.';
          return;
        }

        if (submitButton) submitButton.disabled = true;
        const whatsappWindow = window.open('about:blank', '_blank');
        reservationStatus.textContent = 'Guardando tu reserva...';
        let bookingError = null;
        try {
          ({ error: bookingError } = await window.SB.createBooking({
            business_id: business.id,
            service_id: selectedService?.id || null,
            customer_name: customerName,
            customer_phone: customerPhone,
            requested_date: orderDateInput.value,
            requested_time: orderTimeInput.value,
            detail: message,
          }));
        } catch (error) {
          bookingError = error;
        }
        if (bookingError) {
          console.error(bookingError);
          reservationStatus.textContent = bookingError.code === '23505'
            ? 'Alguien acaba de reservar esa hora. Elige otra.'
            : bookingError.code === '42501'
              ? 'Esa hora está fuera del horario del negocio. Elige otra.'
              : 'No se pudo guardar la reserva. Revisa tu conexión e inténtalo de nuevo.';
          whatsappWindow?.close();
          if (submitButton) submitButton.disabled = false;
          refreshSlots();
          return;
        }

        const encodedMessage = encodeURIComponent(message);
        reservationStatus.textContent = 'Reserva guardada. Abriendo WhatsApp para enviarle el mensaje al negocio...';
        if (submitButton) submitButton.disabled = false;
        refreshSlots();
        const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodedMessage}`;
        if (whatsappWindow) whatsappWindow.location.href = whatsappUrl;
        else window.location.href = whatsappUrl;
      });
    } catch (error) {
      console.error(error);
      const status = document.getElementById('reservationStatus');
      const title = document.getElementById('businessName');
      if (status) status.textContent = 'No pudimos cargar este negocio. Intenta abrir el enlace nuevamente.';
      if (title) title.textContent = 'No se pudo cargar el negocio';
      form.querySelectorAll('input, select, textarea, button').forEach((control) => {
        control.disabled = true;
      });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    initializeLandingPage();
    initializeBusinessPage();
  });
})();
