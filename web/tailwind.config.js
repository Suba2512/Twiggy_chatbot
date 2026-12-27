/** @type {import('tailwindcss').Config} */
export default {
  content: ["./web/index.html", "./web/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#fff5f0",
          100: "#ffe6d9",
          500: "#ff5a1f",
          600: "#e04810",
          700: "#b8370a",
        },
      },
    },
  },
  plugins: [],
};
