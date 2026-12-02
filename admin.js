(function () {
  const state = { user: null, business: null, services: [] };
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

  function renderHours(business) {
    const days = Array.isArray(business?.open_days) ? business.open_days.map(Number) : [1, 2, 3, 4, 5, 6];
    document.querySelectorAll('#openDays input').forEach((input) => {
      input.checked = days.includes(Number(input.value));
    });
    $('openTime').value = String(business?.open_time || '09:00').slice(0, 5);
    $('closeTime').value = String(business?.close_time || '18:00').slice(0, 5);
    $('slotMinutes').value = String(business?.slot_minutes || 30);
  }

  function renderQr(url, businessName) {
    const canvas = $('qrCanvas');
    const hasQr = Boolean(url && window.qrcode && canvas);
    $('qrBox').classList.toggle('hidden', !hasQr);
    $('qrEmpty').classList.toggle('hidden', hasQr);
    if (!hasQr) return;

    const qr = window.qrcode(0, 'M');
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

  function formatDate(value) {
    return value ? new Date(value).toLocaleString('es-DO') : 'Sin fecha';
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
      button.innerHTML = '<i class="fa-solid fa-check"></i> Copiado';
      setTimeout(() => { button.innerHTML = '<i class="fa-regular fa-copy"></i> Copiar'; }, 2000);
    } catch (error) {
      showStatus('No se pudo copiar. Selecciona el enlace y cópialo manualmente.', true);
    }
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
      renderHours(null);
      renderQr(null);
      state.services = [];
      renderPresets();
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
  }

  async function loadServices() {
    if (!state.business) return;
    const { data, error } = await window.supabaseClient.from('services')
      .select('*').eq('business_id', state.business.id).order('created_at');
    if (error) throw error;
    state.services = data;
    renderPresets();
    $('servicesList').innerHTML = data.length ? data.map((service) => `
      <article class="flex items-center justify-between gap-3 rounded-2xl bg-cal p-4">
        <div><strong>${escapeHtml(service.name)}</strong><p class="mt-0.5 text-sm text-ink-soft">${escapeHtml([service.price !== null ? `RD$${Number(service.price).toLocaleString('es-DO')}` : '', service.duration_minutes ? `${service.duration_minutes} min` : '', service.description || ''].filter(Boolean).join(' · '))}</p></div>
        <button data-delete-service="${service.id}" class="rounded-full px-3 py-1 text-sm font-semibold text-[#A3182B] hover:bg-guayaba-soft">Eliminar</button>
      </article>`).join('') : emptyState('Aún no tienes servicios. Agrega el primero para que tus clientes puedan elegirlo.');
    document.querySelectorAll('[data-delete-service]').forEach((button) => {
      button.addEventListener('click', () => deleteService(button.dataset.deleteService));
    });
  }

  async function loadBookings() {
    if (!state.business) return;
    const { data, error } = await window.supabaseClient.from('bookings')
      .select('id, customer_name, customer_phone, requested_date, requested_time, detail, status, created_at, services(name)')
      .eq('business_id', state.business.id).order('created_at', { ascending: false });
    if (error) throw error;
    const pending = data.filter((booking) => booking.status === 'pending').length;
    $('bookingSummary').textContent = data.length
      ? `${pending} pendiente${pending === 1 ? '' : 's'} de ${data.length} reserva${data.length === 1 ? '' : 's'}.`
      : 'Cambia el estado de cada reserva cuando la confirmes o la canceles.';
    $('bookingsList').innerHTML = data.length ? `<table class="w-full min-w-[780px] text-left text-sm"><thead><tr class="text-ink-faint"><th class="px-3 pb-3 font-semibold">Cliente</th><th class="px-3 pb-3 font-semibold">Servicio</th><th class="px-3 pb-3 font-semibold">Cita</th><th class="px-3 pb-3 font-semibold">Estado</th><th class="px-3 pb-3 font-semibold">Recibida</th><th class="px-3 pb-3 font-semibold"><span class="sr-only">Avisar</span></th></tr></thead><tbody>${data.map((booking) => `
      <tr class="border-t-2 border-cal"><td class="p-3"><strong>${escapeHtml(booking.customer_name)}</strong>${booking.customer_phone ? `<br><a class="text-xs font-semibold text-wa hover:underline" href="https://wa.me/${escapeHtml(booking.customer_phone)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> ${escapeHtml(booking.customer_phone)}</a>` : ''}</td><td class="p-3">${escapeHtml(booking.services?.name || 'Sin servicio')}${bookingNote(booking.detail) ? `<p class="mt-1 max-w-[16rem] whitespace-pre-line text-xs text-ink-soft"><i class="fa-regular fa-note-sticky"></i> ${escapeHtml(bookingNote(booking.detail))}</p>` : ''}</td><td class="p-3 font-semibold">${formatAppointment(booking.requested_date, booking.requested_time)}</td><td class="p-3"><select data-booking-status="${booking.id}" aria-label="Estado de la reserva de ${escapeHtml(booking.customer_name)}" class="status-${escapeHtml(booking.status)} rounded-full border-2 px-3 py-1 font-semibold"><option ${booking.status === 'pending' ? 'selected' : ''} value="pending">Pendiente</option><option ${booking.status === 'confirmed' ? 'selected' : ''} value="confirmed">Confirmada</option><option ${booking.status === 'cancelled' ? 'selected' : ''} value="cancelled">Cancelada</option></select></td><td class="p-3 text-xs text-ink-faint">${formatDate(booking.created_at)}</td><td class="p-3">${booking.customer_phone ? `<a class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-wa px-3 py-1.5 text-xs font-bold text-white hover:bg-wa-dark" href="https://wa.me/${escapeHtml(booking.customer_phone)}?text=${encodeURIComponent(customerNotice(booking))}" target="_blank" rel="noopener" title="Abre WhatsApp con un mensaje para el cliente según el estado"><i class="fa-brands fa-whatsapp"></i> Avisar</a>` : ''}</td></tr>`).join('')}</tbody></table>` : emptyState('Todavía no tienes reservas. Comparte tu enlace para recibir la primera.');
    document.querySelectorAll('[data-booking-status]').forEach((select) => {
      select.addEventListener('change', async () => {
        select.className = select.className.replace(/status-\w+/, `status-${select.value}`);
        await updateBookingStatus(select.dataset.bookingStatus, select.value);
        await loadBookings().catch((error) => console.error(error));
      });
    });
  }

  async function deleteService(id) {
    if (!confirm('¿Eliminar este servicio?')) return;
    const { error } = await window.supabaseClient.from('services').delete().eq('id', id);
    if (error) {
      console.error(error);
      return showStatus('No se pudo eliminar el servicio. Inténtalo de nuevo.', true);
    }
    await loadServices();
  }

  async function updateBookingStatus(id, status) {
    const { error } = await window.supabaseClient.from('bookings').update({ status }).eq('id', id);
    if (error) {
      console.error(error);
      showStatus('No se pudo actualizar la reserva. Inténtalo de nuevo.', true);
    }
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
  }

  async function bootPanel() {
    try {
      window.SB.init();
      const { data: { user }, error } = await window.SB.getUser();
      if (error && error.message !== 'Auth session missing!') throw error;
      if (!user) {
        $('authView').classList.remove('hidden');
        $('panelView').classList.add('hidden');
        return;
      }
      state.user = user;
      $('authView').classList.add('hidden');
      $('panelView').classList.remove('hidden');
      $('userEmail').textContent = user.email;
      $('signOut').classList.remove('hidden');
      await loadBusiness();
      showStatus(state.business ? 'Sesión restaurada. Tu panel está listo.' : 'Sesión restaurada. Completa los datos de tu negocio para comenzar.');
    } catch (error) {
      console.error(error);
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
      const openDays = [...document.querySelectorAll('#openDays input:checked')].map((input) => Number(input.value));
      const openTime = $('openTime').value;
      const closeTime = $('closeTime').value;
      if (!openDays.length) return showStatus('Marca al menos un día de atención.', true);
      if (!openTime || !closeTime || closeTime <= openTime) return showStatus('La hora de cierre debe ser después de la hora de apertura.', true);
      const { data, error } = await window.SB.saveHours(state.business.id, {
        open_days: openDays,
        open_time: openTime,
        close_time: closeTime,
        slot_minutes: Number($('slotMinutes').value)
      });
      if (error) {
        console.error(error);
        return showStatus('No se pudo guardar el horario. Si acabas de actualizar la app, ejecuta de nuevo supabase-schema.sql en Supabase.', true);
      }
      if (data?.[0]) state.business = data[0];
      showStatus('Horario guardado. Tu página ya muestra solo horas dentro de este horario.');
    });
    $('downloadQr').addEventListener('click', () => {
      const link = document.createElement('a');
      link.download = `qr-${state.business?.slug_url || 'wappymes'}.png`;
      link.href = $('qrCanvas').toDataURL('image/png');
      link.click();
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
      const { error } = await window.supabaseClient.from('services').insert({ business_id: state.business.id, name, description: $('serviceDescription').value.trim() || null, price, duration_minutes: duration });
      if (error) return showStatus('No se pudo agregar el servicio. Revisa la conexión y los permisos.', true);
      event.target.reset();
      await loadServices();
      showStatus('Servicio agregado.');
    });
    $('copyPublicLink').addEventListener('click', copyPublicLink);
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
    bootPanel();
  });
})();
