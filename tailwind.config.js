/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: '#09090b',
        card: '#121215',
        cardHover: '#1a1a1f',
        border: '#27272a',
        accent: '#10b981',
        accentDark: '#059669'
      }
    }
  },
  plugins: []
};