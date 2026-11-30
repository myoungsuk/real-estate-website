const responsivePublicImageWidths: Readonly<Record<string, number>> = {
  "/images/area/leaders-city-4-landscape.webp": 2000,
  "/images/area/leaders-city-5-entrance.webp": 2000,
  "/images/area/leaders-city-5-landscape.webp": 2000,
  "/images/area/sinheung-sk-view.webp": 2000,
};

// 640·1200 규칙을 따르지 않는 사진(간판 사진은 640·768·900, 대표 사진은 640·900). 실제 크기도 함께 둔다.
// 대표 사진은 홈 첫 화면에서 먼저 받는 그림(LCP)이라 AVIF 판도 둔다. 관리자가 사진을 바꾸면 이 목록에 없어 원본 하나만 쓴다.
const explicitPublicImages: Readonly<Record<string, { srcset: string; avifSrcset?: string; width: number; height: number }>> = {
  "/images/office/office-storefront.webp": {
    srcset: "/images/office/office-storefront-640.webp 640w, /images/office/office-storefront-768.webp 768w, /images/office/office-storefront.webp 900w",
    width: 900,
    height: 1049,
  },
  "/images/office/representative-baek-jinok.webp": {
    srcset: "/images/office/representative-baek-jinok-640.webp 640w, /images/office/representative-baek-jinok.webp 900w",
    avifSrcset: "/images/office/representative-baek-jinok-720.avif 720w, /images/office/representative-baek-jinok-900.avif 900w",
    width: 900,
    height: 900,
  },
};

export function getResponsivePublicImageSrcSet(src: string) {
  const explicit = explicitPublicImages[src];
  if (explicit) return explicit.srcset;
  const originalWidth = responsivePublicImageWidths[src];
  if (!originalWidth) return undefined;
  const stem = src.replace(/\.webp$/u, "");
  return [`${stem}-640.webp 640w`, `${stem}-1200.webp 1200w`, `${src} ${originalWidth}w`].join(", ");
}

// 홈 첫 화면 대표 사진의 보이는 폭: 1024px 이상은 화면 폭의 48%, 그 아래는 화면 폭 전체(미리 받기와 같은 값)
export const HOME_PORTRAIT_SIZES = "(min-width: 1024px) 48vw, 100vw";

export function getPublicImageAvifSrcSet(src: string) {
  return explicitPublicImages[src]?.avifSrcset;
}

// 크기를 아는 사진은 실제 크기, 모르는 사진(관리자가 올린 사진 등)은 예전처럼 2000×2000으로 자리를 잡는다.
export function getPublicImageSize(src: string) {
  const explicit = explicitPublicImages[src];
  return explicit ? { width: explicit.width, height: explicit.height } : { width: 2000, height: 2000 };
}
