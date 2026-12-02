import officeData from "../data/office.json";

export const office = officeData;

export const phoneHref = `tel:${office.mobile.replaceAll("-", "")}`;
export const smsHref = `sms:${office.mobile.replaceAll("-", "")}`;
export const emailHref = `mailto:${office.email}`;
export const kakaoHref = office.kakaoUrl;

export function formatOfficeHours(hour: (typeof office.hours)[number]) {
  if (hour.opens && hour.closes) return `${hour.opens}~${hour.closes}`;
  return hour.note ?? "휴무";
}

export const navigation = [
  { href: "/office/", label: "사무소 소개" },
  { href: "/complexes/", label: "아파트 소개" },
  { href: "/properties/", label: "매물" },
  { href: "/sell/", label: "집 내놓기", highlight: true },
  { href: "/blog/", label: "네이버 블로그" },
  { href: "/youtube/", label: "유튜브" },
  { href: office.instagramUrl, label: "인스타그램", external: true },
  { href: "/faq/", label: "FAQ·상담" },
  { href: "/location/", label: "오시는 길" },
];

export function isCurrentPath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname.startsWith(href);
}
