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

  const cleanTime = (value) => (value ? String(value).slice(0, 5) : '');

  // Horario de cada día: { 1: { open, close, breakStart, breakEnd }, ... }. Solo los días que abre.
  // Usa week_hours si el negocio lo tiene; si no, el horario general (mismo para todos los días).
  function getBusinessHours(business) {
    const step = Number(business?.slot_minutes) || 30;
    const week = {};
    const perDay = business?.week_hours && typeof business.week_hours === 'object' ? business.week_hours : null;
    if (perDay && Object.keys(perDay).length) {
      Object.entries(perDay).forEach(([day, hours]) => {
        if (!hours?.open || !hours?.close) return;
        week[Number(day)] = { open: cleanTime(hours.open), close: cleanTime(hours.close), breakStart: cleanTime(hours.break_start), breakEnd: cleanTime(hours.break_end) };
      });
    } else {
      const days = Array.isArray(business?.open_days) && business.open_days.length ? business.open_days.map(Number) : [1, 2, 3, 4, 5, 6];
      const open = cleanTime(business?.open_time) || '09:00';
      const close = cleanTime(business?.close_time) || '18:00';
      days.forEach((day) => { week[day] = { open, close, breakStart: '', breakEnd: '' }; });
    }
    return { step, week, days: Object.keys(week).map(Number).sort((x, y) => x - y) };
  }

  // "Atiende lun a vie, de 9:00 a. m. a 7:00 p. m.; sáb, de 8:00 a. m. a 2:00 p. m."
  function describeHours(hours) {
    const groups = [];
    hours.days.forEach((day) => {
      const { open, close } = hours.week[day];
      const group = groups.find((item) => item.open === open && item.close === close);
      if (group) group.days.push(day); else groups.push({ open, close, days: [day] });
    });
    if (!groups.length) return 'Por ahora no tiene horario de atención.';
    const text = `Atiende ${groups.map((group) => `${describeDays(group.days)}, de ${formatTime12(group.open)} a ${formatTime12(group.close)}`).join('; ')}`;
    return text.endsWith('.') ? text : `${text}.`;
  }

  function buildSlots(hours, date, taken = []) {
    const day = hours.week[isoDay(date)];
    if (!day) return [];
    const now = new Date();
    const isToday = date === localDateString(now);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const breakStart = day.breakStart && day.breakEnd ? toMinutes(day.breakStart) : null;
    const breakEnd = breakStart !== null ? toMinutes(day.breakEnd) : null;
    const slots = [];
    for (let minute = toMinutes(day.open); minute < toMinutes(day.close); minute += hours.step) {
      const time = fromMinutes(minute);
      if (isToday && minute <= nowMinutes) continue;
      if (breakStart !== null && minute >= breakStart && minute < breakEnd) continue;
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

  function updateAuthUI(user = null) {
    const authLoggedOut = document.getElementById('authLoggedOut');
    const authLoggedIn = document.getElementById('authLoggedIn');
    const authUserEmail = document.getElementById('authUserEmail');
    const saveLinkBtn = document.getElementById('saveLinkBtn');

    if (authLoggedOut) authLoggedOut.classList.toggle('hidden', !!user);
    if (authLoggedIn) authLoggedIn.classList.toggle('hidden', !user);
    if (authUserEmail && user) authUserEmail.textContent = user.email || 'usuario';

    if (saveLinkBtn) {
      saveLinkBtn.textContent = user ? 'Continuar en mi panel' : 'Crear cuenta para guardarlo';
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

    // La portada no guarda nada: lleva al panel con los datos ya escritos para que el
    // dueño los revise allí. Así nunca se sobrescribe un negocio ni su enlace por accidente.
    saveLinkBtn?.addEventListener('click', () => {
      const name = generatorName?.value.trim() || '';
      const slug = slugify(generatorSlug?.value.trim() || name);
      const phone = normalizePhone(generatorPhone?.value || '');
      const params = new URLSearchParams();
      if (name) params.set('name', name);
      if (slug) params.set('slug', slug);
      if (phone) params.set('phone', phone);
      const query = params.toString();
      window.location.href = `admin.html${query ? `?${query}` : ''}`;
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
      ['serviceOptions', 'dateOptions', 'timeOptions'].forEach((id) => document.getElementById(id).replaceChildren());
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

      document.title = `Reserva en ${business.name || 'tu negocio'} | WapPymes`;
      document.getElementById('businessName').textContent = business.name || 'Mi negocio';
      const hours = getBusinessHours(business);
      const scheduleText = describeHours(hours);
      document.getElementById('businessMeta').textContent = business.business_description
        ? `${business.business_description} ${scheduleText}`
        : `${scheduleText} Elige tu servicio y una hora libre.`;
      document.getElementById('businessPhone').value = business.whatsapp_phone || '';

      const { data: services, error: servicesError } = await window.SB.getServices(business.id);
      if (servicesError) throw servicesError;

      const serviceStep = document.getElementById('serviceStep');
      const serviceOptions = document.getElementById('serviceOptions');
      const dateOptions = document.getElementById('dateOptions');
      const timeOptions = document.getElementById('timeOptions');
      const preview = document.getElementById('previewMessage');
      const customerNameInput = document.getElementById('clientName');
      const customerPhoneInput = document.getElementById('clientPhone');
      const orderDateInput = document.getElementById('orderDate');
      const orderTimeInput = document.getElementById('orderTime');
      const customerMessageInput = document.getElementById('clientMessage');
      const reservationStatus = document.getElementById('reservationStatus');
      const submitButton = form.querySelector('button[type="submit"]');
      const hasServices = Boolean(services?.length);
      // Sin servicios en el negocio no hay nada que elegir: se oculta el paso y los demás se renumeran.
      const selection = { serviceId: '', serviceChosen: !hasServices };

      // Paso 1: servicios como tarjetas
      if (hasServices) {
        const cards = services.map((service) => ({
          id: String(service.id),
          name: service.name,
          price: service.price !== null && service.price !== undefined ? `RD$${Number(service.price).toLocaleString('es-DO')}` : '',
          meta: [service.duration_minutes ? `${service.duration_minutes} min` : '', service.description || ''].filter(Boolean).join(' · ')
        }));
        cards.push({ id: '', name: 'Otro servicio', price: '', meta: 'Cuéntale al negocio en la nota qué necesitas.' });
        serviceOptions.innerHTML = cards.map((card) => `
          <label class="choice">
            <input type="radio" name="service" value="${escapeHtml(card.id)}">
            <span class="choice-body">
              <span class="flex items-baseline justify-between gap-3"><strong>${escapeHtml(card.name)}</strong>${card.price ? `<span class="shrink-0 font-bold text-malecon">${escapeHtml(card.price)}</span>` : ''}</span>
              ${card.meta ? `<span class="mt-0.5 block text-sm text-ink-soft">${escapeHtml(card.meta)}</span>` : ''}
            </span>
          </label>`).join('');
      } else {
        serviceStep.classList.add('hidden');
      }
      serviceOptions.addEventListener('change', (event) => {
        if (event.target.name !== 'service') return;
        selection.serviceId = event.target.value;
        selection.serviceChosen = true;
        updatePreview();
      });

      // Paso 2: los próximos días con horas libres, como botones
      const dates = [];
      const cursor = new Date();
      for (let offset = 0; offset < 60 && dates.length < 21; offset += 1) {
        const value = localDateString(cursor);
        if (buildSlots(hours, value).length) dates.push({ value, offset, date: new Date(cursor) });
        cursor.setDate(cursor.getDate() + 1);
      }
      const shortText = (date, options) => date.toLocaleDateString('es-DO', options).replace('.', '');
      dateOptions.innerHTML = dates.length ? dates.map(({ value, offset, date }) => `
        <label class="choice shrink-0">
          <input type="radio" name="date" value="${value}">
          <span class="choice-body w-[5rem] px-1 py-2.5 text-center">
            <span class="block text-xs font-bold uppercase text-ink-soft">${offset === 0 ? 'Hoy' : offset === 1 ? 'Mañana' : escapeHtml(shortText(date, { weekday: 'short' }))}</span>
            <span class="block font-display text-xl font-bold">${date.getDate()}</span>
            <span class="block text-xs text-ink-soft">${escapeHtml(shortText(date, { month: 'short' }))}</span>
          </span>
        </label>`).join('') : '<p class="rounded-2xl bg-cal p-4 text-sm text-ink-soft">Este negocio no tiene horas disponibles en los próximos días.</p>';

      // Paso 3: horas libres del día elegido, como botones
      let slotsRequest = 0;
      const showTimeMessage = (text) => {
        timeOptions.innerHTML = `<p class="col-span-full rounded-2xl bg-cal p-4 text-sm text-ink-soft">${escapeHtml(text)}</p>`;
      };
      const refreshSlots = async () => {
        const date = orderDateInput.value;
        const requestId = ++slotsRequest;
        orderTimeInput.value = '';
        if (!date) {
          showTimeMessage('Elige primero un día.');
          updatePreview();
          return;
        }
        showTimeMessage('Buscando horas libres...');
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
        if (!slots.length) {
          showTimeMessage('Ya no quedan horas libres ese día. Prueba con otro día.');
        } else {
          timeOptions.innerHTML = slots.map((time) => `
            <label class="choice">
              <input type="radio" name="time" value="${time}">
              <span class="choice-body whitespace-nowrap px-1 py-2.5 text-center text-sm font-semibold sm:text-base">${formatTime12(time)}</span>
            </label>`).join('');
        }
        updatePreview();
      };
      dateOptions.addEventListener('change', (event) => {
        if (event.target.name !== 'date') return;
        orderDateInput.value = event.target.value;
        refreshSlots();
      });
      timeOptions.addEventListener('change', (event) => {
        if (event.target.name !== 'time') return;
        orderTimeInput.value = event.target.value;
        updatePreview();
      });

      const selectedService = () => (services || []).find((service) => String(service.id) === selection.serviceId);

      function updatePreview() {
        preview.textContent = getReservationMessage({
          service: selectedService()?.name || (selection.serviceChosen && hasServices ? 'Otro servicio' : 'Por elegir'),
          client: customerNameInput.value || 'Cliente',
          customerPhone: customerPhoneInput.value || 'No indicado',
          date: orderDateInput.value || 'Por elegir',
          time: orderTimeInput.value || 'Por elegir',
          detail: customerMessageInput.value || '',
          businessName: business.name || 'Mi negocio'
        });
      }

      [customerNameInput, customerPhoneInput, customerMessageInput].forEach((input) => input.addEventListener('input', updatePreview));

      // Primer día disponible seleccionado de entrada
      const firstDate = dateOptions.querySelector('input[name="date"]');
      if (firstDate) {
        firstDate.checked = true;
        orderDateInput.value = firstDate.value;
      }
      updatePreview();
      refreshSlots();

      const remind = (message, element) => {
        reservationStatus.textContent = message;
        element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };

      document.getElementById('bookingAgain').addEventListener('click', () => window.location.reload());

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const service = selectedService();
        const customerName = customerNameInput.value.trim();
        const customerPhone = normalizePhone(customerPhoneInput.value);
        const date = orderDateInput.value;
        const time = orderTimeInput.value;

        if (!selection.serviceChosen) return remind('Elige un servicio para continuar.', serviceStep);
        if (!date || !time) return remind('Elige un día y una hora libre.', timeOptions);
        if (!customerName || !customerPhone) return remind('Escribe tu nombre y tu teléfono.', customerNameInput);
        if (!/^\d{10,15}$/.test(customerPhone)) return remind('Escribe un teléfono válido, con código de país si no es de RD.', customerPhoneInput);
        if (new Date(`${date}T${time}`) < new Date()) {
          refreshSlots();
          return remind('Esa hora ya pasó. Elige otra.', timeOptions);
        }

        const cleanPhone = normalizePhone(document.getElementById('businessPhone').value);
        if (!isValidWhatsAppPhone(cleanPhone)) {
          reservationStatus.textContent = 'Este negocio no tiene un número de WhatsApp configurado.';
          return;
        }

        const message = getReservationMessage({
          service: service?.name || (hasServices ? 'Otro servicio' : 'Sin servicio específico'),
          date,
          time,
          client: customerName,
          customerPhone,
          detail: customerMessageInput.value.trim(),
          businessName: business.name || 'Mi negocio'
        });

        if (submitButton) submitButton.disabled = true;
        // Se abre antes de esperar a Supabase para que el navegador no lo bloquee.
        const whatsappWindow = window.open('about:blank', '_blank');
        reservationStatus.textContent = 'Guardando tu reserva...';
        let bookingError = null;
        try {
          ({ error: bookingError } = await window.SB.createBooking({
            business_id: business.id,
            service_id: service?.id || null,
            customer_name: customerName,
            customer_phone: customerPhone,
            requested_date: date,
            requested_time: time,
            detail: customerMessageInput.value.trim() || null,
          }));
        } catch (error) {
          bookingError = error;
        }
        if (bookingError) {
          console.error(bookingError);
          whatsappWindow?.close();
          if (submitButton) submitButton.disabled = false;
          refreshSlots();
          remind(bookingError.code === '23505'
            ? 'Alguien acaba de reservar esa hora. Elige otra.'
            : bookingError.code === '42501'
              ? 'Esa hora está fuera del horario del negocio. Elige otra.'
              : 'No se pudo guardar la reserva. Revisa tu conexión e inténtalo de nuevo.', timeOptions);
          return;
        }

        const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
        if (whatsappWindow) whatsappWindow.location.href = whatsappUrl;
        preview.textContent = message;
        form.classList.add('hidden');
        document.getElementById('bookingDoneSummary').textContent = `${service?.name || 'Tu cita'} · ${formatLongDate(date)}, ${formatTime12(time)}`;
        document.getElementById('bookingDoneWhatsapp').href = whatsappUrl;
        const done = document.getElementById('bookingDone');
        done.classList.remove('hidden');
        done.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    } catch (error) {
      console.error(error);
      const status = document.getElementById('reservationStatus');
      const title = document.getElementById('businessName');
      if (status) status.textContent = 'No pudimos cargar este negocio. Intenta abrir el enlace nuevamente.';
      if (title) title.textContent = 'No se pudo cargar el negocio';
      ['serviceOptions', 'dateOptions', 'timeOptions'].forEach((id) => document.getElementById(id)?.replaceChildren());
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
