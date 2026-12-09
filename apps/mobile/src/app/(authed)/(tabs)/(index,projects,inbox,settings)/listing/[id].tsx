import { useLocalSearchParams } from "expo-router";
import { ListingDetailScreen } from "@/components/listing-detail-screen";

/** Listing detail inside the shared tab stack — pushes natively on top of
 * Finds, Projects, or Inbox instead of escaping to the guest navigator. */
export default function ListingDetailRoute() {
  const params = useLocalSearchParams<{ id: string }>();
  return <ListingDetailScreen id={typeof params.id === "string" ? params.id : ""} />;
}
