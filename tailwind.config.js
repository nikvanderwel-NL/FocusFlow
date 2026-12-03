/** @type {import('tailwindcss').Config} */
export default {
  content: ["./src/**/*.{html,js,jsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        slate: {
          850: "#172033",
          950: "#0b1120"
        }
      },
      backdropBlur: {
        xs: "2px"
      }
    }
  },
  plugins: []
};
