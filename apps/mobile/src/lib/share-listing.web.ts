import { copyTextToClipboard } from "./agent-keys-clipboard";
import { listingShareText, type ShareableListing, type ShareListingResult } from "./share-listing.shared";

/** Web share: the Web Share API where it exists (mobile browsers get a real
 * share sheet), silent clipboard copy elsewhere — returns "copied" so the
 * caller can confirm what happened. */
export async function shareListing(listing: ShareableListing): Promise<ShareListingResult> {
  const { title, url } = listingShareText(listing);
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: "Share this find", text: title, url });
      return "shared";
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return "dismissed";
      // Share sheet failed for another reason — fall through to clipboard.
    }
  }
  await copyTextToClipboard(url);
  return "copied";
}
