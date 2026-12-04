import { GraveyardView } from "@/components/Graveyard";

// Static: built once per deploy and served from Vercel's CDN.
export default function Home() {
  return <GraveyardView filterId="all" page={1} />;
}
