/**
 * Tailwind is only used for its base reset (preflight) and the `sr-only`
 * utility. All storefront styling lives in src/index.css and src/styles/*.css.
 * @type {import('tailwindcss').Config}
 */
module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {},
  },
  plugins: [],
};
