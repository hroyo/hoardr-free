import { Share } from "react-native";
import { listingShareText, type ShareableListing, type ShareListingResult } from "./share-listing.shared";

/** System share sheet — Messages/Mail/AirDrop hand the URL to whoever the user
 * picks. `url` gives iOS its link preview; the URL also rides inside `message`
 * because Android share targets ignore the url field. */
export async function shareListing(listing: ShareableListing): Promise<ShareListingResult> {
  const { title, message, url } = listingShareText(listing);
  try {
    const result = await Share.share({ title, message, url }, { dialogTitle: "Share this find" });
    return result.action === Share.sharedAction ? "shared" : "dismissed";
  } catch {
    return "dismissed";
  }
}
