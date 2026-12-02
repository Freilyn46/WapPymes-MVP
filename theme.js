// Tema visual de WapPymes para Tailwind (CDN). Mantener en sintonía con tailwind.config.cjs.
window.tailwind = window.tailwind || {};
window.tailwind.config = {
  theme: {
    extend: {
      colors: {
        malecon: { DEFAULT: '#2234D6', dark: '#18259E', soft: '#E6E9FF' },
        mango: { DEFAULT: '#FFB800', dark: '#E5A200', soft: '#FFF3CC' },
        guayaba: { DEFAULT: '#FF5A6E', soft: '#FFE4E8' },
        wa: { DEFAULT: '#0E8A3E', dark: '#0A6E31', soft: '#E3F5E8', chat: '#EFEAE2' },
        ink: { DEFAULT: '#101A4D', soft: '#4A5384', faint: '#8A91B8' },
        cal: '#F4F6FF'
      },
      fontFamily: {
        display: ['Unbounded', 'system-ui', 'sans-serif'],
        sans: ['Onest', 'system-ui', 'sans-serif']
      }
    }
  }
};
