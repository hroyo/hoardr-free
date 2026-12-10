import { useCallback, useRef, useState } from "react";
import { shareListing, type ShareableListing } from "./share-listing";

/** Fires the platform share flow and holds a brief "copied" confirmation —
 * only reachable on web, where the clipboard fallback is otherwise silent. */
export function useShareListing() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const share = useCallback(async (listing: ShareableListing) => {
    const result = await shareListing(listing);
    if (result !== "copied") return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  }, []);

  return { copied, share };
}
