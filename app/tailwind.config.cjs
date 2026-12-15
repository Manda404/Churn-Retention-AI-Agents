/** @type {import('tailwindcss').Config} */
// Tokens from docs/frontend/02_direction_retenue.md (direction B, "Dossier conseiller").
module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#F5F1EA",
        surface: "#FFFDF9",
        ink: "#1F1D1A",
        muted: "#6B655C",
        line: "#E4DDD1",
        "line-strong": "#C9C0B2",
        action: { DEFAULT: "#23408E", hover: "#1A3173" },
        ok: "#3E8E63",
        warn: { DEFAULT: "#8A4B00", bg: "#FBF0DC" },
        risk: {
          low: "#5B7DB1",
          "low-text": "#3F5F94",
          medium: "#D98A1E",
          "medium-text": "#A86410",
          high: "#C2471B",
          "high-text": "#B13F15",
        },
      },
      fontFamily: {
        serif: ['"Fraunces Variable"', "Georgia", "serif"],
        sans: ['"Source Sans 3"', "system-ui", "sans-serif"],
      },
      borderRadius: {
        btn: "8px",
        item: "10px",
        card: "14px",
      },
    },
  },
  plugins: [],
};
