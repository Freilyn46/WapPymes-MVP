(function () {
  const state = { user: null, business: null, services: [], editingServiceId: null, bookings: [], pinned: new Map(), bookingTab: null, publicUrl: null };
  const $ = (id) => document.getElementById(id);
  const REMEMBERED_EMAIL_KEY = 'wappymes.rememberedEmail';

  // Servicios habituales de una barbería, con precios de referencia en RD$.
  // El dueño los ajusta antes de agregarlos.
  const SERVICE_PRESETS = [
    { name: 'Corte de cabello', duration: 30, price: 400, description: 'Corte a máquina y tijera, con terminación.' },
    { name: 'Corte + barba', duration: 45, price: 600, description: 'Corte de cabello y arreglo de barba.' },
    { name: 'Arreglo de barba', duration: 20, price: 250, description: 'Perfilado y recorte de barba.' },
    { name: 'Afeitado clásico', duration: 30, price: 350, description: 'Afeitado con navaja y toalla caliente.' },
    { name: 'Corte de niño', duration: 30, price: 300, description: 'Para niños menores de 12 años.' },
    { name: 'Cerquillo / delineado', duration: 15, price: 150, description: 'Retoque del contorno sin corte completo.' },
    { name: 'Diseño o rayitas', duration: 20, price: 200, description: 'Líneas y figuras con navaja.' },
    { name: 'Cejas', duration: 10, price: 100, description: 'Perfilado de cejas con navaja.' },
    { name: 'Lavado de cabello', duration: 15, price: 150, description: 'Lavado y masaje capilar.' },
    { name: 'Tinte de cabello o barba', duration: 45, price: 700, description: 'Color para cubrir canas o cambiar de tono.' }
  ];

  const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

  function renderPresets() {
    const container = $('servicePresets');
    if (!container) return;
    container.innerHTML = SERVICE_PRESETS.map((preset, index) => {
      const added = state.services.some((service) => sameName(service.name, preset.name));
      return `<button type="button" data-preset="${index}" ${added ? 'disabled' : ''} class="rounded-full border-2 px-3 py-1.5 text-sm font-semibold ${added ? 'cursor-default border-wa-soft bg-wa-soft text-wa-dark' : 'border-malecon-soft bg-white text-ink hover:border-malecon hover:text-malecon'}">${added ? '<i class="fa-solid fa-check"></i> ' : ''}${escapeHtml(preset.name)}</button>`;
    }).join('');
    container.querySelectorAll('[data-preset]:not([disabled])').forEach((button) => {
      button.addEventListener('click', () => {
        const preset = SERVICE_PRESETS[Number(button.dataset.preset)];
        if (state.editingServiceId !== null) stopServiceEdit();
        $('serviceName').value = preset.name;
        $('serviceDescription').value = preset.description;
        $('servicePrice').value = preset.price;
        $('serviceDuration').value = preset.duration;
        $('servicePrice').focus();
        $('servicePrice').select();
      });
    });
    const missing = SERVICE_PRESETS.filter((preset) => !state.services.some((service) => sameName(service.name, preset.name)));
    $('addAllPresets').classList.toggle('hidden', !missing.length);
  }

  async function addAllPresets() {
    if (!state.business) return showStatus('Primero guarda los datos del negocio.', true);
    const missing = SERVICE_PRESETS.filter((preset) => !state.services.some((service) => sameName(service.name, preset.name)));
    if (!missing.length) return;
    if (!confirm(`Se agregarán ${missing.length} servicios con precios de referencia. Luego puedes eliminar los que no ofrezcas. ¿Continuar?`)) return;
    const { error } = await window.supabaseClient.from('services').insert(missing.map((preset) => ({
      business_id: state.business.id,
      name: preset.name,
      description: preset.description,
      price: preset.price,
      duration_minutes: preset.duration
    })));
    if (error) {
      console.error(error);
      return showStatus('No se pudieron agregar los servicios. Revisa la conexión y los permisos.', true);
    }
    await loadServices();
    showStatus(`${missing.length} servicios agregados. Revisa los precios y elimina los que no ofrezcas.`);
  }

  function slugify(value) {
    return String(value || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/g, '');
  }

  function cleanPhone(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function normalizeWhatsAppPhone(value) {
    const phone = cleanPhone(value);
    if (/^(809|829|849)\d{7}$/.test(phone)) return `1${phone}`;
    return phone;
  }

  function showStatus(message, error = false) {
    const element = $('appStatus');
    if (!element) return;

    if (error) {
      element.textContent = message || 'Ocurrió un error. Inténtalo de nuevo.';
      element.className = 'mb-6 rounded-2xl p-4 text-sm font-semibold status-cancelled border-2';
      return;
    }

    element.textContent = message;
    element.className = 'mb-6 rounded-2xl p-4 text-sm font-semibold status-confirmed border-2';
  }

  function authMessage(error) {
    const message = String(error?.message || '').toLowerCase();
    if (message.includes('invalid login credentials')) return 'El correo o la contraseña no son correctos.';
    if (message.includes('email not confirmed')) return 'Confirma tu correo desde el mensaje enviado por Supabase y vuelve a intentarlo.';
    if (message.includes('only request this after') || message.includes('rate limit')) return 'Ya pediste un enlace hace poco. Espera un minuto y vuelve a intentarlo.';
    if (message.includes('too many requests')) return 'Se alcanzó el límite temporal de intentos. Espera unos minutos y vuelve a intentarlo.';
    if (message.includes('user already registered')) return 'Este correo ya tiene una cuenta. Inicia sesión en lugar de registrarte.';
    return 'No se pudo completar la operación. Revisa la configuración y tus datos.';
  }

  function to12h(time) {
    const [hours, minutes] = String(time || '').split(':').map(Number);
    if (Number.isNaN(hours)) return '';
    return `${((hours + 11) % 12) + 1}:${String(minutes || 0).padStart(2, '0')} ${hours < 12 ? 'a. m.' : 'p. m.'}`;
  }

  function customerNotice(booking) {
    const name = String(booking.customer_name || '').split(' ')[0] || 'Hola';
    const business = state.business?.name || 'nuestro negocio';
    const service = booking.services?.name ? ` para ${booking.services.name}` : '';
    const when = `${formatAppointment(booking.requested_date, null)} a las ${to12h(booking.requested_time)}`;
    if (booking.status === 'confirmed') {
      return `¡Hola, ${name}! Tu reserva en ${business}${service} está confirmada para el ${when}. ¡Te esperamos!`;
    }
    if (booking.status === 'cancelled') {
      return `Hola, ${name}. No podremos atenderte el ${when} en ${business}. Responde este mensaje y te ayudamos a elegir otra hora.`;
    }
    return `Hola, ${name}. Recibimos tu solicitud de reserva en ${business}${service} para el ${when}. Te confirmamos en breve.`;
  }

  // ---- Horario: cada día con su apertura, cierre y un descanso opcional ----
  const DAYS = [
    { n: 1, short: 'Lun', long: 'lunes' }, { n: 2, short: 'Mar', long: 'martes' }, { n: 3, short: 'Mié', long: 'miércoles' },
    { n: 4, short: 'Jue', long: 'jueves' }, { n: 5, short: 'Vie', long: 'viernes' }, { n: 6, short: 'Sáb', long: 'sábado' },
    { n: 7, short: 'Dom', long: 'domingo' }
  ];
  const hhmm = (value) => (value ? String(value).slice(0, 5) : '');

  // Lee el horario guardado: week_hours si existe; si no, el horario general para los días marcados.
  function weekFromBusiness(business) {
    const week = {};
    const perDay = business?.week_hours && typeof business.week_hours === 'object' ? business.week_hours : null;
    if (perDay && Object.keys(perDay).length) {
      Object.entries(perDay).forEach(([day, hours]) => {
        week[Number(day)] = { open: hhmm(hours.open), close: hhmm(hours.close), break_start: hhmm(hours.break_start), break_end: hhmm(hours.break_end) };
      });
      return week;
    }
    const days = Array.isArray(business?.open_days) ? business.open_days.map(Number) : [1, 2, 3, 4, 5, 6];
    days.forEach((day) => { week[day] = { open: hhmm(business?.open_time) || '09:00', close: hhmm(business?.close_time) || '18:00', break_start: '', break_end: '' }; });
    return week;
  }

  function renderHours(business) {
    const week = weekFromBusiness(business);
    const first = week[Object.keys(week)[0]] || { open: '09:00', close: '18:00' };
    $('weekHours').innerHTML = DAYS.map((day) => {
      const hours = week[day.n];
      const open = Boolean(hours);
      const values = hours || { open: first.open, close: first.close, break_start: '', break_end: '' };
      const hasBreak = Boolean(open && values.break_start && values.break_end);
      return `
      <div class="day-row ${open ? '' : 'is-closed'}" data-day="${day.n}">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label class="day-toggle"><input type="checkbox" data-role="open" ${open ? 'checked' : ''}><span class="w-[4.25rem]">${day.short}</span></label>
          <div class="day-open-only flex items-center gap-2">
            <input type="time" data-role="from" value="${values.open}" class="field field-time" aria-label="El ${day.long} abre a las">
            <span class="text-sm text-ink-soft">a</span>
            <input type="time" data-role="to" value="${values.close}" class="field field-time" aria-label="El ${day.long} cierra a las">
          </div>
          <span class="day-closed-only text-sm font-semibold text-ink-faint">Cerrado</span>
        </div>
        <div class="day-open-only mt-2">
          <button type="button" data-role="addBreak" class="${hasBreak ? 'hidden' : ''} text-sm font-semibold text-malecon hover:underline"><i class="fa-solid fa-mug-hot"></i> Agregar descanso</button>
          <div data-role="breakFields" class="${hasBreak ? '' : 'hidden'} flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span class="basis-full font-semibold sm:basis-auto"><i class="fa-solid fa-mug-hot text-ink-faint"></i> Descanso</span>
            <input type="time" data-role="breakStart" value="${values.break_start || ''}" class="field field-time" aria-label="Descanso del ${day.long} desde">
            <span class="text-ink-soft">a</span>
            <input type="time" data-role="breakEnd" value="${values.break_end || ''}" class="field field-time" aria-label="Descanso del ${day.long} hasta">
            <button type="button" data-role="removeBreak" class="grid h-8 w-8 place-items-center rounded-full text-[#A3182B] hover:bg-guayaba-soft" aria-label="Quitar el descanso del ${day.long}"><i class="fa-solid fa-xmark"></i></button>
          </div>
        </div>
      </div>`;
    }).join('');
    $('slotMinutes').value = String(business?.slot_minutes || 30);
  }

  function setBreak(row, show) {
    row.querySelector('[data-role="breakFields"]').classList.toggle('hidden', !show);
    row.querySelector('[data-role="addBreak"]').classList.toggle('hidden', show);
    if (!show) {
      row.querySelector('[data-role="breakStart"]').value = '';
      row.querySelector('[data-role="breakEnd"]').value = '';
    }
  }

  function readRow(row) {
    const get = (role) => row.querySelector(`[data-role="${role}"]`).value;
    const withBreak = !row.querySelector('[data-role="breakFields"]').classList.contains('hidden');
    return { open: get('from'), close: get('to'), break_start: withBreak ? get('breakStart') : '', break_end: withBreak ? get('breakEnd') : '' };
  }

  // Devuelve { week } o { error } con un mensaje que nombra el día con problemas.
  function readWeek() {
    const week = {};
    for (const row of document.querySelectorAll('#weekHours .day-row')) {
      if (!row.querySelector('[data-role="open"]').checked) continue;
      const day = DAYS.find((item) => item.n === Number(row.dataset.day));
      const hours = readRow(row);
      if (!hours.open || !hours.close || hours.close <= hours.open) return { error: `Revisa el ${day.long}: la hora de cierre debe ser después de la de apertura.` };
      const someBreak = hours.break_start || hours.break_end;
      if (someBreak) {
        if (!hours.break_start || !hours.break_end || hours.break_end <= hours.break_start) return { error: `Revisa el descanso del ${day.long}: debe terminar después de empezar.` };
        if (hours.break_start <= hours.open || hours.break_end >= hours.close) return { error: `El descanso del ${day.long} debe quedar dentro del horario (${to12h(hours.open)} a ${to12h(hours.close)}).` };
      }
      week[day.n] = someBreak ? hours : { open: hours.open, close: hours.close };
    }
    if (!Object.keys(week).length) return { error: 'Abre al menos un día de la semana.' };
    return { week };
  }

  function copyFirstDay() {
    const rows = [...document.querySelectorAll('#weekHours .day-row')];
    const source = rows.find((row) => row.querySelector('[data-role="open"]').checked);
    if (!source) return showStatus('Abre primero al menos un día.', true);
    const hours = readRow(source);
    const targets = rows.filter((row) => row !== source && row.querySelector('[data-role="open"]').checked);
    targets.forEach((row) => {
      row.querySelector('[data-role="from"]').value = hours.open;
      row.querySelector('[data-role="to"]').value = hours.close;
      setBreak(row, Boolean(hours.break_start && hours.break_end));
      row.querySelector('[data-role="breakStart"]').value = hours.break_start;
      row.querySelector('[data-role="breakEnd"]').value = hours.break_end;
    });
    const name = DAYS.find((item) => item.n === Number(source.dataset.day)).long;
    showStatus(targets.length ? `Horario del ${name} copiado a los demás días abiertos. Recuerda guardar.` : 'No hay otros días abiertos para copiar.');
  }

  const QR_LOGO = new Image();
  QR_LOGO.src = 'assets/logo-mark.svg';

  function renderQr(url, businessName) {
    const canvas = $('qrCanvas');
    const hasQr = Boolean(url && window.qrcode && canvas);
    $('qrBox').classList.toggle('hidden', !hasQr);
    $('qrEmpty').classList.toggle('hidden', hasQr);
    if (!hasQr) return;

    // Corrección de errores alta (H): el QR se sigue leyendo con el logo tapando el centro.
    const qr = window.qrcode(0, 'H');
    qr.addData(url);
    qr.make();
    const ctx = canvas.getContext('2d');
    const count = qr.getModuleCount();
    const size = 440;
    const cell = Math.floor(size / count);
    const qrSize = cell * count;
    const offsetX = Math.round((canvas.width - qrSize) / 2);
    const offsetY = 140;

    ctx.fillStyle = '#2234D6';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(40, 110, canvas.width - 80, qrSize + 60, 28) : ctx.rect(40, 110, canvas.width - 80, qrSize + 60);
    ctx.fill();

    ctx.fillStyle = '#101A4D';
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) ctx.fillRect(offsetX + col * cell, offsetY + row * cell, cell, cell);
      }
    }

    // Logo en el centro, sobre un recuadro blanco
    if (QR_LOGO.complete && QR_LOGO.naturalWidth) {
      const logoSize = Math.round(qrSize * 0.16);
      const pad = Math.round(logoSize * 0.14);
      const x = Math.round(offsetX + (qrSize - logoSize) / 2);
      const y = Math.round(offsetY + (qrSize - logoSize) / 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x - pad, y - pad, logoSize + pad * 2, logoSize + pad * 2, 16) : ctx.rect(x - pad, y - pad, logoSize + pad * 2, logoSize + pad * 2);
      ctx.fill();
      ctx.drawImage(QR_LOGO, x, y, logoSize, logoSize);
    } else {
      QR_LOGO.addEventListener('load', () => renderQr(url, businessName), { once: true });
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFB800';
    ctx.font = '800 34px Unbounded, system-ui, sans-serif';
    ctx.fillText('Reserva aquí', canvas.width / 2, 72);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 30px Unbounded, system-ui, sans-serif';
    const name = String(businessName || '').length > 26 ? `${String(businessName).slice(0, 25)}…` : String(businessName || '');
    ctx.fillText(name, canvas.width / 2, offsetY + qrSize + 100);
    ctx.font = '500 22px Onest, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('Escanea con la cámara de tu celular', canvas.width / 2, offsetY + qrSize + 140);
  }

  // Reservas antiguas guardaban el mensaje de WhatsApp completo en `detail`;
  // de esas solo se muestra la línea "Nota:". Las nuevas guardan solo la nota.
  function bookingNote(detail) {
    const text = String(detail || '').trim();
    if (!text.startsWith('Hola! Quisiera realizar')) return text;
    const line = text.split('\n').find((item) => item.startsWith('Nota: '));
    return line ? line.slice('Nota: '.length).trim() : '';
  }

  // Datos que llegan desde el generador de la portada (?name=&slug=&phone=).
  // Solo rellenan campos vacíos de un negocio que aún no existe.
  function applyPrefill() {
    const params = new URLSearchParams(window.location.search);
    const fields = { businessName: params.get('name'), businessSlug: params.get('slug'), businessPhone: params.get('phone') };
    Object.entries(fields).forEach(([id, value]) => {
      if (value && !$(id).value) $(id).value = value;
    });
  }

  function emptyState(message) {
    return `<p class="rounded-2xl border-2 border-dashed border-malecon-soft p-6 text-center text-sm text-ink-soft">${escapeHtml(message)}</p>`;
  }

  function formatAppointment(date, time) {
    if (!date) return 'Sin fecha';
    const label = new Date(`${date}T00:00:00`).toLocaleDateString('es-DO', { weekday: 'short', day: 'numeric', month: 'short' });
    return `${label}${time ? `, ${String(time).slice(0, 5)}` : ''}`;
  }

  function renderLinkCard(url, businessName) {
    state.publicUrl = url;
    $('linkCard').classList.toggle('hidden', !url);
    $('publicLink').classList.toggle('hidden', Boolean(url));
    if (!url) return;
    const link = $('publicLinkUrl');
    link.href = url;
    link.textContent = url.replace(/^https?:\/\//, '');
    link.title = url;
    $('openPublicLink').href = url;
    const invitation = `¡Reserva tu cita en ${businessName || 'nuestro negocio'}! Elige tu servicio y una hora libre aquí: ${url}`;
    $('sharePublicLinkWa').href = `https://wa.me/?text=${encodeURIComponent(invitation)}`;
  }

  async function copyPublicLink() {
    const button = $('copyPublicLink');
    try {
      await navigator.clipboard.writeText(state.publicUrl);
      markSetup('shared');
      button.innerHTML = '<i class="fa-solid fa-check"></i> Copiado';
      setTimeout(() => { button.innerHTML = '<i class="fa-regular fa-copy"></i> Copiar'; }, 2000);
    } catch (error) {
      showStatus('No se pudo copiar. Selecciona el enlace y cópialo manualmente.', true);
    }
  }

  // ---- Guía de primeros pasos ----
  const setupKey = (name) => `wappymes.${name}.${state.business?.id}`;

  function markSetup(name) {
    if (!state.business) return;
    localStorage.setItem(setupKey(name), '1');
    renderGuide();
  }

  function renderGuide() {
    const business = state.business;
    const customHours = business && (
      String(business.open_time).slice(0, 5) !== '09:00'
      || String(business.close_time).slice(0, 5) !== '18:00'
      || Number(business.slot_minutes) !== 30
      || (business.open_days || []).join(',') !== '1,2,3,4,5,6'
      || (business.week_hours && Object.keys(business.week_hours).length > 0)
    );
    const steps = [
      { done: Boolean(business), title: 'Datos del negocio', text: 'Nombre y WhatsApp donde recibes las citas.', target: 'sectionBusiness', action: 'Completar' },
      { done: state.services.length > 0, title: 'Tus servicios', text: 'Lo que tus clientes pueden reservar.', target: 'sectionServices', action: 'Agregar' },
      { done: Boolean(business) && (customHours || localStorage.getItem(setupKey('hoursSaved')) === '1'), title: 'Tu horario', text: 'Los días y horas en que atiendes.', target: 'sectionHours', action: 'Revisar' },
      { done: Boolean(business) && localStorage.getItem(setupKey('shared')) === '1', title: 'Comparte tu enlace', text: 'Envíalo a tus clientes o imprime el QR.', target: 'linkCard', action: 'Compartir' }
    ];
    const doneCount = steps.filter((step) => step.done).length;
    const next = steps.findIndex((step) => !step.done);
    $('setupGuide').classList.toggle('hidden', doneCount === steps.length);
    $('setupProgress').textContent = `${doneCount} de ${steps.length} listos`;
    $('setupBar').style.width = `${(doneCount / steps.length) * 100}%`;
    $('setupSteps').innerHTML = steps.map((step, index) => `
      <li>
        <button type="button" data-goto="${step.target}" class="flex h-full w-full items-start gap-3 rounded-2xl bg-white p-4 text-left transition hover:-translate-y-0.5 ${index === next ? 'ring-4 ring-ink' : ''} ${step.done ? 'opacity-70' : ''}">
          <span class="grid h-8 w-8 shrink-0 place-items-center rounded-full font-bold ${step.done ? 'bg-wa text-white' : 'bg-cal'}">${step.done ? '<i class="fa-solid fa-check"></i>' : index + 1}</span>
          <span>
            <strong class="block">${step.title}</strong>
            <span class="block text-sm text-ink-soft">${step.text}</span>
            ${step.done ? '' : `<span class="mt-2 inline-block text-sm font-bold text-malecon">${step.action} →</span>`}
          </span>
        </button>
      </li>`).join('');
  }

  function goToSection(id) {
    let target = $(id);
    if (!target || target.classList.contains('hidden')) target = $('sectionBusiness');
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const field = target.querySelector('input:not([type="checkbox"]), select, textarea, a.btn, button');
    setTimeout(() => field?.focus({ preventScroll: true }), 400);
  }

  async function loadBusiness() {
    const { data, error } = await window.SB.getOwnBusiness(state.user.id);
    if (error) throw error;
    state.business = data;
    if (!data) {
      $('publicLink').textContent = 'Completa los datos de tu negocio para tener tu enlace de reservas.';
      renderLinkCard(null);
      $('servicesList').innerHTML = emptyState('Guarda primero los datos del negocio y luego agrega tus servicios.');
      $('bookingsList').innerHTML = emptyState('Cuando guardes tu negocio y compartas el enlace, las reservas aparecerán aquí.');
      $('bookingTabs').classList.add('hidden');
      renderHours(null);
      renderQr(null);
      state.services = [];
      renderPresets();
      renderGuide();
      applyPrefill();
      return;
    }
    $('businessName').value = data.name || '';
    $('businessSlug').value = data.slug_url || '';
    $('businessPhone').value = data.whatsapp_phone || '';
    $('businessDescription').value = data.business_description || '';
    const publicUrl = new URL(`business.html?slug=${encodeURIComponent(data.slug_url)}`, window.location.href).toString();
    renderLinkCard(publicUrl, data.name);
    renderHours(data);
    const drawQr = () => renderQr(publicUrl, data.name);
    drawQr();
    if (document.fonts?.ready) document.fonts.ready.then(drawQr);
    await Promise.all([loadServices(), loadBookings()]);
    startLiveBookings();
  }

  async function loadServices() {
    if (!state.business) return;
    const { data, error } = await window.supabaseClient.from('services')
      .select('*').eq('business_id', state.business.id).order('created_at');
    if (error) throw error;
    state.services = data;
    renderPresets();
    renderGuide();
    loadServicesList();
  }

  function loadServicesList() {
    const data = state.services;
    $('servicesList').innerHTML = data.length ? data.map((service) => {
      const paused = service.active === false;
      const editing = String(state.editingServiceId) === String(service.id);
      const meta = [service.price !== null ? `RD$${Number(service.price).toLocaleString('es-DO')}` : '', service.duration_minutes ? `${service.duration_minutes} min` : '', service.description || ''].filter(Boolean).join(' · ');
      return `
      <article class="rounded-2xl p-4 ${editing ? 'bg-mango-soft ring-2 ring-mango' : 'bg-cal'}">
        <div class="${paused ? 'opacity-60' : ''}">
          <strong>${escapeHtml(service.name)}</strong>
          ${paused ? '<span class="ml-1 rounded-full bg-white px-2 py-0.5 text-xs font-bold text-ink-soft">Pausado</span>' : ''}
          <p class="mt-0.5 text-sm text-ink-soft">${escapeHtml(meta)}</p>
        </div>
        <div class="mt-3 flex flex-wrap gap-2">
          <button type="button" data-service-action="edit" data-id="${service.id}" class="service-action"><i class="fa-solid fa-pen"></i> Editar</button>
          <button type="button" data-service-action="toggle" data-id="${service.id}" class="service-action">${paused ? '<i class="fa-solid fa-eye"></i> Mostrar' : '<i class="fa-solid fa-pause"></i> Pausar'}</button>
          <button type="button" data-service-action="delete" data-id="${service.id}" class="service-action service-action-danger"><i class="fa-regular fa-trash-can"></i> Eliminar</button>
        </div>
      </article>`;
    }).join('') : emptyState('Aún no tienes servicios. Agrega el primero para que tus clientes puedan elegirlo.');
  }

  // ---- Reservas: tarjetas agrupadas en pestañas ----
  const BOOKING_TABS = [
    { key: 'pending', label: 'Por confirmar', empty: '¡Todo al día! No tienes reservas por confirmar.' },
    { key: 'upcoming', label: 'Próximas', empty: 'No tienes citas confirmadas para los próximos días.' },
    { key: 'history', label: 'Pasadas y canceladas', empty: 'Aquí verás las citas que ya pasaron y las canceladas.' }
  ];

  function appointmentDate(booking) {
    return new Date(`${booking.requested_date}T${String(booking.requested_time || '00:00').slice(0, 5)}`);
  }

  function bookingGroup(booking, now = new Date(), usePins = true) {
    const pinned = usePins && state.pinned.get(String(booking.id));
    if (pinned) return pinned;
    const past = !booking.requested_date || appointmentDate(booking) < now;
    if (booking.status === 'cancelled' || past) return 'history';
    return booking.status === 'confirmed' ? 'upcoming' : 'pending';
  }

  function dayLabel(date) {
    const day = new Date(`${date}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((day - today) / 86400000);
    if (diff === 0) return 'Hoy';
    if (diff === 1) return 'Mañana';
    if (diff === -1) return 'Ayer';
    return day.toLocaleDateString('es-DO', { weekday: 'short' }).replace('.', '');
  }

  function bookingCard(booking, group) {
    const day = booking.requested_date ? new Date(`${booking.requested_date}T00:00:00`) : null;
    const note = bookingNote(booking.detail);
    const firstName = String(booking.customer_name || '').split(' ')[0] || 'cliente';
    const notifyUrl = booking.customer_phone ? `https://wa.me/${escapeHtml(booking.customer_phone)}?text=${encodeURIComponent(customerNotice(booking))}` : '';
    const badge = { pending: 'Pendiente', confirmed: 'Confirmada', cancelled: 'Cancelada' }[booking.status] || booking.status;
    const notifyButton = (style) => notifyUrl
      ? `<a class="btn ${style} px-4 py-2 text-sm" href="${notifyUrl}" target="_blank" rel="noopener" title="Abre WhatsApp con el mensaje para el cliente ya escrito"><i class="fa-brands fa-whatsapp"></i> Avisar a ${escapeHtml(firstName)}</a>`
      : '';
    const cancelLink = `<button type="button" data-set-status="cancelled" data-id="${booking.id}" class="px-2 py-1 text-sm font-semibold text-[#A3182B] hover:underline">Cancelar cita</button>`;

    let actions = '';
    let hint = '';
    if (group !== 'history' && booking.status === 'pending') {
      actions = `<button type="button" data-set-status="confirmed" data-id="${booking.id}" class="btn btn-wa px-4 py-2 text-sm"><i class="fa-solid fa-check"></i> Confirmar</button>
        <button type="button" data-set-status="cancelled" data-id="${booking.id}" class="btn btn-line px-4 py-2 text-sm">Cancelar</button>`;
    } else if (booking.status === 'confirmed' && group !== 'history') {
      actions = `${notifyButton('btn-wa')}${cancelLink}`;
      if (state.pinned.has(String(booking.id))) hint = 'Confirmada. Avísale al cliente por WhatsApp.';
    } else {
      actions = notifyButton('btn-line');
      if (state.pinned.has(String(booking.id)) && booking.status === 'cancelled') hint = 'Cancelada. Avísale al cliente para que elija otra hora.';
    }

    return `
      <article class="flex flex-col gap-4 rounded-2xl border-2 ${group === 'pending' ? 'border-mango' : 'border-cal'} p-4 sm:flex-row sm:items-center">
        <div class="flex min-w-0 flex-1 gap-4">
          <div class="flex w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-malecon-soft py-2 text-malecon">
            ${day ? `<span class="text-xs font-bold uppercase">${escapeHtml(dayLabel(booking.requested_date))}</span>
            <span class="font-display text-2xl font-bold leading-tight">${day.getDate()}</span>
            <span class="text-xs font-semibold">${escapeHtml(day.toLocaleDateString('es-DO', { month: 'short' }).replace('.', ''))}</span>` : '<span class="text-xs font-bold">Sin fecha</span>'}
          </div>
          <div class="min-w-0">
            <p class="flex flex-wrap items-center gap-2"><span class="font-display text-lg font-bold">${escapeHtml(to12h(booking.requested_time) || 'Sin hora')}</span><span class="status-${escapeHtml(booking.status)} rounded-full border-2 px-2 py-0.5 text-xs font-bold">${escapeHtml(badge)}</span></p>
            <p class="mt-0.5"><strong>${escapeHtml(booking.customer_name)}</strong> <span class="text-ink-soft">· ${escapeHtml(booking.services?.name || 'Sin servicio')}</span></p>
            ${booking.customer_phone ? `<a class="text-sm font-semibold text-wa hover:underline" href="https://wa.me/${escapeHtml(booking.customer_phone)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> ${escapeHtml(booking.customer_phone)}</a>` : ''}
            ${note ? `<p class="mt-2 whitespace-pre-line rounded-xl bg-cal px-3 py-2 text-sm text-ink-soft"><i class="fa-regular fa-note-sticky"></i> ${escapeHtml(note)}</p>` : ''}
            ${hint ? `<p class="mt-2 text-sm font-semibold text-wa-dark"><i class="fa-solid fa-circle-info"></i> ${escapeHtml(hint)}</p>` : ''}
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 sm:w-48 sm:flex-col sm:items-stretch">${actions}</div>
      </article>`;
  }

  function renderBookings() {
    const now = new Date();
    const groups = { pending: [], upcoming: [], history: [] };
    state.bookings.forEach((booking) => groups[bookingGroup(booking, now)].push(booking));
    const byDate = (a, b) => appointmentDate(a) - appointmentDate(b);
    groups.pending.sort(byDate);
    groups.upcoming.sort(byDate);
    groups.history.sort((a, b) => byDate(b, a));

    // Los contadores muestran el estado real, aunque una tarjeta recién cambiada siga en su pestaña.
    const counts = { pending: 0, upcoming: 0, history: 0 };
    state.bookings.forEach((booking) => { counts[bookingGroup(booking, now, false)] += 1; });

    if (!state.bookingTab) state.bookingTab = counts.pending ? 'pending' : 'upcoming';

    $('bookingSummary').textContent = state.bookings.length
      ? `${counts.pending} por confirmar · ${counts.upcoming} próxima${counts.upcoming === 1 ? '' : 's'}`
      : 'Confirma o cancela cada reserva y avísale al cliente por WhatsApp.';

    $('bookingTabs').classList.toggle('hidden', !state.bookings.length);
    $('bookingTabs').innerHTML = BOOKING_TABS.map((tab) => {
      const active = tab.key === state.bookingTab;
      const count = counts[tab.key];
      const countStyle = tab.key === 'pending' && count ? 'bg-mango text-ink' : active ? 'bg-white/20' : 'bg-white';
      return `<button type="button" role="tab" aria-selected="${active}" data-tab="${tab.key}" class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ${active ? 'bg-ink text-white' : 'bg-cal text-ink hover:bg-malecon-soft'}">${tab.label}<span class="rounded-full px-2 text-xs ${countStyle}">${count}</span></button>`;
    }).join('');

    const list = groups[state.bookingTab];
    const tab = BOOKING_TABS.find((item) => item.key === state.bookingTab);
    $('bookingsList').innerHTML = !state.bookings.length
      ? emptyState('Todavía no tienes reservas. Comparte tu enlace para recibir la primera.')
      : list.length ? list.map((booking) => bookingCard(booking, state.bookingTab)).join('') : emptyState(tab.empty);
  }

  function bookingsSkeleton() {
    const row = '<div class="flex gap-4 rounded-2xl border-2 border-cal p-4"><span class="skeleton h-20 w-16 shrink-0 rounded-2xl"></span><div class="flex-1 space-y-2"><span class="skeleton h-5 w-32"></span><span class="skeleton h-4 w-56 max-w-full"></span><span class="skeleton h-4 w-40"></span></div></div>';
    return row + row;
  }

  // silent: recarga en segundo plano; las reservas que no estaban se anuncian como nuevas.
  async function loadBookings({ silent = false } = {}) {
    if (!state.business) return;
    if (!silent) $('bookingsList').innerHTML = bookingsSkeleton();
    const { data, error } = await window.supabaseClient.from('bookings')
      .select('id, customer_name, customer_phone, requested_date, requested_time, detail, status, created_at, services(name)')
      .eq('business_id', state.business.id).order('created_at', { ascending: false });
    if (error) throw error;
    const known = new Set(state.bookings.map((booking) => String(booking.id)));
    const fresh = silent && state.bookingsLoaded ? data.filter((booking) => !known.has(String(booking.id))) : [];
    state.bookings = data;
    state.bookingsLoaded = true;
    if (!silent) state.pinned.clear();
    renderBookings();
    fresh.forEach(announceBooking);
  }

  // ---- Reservas nuevas en vivo ----
  const live = { stop: null, poll: null, status: 'connecting', unseen: 0, baseTitle: document.title };

  function setLiveStatus(status) {
    live.status = status;
    $('liveDot').classList.toggle('is-live', status === 'live');
    $('liveText').textContent = { live: 'En vivo', connecting: 'Conectando…', off: 'Se actualiza cada minuto' }[status];
  }

  function startLiveBookings() {
    live.stop?.();
    clearInterval(live.poll);
    if (!state.business) return;
    setLiveStatus('connecting');
    try {
      live.stop = window.SB.subscribeToBookings(state.business.id, {
        onChange: handleBookingChange,
        onStatus: (status) => {
          if (status === 'SUBSCRIBED') setLiveStatus('live');
          else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) setLiveStatus('off');
        }
      });
    } catch (error) {
      console.warn('Sin conexión en vivo:', error);
      setLiveStatus('off');
    }
    // Respaldo: si la conexión en vivo no está activa, revisa cada minuto mientras la pestaña esté abierta.
    live.poll = setInterval(() => {
      if (live.status !== 'live' && !document.hidden) loadBookings({ silent: true }).catch((error) => console.warn(error));
    }, 60000);
  }

  function handleBookingChange(payload) {
    const row = payload.new || {};
    const existing = state.bookings.find((booking) => String(booking.id) === String(row.id ?? payload.old?.id));
    if (payload.eventType === 'INSERT') {
      if (existing) return;
      const service = state.services.find((item) => String(item.id) === String(row.service_id));
      const booking = { ...row, services: service ? { name: service.name } : null };
      state.bookings.unshift(booking);
      renderBookings();
      announceBooking(booking);
    } else if (payload.eventType === 'UPDATE' && existing) {
      Object.assign(existing, row, { services: existing.services });
      renderBookings();
    } else if (payload.eventType === 'DELETE' && existing) {
      state.bookings = state.bookings.filter((booking) => booking !== existing);
      renderBookings();
    }
  }

  function playChime() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      live.audio = live.audio || new AudioContext();
      const ctx = live.audio;
      [660, 880].forEach((frequency, index) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = ctx.currentTime + index * 0.16;
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.32);
      });
    } catch (error) {
      // Algunos navegadores bloquean el sonido hasta que el usuario toca la página.
    }
  }

  function showToast({ title, body, actionLabel, onAction }) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `
      <img src="assets/logo-mark.svg" alt="" class="h-8 w-8 shrink-0">
      <div class="min-w-0 flex-1">
        <p class="font-display text-sm font-bold text-mango">${escapeHtml(title)}</p>
        <p class="mt-1 text-sm leading-snug text-white/90">${escapeHtml(body)}</p>
        ${actionLabel ? `<button type="button" data-toast-action class="mt-2 text-sm font-bold text-white underline">${escapeHtml(actionLabel)}</button>` : ''}
      </div>
      <button type="button" data-toast-close class="shrink-0 text-white/60 hover:text-white" aria-label="Cerrar aviso"><i class="fa-solid fa-xmark"></i></button>`;
    const close = () => toast.remove();
    toast.querySelector('[data-toast-close]').addEventListener('click', close);
    toast.querySelector('[data-toast-action]')?.addEventListener('click', () => { onAction?.(); close(); });
    $('toastStack').append(toast);
    setTimeout(close, 12000);
  }

  function announceBooking(booking) {
    const when = booking.requested_date
      ? `${dayLabel(booking.requested_date).toLowerCase()} ${new Date(`${booking.requested_date}T00:00:00`).getDate()}, ${to12h(booking.requested_time)}`
      : 'sin fecha';
    const body = `${booking.customer_name} · ${booking.services?.name || 'Sin servicio'} · ${when}`;
    showToast({
      title: 'Nueva reserva',
      body,
      actionLabel: 'Ver reserva',
      onAction: () => {
        state.bookingTab = 'pending';
        renderBookings();
        $('sectionBookings').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    playChime();
    if (document.hidden) {
      live.unseen += 1;
      document.title = `(${live.unseen}) ${live.baseTitle}`;
    }
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try {
        new Notification('Nueva reserva en WapPymes', { body, icon: 'assets/apple-touch-icon.png', tag: `booking-${booking.id}` });
      } catch (error) {
        console.warn(error);
      }
    }
  }

  function updateAlertsButton() {
    const supported = 'Notification' in window;
    $('enableAlerts').classList.toggle('hidden', !supported || Notification.permission !== 'default');
  }

  async function setBookingStatus(id, status) {
    const booking = state.bookings.find((item) => String(item.id) === String(id));
    if (!booking) return;
    if (status === 'cancelled' && !confirm(`¿Cancelar la cita de ${booking.customer_name}?`)) return;
    const group = bookingGroup(booking);
    const { error } = await window.supabaseClient.from('bookings').update({ status }).eq('id', id);
    if (error) {
      console.error(error);
      showStatus('No se pudo actualizar la reserva. Inténtalo de nuevo.', true);
      return;
    }
    // La tarjeta se queda en la pestaña actual para que el dueño pueda avisar al cliente enseguida.
    state.pinned.set(String(id), group);
    booking.status = status;
    renderBookings();
  }

  function startServiceEdit(id) {
    const service = state.services.find((item) => String(item.id) === String(id));
    if (!service) return;
    state.editingServiceId = service.id;
    $('serviceName').value = service.name || '';
    $('serviceDescription').value = service.description || '';
    $('servicePrice').value = service.price ?? '';
    $('serviceDuration').value = service.duration_minutes ?? '';
    $('serviceEditingName').textContent = service.name;
    $('serviceEditing').classList.remove('hidden');
    $('serviceCancelEdit').classList.remove('hidden');
    $('serviceSubmit').innerHTML = '<i class="fa-solid fa-check"></i> Guardar cambios';
    loadServicesList();
    $('serviceForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => $('serviceName').focus({ preventScroll: true }), 350);
  }

  function stopServiceEdit() {
    const wasEditing = state.editingServiceId !== null;
    state.editingServiceId = null;
    $('serviceForm').reset();
    $('serviceEditing').classList.add('hidden');
    $('serviceCancelEdit').classList.add('hidden');
    $('serviceSubmit').innerHTML = '<i class="fa-solid fa-plus"></i> Agregar servicio';
    if (wasEditing) loadServicesList();
  }

  async function toggleService(id) {
    const service = state.services.find((item) => String(item.id) === String(id));
    if (!service) return;
    const active = service.active === false;
    const { error } = await window.SB.updateService(service.id, { active });
    if (error) {
      console.error(error);
      return showStatus('No se pudo cambiar el servicio. Inténtalo de nuevo.', true);
    }
    await loadServices();
    showStatus(active ? `«${service.name}» vuelve a aparecer en tu página de reservas.` : `«${service.name}» está en pausa: no aparece en tu página hasta que lo muestres de nuevo.`);
  }

  async function deleteService(id) {
    if (!confirm('¿Eliminar este servicio? Si solo no lo ofreces por un tiempo, mejor usa «Pausar».')) return;
    if (String(state.editingServiceId) === String(id)) stopServiceEdit();
    const { error } = await window.supabaseClient.from('services').delete().eq('id', id);
    if (error) {
      console.error(error);
      return showStatus('No se pudo eliminar el servicio. Inténtalo de nuevo.', true);
    }
    await loadServices();
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
  }

  // ---- Vistas: cargando, acceso y panel ----
  function showView(name) {
    $('loadingView').classList.toggle('hidden', name !== 'loading');
    $('authView').classList.toggle('hidden', name !== 'auth');
    $('panelView').classList.toggle('hidden', name !== 'panel');
  }

  function showAuthPane(name) {
    ['login', 'forgot', 'reset'].forEach((pane) => $(`${pane}Pane`).classList.toggle('hidden', pane !== name));
  }

  // Se activa al volver desde el correo de recuperación (admin.html?reset=1 o evento de Supabase).
  const recovery = { active: new URLSearchParams(window.location.search).get('reset') === '1' };

  function clearResetParam() {
    const url = new URL(window.location.href);
    url.searchParams.delete('reset');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }

  async function bootPanel() {
    try {
      window.SB.init();
      const { data: { user }, error } = await window.SB.getUser();
      if (error && error.message !== 'Auth session missing!') throw error;
      if (recovery.active) {
        showView('auth');
        if (user) {
          showAuthPane('reset');
        } else {
          recovery.active = false;
          clearResetParam();
          showAuthPane('forgot');
          showStatus('El enlace para cambiar la contraseña caducó o se abrió en otro navegador. Pide uno nuevo.', true);
        }
        return;
      }
      if (!user) {
        showView('auth');
        showAuthPane('login');
        return;
      }
      state.user = user;
      showView('loading');
      $('userEmail').textContent = user.email;
      $('signOut').classList.remove('hidden');
      await loadBusiness();
      showView('panel'); // el esqueleto se queda hasta tener los datos
      updateAlertsButton();
      showStatus(state.business ? 'Sesión restaurada. Tu panel está listo.' : 'Sesión restaurada. Completa los datos de tu negocio para comenzar.');
    } catch (error) {
      console.error(error);
      showView('auth');
      showAuthPane('login');
      showStatus('El panel estará disponible en breve. Inténtalo de nuevo más tarde.', true);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    let signUpMode = false;
    const rememberedEmail = localStorage.getItem(REMEMBERED_EMAIL_KEY);
    if (rememberedEmail) {
      $('authEmail').value = rememberedEmail;
      $('rememberEmail').checked = true;
    }
    $('authToggle').addEventListener('click', () => {
      signUpMode = !signUpMode;
      $('authTitle').textContent = signUpMode ? 'Crear cuenta' : 'Iniciar sesión';
      $('authSubmit').textContent = signUpMode ? 'Crear cuenta' : 'Iniciar sesión';
      $('authToggle').textContent = signUpMode ? '¿Ya tienes cuenta? Iniciar sesión' : '¿No tienes cuenta? Crear una';
    });
    $('authForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        const result = signUpMode
          ? await window.SB.signUp($('authEmail').value, $('authPassword').value)
          : await window.SB.signIn($('authEmail').value, $('authPassword').value);
        if (result.error) throw result.error;
        if ($('rememberEmail').checked) {
          localStorage.setItem(REMEMBERED_EMAIL_KEY, $('authEmail').value.trim());
        } else {
          localStorage.removeItem(REMEMBERED_EMAIL_KEY);
        }
        if (!signUpMode && !result.data?.session) {
          showStatus('La sesión no se pudo iniciar. Confirma tu correo si Supabase lo solicita.', true);
          return;
        }
        if (signUpMode && !result.data?.session) {
          showStatus('Cuenta creada. Confirma tu correo desde el mensaje de Supabase y luego inicia sesión.');
          return;
        }
        await bootPanel();
      } catch (error) {
        console.error(error);
        showStatus(authMessage(error), true);
      }
    });
    $('businessSlug').addEventListener('blur', () => {
      if ($('businessSlug').value.trim()) $('businessSlug').value = slugify($('businessSlug').value);
    });
    $('signOut').addEventListener('click', async () => { await window.SB.signOut(); window.location.reload(); });
    $('businessForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        const slug = slugify($('businessSlug').value || $('businessName').value);
        const name = $('businessName').value.trim();
        const whatsappPhone = normalizeWhatsAppPhone($('businessPhone').value);
        if (!slug || !name || !/^\d{11,15}$/.test(whatsappPhone)) {
          showStatus('Completa el nombre, un enlace válido y tu WhatsApp con código de país (por ejemplo 809 555 1234 o +34 612 345 678).', true);
          return;
        }
        const payload = { owner_id: state.user.id, slug_url: slug, name, whatsapp_phone: whatsappPhone, business_description: $('businessDescription').value.trim() || null };
        const { data: savedBusinesses, error } = await window.SB.saveBusiness(payload);
        if (error?.code === '23505') {
          showStatus(`El enlace "${slug}" ya lo usa otro negocio. Elige otro slug.`, true);
          return;
        }
        if (error) throw error;
        const data = savedBusinesses?.[0];
        if (!data) throw new Error('Supabase no devolvió el negocio guardado.');
        state.business = data;
        await loadBusiness();
        showStatus('Datos del negocio guardados.');
      } catch (error) { showStatus('No se pudieron guardar los datos del negocio. Revisa la conexión y los permisos.', true); console.error(error); }
    });
    $('hoursForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!state.business) return showStatus('Primero guarda los datos del negocio.', true);
      const { week, error: invalid } = readWeek();
      if (invalid) return showStatus(invalid, true);
      const days = Object.keys(week).map(Number).sort((a, b) => a - b);
      const opens = days.map((day) => week[day].open).sort();
      const closes = days.map((day) => week[day].close).sort();
      const { data, error, perDaySaved } = await window.SB.saveHours(state.business.id, {
        week_hours: week,
        open_days: days,
        open_time: opens[0],
        close_time: closes[closes.length - 1],
        slot_minutes: Number($('slotMinutes').value)
      });
      if (error) {
        console.error(error);
        return showStatus('No se pudo guardar el horario. Revisa la conexión e inténtalo de nuevo.', true);
      }
      if (data?.[0]) state.business = data[0];
      markSetup('hoursSaved');
      const allSame = days.every((day) => JSON.stringify(week[day]) === JSON.stringify(week[days[0]]));
      if (!perDaySaved && !allSame) {
        return showStatus('Se guardaron los días, pero con un solo horario general. Para horarios distintos por día y descansos, ejecuta de nuevo supabase-schema.sql en Supabase.', true);
      }
      showStatus('Horario guardado. Tu página ya muestra solo horas dentro de este horario.');
    });
    $('weekHours').addEventListener('change', (event) => {
      if (event.target.dataset.role !== 'open') return;
      event.target.closest('.day-row').classList.toggle('is-closed', !event.target.checked);
    });
    $('weekHours').addEventListener('click', (event) => {
      const button = event.target.closest('[data-role="addBreak"], [data-role="removeBreak"]');
      if (!button) return;
      const row = button.closest('.day-row');
      const adding = button.dataset.role === 'addBreak';
      setBreak(row, adding);
      if (adding) {
        row.querySelector('[data-role="breakStart"]').value = '12:00';
        row.querySelector('[data-role="breakEnd"]').value = '13:00';
        row.querySelector('[data-role="breakStart"]').focus();
      }
    });
    $('copyFirstDay').addEventListener('click', copyFirstDay);
    $('downloadQr').addEventListener('click', () => {
      const link = document.createElement('a');
      link.download = `qr-${state.business?.slug_url || 'wappymes'}.png`;
      link.href = $('qrCanvas').toDataURL('image/png');
      link.click();
      markSetup('shared');
    });
    $('serviceForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!state.business) return showStatus('Primero guarda los datos del negocio.', true);
      const name = $('serviceName').value.trim();
      const duration = $('serviceDuration').value ? Number($('serviceDuration').value) : null;
      const price = $('servicePrice').value ? Number($('servicePrice').value) : null;
      if (!name || (duration !== null && (!Number.isInteger(duration) || duration < 1)) || (price !== null && price < 0)) {
        return showStatus('Revisa el nombre, precio y duración del servicio.', true);
      }
      const fields = { name, description: $('serviceDescription').value.trim() || null, price, duration_minutes: duration };
      const editingId = state.editingServiceId;
      const { error } = editingId !== null
        ? await window.SB.updateService(editingId, fields)
        : await window.supabaseClient.from('services').insert({ business_id: state.business.id, ...fields });
      if (error) {
        console.error(error);
        return showStatus(editingId !== null ? 'No se pudieron guardar los cambios del servicio. Inténtalo de nuevo.' : 'No se pudo agregar el servicio. Revisa la conexión y los permisos.', true);
      }
      stopServiceEdit();
      await loadServices();
      showStatus(editingId !== null ? `Cambios guardados en «${name}». Tu página ya muestra el servicio actualizado.` : 'Servicio agregado.');
    });
    $('serviceCancelEdit').addEventListener('click', () => stopServiceEdit());
    $('servicesList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-service-action]');
      if (!button) return;
      const { serviceAction: action, id } = button.dataset;
      if (action === 'edit') return startServiceEdit(id);
      button.disabled = true;
      const run = action === 'toggle' ? toggleService(id) : deleteService(id);
      run.finally(() => { button.disabled = false; });
    });
    $('copyPublicLink').addEventListener('click', copyPublicLink);

    $('sharePublicLinkWa').addEventListener('click', () => markSetup('shared'));
    $('setupSteps').addEventListener('click', (event) => {
      const button = event.target.closest('[data-goto]');
      if (button) goToSection(button.dataset.goto);
    });
    $('bookingTabs').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-tab]');
      if (!tab) return;
      state.bookingTab = tab.dataset.tab;
      state.pinned.clear();
      renderBookings();
    });
    $('bookingsList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-set-status]');
      if (!button) return;
      button.disabled = true;
      setBookingStatus(button.dataset.id, button.dataset.setStatus)
        .catch((error) => {
          console.error(error);
          showStatus('No se pudo actualizar la reserva. Inténtalo de nuevo.', true);
        })
        .finally(() => { button.disabled = false; });
    });
    $('addAllPresets').addEventListener('click', () => {
      addAllPresets().catch((error) => {
        console.error(error);
        showStatus('No se pudieron agregar los servicios.', true);
      });
    });
    renderPresets();
    $('refreshBookings').addEventListener('click', () => {
      loadBookings().catch((error) => {
        console.error(error);
        showStatus('No se pudieron actualizar las reservas.', true);
      });
    });

    // Avisos del sistema (con la pestaña en segundo plano)
    $('enableAlerts').addEventListener('click', async () => {
      try {
        const permission = await Notification.requestPermission();
        updateAlertsButton();
        if (permission === 'granted') {
          showToast({ title: 'Avisos activados', body: 'Te avisaremos de cada reserva nueva, aunque estés en otra pestaña.' });
        }
      } catch (error) {
        console.warn(error);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && live.unseen) {
        live.unseen = 0;
        document.title = live.baseTitle;
      }
    });

    // Recuperar la contraseña
    $('forgotLink').addEventListener('click', () => {
      $('forgotEmail').value = $('authEmail').value.trim();
      showAuthPane('forgot');
      $('forgotEmail').focus();
    });
    document.querySelectorAll('[data-auth-back]').forEach((button) => {
      button.addEventListener('click', () => showAuthPane('login'));
    });
    $('forgotForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = event.target.querySelector('button');
      button.disabled = true;
      try {
        const { error } = await window.SB.requestPasswordReset($('forgotEmail').value.trim());
        if (error) throw error;
        showStatus('Listo. Si ese correo tiene una cuenta, te llegará un enlace en unos minutos. Revisa también la carpeta de spam y ábrelo en este mismo navegador.');
        showAuthPane('login');
      } catch (error) {
        console.error(error);
        showStatus(authMessage(error), true);
      } finally {
        button.disabled = false;
      }
    });
    $('resetForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = $('newPassword').value;
      if (password.length < 6) return showStatus('La contraseña debe tener al menos 6 caracteres.', true);
      if (password !== $('newPasswordRepeat').value) return showStatus('Las dos contraseñas no coinciden.', true);
      const button = event.target.querySelector('button');
      button.disabled = true;
      try {
        const { error } = await window.SB.updatePassword(password);
        if (error) throw error;
        recovery.active = false;
        clearResetParam();
        event.target.reset();
        await bootPanel();
        showStatus('Contraseña actualizada. Ya estás dentro de tu panel.');
      } catch (error) {
        console.error(error);
        showStatus(String(error?.message || '').toLowerCase().includes('different from the old')
          ? 'La nueva contraseña debe ser distinta de la anterior.'
          : authMessage(error), true);
      } finally {
        button.disabled = false;
      }
    });

    try {
      window.SB.init();
      window.SB.onAuthChange((event) => {
        if (event === 'PASSWORD_RECOVERY') {
          recovery.active = true;
          showView('auth');
          showAuthPane('reset');
        }
      });
    } catch (error) {
      console.error(error); // bootPanel muestra el aviso y el acceso
    }
    bootPanel();
  });
})();
