import { getRequestConfig } from "next-intl/server";
import { cookies } from "next/headers";

export const locales = ["bn", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

export default getRequestConfig(async () => {
  await cookies();
  const locale: Locale = "en";

  return {
    locale,
    timeZone: "Asia/Dhaka",
    messages: (await import("../../messages/en.json")).default,
  };
});
