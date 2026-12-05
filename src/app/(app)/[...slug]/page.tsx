import { notFound, redirect } from "next/navigation";
import { ModulePage } from "@/components/ModulePage";
import { resolveModuleFromPath } from "@/lib/path-module-map";

const DISABLED_STANDALONE_MODULES = new Set([
  "services",
  "technical-service",
  "project-install",
  "machines",
  "technicians",
  "products",
  "products-add",
  "products-price",
  "products-labels",
  "variations",
  "products-import",
  "opening-stock",
  "price-groups",
  "warranties",
  "categories",
  "brands",
  "units",
  "stock-adjustments",
  "stock-adjustments-add",
  "report-service",
  "report-stock-adjustment",
]);

const ADD_REDIRECTS: Record<string, string> = {
  "purchases-add": "/purchases",
  "sales-add": "/pos",
  "sales-draft-add": "/pos",
  "sales-quote-add": "/pos",
  "expenses-add": "/expenses",
  "stock-transfers-add": "/stock/transfers",
};

export default async function CatchAllModulePage({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  if (slug?.[0] === "api") notFound();
  const moduleId = resolveModuleFromPath(slug);
  if (!moduleId) notFound();
  if (DISABLED_STANDALONE_MODULES.has(moduleId)) redirect("/dashboard");
  if (ADD_REDIRECTS[moduleId]) redirect(ADD_REDIRECTS[moduleId]);
  return <ModulePage moduleId={moduleId} />;
}
