import { useLocalSearchParams } from "expo-router";
import { ListingDetailScreen } from "@/components/listing-detail-screen";

/** Public listing detail for agent/shared links. Anonymous viewers get the
 * public read model; if a signed-in user lands here the shared screen takes
 * the authed path automatically. */
export default function GuestListingDetailRoute() {
  const params = useLocalSearchParams<{ id: string }>();
  return <ListingDetailScreen id={typeof params.id === "string" ? params.id : ""} />;
}
