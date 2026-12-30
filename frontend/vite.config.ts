import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { resolveAppTitle, resolveTimeZone } from "../shared/display-settings.ts";

export default defineConfig(({ mode }) => {
  const keys = ["VITE_", "APP_TITLE", "APP_TIMEZONE", "TZ"];
  const env = {
    ...loadEnv(mode, fileURLToPath(new URL("../", import.meta.url)), keys),
    ...loadEnv(mode, fileURLToPath(new URL("./", import.meta.url)), keys),
  };
  const title = resolveAppTitle(env.VITE_APP_TITLE?.trim() || env.APP_TITLE?.trim() || "VIP");
  const timeZone = resolveTimeZone(env.VITE_TIME_ZONE || env.TZ || env.APP_TIMEZONE);
  const htmlTitle = title.replace(/[&<>]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]!);

  return {
    plugins: [react(), {
      name: "app-title",
      transformIndexHtml: html => html.replace(/<title>[^<]*<\/title>/, () => "<title>" + htmlTitle + "</title>"),
    }],
    define: {
      "import.meta.env.VITE_APP_TITLE": JSON.stringify(title),
      "import.meta.env.VITE_TIME_ZONE": JSON.stringify(timeZone),
      "import.meta.env.VITE_API_BASE_URL": JSON.stringify(env.VITE_API_BASE_URL || "/api"),
    },
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: { port: 5173, strictPort: true, proxy: { "/api": { target: "http://127.0.0.1:3000", changeOrigin: false } } },
  };
});
