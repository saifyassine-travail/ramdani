import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // MediAssist premium medical palette
        ivory: "#F8F6F1",
        ink: "#14283C",
        mint: "#B9EAE2",
        timber: "#A87952",
        navy: {
          DEFAULT: "#0b1b33",
          deep: "#06101f",
          soft: "#12294a",
        },
        clinic: {
          50: "#eef5fb",
          100: "#d8e9f6",
          200: "#b2d3ee",
          300: "#7eb6e2",
          400: "#4993d2",
          500: "#2b74bd", // medical blue
          600: "#1f5a9c",
          700: "#1b487d",
          800: "#1a3d68",
          900: "#0b1b33",
        },
        teal: {
          400: "#2fd6c3",
          500: "#14b8a6",
          600: "#0d9488",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "var(--font-sans)", "sans-serif"],
      },
      boxShadow: {
        glass: "0 10px 40px -12px rgba(11, 27, 51, 0.25)",
        float: "0 30px 60px -20px rgba(11, 27, 51, 0.35)",
        soft: "0 2px 8px rgba(11, 27, 51, 0.06), 0 12px 32px -12px rgba(11, 27, 51, 0.12)",
      },
      backgroundImage: {
        "grid-clinic":
          "linear-gradient(to right, rgba(11,27,51,0.04) 1px, transparent 1px), linear-gradient(to bottom, rgba(11,27,51,0.04) 1px, transparent 1px)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(16px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
        "pulse-ring": {
          "0%": { transform: "scale(0.8)", opacity: "0.6" },
          "100%": { transform: "scale(2.2)", opacity: "0" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.7s cubic-bezier(0.16,1,0.3,1) both",
        shimmer: "shimmer 2s infinite",
        "pulse-ring": "pulse-ring 2.4s cubic-bezier(0.4,0,0.6,1) infinite",
      },
    },
  },
  plugins: [],
};

export default config;
