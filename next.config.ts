import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const config: NextConfig = {
  poweredByHeader: false,
  // Development mode prints what is sent to the server, which would include passwords and invite codes.
  logging: { serverFunctions: false },
  // Photos: 10 MB, and a little for the rest of the form. The second one is for phones on which JavaScript has not loaded.
  experimental: { serverActions: { bodySizeLimit: "11mb" }, proxyClientMaxBodySize: "11mb" },
  // We do not use it, so nobody else can keep the server busy with resizing pictures.
  images: { unoptimized: true },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        // QR and invite links hold secret tokens; never pass them to other sites.
        { key: "Referrer-Policy", value: "same-origin" },
        // Once a browser has opened the app over HTTPS, it never uses plain HTTP again. Browsers ignore it on plain HTTP.
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
        // Taking a photo uses the camera app of the phone, so the page itself needs none of these.
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      ],
    },
  ],
};

export default createNextIntlPlugin("./src/i18n/request.ts")(config);
