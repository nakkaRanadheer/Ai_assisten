import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "rgba(11, 15, 25, 0.92)",
        surface: "rgba(19, 25, 39, 0.88)",
        "surface-hover": "rgba(30, 39, 59, 0.92)",
        border: "rgba(148, 163, 184, 0.16)",
      },
      animation: {
        "fade-in": "fadeIn 180ms ease-out",
      },
      keyframes: {
        fadeIn: {
          "0%": { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
