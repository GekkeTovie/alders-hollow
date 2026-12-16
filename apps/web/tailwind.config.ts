import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        hollow: {
          night: "#0E131F",
          dusk: "#2B2438",
          day: "#7C8FA6",
          ground: "#1E242B",
          path: "#353B45",
          lantern: "#FFB84C",
          ink: "#17130F",
          parchment: "#E8D9B8",
          copper: "#C88A3B",
          brass: "#D49B54",
        },
      },
      fontFamily: {
        display: ["Georgia", "Cambria", "serif"],
        body: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "0.65" },
          "50%": { opacity: "1" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.5s ease-out both",
        "pulse-soft": "pulse-soft 3.2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
