// File: apps/web/postcss.config.js
// Purpose: wires Tailwind CSS v4 into Next.js's PostCSS pipeline. Design tokens live in src/app/globals.css.

const postcssConfig = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default postcssConfig;
