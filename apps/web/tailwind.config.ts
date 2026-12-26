import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        saffron: {
          50: '#FFF4ED',
          100: '#FFE6D4',
          200: '#FFC9A8',
          300: '#FFA470',
          400: '#FB7A38',
          500: '#F25C05',
          600: '#D94800',
          700: '#B03600',
          800: '#8A2B05',
          900: '#6E2408',
        },
        cream: {
          50: '#FDFBF7',
          100: '#FAF7F2',
          200: '#F2ECE1',
          300: '#E5DCCD',
        },
        ink: {
          900: '#141210',
          800: '#1F1B18',
          700: '#302A25',
          500: '#6A6158',
          400: '#93887D',
        },
        herb: {
          50: '#ECFDF3',
          500: '#129B56',
          600: '#0D7A43',
          700: '#0A5E34',
        },
      },
      fontFamily: {
        sans: ['var(--font-jakarta)', 'system-ui', 'sans-serif'],
        display: ['var(--font-fraunces)', 'Georgia', 'serif'],
        mono: ['var(--font-jetbrains)', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        soft: '0 4px 24px -4px rgba(20, 18, 16, 0.08)',
        card: '0 1px 3px rgba(20, 18, 16, 0.06), 0 8px 28px -8px rgba(20, 18, 16, 0.08)',
        glow: '0 10px 40px -10px rgba(242, 92, 5, 0.35)',
      },
    },
  },
  plugins: [],
};

export default config;
