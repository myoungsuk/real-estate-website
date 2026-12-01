import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

const configuredSite = process.env.PUBLIC_SITE_URL;
const allowIndexing = process.env.PUBLIC_ALLOW_INDEXING === "true";

if (allowIndexing && !configuredSite) {
  throw new Error(
    "PUBLIC_ALLOW_INDEXING=true로 빌드하려면 PUBLIC_SITE_URL에 실제 공개 주소를 입력해야 합니다.",
  );
}

const site = configuredSite ?? "https://leaderscityhappy.com";

export default defineConfig({
  output: "static",
  site,
  integrations: [
    sitemap({
      filter: (page) => {
        const pathname = new URL(page).pathname;
        // /sell/(집 내놓기 접수)은 공개 전환(설계서 23장 PR ⑤) 전까지 sitemap에서 뺀다. PR ⑤에서 이 조건을 지운다.
        return !pathname.startsWith("/admin/") && pathname !== "/properties/compare/" && pathname !== "/sell/";
      },
    }),
  ],
});
