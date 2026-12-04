import { notFound } from "next/navigation";
import { FILTERS, GraveyardView, PAGE_SIZE, filterRows } from "@/components/Graveyard";

// /graves/{filter} and /graves/{filter}/{page}. Every page is pre-built at deploy time, so
// switching filters is served from the CDN instead of waiting on a server.
export const dynamicParams = false;

export function generateStaticParams() {
  return FILTERS.flatMap((f) => {
    const pages = Math.max(1, Math.ceil((filterRows(f.id)?.length ?? 0) / PAGE_SIZE));
    return Array.from({ length: pages }, (_, i) => ({ filter: f.id, page: i === 0 ? [] : [String(i + 1)] }));
  });
}

export default async function GravesPage({ params }: { params: Promise<{ filter: string; page?: string[] }> }) {
  const { filter, page = [] } = await params;
  if (!filterRows(filter) || page.length > 1) notFound();
  return <GraveyardView filterId={filter} page={Number(page[0] ?? 1)} />;
}
