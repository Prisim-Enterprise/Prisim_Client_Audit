import type { Config } from "tailwindcss";
import colors from "tailwindcss/colors";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', "Inter", "ui-sans-serif", "system-ui", "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "sans-serif"],
      },
      colors: {
        // Neutral greys everywhere the code says "slate".
        slate: colors.gray,
        ink: {
          950: "#111318",
          900: "#1f2228",
          800: "#33373f",
        },
        // Primary blue.
        accent: {
          50: "#eff5ff",
          100: "#dbe8fe",
          200: "#bfd4fe",
          300: "#93b4fd",
          400: "#6090fa",
          500: "#3b76f6",
          600: "#2563eb",
          700: "#1d4fd8",
          800: "#1e40af",
          900: "#1e3a8a",
        },
        // Sidebar and other quiet surfaces.
        surface: "#f7f8fa",
      },
      boxShadow: {
        card: "0 1px 2px rgb(17 19 24 / 0.04)",
      },
    },
  },
  plugins: [],
} satisfies Config;
