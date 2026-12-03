import type { Listing } from "@hoardr/contracts";

export type ExternalListingMetadata = {
  sourceKind: string;
  sourceName: string;
  sourceUrl?: string;
  verification: string;
  externalImageUrls: string[];
};

export function externalListingMetadata(listing: Listing): ExternalListingMetadata | undefined {
  const attributes = listing.attributesJson as Record<string, unknown>;
  const sourceKind = typeof attributes.sourceKind === "string" ? attributes.sourceKind : undefined;
  if (!sourceKind || sourceKind === "first_party") return undefined;
  const sourceName = typeof attributes.sourceName === "string" ? attributes.sourceName : sourceKind;
  const sourceUrl = typeof attributes.sourceUrl === "string" ? attributes.sourceUrl : undefined;
  const verification = typeof attributes.verification === "string" ? attributes.verification : "unverified_external";
  const externalImageUrls = Array.isArray(attributes.externalImageUrls)
    ? attributes.externalImageUrls.filter((value): value is string => typeof value === "string")
    : [];
  return {
    sourceKind,
    sourceName,
    ...(sourceUrl ? { sourceUrl } : {}),
    verification,
    externalImageUrls
  };
}

export function externalSourceLabel(listing: Listing): string | undefined {
  const metadata = externalListingMetadata(listing);
  return metadata ? `External · ${metadata.sourceName} · unverified` : undefined;
}
