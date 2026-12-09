import { Linking } from "react-native";
import { geocodeAsync, reverseGeocodeAsync } from "expo-location";
import { Location, RequestPermissionsAccuracyOption } from "expo-location/next";
import { DeviceLocationError, formatAreaLabel, toApproximate, type DeviceArea } from "./device-location-shared";

export { DeviceLocationError } from "./device-location-shared";
export type { DeviceArea, DeviceLocationErrorCode } from "./device-location-shared";

const TYPE_INSTEAD = "Type a neighborhood instead.";

export async function openDeviceLocationSettings(): Promise<void> {
  await Linking.openSettings();
}

/**
 * Opt-in "use my area" read: foreground-only, approximate accuracy, cached fix
 * first. Throws DeviceLocationError with a user-facing message on failure.
 */
export async function readApproximateArea(): Promise<DeviceArea> {
  if (!Location.hasLocationServicesEnabled()) {
    if (process.env.EXPO_OS === "android") {
      const enabled = await Location.enableLocationServices().catch(() => false);
      if (!enabled) {
        throw new DeviceLocationError("services-off", `Location services are off on this device. ${TYPE_INSTEAD}`);
      }
    } else {
      throw new DeviceLocationError("services-off", `Location services are off in Settings > Privacy & Security > Location Services. ${TYPE_INSTEAD}`);
    }
  }

  let permission = await Location.getForegroundPermissions();
  if (!permission.granted) {
    permission = await Location.requestForegroundPermissions({
      accuracy: RequestPermissionsAccuracyOption.REDUCED
    });
  }
  if (!permission.granted) {
    if (!permission.canAskAgain) {
      throw new DeviceLocationError("blocked", "Location is off for Hoardr. Enable it in Settings, or type a neighborhood instead.");
    }
    throw new DeviceLocationError("denied", `Location wasn't shared. ${TYPE_INSTEAD}`);
  }

  const position = await Location.getPosition({ maxCachedAge: 300, timeout: 12 });
  if (!position) {
    throw new DeviceLocationError("unavailable", `No location fix yet. ${TYPE_INSTEAD}`);
  }

  const area: DeviceArea = {
    latitude: toApproximate(position.coordinates.latitude),
    longitude: toApproximate(position.coordinates.longitude)
  };

  try {
    // Reverse-geocode the ROUNDED coords — the label should describe the
    // approximate area we actually keep, not the precise fix.
    const [address] = await reverseGeocodeAsync({ latitude: area.latitude, longitude: area.longitude });
    const label = address ? formatAreaLabel(address) : undefined;
    if (label) area.label = label;
  } catch {
    // A missing geocoder backend must not lose the coordinates we already have.
  }

  return area;
}

/**
 * Manual counterpart of readApproximateArea: forward-geocodes a typed place
 * ("paris", "toronto, canada") to an approximate area. Returns null when the
 * geocoder can't place it — the screen keeps the typed text as a name-only
 * want query in that case.
 */
export async function findAreaByName(query: string): Promise<DeviceArea | null> {
  const [place] = await geocodeAsync(query);
  if (!place) return null;
  const area: DeviceArea = {
    latitude: toApproximate(place.latitude),
    longitude: toApproximate(place.longitude)
  };
  // geocodeAsync returns bare coords — reverse-geocode the resolved point for
  // the canonical "City, Region, Country" label (same path as a device fix).
  try {
    const [address] = await reverseGeocodeAsync({ latitude: area.latitude, longitude: area.longitude });
    const label = address ? formatAreaLabel(address) : undefined;
    if (label) area.label = label;
  } catch {
    // Label-less coords still work for radius matching.
  }
  return area;
}
