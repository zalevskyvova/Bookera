/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ranobe: {
          dark: '#141414',
          card: '#1f1f1f',
          cardHover: '#2a2a2a',
          border: '#2e2e2e',
          accent: '#2196f3',
          accentHover: '#1e88e5',
          textMuted: '#9e9e9e',
          textMain: '#e0e0e0'
        },
        // Graphite ramp for the library shell
        shelf: {
          deep: '#0f0f10',
          page: '#141415',
          card: '#19191b',
          raised: '#232325',
          hover: '#2a2a2d',
          text: '#ededed',
          secondary: '#a1a1a6',
          muted: '#85858b',
          accent: '#2196f3',
          negative: '#e5484d',
        }
      },
      transitionTimingFunction: {
        book: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
}
