/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cbe: {
          purple: '#6b1d73',
          gold: '#d4af37',
          dialerBg: '#000000',
          dialogBg: '#252527',
          callGreen: '#349e84',
        },
      },
    },
  },
  plugins: [],
};

