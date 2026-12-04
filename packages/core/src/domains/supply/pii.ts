import type { Listing } from "@hoardr/contracts";

const standardEmail = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const obfuscatedEmail = /\b([A-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\sat\s)\s*([A-Z0-9.-]+)\s*(?:\[dot\]|\(dot\)|\sdot\s)\s*([A-Z]{2,})\b/gi;
const phoneNumber = /(?:\+?1[\s.\-()]*)?(?:\(?\d{3}\)?[\s.\-]*)\d{3}[\s.\-]*\d{4}\b/g;
const internationalPhone = /\b\+\d{1,3}[\s.\-()]?(?:\d[\s.\-()]?){7,13}\b/g;

export function redactPii(text: string): string {
  return text
    .replace(obfuscatedEmail, "[redacted email]")
    .replace(standardEmail, "[redacted email]")
    .replace(internationalPhone, "[redacted phone]")
    .replace(phoneNumber, "[redacted phone]")
    .replace(/[ \t]{2,}/g, " ");
}

export function isScrapedListing(listing: Pick<Listing, "ownerUserId" | "attributesJson">): boolean {
  const sourceKind = listing.attributesJson?.sourceKind;
  return !listing.ownerUserId && sourceKind !== "first_party";
}

export function redactListingForPublic<T extends Pick<Listing, "description" | "ownerUserId" | "attributesJson">>(listing: T): T {
  if (!isScrapedListing(listing)) return listing;
  return { ...listing, description: redactPii(listing.description) };
}
