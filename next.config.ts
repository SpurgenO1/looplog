import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const config: NextConfig = {
  poweredByHeader: false,
  // Development mode prints what is sent to the server, which would include passwords and invite codes.
  logging: { serverFunctions: false },
  // Photos: 10 MB, and a little for the rest of the form.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        // QR and invite links hold secret tokens; never pass them to other sites.
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    },
  ],
};

export default createNextIntlPlugin("./src/i18n/request.ts")(config);
