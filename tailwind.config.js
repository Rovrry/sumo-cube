/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,ts,tsx}'],
  darkMode: ['selector', '[data-theme-mode="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'var(--cb-font-sans, "Noto Sans CJK SC")',
          '"Noto Sans CJK SC"',
          '"Noto Sans SC"',
          '"Inter"',
          '"Ubuntu"',
          'system-ui',
          '-apple-system',
          'sans-serif'
        ],
        mono: [
          'var(--cb-font-mono, "JetBrains Mono")',
          '"JetBrains Mono"',
          '"Fira Code"',
          '"Ubuntu Mono"',
          'ui-monospace',
          'monospace'
        ]
      }
    }
  },
  plugins: []
}
